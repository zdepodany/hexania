import {
  GLYPH, T, TERRAIN, BUILDINGS, BUILDING_BY_ID, SITES, SITE_BY_ID, R, PLAYER_COLORS, SPEEDS, PERSONALITIES,
  attackRate, clashSlow, frontPriority, frontJitter, frontSegments, nearestSegment, attackAnchor, inAxis, axisPriority, axisCostMult, buildCost, hexCost, production, goldRate, troopRate, maxTroops, defTarget, fortCovered, buildError, siegeTime, landReachable,
} from '../shared/rules.js';
import { buildNeighbors, hexDist, hexesWithin } from '../shared/hex.js';
import { generateMap } from './map.js';
import { WORLD_ASPECT } from './world-proj.js';
import { botThink, botOnAllyRequest, botOnPactRequest } from './bot.js';

/** Klíč dvojice (útočník, cíl) pro mapy; cíl -1 = neutrál. */
const pairKey = (a, t) => a * 65536 + t + 1;

export const CHEATS = ['motherlode', 'aezakmi', 'fps', 'joey', 'allwin'];

export const MAP_SIZES = { small: [56, 38], medium: [76, 50], large: [100, 66], huge: [130, 86], extreme: [184, 122] };
// Svět má jen ~⅓ pevniny a pevný poměr stran, proto je při stejné velikosti větší a o něco víc pevniny
const WORLD_AREA = 1.9;

/** Rozměry mapy [w, h] podle velikosti a typu */
export function mapDims(size, type) {
  const [w, h] = MAP_SIZES[size] || MAP_SIZES.medium;
  if (type !== 'world') return [w, h];
  const ww = Math.round(Math.sqrt(w * h * WORLD_AREA * WORLD_ASPECT * 0.866));
  return [ww, Math.round(ww / (WORLD_ASPECT * 0.866))];
}

const BOT_NAMES = [
  'Bohemie', 'Morava', 'Slezsko', 'Vikingové', 'Kartágo', 'Byzanc', 'Mongolové', 'Sparta',
  'Benátky', 'Burgundsko', 'Prusko', 'Uhry', 'Aztékové', 'Kelti', 'Frankové', 'Zlatá horda',
];

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export class Game {
  /**
   * @param {object} settings nastavení místnosti
   * @param {{name: string, color: string}[]} humans index v poli = id hráče
   * @param {(pid: number | null, msg: object) => void} emit null = všem
   */
  constructor(settings, humans, emit) {
    this.settings = settings;
    this.emit = emit;
    const [w, h] = mapDims(settings.mapSize, settings.mapType);
    this.w = w; this.h = h; this.N = w * h;
    this.seed = (Math.random() * 2 ** 31) | 0;
    const map = generateMap({ w, h, type: settings.mapType, seed: this.seed });
    this.terrain = map.terrain;
    this.rivers = map.rivers;
    this.site = map.site; // zajímavá místa (SITES.*.id, 0 = nic)
    this.siteHexes = [];
    for (let i = 0; i < this.N; i++) if (this.site[i]) this.siteHexes.push(i);
    this.nb = buildNeighbors(w, h);
    this.owner = new Int16Array(this.N).fill(-1);
    this.building = new Uint8Array(this.N);
    this.coastal = new Uint8Array(this.N);
    this.cut = new Uint8Array(this.N); // 1 = hex odříznutý od hlavního města svého vlastníka
    this.pockets = []; // odříznuté kapsy: { o, hexes, to, end } (to/end jen u obklíčených)
    this.supplyDirty = true;
    this.pocketsDirty = true; // poslat klientům nový seznam kapes
    this.landTotal = 0;
    for (let i = 0; i < this.N; i++) {
      if (this.terrain[i] === T.WATER) continue;
      this.landTotal++;
      for (let d = 0; d < 6; d++) {
        const n = this.nb[i * 6 + d];
        if (n >= 0 && this.terrain[n] === T.WATER) { this.coastal[i] = 1; break; }
      }
    }
    this.speed = SPEEDS[settings.speed] || 1;

    this.players = [];
    for (const hu of humans) this.addPlayer(hu.name, hu.color, false);
    const used = new Set(humans.map((hu) => hu.color));
    const free = PLAYER_COLORS.filter((c) => !used.has(c));
    const names = shuffle([...BOT_NAMES]);
    const kinds = shuffle(Object.keys(PERSONALITIES)); // střídání povah, aby byly zastoupené všechny
    for (let k = 0; k < settings.bots; k++) {
      this.addPlayer(names[k % names.length], free[k % free.length] || '#999999', true, kinds[k % kinds.length]);
    }

    this.phase = 'spawn';
    this.paused = false;
    this.time = 0;
    this.startIn = -1; // odpočet do začátku po tom, co jsou všichni připraveni (-1 = neběží)
    this.tickCount = 0;
    this.attacks = new Map();
    this.fronts = new Map(); // fronta dvojice (útočník, cíl) po úsecích (frontSegments), spočítaná jednou za tick
    this.segAttacks = new Map(); // počet útoků na stejném úseku fronty v aktuálním ticku – dělí si rychlost postupu
    this.boats = [];
    this.nextId = 1;
    this.changes = [];
    this.bchanges = [];
    this.tchanges = []; // změny terénu (krátery, čištění): [hex, terén, …]
    this.nukes = []; // atomovky ve vzduchu: { id, o, i: cíl, from: silo, end: čas dopadu }
    this.result = null;
    // Průběh hry pro graf na konci: časy vzorků a pro každého hráče území, produkce a vojáci
    this.history = { t: [], p: this.players.map(() => ({ l: [], pr: [], tr: [] })) };
    this.nextSample = 0;

    for (const p of this.players) if (p.bot) this.randomSpawn(p);
  }

  addPlayer(name, color, bot, personality = null) {
    const id = this.players.length;
    this.players.push({
      id, name, color, bot, personality,
      alive: true, spawn: -1, capital: -1, missile: 0, nukerUntil: 0, // missile: 0 nic, 1 atomovka, 2 protiraketa ready: bot, away: false,
      troops: R.START_TROOPS, gold: R.START_GOLD, def: 0, prod: 0, max: R.BASE_MAX,
      split: bot ? { army: 65, eco: 25, def: 10 } : { army: 70, eco: 20, def: 10 },
      land: 0, incomeSum: 0,
      cutIncome: 0, cutCounts: { city: 0, fort: 0, port: 0, factory: 0, mine: 0 }, // příjem, budovy a doly v odříznutých kapsách
      counts: { city: 0, fort: 0, port: 0, factory: 0, silo: 0 },
      sites: { mine: 0, shrine: 0, pass: 0 },
      allies: new Set(), reqs: new Set(), truce: new Map(),
      pacts: new Map(), pactReqs: new Set(), // pakt: hráč -> konec platnosti (Infinity = nevypovězen)
      offerCd: new Map(), // 'ally:q' / 'pact:q' -> do kdy nesmím hráči q poslat novou nabídku (po odmítnutí)
      brokeWith: new Map(), betrayals: 0, traitorUntil: 0, // bývalý spojenec -> do kdy by útok na něj byl zradou
      pendingAlly: [], nextThink: 0,
      peakLand: 0, kills: 0, eliminatedAt: null,
    });
  }

  // ---------------------------------------------------------------- stav mapy

  setOwner(i, o) {
    const old = this.owner[i];
    if (old === o) return;
    const inc = TERRAIN[this.terrain[i]].income;
    if (old >= 0) { const p = this.players[old]; p.land--; p.incomeSum -= inc; }
    if (o >= 0) {
      const p = this.players[o];
      p.land++; p.incomeSum += inc;
      if (p.land > p.peakLand) p.peakLand = p.land;
    }
    const b = this.building[i];
    if (b) {
      const type = BUILDING_BY_ID[b];
      if (old >= 0) this.players[old].counts[type]--;
      if (o >= 0) this.players[o].counts[type]++;
      else { this.building[i] = 0; this.bchanges.push(i, 0); }
    }
    const st = this.site[i];
    if (st) {
      const type = SITE_BY_ID[st];
      if (old >= 0) this.players[old].sites[type]--;
      if (o >= 0) this.players[o].sites[type]++;
      if (this.phase === 'play') {
        const { icon, name } = SITES[type];
        if (o >= 0) this.event(o, `${icon} Ovládl jsi: ${name}.`, 'good');
        if (old >= 0) this.event(old, `${icon} Přišel jsi o: ${name}.`, 'danger');
      }
    }
    this.owner[i] = o;
    this.changes.push(i, o);
    this.supplyDirty = true;
    if (this.phase !== 'play') return;
    if (o >= 0 && this.players[o].capital === i) this.regainCapital(this.players[o]);
    if (old < 0) return;
    const po = this.players[old];
    if (po.land === 0) this.eliminate(old, o);
    else if (po.capital === i) this.loseCapital(po, o);
  }

  // ---------------------------------------------------------------- hlavní město a zásobování

  /** Hlavní město zůstává na svém místě i po dobytí; dokud ho hráč nedobyde zpět, trpí postihem. */
  capLost(p) { return p.capital >= 0 && this.owner[p.capital] !== p.id; }

  loseCapital(p, by) {
    p.def = 0;
    const byName = by >= 0 ? this.players[by].name : 'neznámý';
    this.event(null, `👑 ${byName} dobyl hlavní město hráče ${p.name}!`, 'big');
    this.event(p.id, '👑 Ztratil jsi hlavní město! Dokud ho nedobiješ zpět, je produkce poloviční a obrana nulová. Zásobování zatím drží provizorní centrum uprostřed tvého největšího území.', 'danger');
  }

  regainCapital(p) {
    if (!p.alive) return;
    this.event(null, `👑 ${p.name} dobyl zpět své hlavní město.`, 'big');
    this.event(p.id, '👑 Hlavní město je zase tvé – produkce se vrací do normálu.', 'good');
  }

  /** Nové hlavní město: hex nejdál od okraje v největší souvislé části území, přednostně město. */
  pickCapital(p) {
    const { N, owner, nb, building } = this;
    const comp = new Int32Array(N).fill(-1);
    const queue = new Int32Array(N);
    let best = -1, bestSize = 0;
    for (let s = 0; s < N; s++) {
      if (owner[s] !== p.id || comp[s] >= 0) continue;
      let qh = 0, qt = 0;
      queue[qt++] = s; comp[s] = s;
      while (qh < qt) {
        const i = queue[qh++];
        for (let d = 0; d < 6; d++) {
          const n = nb[i * 6 + d];
          if (n >= 0 && owner[n] === p.id && comp[n] < 0) { comp[n] = s; queue[qt++] = n; }
        }
      }
      if (qt > bestSize) { bestSize = qt; best = s; }
    }
    if (best < 0) return -1;
    // hloubka = BFS od okrajových hexů komponenty dovnitř
    const depth = new Int32Array(N).fill(-1);
    let qh = 0, qt = 0;
    for (let i = 0; i < N; i++) {
      if (comp[i] !== best) continue;
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n < 0 || owner[n] !== p.id) { depth[i] = 0; queue[qt++] = i; break; }
      }
    }
    while (qh < qt) {
      const i = queue[qh++];
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && comp[n] === best && depth[n] < 0) { depth[n] = depth[i] + 1; queue[qt++] = n; }
      }
    }
    let cap = best, score = -1;
    for (let i = 0; i < N; i++) {
      if (comp[i] !== best) continue;
      const sc = depth[i] + (building[i] === BUILDINGS.city.id ? 0.5 : 0);
      if (sc > score) { score = sc; cap = i; }
    }
    return cap;
  }

  /**
   * Přepočítá zásobování: BFS od hlavního města po vlastním území. Co nedosáhne, jsou odříznuté kapsy –
   * nevynášejí a nemají obranu ani vojenské základny. Kapsa s přístavem je zásobovaná po moři, pokud přístav má i hlavní území.
   * Kapsa, která sousedí jen s nepřáteli (ne s neutrální zemí ani spojencem), je obklíčená a po odpočtu se vzdá
   * tomu, kdo s ní má nejdelší hranici. Pobřežní kapsu hráče s přístavem nelze obklíčit (vylodění).
   */
  updateSupply() {
    this.supplyDirty = false;
    const { N, owner, nb, terrain, building, players, cut } = this;
    const seen = new Uint8Array(N);
    const queue = new Int32Array(N);
    const mainPort = new Uint8Array(players.length);
    for (const p of players) {
      p.cutIncome = 0; p.cutCounts.city = 0; p.cutCounts.fort = 0; p.cutCounts.port = 0; p.cutCounts.factory = 0; p.cutCounts.mine = 0;
      if (!p.alive || p.capital < 0) continue;
      const c = owner[p.capital] === p.id ? p.capital : this.pickCapital(p); // dobyté hlavní město → provizorní centrum
      if (c < 0) continue;
      let qh = 0, qt = 0;
      queue[qt++] = c; seen[c] = 1;
      while (qh < qt) {
        const i = queue[qh++];
        if (building[i] === BUILDINGS.port.id) mainPort[p.id] = 1;
        for (let d = 0; d < 6; d++) {
          const n = nb[i * 6 + d];
          if (n >= 0 && !seen[n] && owner[n] === p.id) { seen[n] = 1; queue[qt++] = n; }
        }
      }
    }

    const prev = new Map(); // hex -> obklíčená kapsa z minula (kvůli zachování odpočtu)
    for (const pk of this.pockets) if (pk.to >= 0) for (const i of pk.hexes) prev.set(i, pk);
    cut.fill(0);
    const pockets = [];
    for (let s = 0; s < N; s++) {
      const o = owner[s];
      if (o < 0 || seen[s]) continue;
      const p = players[o];
      const hexes = [];
      const contact = new Map();
      let port = false, coast = false, open = false;
      let qh = 0, qt = 0;
      queue[qt++] = s; seen[s] = 1;
      while (qh < qt) {
        const i = queue[qh++];
        hexes.push(i);
        if (building[i] === BUILDINGS.port.id) port = true;
        if (this.coastal[i]) coast = true;
        for (let d = 0; d < 6; d++) {
          const n = nb[i * 6 + d];
          if (n < 0 || terrain[n] === T.WATER) continue;
          const no = owner[n];
          if (no === o) { if (!seen[n]) { seen[n] = 1; queue[qt++] = n; } continue; }
          if (no < 0 || p.allies.has(no)) open = true;
          else contact.set(no, (contact.get(no) || 0) + 1);
        }
      }
      if (port && mainPort[o]) continue; // zásobování po moři
      let to = -1, end = 0;
      if (!open && contact.size && !(coast && p.counts.port > 0)) {
        let most = 0;
        for (const [q, k] of contact) if (k > most) { most = k; to = q; }
        const inherit = hexes.map((i) => prev.get(i)).find((pk) => pk && pk.o === o && pk.to === to);
        end = inherit ? inherit.end : this.time + siegeTime(hexes.length);
        if (!inherit && hexes.length >= 3) { // drobné kapsy dobírá běžná fronta, nehlásíme je
          const secs = Math.ceil(end - this.time);
          this.event(o, `🔒 ${hexes.length} tvých hexů obklíčil ${players[to].name}! Pokud je do ${secs} s nespojíš s hlavním městem, vzdají se.`, 'danger');
          this.event(to, `🔒 Obklíčil jsi ${hexes.length} hexů hráče ${p.name}. Vzdají se za ${secs} s.`, 'good');
        }
      }
      for (const i of hexes) {
        cut[i] = 1;
        p.cutIncome += TERRAIN[terrain[i]].income;
        if (building[i] === BUILDINGS.city.id) p.cutCounts.city++;
        else if (building[i] === BUILDINGS.port.id) p.cutCounts.port++;
        else if (building[i] === BUILDINGS.factory.id) p.cutCounts.factory++;
        else if (building[i] === BUILDINGS.fort.id) p.cutCounts.fort++;
        if (this.site[i] === SITES.mine.id) p.cutCounts.mine++;
      }
      pockets.push({ o, hexes, to, end });
    }
    const key = (list) => list.map((pk) => `${pk.o}:${pk.to}:${pk.end}:${pk.hexes.join(',')}`).join('|');
    if (key(pockets) !== key(this.pockets)) this.pocketsDirty = true;
    this.pockets = pockets;
  }

  /** Obklíčené kapsy, kterým vypršel odpočet, se vzdají obkličovateli. */
  resolveSieges() {
    if (!this.pockets.some((pk) => pk.to >= 0 && pk.end <= this.time)) return;
    if (this.supplyDirty) this.updateSupply(); // kapsu mezitím mohl někdo osvobodit
    for (const pk of this.pockets) {
      if (pk.to < 0 || pk.end > this.time) continue;
      const p = this.players[pk.o], q = this.players[pk.to];
      if (!p.alive || !q.alive || p.allies.has(q.id)) continue;
      let n = 0;
      for (const i of pk.hexes) {
        if (!p.alive) break;
        if (this.owner[i] !== p.id) continue;
        p.troops = Math.max(0, p.troops - this.density(p) * R.DEF_LOSS); // posádka kapsy padne do zajetí
        this.setOwner(i, q.id);
        n++;
      }
      if (!n) continue;
      this.event(p.id, `🏳️ Obklíčených ${n} hexů se vzdalo hráči ${q.name}.`, 'danger');
      this.event(q.id, `🏳️ Obklíčených ${n} hexů hráče ${p.name} se ti vzdalo.`, 'good');
    }
    this.updateSupply();
  }

  eliminate(pid, by) {
    const p = this.players[pid];
    if (!p.alive) return;
    p.alive = false;
    p.troops = 0;
    p.eliminatedAt = this.time;
    for (const at of [...this.attacks.values()]) if (at.a === pid || at.t === pid) this.endAttack(at, at.a !== pid);
    this.boats = this.boats.filter((b) => b.o !== pid);
    for (const q of this.players) { q.allies.delete(pid); q.reqs.delete(pid); q.pacts.delete(pid); q.pactReqs.delete(pid); }
    p.allies.clear(); p.pacts.clear(); p.pactReqs.clear();
    if (by >= 0) this.players[by].kills++;
    const byText = by >= 0 ? ` – dobyl ho ${this.players[by].name}` : '';
    this.event(null, `☠️ ${p.name} byl vyřazen${byText}.`, 'big');
  }

  isFort(i) { return fortCovered(i, this.owner, this.building, this.nb, this.site); }

  /** Doly spojené s hlavním městem (odříznuté kapsy se přepočítávají se zpožděním, proto max). */
  activeMines(p) { return Math.max(0, p.sites.mine - p.cutCounts.mine); }

  /** Továrny spojené s hlavním městem. */
  activeFactories(p) { return Math.max(0, p.counts.factory - p.cutCounts.factory); }

  /** Vojenské základny spojené s hlavním městem. */
  activeBases(p) { return Math.max(0, p.counts.fort - p.cutCounts.fort); }

  density(p) { return p.troops / Math.max(1, p.land); }

  costOf(i) {
    const o = this.owner[i];
    if (o < 0) return hexCost(this.terrain[i], true);
    const d = this.players[o];
    return hexCost(this.terrain[i], false, this.density(d), d.def, this.isFort(i), this.cut[i] === 1);
  }

  borders(a, t) {
    const { owner, nb, terrain } = this;
    for (let i = 0; i < this.N; i++) {
      if (owner[i] !== a) continue;
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && owner[n] === t && terrain[n] !== T.WATER) return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- spawn

  spawnTooClose(idx, pid, minD) {
    for (const q of this.players) {
      if (q.id === pid || q.spawn < 0) continue;
      if (hexDist(idx, q.spawn, this.w) < minD) return true;
    }
    return false;
  }

  claimSpawn(p, idx) {
    if (p.spawn >= 0) for (let i = 0; i < this.N; i++) if (this.owner[i] === p.id) this.setOwner(i, -1);
    p.spawn = idx;
    p.capital = idx;
    for (const i of hexesWithin(idx, R.SPAWN_RADIUS, this.nb)) {
      if (this.terrain[i] !== T.WATER && this.owner[i] === -1) this.setOwner(i, p.id);
    }
  }

  randomSpawn(p) {
    for (let tries = 0; tries < 1500; tries++) {
      const minD = Math.max(3, 14 - Math.floor(tries / 100));
      const idx = Math.floor(Math.random() * this.N);
      const t = this.terrain[idx];
      if (t === T.WATER || t === T.MOUNTAIN || this.owner[idx] !== -1) continue;
      if (this.spawnTooClose(idx, p.id, minD)) continue;
      this.claimSpawn(p, idx);
      return;
    }
  }

  chooseSpawn(pid, idx) {
    if (this.phase !== 'spawn') return;
    if (this.players[pid].ready) return this.err(pid, 'Nejdřív zruš připravenost.');
    if (idx < 0 || idx >= this.N || this.terrain[idx] === T.WATER) return this.err(pid, 'Vyber pevninu.');
    const o = this.owner[idx];
    if (o >= 0 && o !== pid) return this.err(pid, 'Tady už někdo je.');
    if (this.spawnTooClose(idx, pid, R.SPAWN_MIN_DIST)) return this.err(pid, 'Příliš blízko jiného hráče.');
    this.claimSpawn(this.players[pid], idx);
  }

  setReady(pid, on) {
    const p = this.players[pid];
    if (this.phase !== 'spawn') return;
    if (on && p.spawn < 0) return this.err(pid, 'Nejdřív si vyber start kliknutím na mapu.');
    p.ready = !!on;
  }

  /** Odpojený nebo odešlý hráč nesmí blokovat začátek hry; start mu případně vylosujeme. */
  setAway(pid, away) {
    if (this.players[pid]) this.players[pid].away = !!away;
  }

  /** Při výběru startu: hra začne R.READY_COUNTDOWN s po tom, co jsou všichni přítomní lidé připraveni. */
  updateReady(dt) {
    const humans = this.players.filter((p) => !p.bot);
    const present = humans.filter((p) => !p.away);
    const allReady = humans.length ? present.length > 0 && present.every((p) => p.ready) : true;
    if (!allReady) { this.startIn = -1; return; }
    if (this.startIn < 0) this.startIn = R.READY_COUNTDOWN;
    this.startIn -= dt;
    if (this.startIn <= 0) this.startPlay();
  }

  startPlay() {
    for (const p of this.players) if (p.spawn < 0) this.randomSpawn(p);
    this.phase = 'play';
    for (const p of this.players) if (p.land === 0) this.eliminate(p.id, -1);
    this.event(null, '⚔️ Hra začala! Rozšiřuj území do neobsazené země.', 'big');
  }

  // ---------------------------------------------------------------- hlavní smyčka

  tick() {
    if (this.phase === 'over' || this.paused) return;
    this.tickCount++;
    const dt = R.TICK_MS / 1000;
    if (this.phase === 'spawn') {
      this.updateReady(dt);
    } else {
      this.time += dt;
      if (this.supplyDirty && this.tickCount % 4 === 0) this.updateSupply();
      this.resolveSieges();
      this.economy(dt * this.speed);
      this.fronts.clear();
      this.segAttacks.clear();
      for (const at of this.attacks.values()) {
        at.seg = this.segmentOf(at);
        const k = this.segKey(at);
        this.segAttacks.set(k, (this.segAttacks.get(k) || 0) + 1);
      }
      for (const at of [...this.attacks.values()]) if (!at.dead) this.processAttack(at);
      this.fronts.clear(); // příkazy hráčů a botů mezi ticky musí vidět aktuální frontu
      this.moveBoats();
      this.updateNukes();
      for (const p of this.players) if (p.bot && p.alive) botThink(this, p);
      if (this.time >= this.nextSample) { this.recordHistory(); this.nextSample += R.HISTORY_S; }
      if (this.tickCount % 4 === 0) { this.expirePacts(); this.checkVictory(); }
    }
    this.broadcast();
  }

  economy(dt) {
    for (const p of this.players) {
      if (!p.alive) continue;
      const penalty = this.capLost(p) ? R.CAPITAL_LOSS_PROD : 1;
      const P = penalty * production(p.incomeSum - p.cutIncome, p.counts.city - p.cutCounts.city, p.counts.port - p.cutCounts.port);
      p.prod = P;
      const s = p.split;
      const tot = s.army + s.eco + s.def || 1;
      p.max = maxTroops(p.land, p.counts.city, p.sites.shrine);
      const fac = this.activeFactories(p) * penalty;
      const cities = (p.counts.city - p.cutCounts.city) * penalty;
      const ports = (p.counts.port - p.cutCounts.port) * penalty;
      if (p.troops < p.max) {
        p.troops = Math.min(p.max, p.troops + troopRate(P * s.army / tot, fac, this.activeBases(p) * penalty, p.troops) * dt);
      } else {
        p.troops -= (p.troops - p.max) * 0.03 * dt;
      }
      if (p.allwin) p.troops = Math.max(p.troops, p.max);
      p.gold += goldRate(P * s.eco / tot, this.activeMines(p), fac, cities, ports) * dt;
      const target = defTarget(s.def / tot);
      const step = R.DEF_RAMP * dt;
      p.def = p.def < target ? Math.min(target, p.def + step) : Math.max(target, p.def - step);
    }
  }

  // ---------------------------------------------------------------- útoky

  /**
   * `port` ≥ 0 = vlastní přístav, ze kterého má vyplout loď (hráč ho vybral kliknutím).
   * `from` ≥ 0 = osa útoku (tažení myší z `from` na `idx`): útok postupuje jen v pruhu podél ní.
   */
  launchAttack(pid, idx, pct, port = -1, from = -1) {
    if (this.phase !== 'play') return this.err(pid, 'Hra ještě nezačala.');
    const p = this.players[pid];
    if (!p.alive) return;
    if (!(idx >= 0 && idx < this.N) || this.terrain[idx] === T.WATER) return this.err(pid, 'Na moře zaútočit nejde.');
    const t = this.owner[idx];
    if (t === pid) return this.err(pid, 'To je tvoje území.');
    if (t >= 0) {
      const peace = this.peaceReason(pid, t);
      if (peace) return this.err(pid, peace);
    }
    pct = Math.min(1, Math.max(0.01, Number(pct) || 0.4));
    const amount = Math.floor(p.troops * pct);
    if (amount < 1) return this.err(pid, 'Nemáš dost vojáků.');
    if (t >= 0) this.checkBetrayal(pid, t);
    if (port >= 0) {
      if (this.building[port] !== BUILDINGS.port.id || this.owner[port] !== pid) return this.err(pid, 'Vybraný přístav už není tvůj.');
      return this.launchBoat(pid, idx, amount, port);
    }
    // Lodí i tam, kam se po souši nedojde (ostrov), i když s vlastníkem sousedíme jinde
    if (!this.borders(pid, t) || (p.counts.port > 0 && !landReachable(idx, pid, this.owner, this.terrain, this.nb))) {
      return this.launchBoat(pid, idx, amount);
    }
    let axis = -1;
    if (from >= 0 && from < this.N && from !== idx) {
      let n = 0;
      for (const at of this.attacks.values()) if (at.a === pid && at.from >= 0) n++;
      if (n >= R.AXIS_MAX) return this.err(pid, `Najednou můžeš vést nejvýš ${R.AXIS_MAX} os útoku.`);
      axis = from;
    }
    p.troops -= amount;
    this.createAttack(pid, t, amount, idx, axis);
  }

  /** `from` ≥ 0 = nová osa útoku; jinak se útok sloučí s běžícím širokým útokem na stejného vlastníka. */
  createAttack(pid, t, amount, idx, from = -1) {
    const p = this.players[pid];
    // střet s protiútokem – armády se navzájem vyruší, přeživší útok se na chvíli zpomalí
    // clash: i = hex střetu, n = zničeno na každé straně, p = nový útočník, q = protivník,
    // s = majitel přeživšího útoku (-1 = oba zničeny), id = přeživší útok, sl = jeho nové zpomalení
    let clash = null, newSlow = 0;
    let rev = null, rd = Infinity;
    if (t >= 0) {
      // protiútok nejblíž k místu nového útoku (osy jsou samostatné útoky)
      for (const at of this.attacks.values()) {
        if (at.a !== t || at.t !== pid) continue;
        const d = hexDist(at.last >= 0 ? at.last : at.target, idx, this.w);
        if (d < rd) { rd = d; rev = at; }
      }
    }
    if (rev) {
      const m = Math.min(rev.troops, amount);
      clash = { t: 'clash', i: rev.last >= 0 ? rev.last : this.clashHex(t, pid, idx), n: Math.floor(m), p: pid, q: t, s: -1, id: -1, sl: 0 };
      newSlow = clashSlow(m, amount);
      const before = rev.troops;
      rev.troops -= m;
      amount -= m;
      if (rev.troops >= 1) this.slowAttack(rev, clashSlow(m, before), clash);
      else this.endAttack(rev, false);
      if (amount < 1) return this.emit(null, clash);
    }
    // široký útok se sloučí jen s běžícím na stejném úseku fronty; jinde na mapě vznikne samostatný
    const seg = nearestSegment(this.frontOf(pid, t, true), idx, this.w);
    let at = from < 0 && [...this.attacks.values()].find((a) => a.a === pid && a.t === t && a.from < 0 && this.segmentOf(a) === seg);
    if (at) {
      at.troops += amount;
      at.target = idx;
    } else {
      // last = kde útok naposledy postoupil (štítek síly u fronty); po průlomu začíná v místě střetu
      at = { id: this.nextId++, a: pid, t, troops: amount, target: idx, from, progress: 0.5, dead: false, last: clash ? clash.i : -1, slow: 0, slowEnd: 0, seg };
      this.attacks.set(at.id, at);
      if (t >= 0 && ![...this.attacks.values()].some((a) => a !== at && a.a === pid && a.t === t)) {
        this.event(t, `⚠️ ${p.name} na tebe útočí (${Math.floor(amount)} vojáků)!`, 'danger');
      }
    }
    if (clash) {
      this.slowAttack(at, newSlow, clash);
      this.emit(null, clash);
    }
  }

  /** Zpomalí útok po střetu. Zpomalení se nesčítá – platí silnější z aktuálního a nového. */
  slowAttack(at, slow, clash) {
    clash.s = at.a;
    clash.id = at.id;
    if (slow <= this.attackSlow(at)) return;
    at.slow = slow;
    at.slowEnd = this.time + R.CLASH_SLOW_S;
    clash.sl = slow;
  }

  /** Aktuální zpomalení útoku (0–1), lineárně odeznívá. */
  attackSlow(at) {
    const left = at.slowEnd - this.time;
    return left > 0 ? at.slow * left / R.CLASH_SLOW_S : 0;
  }

  /** Hex hráče `b` na hranici s hráčem `a` nejblíž k `near` – místo střetu, když útok ještě nic nedobyl. */
  clashHex(a, b, near) {
    const { owner, nb, N, w } = this;
    let best = near, bd = Infinity;
    for (let i = 0; i < N; i++) {
      if (owner[i] !== b) continue;
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n < 0 || owner[n] !== a) continue;
        const dist = hexDist(i, near, w);
        if (dist < bd) { bd = dist; best = i; }
        break;
      }
    }
    return best;
  }

  endAttack(at, returnTroops) {
    if (at.dead) return;
    at.dead = true;
    this.attacks.delete(at.id);
    if (returnTroops) {
      const p = this.players[at.a];
      if (p.alive) p.troops += at.troops;
    }
  }

  cancelAttack(pid, id) {
    const at = this.attacks.get(id);
    if (at && at.a === pid) this.endAttack(at, true);
  }

  processAttack(at) {
    const a = this.players[at.a];
    const t = at.t;
    if (!a.alive || (t >= 0 && !this.players[t].alive)) return this.endAttack(at, true);
    const { owner, terrain, w } = this;
    // útok postupuje jen na svém souvislém úseku fronty, nikdy na hranici jinde na mapě
    if (at.seg < 0) return this.endAttack(at, true);
    const fs = this.frontOf(at.a, t);
    const local = fs.parts[at.seg];
    let front = local;
    if (at.from >= 0) {
      // osa: jen pruh podél šipky; u cíle (nebo když v pruhu není co dobývat) se rozšíří na celý úsek
      front = owner[at.target] === t ? fs.hexes.filter((i) => owner[i] === t && inAxis(i, at.from, at.target, w)) : [];
      if (!front.length) {
        front = local;
        if (!this.broadenAttack(at)) return;
      }
    }

    const axis = at.from >= 0;
    // rychlost dává délka úseku, útoky na něm si ji dělí; dobýt jde ale jen to, co je v pruhu
    at.progress += attackRate(local.length, this.segAttacks.get(this.segKey(at)) || 1) * this.speed * (1 - this.attackSlow(at));
    let n = Math.floor(at.progress);
    if (n < 1) return;
    at.progress -= n;
    n = Math.min(n, front.length);

    // Postupuj směrem k cíli, levnějším terénem přednostně
    const key = new Map();
    for (const i of front) {
      const pr = axis ? axisPriority(i, at.from, at.target, w, terrain[i]) : frontPriority(hexDist(i, at.target, w), terrain[i]);
      key.set(i, pr + frontJitter(i));
    }
    const mult = axisCostMult(axis, t < 0);
    front.sort((x, y) => key.get(x) - key.get(y));

    const def = t >= 0 ? this.players[t] : null;
    for (let k = 0; k < n; k++) {
      const i = front[k];
      if (owner[i] !== t || !this.touches(i, at.a)) continue; // fronta mohla v tomto ticku zastarat
      const c = this.costOf(i) * mult;
      if (at.troops < c) return this.endAttack(at, true);
      at.troops -= c;
      if (def) def.troops = Math.max(0, def.troops - this.density(def) * R.DEF_LOSS);
      this.setOwner(i, at.a);
      at.last = i;
      if (at.dead) return;
    }
  }

  /** Fronta hráče `a` proti `t` po úsecích (frontSegments); v rámci ticku se počítá jednou na dvojici, `fresh` přepočítá. */
  frontOf(a, t, fresh = false) {
    const key = pairKey(a, t);
    let fs = !fresh && this.fronts.get(key);
    if (fs) return fs;
    fs = frontSegments(a, t, this.owner, this.terrain, this.nb);
    this.fronts.set(key, fs);
    return fs;
  }

  /** Úsek fronty, na kterém útok právě postupuje (-1 = s cílem už nesousedí). */
  segmentOf(at) {
    return nearestSegment(this.frontOf(at.a, at.t),attackAnchor(at.last, at.from, at.target, this.owner, at.a), this.w);
  }

  segKey(at) { return pairKey(at.a, at.t) * 4096 + at.seg; }

  touches(i, a) {
    const { owner, nb } = this;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n >= 0 && owner[n] === a) return true;
    }
    return false;
  }

  /** Osa došla na konec: z útoku se stane široký. Běžící široký útok na stejném úseku fronty ho pohltí (pak vrací false). */
  broadenAttack(at) {
    const wide = [...this.attacks.values()].find((a) => a !== at && !a.dead && a.a === at.a && a.t === at.t && a.from < 0 && a.seg === at.seg);
    if (!wide) { at.from = -1; return true; }
    wide.troops += at.troops;
    at.troops = 0;
    this.endAttack(at, false);
    return false;
  }

  // ---------------------------------------------------------------- lodě

  /** `from` ≥ 0 = vyplout jen z tohoto přístavu, jinak z nejbližšího. */
  launchBoat(pid, idx, amount, from = -1) {
    const p = this.players[pid];
    const t = this.owner[idx];
    if (p.counts.port < 1) {
      return this.err(pid, 'Toto území nesousedí s tvým. Na útok přes moře potřebuješ přístav.');
    }
    if (!this.coastal[idx]) return this.err(pid, 'Loď může přistát jen na pobřeží.');
    if (this.boats.filter((b) => b.o === pid).length >= R.MAX_BOATS) {
      return this.err(pid, `Najednou můžeš mít na moři nejvýš ${R.MAX_BOATS} lodě.`);
    }
    const { N, nb, terrain, owner, building } = this;
    const goal = new Set();
    for (let d = 0; d < 6; d++) {
      const n = nb[idx * 6 + d];
      if (n >= 0 && terrain[n] === T.WATER) goal.add(n);
    }
    // BFS po vodě z vybraného přístavu, nebo ze všech vlastních
    const prev = new Int32Array(N).fill(-1);
    const port = new Int32Array(N).fill(-1);
    const seen = new Uint8Array(N);
    const queue = [];
    for (let i = from >= 0 ? from : 0; i < (from >= 0 ? from + 1 : N); i++) {
      if (building[i] !== 3 || owner[i] !== pid) continue;
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && terrain[n] === T.WATER && !seen[n]) { seen[n] = 1; port[n] = i; queue.push(n); }
      }
    }
    let found = -1;
    for (let k = 0; k < queue.length; k++) {
      const cur = queue[k];
      if (goal.has(cur)) { found = cur; break; }
      for (let d = 0; d < 6; d++) {
        const n = nb[cur * 6 + d];
        if (n >= 0 && terrain[n] === T.WATER && !seen[n]) { seen[n] = 1; prev[n] = cur; port[n] = port[cur]; queue.push(n); }
      }
    }
    if (found < 0) return this.err(pid, from >= 0 ? 'Z tohoto přístavu se tam po moři nedostaneš.' : 'Z tvých přístavů se tam po moři nedostaneš.');
    const path = [idx];
    for (let cur = found; cur >= 0; cur = prev[cur]) path.push(cur);
    path.push(port[found]);
    path.reverse();
    p.troops -= amount;
    this.boats.push({ id: this.nextId++, o: pid, path, pos: 0, troops: amount, target: idx, t });
    this.event(pid, `⛵ Loď vyplula s ${amount} vojáky (${path.length - 2} hexů plavby).`, 'info');
    if (t >= 0) this.event(t, `⛵ Lodě hráče ${p.name} míří k tvému pobřeží!`, 'danger');
  }

  moveBoats() {
    const keep = [];
    for (const b of this.boats) {
      b.pos += R.BOAT_SPEED * this.speed;
      if (b.pos < b.path.length - 1) { keep.push(b); continue; }
      this.landBoat(b);
    }
    this.boats = keep;
  }

  landBoat(b) {
    const p = this.players[b.o];
    if (!p.alive) return;
    const i = b.target;
    const t = this.owner[i];
    if (t === b.o || (t >= 0 && this.peaceReason(b.o, t))) {
      p.troops += b.troops;
      this.event(b.o, '⛵ Loď se vrátila, cíl už nebyl nepřátelský.', 'info');
      return;
    }
    const c = this.costOf(i);
    const def = t >= 0 ? this.players[t] : null;
    if (b.troops < c) {
      if (def) def.troops = Math.max(0, def.troops - b.troops * 0.5);
      this.event(b.o, '⛵ Vylodění se nezdařilo – obránci byli příliš silní.', 'error');
      return;
    }
    b.troops -= c;
    if (def) def.troops = Math.max(0, def.troops - this.density(def) * R.DEF_LOSS);
    this.setOwner(i, b.o);
    this.event(b.o, '⛵ Vylodění se podařilo!', 'good');
    if (b.troops >= 1) this.createAttack(b.o, t, b.troops, i);
  }

  // ---------------------------------------------------------------- stavby, ekonomika

  buildError(pid, type, i) {
    const p = this.players[pid];
    if (!BUILDINGS[type]) return 'Neznámá budova.';
    return buildError(type, i, pid, this.owner, this.building, this.terrain, this.nb, p.gold, p.counts[type], this.site);
  }

  build(pid, type, i) {
    if (this.phase !== 'play') return this.err(pid, 'Stavět můžeš až po začátku hry.');
    const e = this.buildError(pid, type, i);
    if (e) return this.err(pid, e);
    const p = this.players[pid];
    p.gold -= buildCost(type, p.counts[type]);
    this.building[i] = BUILDINGS[type].id;
    p.counts[type]++;
    this.bchanges.push(i, BUILDINGS[type].id);
    if (!p.bot) this.event(pid, `${BUILDINGS[type].icon} Postaveno: ${BUILDINGS[type].name}.`, 'good');
  }

  setSplit(pid, m) {
    const v = (x) => Math.max(0, Math.min(100, Math.round(Number(x) || 0)));
    const s = { army: v(m.army), eco: v(m.eco), def: v(m.def) };
    if (s.army + s.eco + s.def === 0) s.army = 100;
    this.players[pid].split = s;
  }

  // ---------------------------------------------------------------- atomovky

  nukesOn() { return this.settings.nukes === 'on'; }

  /** Zásobovaná sila hráče (odříznutá nesmí střílet). */
  silosOf(p) {
    const out = [];
    for (let i = 0; i < this.N; i++) if (this.building[i] === BUILDINGS.silo.id && this.owner[i] === p.id && !this.cut[i]) out.push(i);
    return out;
  }

  setTerrain(i, t) {
    const o = this.owner[i];
    if (o >= 0) this.players[o].incomeSum += TERRAIN[t].income - TERRAIN[this.terrain[i]].income;
    this.terrain[i] = t;
    this.tchanges.push(i, t);
  }

  /** Vojenskou základnu vylepší na raketové silo. */
  upgradeSilo(pid, i) {
    if (this.phase !== 'play') return this.err(pid, 'Hra ještě nezačala.');
    if (!this.nukesOn()) return this.err(pid, 'Atomovky nejsou v této hře zapnuté.');
    const p = this.players[pid];
    if (!p.alive) return;
    if (i < 0 || i >= this.N || this.owner[i] !== pid || this.building[i] !== BUILDINGS.fort.id) return this.err(pid, 'Silo vznikne jen vylepšením tvé vojenské základny.');
    if (p.gold < R.NUKE_UPGRADE_COST) return this.err(pid, `Potřebuješ ${R.NUKE_UPGRADE_COST} zlata.`);
    p.gold -= R.NUKE_UPGRADE_COST;
    this.building[i] = BUILDINGS.silo.id;
    p.counts.fort--; p.counts.silo++;
    this.bchanges.push(i, BUILDINGS.silo.id);
    this.event(pid, `${BUILDINGS.silo.icon} Základna vylepšena na raketové silo.`, 'good');
  }

  /** Koupí atomovku (nebo protiraketu) do zásoby; v zásobě je jen jedna věc. */
  armNuke(pid, anti = false) {
    if (this.phase !== 'play') return this.err(pid, 'Hra ještě nezačala.');
    if (!this.nukesOn()) return this.err(pid, 'Atomovky nejsou v této hře zapnuté.');
    const p = this.players[pid];
    if (!p.alive) return;
    if (p.missile) return this.err(pid, 'V silech už máš raketu v zásobě.');
    if (!this.silosOf(p).length) return this.err(pid, 'Potřebuješ zásobované raketové silo.');
    const cost = anti ? R.ANTI_COST : R.NUKE_COST;
    if (p.gold < cost) return this.err(pid, `${anti ? 'Protiraketa' : 'Atomovka'} stojí ${cost} zlata.`);
    p.gold -= cost;
    p.missile = anti ? 2 : 1;
    this.event(pid, anti ? `${GLYPH.anti} Protiraketa je připravená.` : `${GLYPH.nuke} Atomovka je připravená k odpálení.`, 'good');
  }

  /** Protiraketa ze sila v dosahu cíle sestřelí cizí atomovku s pravděpodobností ANTI_CHANCE. */
  intercept(pid, id) {
    if (this.phase !== 'play') return;
    const p = this.players[pid];
    if (!p.alive) return;
    if (p.missile !== 2) return this.err(pid, 'Nemáš protiraketu.');
    const n = this.nukes.find((x) => x.id === id);
    if (!n) return this.err(pid, 'Ta raketa už dopadla.');
    if (n.o === pid) return this.err(pid, 'Vlastní raketu sestřelit nejde.');
    if (!this.silosOf(p).some((s) => hexDist(s, n.i, this.w) <= R.NUKE_RANGE)) return this.err(pid, 'Cíl té rakety je mimo dosah tvých sil.');
    p.missile = 0;
    const by = this.players[n.o];
    if (Math.random() < R.ANTI_CHANCE) {
      this.nukes = this.nukes.filter((x) => x !== n);
      this.event(null, `${GLYPH.anti} ${p.name} sestřelil atomovku hráče ${by.name}!`, 'big');
    } else {
      this.event(null, `${GLYPH.anti} Protiraketa hráče ${p.name} atomovku hráče ${by.name} minula!`, 'danger');
    }
  }

  launchNuke(pid, idx) {
    if (this.phase !== 'play') return this.err(pid, 'Hra ještě nezačala.');
    if (!this.nukesOn()) return this.err(pid, 'Atomovky nejsou v této hře zapnuté.');
    const p = this.players[pid];
    if (!p.alive) return;
    if (!p.missile) return this.err(pid, 'Nemáš atomovku. Kup ji v raketovém silu.');
    if (!(idx >= 0 && idx < this.N) || this.terrain[idx] === T.WATER) return this.err(pid, 'Cílem musí být pevnina.');
    let from = -1, best = Infinity;
    for (const s of this.silosOf(p)) {
      const d = hexDist(s, idx, this.w);
      if (d < best) { best = d; from = s; }
    }
    if (from < 0) return this.err(pid, 'Žádné tvé silo teď není zásobované.');
    if (best > R.NUKE_RANGE) return this.err(pid, `Cíl je mimo dosah (${R.NUKE_RANGE} hexů od sila).`);
    const area = hexesWithin(idx, R.NUKE_RADIUS, this.nb).filter((i) => this.terrain[i] !== T.WATER);
    const victims = new Set();
    for (const i of area) {
      const q = this.owner[i];
      if (q >= 0 && q !== pid) victims.add(q);
    }
    for (const q of victims) {
      const peace = this.peaceReason(pid, q);
      if (peace) return this.err(pid, `Výbuch by zasáhl hráče ${this.players[q].name}. ${peace}`);
    }
    for (const q of victims) this.checkBetrayal(pid, q);
    p.missile = 0;
    p.nukerUntil = this.time + R.NUKER_S;
    this.nukes.push({ id: this.nextId++, o: pid, i: idx, from, end: this.time + R.NUKE_FLIGHT_S });
    this.event(null, `${GLYPH.nuke} ${p.name} odpálil atomovku! Dopadne za ${R.NUKE_FLIGHT_S} s.`, 'big');
    for (const q of victims) this.event(q, `${GLYPH.nuke} Atomovka míří na tvé území!`, 'danger');
  }

  updateNukes() {
    if (!this.nukes.length) return;
    // naváděcí silo padlo nebo bylo zničeno → raketa se zřítí bez výbuchu
    const lost = this.nukes.filter((n) => this.building[n.from] !== BUILDINGS.silo.id || this.owner[n.from] !== n.o);
    if (lost.length) {
      this.nukes = this.nukes.filter((n) => !lost.includes(n));
      for (const n of lost) this.event(null, `${GLYPH.anti} Silo hráče ${this.players[n.o].name} padlo – jeho atomovka se zřítila bez výbuchu.`, 'big');
    }
    const due = this.nukes.filter((n) => n.end <= this.time);
    if (!due.length) return;
    this.nukes = this.nukes.filter((n) => n.end > this.time);
    for (const n of due) this.detonate(n);
  }

  /** Výbuch: hexy v okruhu ztratí majitele i budovy a změní se v kráter. Hlavní města zůstanou stát. */
  detonate(n) {
    const caps = new Set(this.players.map((q) => q.capital));
    const dens = this.players.map((q) => this.density(q));
    const lost = new Map();
    let buildings = 0;
    for (const i of hexesWithin(n.i, R.NUKE_RADIUS, this.nb)) {
      if (this.terrain[i] === T.WATER || caps.has(i)) continue;
      const o = this.owner[i];
      if (this.building[i]) buildings++;
      if (o >= 0) lost.set(o, (lost.get(o) || 0) + 1);
      this.setOwner(i, -1);
      this.setTerrain(i, T.CRATER);
    }
    for (const [o, k] of lost) {
      const q = this.players[o];
      q.troops = Math.max(0, q.troops - dens[o] * R.NUKE_TROOP_LOSS * k);
      this.event(o, `${GLYPH.nuke} Atomovka zničila ${k} tvých hexů!`, 'danger');
    }
    const total = [...lost.values()].reduce((a, b) => a + b, 0);
    this.event(null, `${GLYPH.nuke} Atomovka hráče ${this.players[n.o].name} dopadla – zničeno ${total} hexů${buildings ? ` a ${buildings} budov` : ''}.`, 'big');
    this.emit(null, { t: 'boom', i: n.i, r: R.NUKE_RADIUS });
  }

  /** Vyčistí kráter na pláň (jen na svém území, za zlato); `all` = i všechny souvislé vlastní krátery. */
  cleanCrater(pid, i, all) {
    if (this.phase !== 'play') return this.err(pid, 'Hra ještě nezačala.');
    const p = this.players[pid];
    if (!p.alive) return;
    if (!(i >= 0 && i < this.N) || this.terrain[i] !== T.CRATER || this.owner[i] !== pid) return this.err(pid, 'Vyčistit jde jen kráter na tvém území.');
    const list = [i];
    if (all) {
      const seen = new Set(list);
      for (let k = 0; k < list.length; k++) {
        for (let d = 0; d < 6; d++) {
          const m = this.nb[list[k] * 6 + d];
          if (m >= 0 && !seen.has(m) && this.terrain[m] === T.CRATER && this.owner[m] === pid) { seen.add(m); list.push(m); }
        }
      }
    }
    let n = 0;
    for (const h of list) {
      if (p.gold < R.CLEAN_COST) break;
      p.gold -= R.CLEAN_COST;
      this.setTerrain(h, T.PLAINS);
      n++;
    }
    if (!n) return this.err(pid, `Vyčištění stojí ${R.CLEAN_COST} zlata na hex.`);
    this.event(pid, `Vyčištěno ${n} ${n === 1 ? 'hex' : n < 5 ? 'hexy' : 'hexů'} – z kráteru je zase pláň.`, 'good');
  }

  // ---------------------------------------------------------------- diplomacie

  proposeAlly(a, b) {
    const pa = this.players[a], pb = this.players[b];
    if (!pb || a === b || !pa.alive || !pb.alive || pa.allies.has(b)) return;
    if (pa.reqs.has(b)) return this.formAlliance(a, b);
    if (pb.reqs.has(a)) return this.err(a, 'Nabídka už byla odeslána.');
    const cd = this.offerWait(pa, 'ally', b);
    if (cd) return this.err(a, `${pb.name} tvou nabídku odmítl. Novou můžeš poslat za ${cd} s.`);
    pb.reqs.add(a);
    this.event(b, `🤝 ${pa.name} ti nabízí alianci.`, 'ally');
    this.event(a, `Nabídka aliance odeslána hráči ${pb.name}.`, 'info');
    if (pb.bot) botOnAllyRequest(this, pb, a);
  }

  declineAlly(a, b) {
    const pa = this.players[a];
    if (!pa.reqs.delete(b)) return;
    this.players[b].offerCd.set(`ally:${a}`, this.time + R.OFFER_COOLDOWN_S);
    this.event(b, `${pa.name} odmítl tvou nabídku aliance.`, 'info');
  }

  /** Za kolik sekund smí `p` znovu nabídnout `kind` ('ally' | 'pact') hráči `q` (0 = hned). */
  offerWait(p, kind, q) {
    const until = p.offerCd.get(`${kind}:${q}`);
    if (until === undefined) return 0;
    if (until <= this.time) { p.offerCd.delete(`${kind}:${q}`); return 0; }
    return Math.ceil(until - this.time);
  }

  formAlliance(a, b) {
    const pa = this.players[a], pb = this.players[b];
    pa.reqs.delete(b); pb.reqs.delete(a);
    pa.pacts.delete(b); pb.pacts.delete(a); pa.pactReqs.delete(b); pb.pactReqs.delete(a); // aliance pakt nahrazuje
    pa.brokeWith.delete(b); pb.brokeWith.delete(a);
    pa.allies.add(b); pb.allies.add(a);
    for (const at of [...this.attacks.values()]) {
      if ((at.a === a && at.t === b) || (at.a === b && at.t === a)) this.endAttack(at, true);
    }
    this.event(null, `🤝 ${pa.name} a ${pb.name} uzavřeli alianci.`, 'ally');
  }

  breakAlly(a, b) {
    const pa = this.players[a], pb = this.players[b];
    if (!pb || !pa.allies.has(b)) return;
    pa.allies.delete(b); pb.allies.delete(a);
    const until = this.time + R.TRUCE_S;
    pa.truce.set(b, until); pb.truce.set(a, until);
    pa.brokeWith.set(b, until + R.BETRAY_WINDOW_S);
    this.event(null, `💔 ${pa.name} zrušil alianci s hráčem ${pb.name}. Příměří ${R.TRUCE_S} s.`, 'danger');
  }

  /** Proč `a` nesmí zaútočit na hráče `t` (aliance, příměří, pakt), nebo null. */
  peaceReason(a, t) {
    const p = this.players[a];
    if (p.allies.has(t)) return 'To je tvůj spojenec.';
    const tr = p.truce.get(t);
    if (tr && tr > this.time) return `Příměří s tímto hráčem trvá ještě ${Math.ceil(tr - this.time)} s.`;
    const pact = p.pacts.get(t);
    if (pact === Infinity) return 'S tímto hráčem máš pakt o neútočení. Nejdřív ho vypověz.';
    if (pact) return `Vypovězený pakt o neútočení platí ještě ${Math.ceil(pact - this.time)} s.`;
    return null;
  }

  /** Útok krátce po zrušení aliance = zrada, kterou uvidí všichni. */
  checkBetrayal(a, t) {
    const pa = this.players[a];
    const until = pa.brokeWith.get(t);
    if (until === undefined) return;
    pa.brokeWith.delete(t);
    if (until < this.time) return;
    pa.betrayals++;
    pa.traitorUntil = this.time + R.TRAITOR_S;
    this.event(null, `🗡️ ${pa.name} zradil hráče ${this.players[t].name} – zrušil s ním alianci a hned zaútočil.`, 'danger');
  }

  proposePact(a, b) {
    const pa = this.players[a], pb = this.players[b];
    if (!pb || a === b || !pa.alive || !pb.alive) return;
    if (pa.allies.has(b)) return this.err(a, 'Se spojencem pakt nepotřebuješ.');
    if (pa.pacts.get(b) === Infinity) return;
    if (pa.pacts.has(b)) return this.err(a, 'Vypovězený pakt ještě běží. Nový uzavřete až po jeho skončení.');
    if (pa.pactReqs.has(b)) return this.formPact(a, b);
    if (pb.pactReqs.has(a)) return this.err(a, 'Nabídka už byla odeslána.');
    const cd = this.offerWait(pa, 'pact', b);
    if (cd) return this.err(a, `${pb.name} tvou nabídku odmítl. Novou můžeš poslat za ${cd} s.`);
    pb.pactReqs.add(a);
    this.event(b, `📜 ${pa.name} ti nabízí pakt o neútočení.`, 'ally');
    this.event(a, `Nabídka paktu o neútočení odeslána hráči ${pb.name}.`, 'info');
    if (pb.bot) botOnPactRequest(this, pb, a);
  }

  declinePact(a, b) {
    const pa = this.players[a];
    if (!pa.pactReqs.delete(b)) return;
    this.players[b].offerCd.set(`pact:${a}`, this.time + R.OFFER_COOLDOWN_S);
    this.event(b, `${pa.name} odmítl tvou nabídku paktu o neútočení.`, 'info');
  }

  formPact(a, b) {
    const pa = this.players[a], pb = this.players[b];
    pa.pactReqs.delete(b); pb.pactReqs.delete(a);
    pa.pacts.set(b, Infinity); pb.pacts.set(a, Infinity);
    pa.brokeWith.delete(b); pb.brokeWith.delete(a);
    for (const at of [...this.attacks.values()]) {
      if ((at.a === a && at.t === b) || (at.a === b && at.t === a)) this.endAttack(at, true);
    }
    this.event(null, `📜 ${pa.name} a ${pb.name} uzavřeli pakt o neútočení.`, 'ally');
  }

  /** Vypovězení paktu: platí ještě PACT_NOTICE_S. Lhůta je férové varování, takže následný útok zradou není. */
  cancelPact(a, b) {
    const pa = this.players[a], pb = this.players[b];
    if (!pb || pa.pacts.get(b) !== Infinity) return;
    const end = this.time + R.PACT_NOTICE_S;
    pa.pacts.set(b, end); pb.pacts.set(a, end);
    this.event(null, `📜 ${pa.name} vypověděl pakt o neútočení s hráčem ${pb.name}. Platí ještě ${R.PACT_NOTICE_S} s.`, 'danger');
  }

  expirePacts() {
    for (const p of this.players) {
      for (const [q, end] of p.pacts) {
        if (end > this.time) continue;
        p.pacts.delete(q);
        this.event(p.id, `📜 Pakt o neútočení s hráčem ${this.players[q].name} skončil.`, 'danger');
      }
      for (const [q, until] of p.brokeWith) if (until < this.time) p.brokeWith.delete(q);
    }
  }

  donate(a, b, kind, pct) {
    const pa = this.players[a], pb = this.players[b];
    if (!pb || !pb.alive || !pa.alive || a === b) return;
    if (!pa.allies.has(b)) return this.err(a, 'Posílat můžeš jen spojencům.');
    pct = Math.min(1, Math.max(0.05, Number(pct) || 0.25));
    if (kind === 'gold') {
      const amt = Math.floor(pa.gold * pct);
      if (amt < 1) return;
      pa.gold -= amt; pb.gold += amt;
      this.event(b, `💰 ${pa.name} ti poslal ${amt} zlata.`, 'good');
      this.event(a, `Poslal jsi ${amt} zlata hráči ${pb.name}.`, 'info');
    } else {
      const amt = Math.floor(pa.troops * pct);
      if (amt < 1) return;
      pa.troops -= amt; pb.troops += amt;
      this.event(b, `🪖 ${pa.name} ti poslal ${amt} vojáků.`, 'good');
      this.event(a, `Poslal jsi ${amt} vojáků hráči ${pb.name}.`, 'info');
    }
  }

  // ---------------------------------------------------------------- konec hry

  checkVictory() {
    const alive = this.players.filter((p) => p.alive);
    const need = (this.settings.winPct / 100) * this.landTotal;
    const lead = alive.slice().sort((x, y) => y.land - x.land)[0];
    if (!alive.length) return this.finish([], 'Nikdo nepřežil.');
    if (lead.land >= need) return this.finish([lead.id], `${lead.name} ovládl ${this.settings.winPct} % pevniny.`);
    if (alive.length === 1) return this.finish([lead.id], `${lead.name} zůstal jako poslední.`);
    if (alive.every((p) => alive.every((q) => q === p || p.allies.has(q.id)))) {
      return this.finish(alive.map((p) => p.id), 'Všichni přeživší jsou spojenci – společné vítězství!');
    }
    if (this.settings.timeLimit > 0 && this.time >= this.settings.timeLimit * 60) {
      return this.finish([lead.id], `Čas vypršel – ${lead.name} má největší území.`);
    }
  }

  recordHistory() {
    const h = this.history;
    h.t.push(Math.round(this.time));
    for (const p of this.players) {
      const s = h.p[p.id];
      s.l.push(p.land);
      s.pr.push(p.alive ? Math.round(p.prod * 10) / 10 : 0);
      s.tr.push(Math.floor(p.troops));
    }
  }

  finish(winners, reason) {
    this.phase = 'over';
    if (this.history.t.at(-1) !== Math.round(this.time)) this.recordHistory(); // konečný stav
    this.result = {
      winners, reason, time: Math.floor(this.time), history: this.history,
      stats: this.players.map((p) => ({
        id: p.id, land: p.land, peak: p.peakLand, kills: p.kills, alive: p.alive,
        survived: Math.floor(p.eliminatedAt ?? this.time),
      })),
    };
    this.emit(null, { t: 'over', ...this.result });
    this.broadcast();
  }

  /** Pauza je povolená jen ve hře jediného člověka proti botům. */
  get canPause() {
    return this.phase !== 'over' && this.players.filter((p) => !p.bot).length === 1;
  }

  setPaused(on) {
    if (!this.canPause || this.paused === !!on) return;
    this.paused = !!on;
    this.broadcast();
  }

  // ---------------------------------------------------------------- komunikace

  command(pid, m) {
    const p = this.players[pid];
    if (!p || this.phase === 'over' || this.paused) return;
    switch (m.t) {
      case 'spawn': return this.chooseSpawn(pid, m.i | 0);
      case 'ready': return this.setReady(pid, m.on);
      case 'attack': return this.launchAttack(pid, m.i | 0, m.pct, m.port == null ? -1 : m.port | 0, m.from == null ? -1 : m.from | 0);
      case 'cancel': return this.cancelAttack(pid, m.id | 0);
      case 'build': return this.build(pid, String(m.b), m.i | 0);
      case 'split': return this.setSplit(pid, m);
      case 'ally': return this.proposeAlly(pid, m.p | 0);
      case 'decline': return this.declineAlly(pid, m.p | 0);
      case 'unally': return this.breakAlly(pid, m.p | 0);
      case 'pact': return this.proposePact(pid, m.p | 0);
      case 'pactDecline': return this.declinePact(pid, m.p | 0);
      case 'unpact': return this.cancelPact(pid, m.p | 0);
      case 'donate': return this.donate(pid, m.p | 0, m.k, m.pct);
      case 'silo': return this.upgradeSilo(pid, m.i | 0);
      case 'arm': return this.armNuke(pid, m.k === 'anti');
      case 'intercept': return this.intercept(pid, m.id | 0);
      case 'nuke': return this.launchNuke(pid, m.i | 0);
      case 'clean': return this.cleanCrater(pid, m.i | 0, !!m.all);
    }
  }

  /** Testovací cheat (zapíná hostitel v lobby). Vrací text odpovědi jen pro hráče, který ho zadal. */
  cheat(pid, code) {
    const p = this.players[pid];
    if (!p?.alive || this.phase === 'over') return 'Cheat teď nejde použít.';
    if (code === 'motherlode') {
      p.gold += 10000;
      return '🧪 Cheat: +10000 zlata.';
    }
    if (code === 'aezakmi') {
      p.max = maxTroops(p.land, p.counts.city, p.sites.shrine);
      p.troops = Math.max(p.troops, p.max);
      return `🧪 Cheat: vojáci doplněni na maximum (${Math.floor(p.troops)}).`;
    }
    if (code === 'joey') {
      p.joey = !p.joey; // čte ho bot.js při odpovědi na nabídku aliance/paktu
      return p.joey ? '🧪 Cheat: boti teď vždy přijmou tvou alianci i pakt.' : '🧪 Cheat: boti zase rozhodují o aliancích sami.';
    }
    if (code === 'allwin') {
      p.allwin = !p.allwin; // economy() pak každý tick doplní vojáky na maximum
      if (p.allwin) p.troops = Math.max(p.troops, maxTroops(p.land, p.counts.city, p.sites.shrine));
      return p.allwin ? '🧪 Cheat: vojáci se teď stále drží na 100 %.' : '🧪 Cheat: vojáci se zase doplňují normálně.';
    }
    return 'Neznámý cheat.';
  }

  err(pid, text) { this.event(pid, text, 'error'); }

  event(pid, text, kind = 'info') {
    if (pid !== null && this.players[pid]?.bot) return;
    this.emit(pid, { t: 'event', text, kind });
  }

  playerState(p) {
    const truce = {};
    for (const [q, until] of p.truce) if (until > this.time) truce[q] = Math.ceil(until - this.time);
    const pacts = {}; // 0 = platí, jinak za kolik sekund skončí
    for (const [q, end] of p.pacts) pacts[q] = end === Infinity ? 0 : Math.max(1, Math.ceil(end - this.time));
    const oc = {}; // 'ally:q' / 'pact:q' -> za kolik sekund smím poslat novou nabídku
    for (const [k, until] of p.offerCd) if (until > this.time) oc[k] = Math.ceil(until - this.time);
    const penalty = this.capLost(p) ? R.CAPITAL_LOSS_PROD : 1;
    return {
      id: p.id, alive: p.alive, sp: p.spawn, cap: p.capital, rd: p.ready, aw: p.away,
      cl: this.capLost(p) ? 1 : 0, ms: p.missile,
      tr: Math.floor(p.troops), mx: Math.floor(maxTroops(p.land, p.counts.city, p.sites.shrine)), g: Math.floor(p.gold),
      l: p.land, d: Math.round(p.def * 100), pr: Math.round(p.prod * 10) / 10,
      s: p.split, c: p.counts, st: p.sites, mn: this.activeMines(p), fa: this.activeFactories(p) * penalty, ba: this.activeBases(p) * penalty, ci: (p.counts.city - p.cutCounts.city) * penalty, po: (p.counts.port - p.cutCounts.port) * penalty,
      al: [...p.allies], rq: [...p.reqs], tc: truce, pa: pacts, pq: [...p.pactReqs], oc,
      bt: p.betrayals, tu: p.traitorUntil > this.time ? Math.ceil(p.traitorUntil - this.time) : 0,
      nu: p.nukerUntil > this.time ? Math.ceil(p.nukerUntil - this.time) : 0,
    };
  }

  snapshot(withChanges) {
    return {
      t: 'tick',
      time: Math.floor(this.time),
      phase: this.phase,
      paused: this.paused,
      startIn: this.phase === 'spawn' && this.startIn >= 0 ? Math.ceil(this.startIn) : -1,
      ch: withChanges ? this.changes : [],
      bch: withChanges ? this.bchanges : [],
      tch: withChanges ? this.tchanges : [],
      nk: this.nukes.map((n) => ({ id: n.id, o: n.o, i: n.i, f: n.from, e: Math.max(0, Math.ceil(n.end - this.time)) })),
      // kapsy jen při změně (a vždy v init): [{ o, h: hexy, to: obkličovatel | -1, end: čas kapitulace }]
      pk: !withChanges || this.pocketsDirty ? this.pockets.map((pk) => ({ o: pk.o, h: pk.hexes, to: pk.to, end: pk.end })) : undefined,
      pl: this.players.map((p) => this.playerState(p)),
      at: [...this.attacks.values()].map((a) => ({ id: a.id, a: a.a, t: a.t, tr: Math.floor(a.troops), tg: a.target, fx: a.last, sl: Math.round(this.attackSlow(a) * 100), ...(a.from >= 0 && { ax: a.from }) })),
      bo: this.boats.map((b) => {
        const k = Math.min(b.path.length - 2, Math.floor(b.pos));
        return { id: b.id, o: b.o, t: b.t, tr: Math.floor(b.troops), a: b.path[k], b: b.path[k + 1], f: b.pos - k, tg: b.target };
      }),
    };
  }

  broadcast() {
    const msg = this.snapshot(true);
    this.pocketsDirty = false;
    this.changes = [];
    this.bchanges = [];
    this.tchanges = [];
    this.emit(null, msg);
  }

  /** Zajímavá místa jako plochý seznam [hex, typ, …]. */
  siteList() {
    const out = [];
    for (const i of this.siteHexes) out.push(i, this.site[i]);
    return out;
  }

  initState(pid) {
    return {
      t: 'init',
      you: pid,
      w: this.w, h: this.h,
      terrain: Array.from(this.terrain),
      rivers: this.rivers,
      sites: this.siteList(),
      owner: Array.from(this.owner),
      building: Array.from(this.building),
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, bot: p.bot, pe: p.personality })),
      settings: this.settings,
      canPause: this.canPause,
      landTotal: this.landTotal,
      state: this.snapshot(false),
      result: this.result,
    };
  }
}
