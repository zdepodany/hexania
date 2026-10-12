// Pravidla a konstanty sdílené serverem i klientem.
// Klient z nich počítá odhady v tooltipu, takže vždy odpovídají tomu, co spočítá server.

import { segPos, hexDist } from './hex.js';

export const T = { WATER: 0, PLAINS: 1, FOREST: 2, HILLS: 3, MOUNTAIN: 4, DESERT: 5, RIVER: 6, CRATER: 7 };

// cost = násobitel ceny dobytí, income = příspěvek k produkci
export const TERRAIN = [
  { name: 'Moře', cost: 0, income: 0, color: '#2c5f8a', desc: 'Neprůchodné. Přes moře se dostaneš jen lodí z přístavu.' },
  { name: 'Pláně', cost: 1, income: 1, color: '#a8c66c', desc: 'Snadno se dobývá, dobrý příjem.' },
  { name: 'Les', cost: 1.5, income: 0.7, color: '#5e9447', desc: 'Dobytí stojí 1,5× víc.' },
  { name: 'Kopce', cost: 2, income: 0.6, color: '#b89d68', desc: 'Dobytí stojí 2× víc.' },
  { name: 'Hory', cost: 3, income: 0.25, color: '#8f8781', desc: 'Dobytí stojí 3× víc. Přirozená hradba.' },
  { name: 'Poušť', cost: 1, income: 0.3, color: '#dccb8e', desc: 'Levná na dobytí, ale skoro nic nevynáší.' },
  { name: 'Řeka', cost: 1.8, income: 1.6, color: '#74b6c4', desc: 'Úrodná – nejvyšší příjem. Útok přes řeku je dražší.' },
  { name: 'Kráter', cost: 20, income: 0, color: '#4b3d38', desc: 'Pozůstatek atomového výbuchu. Nic nevynáší a dobytí stojí 20× víc. Vlastník ho může za zlato vyčistit na pláň.' },
];

export const BUILDINGS = {
  city: { id: 1, name: 'Město', icon: '🏘️', baseCost: 240, grow: 0.8, desc: 'Zabírá 3 hexy (dva nahoře, jeden pod nimi), všechny musí být tvoje. +6 produkce/s, +1 zlato/s a +300 k maximu vojáků. Když o některý z hexů přijdeš, město zanikne.' },
  fort: { id: 2, name: 'Vojenská základna', acc: 'vojenskou základnu', icon: '🏰', baseCost: 130, grow: 0.45, desc: '+3 vojáci/s. Tvé hexy do vzdálenosti 2 se brání 2× lépe; překrývající se základny se sčítají (každá další +50 %, max 3×). Na pobřeží navíc 2× zdraží vylodění.' },
  port: { id: 3, name: 'Přístav', icon: '⚓', baseCost: 140, grow: 0.65, desc: '+4 produkce/s a +1 zlato/s (obchod). Na pobřeží, umožní posílat lodě s vojáky přes moře.' },
  factory: { id: 4, name: 'Továrna', acc: 'továrnu', icon: '🏭', baseCost: 240, grow: 0.85, desc: '+1,5 zlata/s a +1,5 vojáka/s navíc, nezávisle na rozdělení produkce.' },
  // Nestaví se, vzniká vylepšením vojenské základny (jen když host zapnul atomovky)
  silo: { id: 5, name: 'Raketové silo', icon: '\uE001', baseCost: 0, grow: 0, upgrade: true, desc: 'Vylepšená vojenská základna: nevyrábí vojáky ani nebrání okolí, ale uchovává a odpaluje atomovku.' },
  // Nestaví se: vzniká na startu hráče a zůstává na místě i po dobytí (nejde prodat)
  capital: { id: 7, name: 'Hlavní město', icon: '👑', baseCost: 0, grow: 0, fixed: true, desc: 'Zabírá start a 6 hexů kolem něj. Nejde prodat a do vzdálenosti 1 kolem něj se nedá nic postavit. Dá se obehnat hradbami.' },
};
// Znaky z privátní oblasti Unicode: klíče pro vlastní ikony (klient je v textu nahradí SVG), nikdy se nezobrazí jako emoji
export const GLYPH = { nuke: '\uE002', anti: '\uE003' };
export const BUILDING_BY_ID = [null, 'city', 'fort', 'port', 'factory', 'silo', 'city', 'capital', 'capital'];
// Město s hradbami má vlastní id (6), počítá se ale jako město; hradby kryjí jeho 3 hexy jako vojenská základna.
export const CITY_WALLED_ID = 6;
export const isCityId = (b) => b === 1 || b === CITY_WALLED_ID;
// Hlavní město s hradbami má id 8; hradby kryjí všech jeho 7 hexů jako vojenská základna.
export const CAPITAL_ID = 7, CAPITAL_WALLED_ID = 8;
export const isCapitalId = (b) => b === CAPITAL_ID || b === CAPITAL_WALLED_ID;

// Zajímavá místa: generují se s mapou, nedají se postavit ani zbořit a patří tomu, kdo drží jejich hex.
export const SITES = {
  mine: { id: 1, name: 'Zlatý důl', icon: '⛏️', desc: '+1,2 zlata/s navíc, nezávisle na rozdělení produkce.' },
  shrine: { id: 2, name: 'Svatyně', icon: '⛩️', desc: '+15 % k maximu vojáků.' },
  pass: { id: 3, name: 'Průsmyk', icon: '⛰️', desc: 'Jediná levná cesta přes hory. Kdo ho drží, brání ho jako vojenskou základnou (×2, sčítá se se základnami v okolí).' },
};
export const SITE_BY_ID = [null, 'mine', 'shrine', 'pass'];

// Povahy botů: server podle nich řídí chování, klient je jen zobrazuje.
export const PERSONALITIES = {
  aggressor: { name: 'Agresor', icon: '⚔️', desc: 'Útočí brzy a často, málo staví, aliance skoro nepřijímá a rád zradí.' },
  builder: { name: 'Budovatel', icon: '🏗️', desc: 'Šetří, staví města, továrny a základny a útočí, až když má převahu.' },
  diplomat: { name: 'Diplomat', icon: '🕊️', desc: 'Sám nabízí aliance, ochotně je přijímá a spojence nezradí.' },
};

export const PLAYER_COLORS = [
  '#e53935', '#1e63d6', '#fdd835', '#8e24aa', '#fb8c00', '#00bcd4',
  '#ec407a', '#2e7d32', '#6d4c41', '#eceff1', '#37474f', '#00897b',
  '#283593', '#c0ca33', '#b39ddb', '#ff8a65', '#4dd0e1', '#ad1457',
];

export const SPEEDS = { slow: 0.75, normal: 1, fast: 1.35 };

export const R = {
  TICK_MS: 250,

  // Produkce za sekundu = BASE_PROD + (součet příjmů hexů)^PROD_EXP * PROD_PER_INCOME + města * CITY_PROD + přístavy * PORT_PROD
  BASE_PROD: 3,
  PROD_PER_INCOME: 0.6,
  PROD_EXP: 0.8, // klesající výnosy velkých říší (brzdí sněhovou kouli)
  CITY_PROD: 6,
  PORT_PROD: 4,

  // Maximum vojáků
  BASE_MAX: 150,
  MAX_PER_HEX: 10,
  CITY_MAX: 300,
  CITY_WALL_COST: 150, // zlato za hradby kolem města
  CAPITAL_WALL_COST: 300, // zlato za hradby kolem hlavního města (7 hexů)
  CITY_GOLD: 1, // zlata za sekundu z každého zásobovaného města
  PORT_GOLD: 1, // zlata za sekundu z každého zásobovaného přístavu
  INTEREST: 0.0025, // úrok z vojáků za sekundu (odměna za šetření)

  GOLD_RATE: 0.45, // zlato za jednotku produkce
  // Obrana: každé % příjmu na obranu zdraží útoky na tebe o DEF_PER_SHARE %, nejvýš o DEF_MAX_BONUS
  DEF_PER_SHARE: 2,
  DEF_MAX_BONUS: 0.8,
  DEF_RAMP: 0.02, // o kolik se bonus obrany posune k cíli za sekundu (2 procentní body)

  // Cena dobytí hexu
  NEUTRAL_MULT: 2.8, // obsazení neutrální země (nikdo ji nebrání, takže je levné)
  ATTACK_BASE: 5,
  DENSITY_MULT: 1.4, // jak moc zdražují útok vojáci obránce (na hex)
  DEF_LOSS: 0.9, // kolik vojáků (× hustota) obránce ztratí za každý ztracený hex
  // Vojenská základna (v kódu 'fort')
  FORT_MULT: 2, // první základna (nebo průsmyk) zdvojnásobí cenu dobytí
  FORT_STACK: 0.5, // každá další překrývající se základna přidá +50 %
  FORT_MAX: 3, // počítají se nejvýš 3 základny (tj. max ×3)
  FORT_TROOPS: 3, // vojáků za sekundu z každé zásobované základny

  START_TROOPS: 300,
  START_GOLD: 120,
  SPAWN_RADIUS: 2,
  SPAWN_MIN_DIST: 6,
  READY_COUNTDOWN: 3, // s od chvíle, kdy jsou všichni připraveni, do začátku hry

  BOAT_SPEED: 0.8, // hexů za tick
  MAX_BOATS: 3,
  BOAT_CAP_BASE: 400, // kolik vojáků uveze jedna loď…
  BOAT_CAP_PORT: 400, // …plus tolik za každý zásobovaný přístav oblasti, ze které vyplouvá
  LANDING_R: 2, // postih za vylodění platí na hexy hráčů do této vzdálenosti od místa přistání…
  LANDING_MULT: 1.5, // …a zdraží jejich dobytí výsadkem
  LANDING_FORT_MULT: 2, // pobřežní obrana: hex krytý vojenskou základnou (místo LANDING_MULT, navíc k ceně základny)
  TRUCE_S: 20, // příměří po zrušení aliance
  MAX_PACTS: 3, // kolik paktů o neútočení bot nejvýš uzavře
  PACT_NOTICE_S: 30, // vypovězený pakt platí ještě tak dlouho
  OFFER_COOLDOWN_S: 45, // po odmítnutí nabídky aliance/paktu ji lze témuž hráči poslat znovu až po této době
  BETRAY_WINDOW_S: 45, // útok do té doby po skončení příměří (po zrušení aliance) se počítá jako zrada
  TRAITOR_S: 180, // jak dlouho visí na zrádci označení

  HISTORY_S: 5, // jak často se ukládá vzorek pro graf na konci hry

  // Hlavní město a zásobování
  CAPITAL_LOSS_PROD: 0.5, // násobitel produkce, dokud je hlavní město v cizích rukou
  SIEGE_S: 10, // odpočet, než se obklíčená kapsa vzdá…
  SIEGE_PER_HEX_S: 0.4, // …plus tolik za každý její hex
  SIEGE_MAX_S: 45,

  // Zajímavá místa
  MINE_GOLD: 1.2, // zlata za sekundu z každého zásobovaného dolu
  SHRINE_MAX: 0.15, // +15 % k maximu vojáků za každou svatyni

  // Továrna
  FACTORY_GOLD: 1.5, // zlata za sekundu z každé zásobované továrny
  FACTORY_TROOPS: 1.5, // vojáků za sekundu z každé zásobované továrny

  // Střet útoku s protiútokem: přeživší útok se na chvíli zpomalí
  CLASH_SLOW_MIN: 0.05, // menší ztráta (podíl síly útoku) nezpomalí nic – proti spamu drobných protiútoků
  CLASH_SLOW_PER: 2.5, // zpomalení = podíl zničené síly × tohle…
  CLASH_SLOW_MAX: 0.6, // …nejvýš o 60 %
  CLASH_SLOW_S: 3, // zpomalení během téhle doby lineárně odezní

  // Osa útoku (tažení myší): útok postupuje jen v pruhu podél šipky, u cíle se rozšíří na celou hranici
  AXIS_WIDTH: 1.5, // poloviční šířka pruhu v hexech (osa je hrot široký asi 3 hexy)
  AXIS_MAX: 6, // nejvíc souběžných os na hráče
  AXIS_COST: 0.8, // soustředěný úder: hex hráče v pruhu osy stojí jen tolik z běžné ceny
  AXIS_SLOPE: 3, // tvar klínu osy: o kolik hexů smí bok zaostávat za hrotem na každý hex od osy

  // Atomovky (volitelné): silo = vylepšená vojenská základna, raketa se kupuje a drží v zásobě
  NUKE_UPGRADE_COST: 300, // zlato za vylepšení základny na silo
  NUKE_COST: 4500, // zlato za jednu atomovku (v zásobě nejvýš jedna věc: atomovka, nebo protiraketa)
  ANTI_COST: 1500, // zlato za protiraketu
  ANTI_CHANCE: 0.7, // šance, že protiraketa atomovku zničí
  NUKER_S: 300, // jak dlouho je odpalovač atomovky označený (boti s ním neuzavřou alianci ani pakt)
  NUKE_RANGE: 22, // dosah ze sila v hexech
  NUKE_RADIUS: 2, // poloměr výbuchu v hexech (19 hexů)
  NUKE_FLIGHT_S: 15, // doba letu – cíl i dopad vidí všichni; padne-li silo, raketa se zřítí
  NUKE_TROOP_LOSS: 1.5, // vojáci (× hustota) ztracení za každý zničený hex
  SELL_SHARE: 0.75, // prodej stavby vrátí tento podíl z ceny, za kterou by šla v tu chvíli znovu postavit
  CLEAN_COST: 60, // zlato za vyčištění jednoho hexu kráteru na pláň
};

/** Leží hex `i` v pruhu osy útoku z hexu `from` do hexu `to`? */
export function inAxis(i, from, to, w) {
  return segPos(i, from, to, w).off <= R.AXIS_WIDTH;
}

/**
 * Pořadí dobývání v pruhu osy (nižší = dřív). Osa postupuje jako klín: hroty se posunou dál,
 * až když boky doženou tvar klínu (každý hex od osy = AXIS_SLOPE hexů zpoždění), takže nevznikne tenká jehla.
 */
export function axisPriority(i, from, to, w, terrain) {
  const { left, off } = segPos(i, from, to, w);
  return off * R.AXIS_SLOPE - left + (TERRAIN[terrain].cost - 1) * 1.5;
}

/** Násobitel ceny dobytí hexu útokem: osa proti hráči je levnější (soustředěný úder), proti neutrálu ne. */
export function axisCostMult(axis, neutral) {
  return axis && !neutral ? R.AXIS_COST : 1;
}

/** Pořadí dobývání hexů na frontě: nižší = dřív. Útok míří k cíli a upřednostňuje levný terén. */
export function frontPriority(dist, terrain) {
  return dist + (TERRAIN[terrain].cost - 1) * 1.5;
}

/** Pevné „náhodné“ pořadí hexů se stejnou prioritou (0–0,8): okraj fronty je nepravidelný, ale předvídatelný. */
export function frontJitter(i) {
  return (Math.imul(i, 2654435761) >>> 0) / 4294967296 * 0.8;
}

/**
 * Fronta hráče `a` proti vlastníkovi `t` (hexy `t` mimo moře sousedící s `a`) rozdělená na souvislé úseky.
 * Hexy fronty do vzdálenosti 2 patří k jednomu úseku, takže zubatá hranice zůstane celá, ale hranice
 * na jiném kontinentu, za mořem nebo za širším neutrálním pásem je samostatný úsek. Útok postupuje jen na svém úseku.
 * Vrací { hexes, seg: úsek každého hexu, parts: hexy po úsecích }.
 */
export function frontSegments(a, t, owner, terrain, nb) {
  const N = owner.length;
  const hexes = [];
  for (let i = 0; i < N; i++) {
    if (owner[i] !== t || terrain[i] === T.WATER) continue;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n >= 0 && owner[n] === a) { hexes.push(i); break; }
    }
  }
  const idx = new Map();
  hexes.forEach((i, k) => idx.set(i, k));
  const seg = new Int32Array(hexes.length).fill(-1);
  const parts = [];
  for (let s = 0; s < hexes.length; s++) {
    if (seg[s] >= 0) continue;
    const label = parts.length, part = [hexes[s]];
    seg[s] = label;
    for (let q = 0; q < part.length; q++) {
      const c = part[q];
      for (let d = 0; d < 6; d++) {
        const n = nb[c * 6 + d];
        if (n < 0) continue;
        for (let e = -1; e < 6; e++) {
          const m = e < 0 ? n : nb[n * 6 + e];
          const k = m >= 0 ? idx.get(m) : undefined;
          if (k === undefined || seg[k] >= 0) continue;
          seg[k] = label;
          part.push(m);
        }
      }
    }
    parts.push(part);
  }
  return { hexes, seg, parts };
}

/** Úsek fronty nejbližší k hexu `anchor` (-1 = fronta je prázdná). `allowed` = jen tyto úseky (Set), null = všechny. */
export function nearestSegment(fs, anchor, w, allowed = null) {
  let best = -1, bd = Infinity;
  for (let k = 0; k < fs.hexes.length; k++) {
    if (allowed && !allowed.has(fs.seg[k])) continue;
    const d = hexDist(fs.hexes[k], anchor, w);
    if (d < bd) { bd = d; best = fs.seg[k]; if (d === 0) break; }
  }
  return best;
}

/** Úseky fronty `fs`, které sousedí s oblastí `rid` (útok z oblasti nemůže postupovat na frontě jinde na mapě). */
export function regionSegments(fs, rid, region, nb) {
  const set = new Set();
  for (let k = 0; k < fs.hexes.length; k++) {
    if (set.has(fs.seg[k])) continue;
    const i = fs.hexes[k];
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n >= 0 && region[n] === rid) { set.add(fs.seg[k]); break; }
    }
  }
  return set;
}

/**
 * Vlastní hex, ze kterého vychází útok hráče `pid` na hex `idx`: hex oblasti, která na cílový úsek fronty `fs`
 * naráží nejvíc hexy (vojáci útoku jdou z její posádky). -1 = s cílem nesousedí.
 */
export function attackHome(pid, idx, fs, owner, nb, region, w) {
  const part = fs.parts[nearestSegment(fs, idx, w)] || [];
  const count = new Map(), first = new Map();
  for (const i of part) {
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n < 0 || owner[n] !== pid) continue;
      const id = region[n];
      count.set(id, (count.get(id) || 0) + 1);
      if (!first.has(id)) first.set(id, n);
    }
  }
  let best = -1, bc = 0;
  for (const [id, c] of count) if (c > bc) { bc = c; best = first.get(id); }
  return best;
}

/** Hex, podle kterého se pozná úsek fronty útoku: kde naposledy postoupil, jinak začátek osy nebo cíl. */
export function attackAnchor(last, from, target, owner, a) {
  if (last >= 0 && owner[last] === a) return last;
  return from >= 0 ? from : target;
}

/** Počáteční zpomalení útoku (0–1), který při střetu přišel o `destroyed` ze síly `strength`. */
export function clashSlow(destroyed, strength) {
  const ratio = strength > 0 ? destroyed / strength : 0;
  if (ratio < R.CLASH_SLOW_MIN) return 0;
  return Math.min(R.CLASH_SLOW_MAX, ratio * R.CLASH_SLOW_PER);
}

/**
 * Kolik hexů dobude útok za tick podle délky fronty (celé společné hranice s cílem).
 * Víc útoků na stejného vlastníka (osy) si tuhle rychlost dělí rovným dílem.
 */
export function attackRate(frontier, shared = 1) {
  return (0.25 + Math.sqrt(frontier) * 0.17) / shared;
}

export function buildCost(type, count) {
  const b = BUILDINGS[type];
  return Math.round(b.baseCost * (1 + b.grow * count));
}

/**
 * Kolik zlata vrátí prodej stavby `type` hráči s počty staveb `counts`: SELL_SHARE z ceny, za kterou by ji
 * po prodeji hned postavil znovu (tj. cena při počtu o jednu menším), takže prodej a nová stavba nikdy nevydělá.
 * Silo se počítá jako základna plus vylepšení.
 */
export function sellValue(type, counts, walled = false) {
  if (type === 'silo') return Math.round(R.SELL_SHARE * (buildCost('fort', counts.fort || 0) + R.NUKE_UPGRADE_COST));
  return Math.round(R.SELL_SHARE * (buildCost(type, Math.max(0, (counts[type] || 0) - 1)) + (walled ? R.CITY_WALL_COST : 0)));
}

/** Násobitel ceny dobytí od `forts` vojenských základen (počet z fortCovered; true = 1). */
export function fortMult(forts) {
  const n = Math.min(R.FORT_MAX, +forts || 0);
  return n > 0 ? R.FORT_MULT + (n - 1) * R.FORT_STACK : 1;
}

/**
 * Cena (ve vojácích) za dobytí jednoho hexu. `def` = bonus obrany vlastníka (0,2 = +20 %).
 * `fort` = počet vojenských základen, které hex kryjí (viz fortCovered). Odříznutý hex (bez zásobování) nemá obranu ani základny.
 */
export function hexCost(terrain, neutral, density = 0, def = 0, fort = 0, cut = false) {
  const tc = TERRAIN[terrain].cost;
  if (neutral) return tc * R.NEUTRAL_MULT;
  if (cut) return tc * (R.ATTACK_BASE + density * R.DENSITY_MULT);
  return tc * (R.ATTACK_BASE + density * R.DENSITY_MULT) * (1 + def) * fortMult(fort);
}

/** Cílový bonus obrany podle podílu příjmu na obranu (`share` 0–1). Skutečný bonus se k němu posouvá o DEF_RAMP za sekundu. */
export function defTarget(share) {
  return Math.min(R.DEF_MAX_BONUS, share * R.DEF_PER_SHARE);
}

/** Za kolik sekund se obklíčená kapsa o `size` hexech vzdá. */
export function siegeTime(size) {
  return Math.min(R.SIEGE_MAX_S, R.SIEGE_S + size * R.SIEGE_PER_HEX_S);
}

export function production(incomeSum, cities, ports = 0) {
  return R.BASE_PROD + Math.pow(Math.max(0, incomeSum), R.PROD_EXP) * R.PROD_PER_INCOME + cities * R.CITY_PROD + ports * R.PORT_PROD;
}

/** Přírůstek vojáků za sekundu: podíl produkce na armádu + zásobované továrny a základny + úrok. */
export function troopRate(armyProd, factories, bases, troops) {
  return armyProd + factories * R.FACTORY_TROOPS + bases * R.FORT_TROOPS + troops * R.INTEREST;
}

/** Zlato za sekundu: podíl produkce na ekonomiku + zásobované doly, továrny, města a přístavy. */
export function goldRate(ecoProd, mines, factories, cities, ports) {
  return ecoProd * R.GOLD_RATE + mines * R.MINE_GOLD + factories * R.FACTORY_GOLD + cities * R.CITY_GOLD + ports * R.PORT_GOLD;
}

export function maxTroops(land, cities, shrines = 0) {
  return (R.BASE_MAX + land * R.MAX_PER_HEX + cities * R.CITY_MAX) * (1 + shrines * R.SHRINE_MAX);
}

/**
 * Násobitel ceny hexu `i` pro výsadek, který přistál na hexu `beach` (-1 = útok po souši). Neutrál se nebrání,
 * u hráče platí do LANDING_R od pláže; hex krytý základnou (`fort` z fortCovered) je pobřežní obrana.
 */
export function landingMult(i, beach, neutral, fort, w) {
  if (beach < 0 || neutral || hexDist(i, beach, w) > R.LANDING_R) return 1;
  return fort ? R.LANDING_FORT_MULT : R.LANDING_MULT;
}

/** Kolik vojáků uveze jedna loď z oblasti se `ports` zásobovanými přístavy. */
export function boatCapacity(ports) {
  return R.BOAT_CAP_BASE + R.BOAT_CAP_PORT * ports;
}

/**
 * Oblasti: souvislé kusy území jednotlivých hráčů (po souši, moře je nevlastní). Id oblasti = nejmenší index jejího hexu,
 * takže server i klient dojdou ze stejného `owner` ke stejnému výsledku. Vrací Int32Array id oblasti pro každý hex (-1 = nikoho).
 */
export function computeRegions(owner, nb) {
  const N = owner.length;
  const region = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    const o = owner[s];
    if (o < 0 || region[s] >= 0) continue;
    let qh = 0, qt = 0;
    queue[qt++] = s; region[s] = s;
    while (qh < qt) {
      const i = queue[qh++];
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && owner[n] === o && region[n] < 0) { region[n] = s; queue[qt++] = n; }
      }
    }
  }
  return region;
}

/**
 * Kolika vojenskými základnami svého vlastníka (do vzdálenosti 2) je hex i chráněný? Obsazený průsmyk se počítá jako jedna.
 * 0 = nechráněný, takže výsledek jde používat i jako boolean.
 */
export function fortCovered(i, owner, building, nb, site) {
  const o = owner[i];
  if (o < 0) return 0;
  let n = site && site[i] === SITES.pass.id ? 1 : 0;
  if (building[i] === 2) n++;
  if (wallAnchor(i, nb, building) >= 0) n++; // hradby města kryjí jeho 3 hexy
  const cap = capitalOf(i, nb, building, null, site);
  if (cap >= 0 && building[cap] === CAPITAL_WALLED_ID && owner[cap] === o) n++; // hradby hlavního města kryjí jeho hexy
  // základna ve vzdálenosti 2 je dosažitelná přes víc sousedů; každou počítáme jen jednou
  const seen = [];
  for (let d = 0; d < 6; d++) {
    const a = nb[i * 6 + d];
    if (a < 0) continue;
    if (building[a] === 2 && owner[a] === o && !seen.includes(a)) { seen.push(a); n++; }
    for (let d2 = 0; d2 < 6; d2++) {
      const m = nb[a * 6 + d2];
      if (m >= 0 && m !== i && building[m] === 2 && owner[m] === o && !seen.includes(m)) { seen.push(m); n++; }
    }
  }
  return n;
}

/**
 * Dá se k hexu i dojít po souši? Tj. souvislý kus pevniny jeho vlastníka, na kterém i leží,
 * sousedí s územím hráče pid. Když ne (typicky ostrov), útok na něj míří lodí.
 */
export function landReachable(i, pid, owner, terrain, nb) {
  const o = owner[i];
  const seen = new Uint8Array(owner.length);
  const queue = [i];
  seen[i] = 1;
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k];
    for (let d = 0; d < 6; d++) {
      const n = nb[c * 6 + d];
      if (n < 0 || seen[n] || terrain[n] === T.WATER) continue;
      if (owner[n] === pid) return true;
      if (owner[n] === o) { seen[n] = 1; queue.push(n); }
    }
  }
  return false;
}

// pomocná pole pro boatRoute, sdílená mezi voláními (generace v `mark` šetří jejich mazání)
const routeBuf = { mark: new Int32Array(0), prev: new Int32Array(0), port: new Int32Array(0), gen: 0 };

/**
 * Nejkratší plavba lodi hráče `pid` na pobřežní hex `idx`: BFS po vodě z přístavu `from` (≥ 0), jinak ze všech
 * jeho přístavů. Cíl na vlastním pobřeží = přesun vojáků, takže se nevyplouvá z přístavů oblasti cíle.
 * Vrací { path: [přístav, …voda…, idx], home: přístav }, nebo null, když se tam po moři nedá doplout.
 */
export function boatRoute(pid, idx, from, owner, terrain, building, nb, region) {
  const N = owner.length;
  const b = routeBuf;
  if (b.mark.length < N) { b.mark = new Int32Array(N); b.prev = new Int32Array(N); b.port = new Int32Array(N); b.gen = 0; }
  const gen = ++b.gen;
  const { mark, prev, port } = b;
  const goal = new Set();
  for (let d = 0; d < 6; d++) {
    const n = nb[idx * 6 + d];
    if (n >= 0 && terrain[n] === T.WATER) goal.add(n);
  }
  if (!goal.size) return null;
  const move = owner[idx] === pid;
  const queue = [];
  for (let i = from >= 0 ? from : 0; i < (from >= 0 ? from + 1 : N); i++) {
    if (building[i] !== BUILDINGS.port.id || owner[i] !== pid) continue;
    if (move && region[i] === region[idx]) continue;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n >= 0 && terrain[n] === T.WATER && mark[n] !== gen) { mark[n] = gen; prev[n] = -1; port[n] = i; queue.push(n); }
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const cur = queue[k];
    if (goal.has(cur)) {
      const path = [idx];
      for (let c = cur; c >= 0; c = prev[c]) path.push(c);
      path.push(port[cur]);
      return { path: path.reverse(), home: port[cur] };
    }
    for (let d = 0; d < 6; d++) {
      const n = nb[cur * 6 + d];
      if (n >= 0 && terrain[n] === T.WATER && mark[n] !== gen) { mark[n] = gen; prev[n] = cur; port[n] = port[cur]; queue.push(n); }
    }
  }
  return null;
}

/** Hexy, které zabírá město s kotvou `i`: kotva, hex napravo od ní a hex pod nimi (trojúhelník), nebo null na okraji mapy. */
export function cityFootprint(i, nb) {
  const e = nb[i * 6], se = nb[i * 6 + 5];
  return e >= 0 && se >= 0 ? [i, e, se] : null;
}

/** Kotva města, které hex `j` zabírá jako svůj vedlejší hex (napravo od kotvy nebo pod ní), jinak -1. */
export function cityPartOf(j, nb, building) {
  const w = nb[j * 6 + 3], nw = nb[j * 6 + 2];
  if (w >= 0 && isCityId(building[w])) return w;
  if (nw >= 0 && isCityId(building[nw])) return nw;
  return -1;
}

/** Kotva města s hradbami, které hex `i` zabírá (jako kotva nebo vedlejší hex), jinak -1. */
export function wallAnchor(i, nb, building) {
  if (building[i] === CITY_WALLED_ID) return i;
  const a = cityPartOf(i, nb, building);
  return a >= 0 && building[a] === CITY_WALLED_ID ? a : -1;
}

/** Hexy hlavního města se středem `i`: střed a jeho sousedé kromě moře a zajímavých míst. */
export function capitalFootprint(i, nb, terrain, site) {
  const fp = [i];
  for (let d = 0; d < 6; d++) {
    const n = nb[i * 6 + d];
    if (n >= 0 && terrain[n] !== T.WATER && !(site && site[n])) fp.push(n);
  }
  return fp;
}

/**
 * Střed hlavního města, ke kterému hex `j` patří (sám střed nebo jeho soused z capitalFootprint), jinak -1.
 * `terrain` smí být null, když je jisté, že `j` je pevnina.
 */
export function capitalOf(j, nb, building, terrain, site) {
  if (isCapitalId(building[j])) return j;
  if ((terrain && terrain[j] === T.WATER) || (site && site[j])) return -1;
  for (let d = 0; d < 6; d++) {
    const n = nb[j * 6 + d];
    if (n >= 0 && isCapitalId(building[n])) return n;
  }
  return -1;
}

/** Je hex `i` do vzdálenosti 2 od středu hlavního města (tj. v něm nebo hned vedle něj)? */
export function nearCapital(i, nb, building) {
  if (isCapitalId(building[i])) return true;
  for (let d = 0; d < 6; d++) {
    const a = nb[i * 6 + d];
    if (a < 0) continue;
    if (isCapitalId(building[a])) return true;
    for (let d2 = 0; d2 < 6; d2++) {
      const m = nb[a * 6 + d2];
      if (m >= 0 && isCapitalId(building[m])) return true;
    }
  }
  return false;
}

/** Kotva vícehexové stavby (města nebo hlavního města), na které hex `j` leží, jinak -1. */
export function buildingAnchor(j, nb, building, terrain, site) {
  if (isCityId(building[j]) || isCapitalId(building[j])) return j;
  const c = capitalOf(j, nb, building, terrain, site);
  return c >= 0 ? c : cityPartOf(j, nb, building);
}

/** Hexy stavby s kotvou `a`: 3 u města, až 7 u hlavního města, jinak jen `a`. */
export function buildingFootprint(a, nb, building, terrain, site) {
  if (isCapitalId(building[a])) return capitalFootprint(a, nb, terrain, site);
  if (isCityId(building[a])) return cityFootprint(a, nb) || [a];
  return [a];
}

/** Vojenská základna, silo a továrna smějí stát hned vedle jakékoli budovy (pravidlo odstupu se jich netýká). */
const touchOk = (b) => b === BUILDINGS.fort.id || b === BUILDINGS.factory.id || b === BUILDINGS.silo.id;

/** Vrátí text chyby, nebo null, pokud se dá stavět. */
export function buildError(type, i, pid, owner, building, terrain, nb, gold, count, site) {
  if (!BUILDINGS[type]) return 'Neznámá budova.';
  if (BUILDINGS[type].upgrade) return 'Silo vzniká vylepšením vojenské základny.';
  if (BUILDINGS[type].fixed) return 'Hlavní město se nestaví.';
  if (i < 0 || owner[i] !== pid) return 'Stavět můžeš jen na svém území.';
  if (capitalOf(i, nb, building, terrain, site) >= 0) return 'Tady stojí hlavní město.';
  if (nearCapital(i, nb, building)) return 'Hned vedle hlavního města se stavět nedá.';
  if (building[i] || cityPartOf(i, nb, building) >= 0) return 'Tady už budova stojí.';
  if (terrain[i] === T.CRATER) return 'V kráteru se stavět nedá. Nejdřív ho vyčisti.';
  if (site && site[i]) return `Tady je ${SITES[SITE_BY_ID[site[i]]].name.toLowerCase()}, stavět se tu nedá.`;
  const free = type === 'fort' || type === 'factory';
  let coast = false;
  for (let d = 0; d < 6; d++) {
    const n = nb[i * 6 + d];
    if (n < 0) continue;
    if (building[n] && !free && !touchOk(building[n])) return 'Příliš blízko jiné budovy.';
    if (terrain[n] === T.WATER) coast = true;
  }
  if (type === 'port' && !coast) return 'Přístav musí stát na pobřeží.';
  if (type === 'city') {
    const fp = cityFootprint(i, nb);
    if (!fp) return 'Město potřebuje místo na 3 hexy.';
    for (const h of fp) {
      if (h === i) continue;
      if (owner[h] !== pid || terrain[h] === T.WATER) return 'Město zabírá 3 hexy a všechny musí být tvoje.';
      if (building[h] || cityPartOf(h, nb, building) >= 0) return 'Tady už budova stojí.';
      if (nearCapital(h, nb, building)) return 'Hned vedle hlavního města se stavět nedá.';
      if (terrain[h] === T.CRATER) return 'V kráteru se stavět nedá. Nejdřív ho vyčisti.';
      if (site && site[h]) return `Tady je ${SITES[SITE_BY_ID[site[h]]].name.toLowerCase()}, stavět se tu nedá.`;
    }
    for (const h of fp) for (let d = 0; d < 6; d++) {
      const n = nb[h * 6 + d];
      if (n >= 0 && !fp.includes(n) && ((building[n] && !touchOk(building[n])) || cityPartOf(n, nb, building) >= 0)) return 'Příliš blízko jiné budovy.';
    }
  }
  const cost = buildCost(type, count);
  if (gold < cost) return `Potřebuješ ${cost} zlata.`;
  return null;
}
