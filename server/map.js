import { T, SITES } from '../shared/rules.js';
import { buildNeighbors, hexDist } from '../shared/hex.js';
import { worldSampler } from './world.js';

export function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueLayer(rng, maxX, maxY, cell) {
  const gw = Math.ceil(maxX / cell) + 2;
  const gh = Math.ceil(maxY / cell) + 2;
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x, y) => {
    const fx = x / cell, fy = y / cell;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    let tx = fx - x0, ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1];
    const c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

function fbm(rng, maxX, maxY, cell, octaves) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push(valueLayer(rng, maxX, maxY, Math.max(0.8, cell / 2 ** o)));
  return (x, y) => {
    let s = 0, amp = 1, tot = 0;
    for (const l of layers) { s += l(x, y) * amp; tot += amp; amp *= 0.5; }
    return s / tot;
  };
}

function quantile(values, q) {
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(s.length * q)))];
}

const TYPES = {
  // kontinenty sahají až ke kraji mapy (bez okrajového moře), moře je jen v průlivech mezi nimi
  continents: { land: 0.56, cellDiv: 4, fall: 0, parts: { area: 1100, min: 2, max: 4, channel: 2, sizeVar: 0.15, margin: 0.2, spread: 0.95, toEdge: true } },
  pangea: { land: 0.56, cellDiv: 3, fall: 1.8 },
  islands: { land: 0.4, cellDiv: 7, fall: 0.5, parts: { area: 420, min: 5, max: 99, channel: 1.6, sizeVar: 0.6, margin: 0, spread: 0.75 } },
  // pevnina podle skutečné mapy světa (server/world.js), šum jen zvlní pobřeží a krajinu
  world: { world: true, cellDiv: 14, fall: 0, desert: 0.15 },
};

const SITE_MIN_DIST = 6;

/**
 * Výškový tvar oddělených pevnin (kontinentů / ostrovů): mapu rozdělí Voronoiovými buňkami kolem
 * náhodných středů, každá pevnina je kopec klesající ke hranici své buňky a na hranicích buněk
 * je vždy moře široké 2 × part.channel hexů. Počet pevnin = plocha / part.area v mezích min–max.
 * S part.toEdge výška závisí jen na vzdálenosti od průlivu, ne od středu, takže pevnina vyplní
 * buňku až ke kraji mapy. Vrací funkci (x, y) → výška, nebo null pro hex v průlivu.
 */
function partsShape(rng, maxX, maxY, w, part) {
  const count = Math.min(part.max, Math.max(part.min, Math.round((maxX * maxY) / part.area)));
  const centers = [];
  const mx = 3 + part.margin * maxX, my = 3 + part.margin * maxY;
  for (let t = 0; centers.length < count && t < 4000; t++) {
    // když se středy nevejdou, postupně povolí menší rozestup
    const minD = Math.sqrt((maxX * maxY) / count) * part.spread * (1 - Math.floor(t / 500) * 0.1);
    const x = mx + rng() * (maxX - 2 * mx), y = my + rng() * (maxY - 2 * my);
    if (centers.every((c) => Math.hypot(c.x - x, c.y - y) >= minD)) centers.push({ x, y, size: 1 - part.sizeVar / 2 + rng() * part.sizeVar });
  }
  const reach = Math.sqrt((maxX * maxY) / centers.length) * 0.3;
  return (x, y) => {
    let a = null, b = null, da = Infinity, db = Infinity;
    for (const c of centers) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < da) { b = a; db = da; a = c; da = d; } else if (d < db) { b = c; db = d; }
    }
    // vzdálenost k ose mezi dvěma nejbližšími středy = vzdálenost k hranici buňky
    const edge = b ? (db * db - da * da) / (2 * Math.hypot(a.x - b.x, a.y - b.y)) : w;
    if (edge < part.channel) return null;
    if (part.toEdge) {
      // od průlivu stoupá jen do vzdálenosti reach, dál je rovina – hory určuje šum, ne poloha v buňce
      const t = Math.min(1, (edge - part.channel) / reach);
      return t * t * (3 - 2 * t);
    }
    return (edge / (edge + da)) * a.size;
  };
}

/**
 * Rozmístí zajímavá místa (Uint8Array hodnot SITES.*.id). Průsmyky prorazí horský hřbet:
 * hřeben o tloušťce 1–3 hexy se změní v pláně, které z obou stran sousedí s nížinou.
 */
function placeSites(rng, terrain, nb, w, landCount) {
  const N = terrain.length;
  const site = new Uint8Array(N);
  const placed = [];
  const free = (i) => placed.every((j) => hexDist(i, j, w) >= SITE_MIN_DIST);
  const low = (i) => i >= 0 && terrain[i] !== T.WATER && terrain[i] !== T.MOUNTAIN;
  const mountain = (i) => i >= 0 && terrain[i] === T.MOUNTAIN;
  // hex hřbetu: aspoň 2 ze 4 bočních sousedů (mimo osu průchodu d) jsou hory
  const flanked = (i, d) => {
    let k = 0;
    for (const s of [1, 2, 4, 5]) if (mountain(nb[i * 6 + (d + s) % 6])) k++;
    return k >= 2;
  };

  const passes = [];
  for (let i = 0; i < N; i++) {
    if (!mountain(i)) continue;
    for (let d = 0; d < 3; d++) {
      if (!low(nb[i * 6 + (d + 3)])) continue;
      const path = [i];
      let cur = i;
      while (path.length <= 3) {
        cur = nb[cur * 6 + d];
        if (!mountain(cur)) break;
        path.push(cur);
      }
      if (path.length > 3 || !low(cur) || !path.every((j) => flanked(j, d))) continue;
      passes.push(path);
    }
  }
  const pick = (list, count, place) => {
    for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [list[k], list[j]] = [list[j], list[k]];
    }
    let n = 0;
    for (const x of list) {
      if (n >= count) break;
      if (place(x)) n++;
    }
  };
  pick(passes, Math.round(landCount / 650), (path) => {
    const mid = path[(path.length - 1) >> 1];
    if (!free(mid)) return false;
    for (const j of path) terrain[j] = T.PLAINS;
    site[mid] = SITES.pass.id;
    placed.push(mid);
    return true;
  });

  const land = [], hills = [];
  for (let i = 0; i < N; i++) {
    const t = terrain[i];
    if (!low(i) || t === T.RIVER || site[i]) continue;
    land.push(i);
    if (t === T.HILLS) hills.push(i);
  }
  const put = (id) => (i) => {
    if (site[i] || !free(i)) return false;
    site[i] = id;
    placed.push(i);
    return true;
  };
  // doly přednostně v kopcích, zbytek kdekoli na nížině
  const mines = Math.round(landCount / 320);
  pick(hills, Math.ceil(mines * 0.6), put(SITES.mine.id));
  const minesLeft = mines - placed.filter((i) => site[i] === SITES.mine.id).length;
  pick(land.slice(), minesLeft, put(SITES.mine.id));
  pick(land.slice(), Math.round(landCount / 480), put(SITES.shrine.id));
  return site;
}

const RIVER_SHARE = 0.045; // podíl pevniny, kudy tečou řeky
const RIVER_MIN = 5; // nejkratší samostatná řeka (hexů)
const BRANCH_MIN = 3; // nejkratší přítok

/** Min-halda indexů hexů podle klíče. */
function minHeap() {
  const idx = [], key = [];
  return {
    get size() { return idx.length; },
    push(i, k) {
      let p = idx.length;
      idx.push(i); key.push(k);
      while (p > 0) {
        const q = (p - 1) >> 1;
        if (key[q] <= k) break;
        idx[p] = idx[q]; key[p] = key[q]; p = q;
      }
      idx[p] = i; key[p] = k;
    },
    pop() {
      const top = idx[0];
      const li = idx.pop(), lk = key.pop();
      if (idx.length) {
        let p = 0;
        for (;;) {
          let c = 2 * p + 1;
          if (c >= idx.length) break;
          if (c + 1 < idx.length && key[c + 1] < key[c]) c++;
          if (key[c] >= lk) break;
          idx[p] = idx[c]; key[p] = key[c]; p = c;
        }
        idx[p] = li; key[p] = lk;
      }
      return top;
    },
  };
}

/**
 * Říční síť podle odtoku: „zaplavení“ od moře (priority flood) dá každému hexu pevniny směr odtoku
 * po nejnižší cestě k moři (i přes bezodtoké prohlubně), pak se sečte, kolik deště do hexu steče
 * shora. Řeky jsou hexy s největším průtokem – vznikají v horách, slévají se v přítoky a vždy
 * dotečou do moře. Výšku zvlní jemný šum, aby toky v rovině meandrovaly.
 * Vrací toky (pole indexů od pramene k ústí); poslední prvek je mořský hex nebo hex hlavní řeky,
 * do které se přítok vlévá. Hlavní tok je v poli vždy před svými přítoky.
 */
function traceRivers(rng, terrain, nb, w, e, m, maxX, maxY) {
  const N = terrain.length;
  const wiggle = fbm(rng, maxX, maxY, 5, 3);
  const z = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = (i / w) | 0;
    z[i] = e[i] + (wiggle((i % w) + 0.5 * (r & 1), r * 0.866) - 0.5) * 0.16;
  }

  const down = new Int32Array(N).fill(-1);
  const level = new Float32Array(N);
  const done = new Uint8Array(N);
  const order = [];
  const heap = minHeap();
  for (let i = 0; i < N; i++) if (terrain[i] === T.WATER) { done[i] = 1; level[i] = -Infinity; heap.push(i, -Infinity); }
  while (heap.size) {
    const cur = heap.pop();
    for (let d = 0; d < 6; d++) {
      const n = nb[cur * 6 + d];
      if (n < 0 || done[n]) continue;
      done[n] = 1;
      down[n] = cur;
      level[n] = Math.max(z[n], level[cur] + 1e-4);
      heap.push(n, level[n]);
      order.push(n);
    }
  }

  // průtok: déšť (víc ve vlhku a v horách) stéká po směru odtoku
  const flow = new Float32Array(N);
  for (const i of order) {
    const t = terrain[i];
    flow[i] = t === T.DESERT ? 0.15 : 0.4 + Math.min(1, Math.max(0, m[i])) + (t === T.MOUNTAIN ? 0.8 : t === T.HILLS ? 0.4 : 0);
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    if (terrain[down[i]] !== T.WATER) flow[down[i]] += flow[i];
  }
  if (!order.length) return [];
  const limit = quantile(order.map((i) => flow[i]), 1 - RIVER_SHARE);
  const wet = (i) => i >= 0 && terrain[i] !== T.WATER && flow[i] >= limit;

  // od ústí proti proudu: hlavní tok vede přítokem s největším průtokem, ostatní jsou přítoky
  const rivers = [];
  const queue = [];
  for (const i of order) if (wet(i) && terrain[down[i]] === T.WATER) queue.push(i);
  queue.sort((a, b) => flow[b] - flow[a]);
  for (let q = 0; q < queue.length; q++) {
    const mouth = queue[q];
    if (terrain[down[mouth]] !== T.WATER && terrain[down[mouth]] !== T.RIVER) continue; // vlévá se do zahozeného toku
    const path = [mouth], branches = [];
    for (let cur = mouth; ;) {
      const ups = [];
      for (let d = 0; d < 6; d++) {
        const n = nb[cur * 6 + d];
        if (n >= 0 && down[n] === cur && wet(n)) ups.push(n);
      }
      if (!ups.length) break;
      ups.sort((a, b) => flow[b] - flow[a]);
      branches.push(...ups.slice(1));
      path.push(ups[0]);
      cur = ups[0];
    }
    path.reverse();
    while (path.length && terrain[path[0]] === T.MOUNTAIN) path.shift(); // pramen až pod horami
    const tributary = terrain[down[mouth]] !== T.WATER;
    if (path.length < (tributary ? BRANCH_MIN : RIVER_MIN)) continue;
    for (const i of path) terrain[i] = T.RIVER;
    path.push(down[mouth]);
    rivers.push(path);
    // přítoky zpracuj až po hlavním toku, větší dřív
    branches.sort((a, b) => flow[b] - flow[a]);
    queue.push(...branches);
  }
  return rivers;
}

/** Vygeneruje terén (Uint8Array hodnot T.*), toky řek (pole indexů od pramene k ústí) a zajímavá místa. */
export function generateMap({ w, h, type = 'continents', seed = 1 }) {
  const cfg = TYPES[type] || TYPES.continents;
  const rng = mulberry32(seed);
  const N = w * h;
  const nb = buildNeighbors(w, h);
  const maxX = w + 1, maxY = h * 0.866 + 1;
  const elev = fbm(rng, maxX, maxY, w / cfg.cellDiv, 5);
  const moist = fbm(rng, maxX, maxY, w / 5, 4);
  const shape = cfg.parts ? partsShape(rng, maxX, maxY, w, cfg.parts) : null;
  const world = cfg.world ? worldSampler(w) : null;
  const coastNoise = world ? fbm(rng, maxX, maxY, 4, 3) : null;
  // zvlnění souřadnic pro tvar pevnin, aby průlivy nebyly rovné čáry Voronoiova diagramu
  const warpX = cfg.parts?.toEdge ? fbm(rng, maxX, maxY, w / 5, 3) : null;
  const warpY = cfg.parts?.toEdge ? fbm(rng, maxX, maxY, w / 5, 3) : null;

  const e = new Float32Array(N), m = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const c = i % w, r = (i / w) | 0;
    const x = c + 0.5 * (r & 1), y = r * 0.866;
    const nx = (x / maxX) * 2 - 1, ny = (y / maxY) * 2 - 1;
    const d = Math.max(Math.abs(nx), Math.abs(ny)) * 0.6 + Math.hypot(nx, ny) * 0.4;
    e[i] = elev(x, y) - cfg.fall * d * d * 0.35;
    if (shape) {
      const k = warpX ? shape(x + (warpX(x, y) - 0.5) * w * 0.25, y + (warpY(x, y) - 0.5) * w * 0.25) : shape(x, y);
      e[i] = k === null ? -1 : e[i] * 0.6 + k * 0.9;
    }
    m[i] = moist(x, y);
    if (world) {
      const s = world((x + 0.25) / w, (r + 0.5) / h);
      const coast = s.land - 0.5 + (coastNoise(x, y) - 0.5) * 0.3; // jemný šum na hraně pobřeží
      e[i] = coast < 0 ? coast - 0.5 : 0.05 + coast * 0.2 + (e[i] - 0.5) * 0.4 + s.ridge;
      m[i] = m[i] * 0.5 + s.wet * 0.8 - s.dry * 0.9;
    }
    if (!cfg.parts?.toEdge && (c === 0 || r === 0 || c === w - 1 || r === h - 1)) e[i] = -1;
  }

  const terrain = new Uint8Array(N);
  const seaLevel = cfg.world ? 0 : quantile(e, 1 - cfg.land);
  const landE = [], landM = [];
  for (let i = 0; i < N; i++) if (e[i] >= seaLevel) { landE.push(e[i]); landM.push(m[i]); }
  const mountainLevel = quantile(landE, 0.92);
  const hillLevel = quantile(landE, 0.8);
  const forestLevel = quantile(landM, 0.7);
  const desertLevel = quantile(landM, cfg.desert ?? 0.1);

  for (let i = 0; i < N; i++) {
    if (e[i] < seaLevel) terrain[i] = T.WATER;
    else if (e[i] >= mountainLevel) terrain[i] = T.MOUNTAIN;
    else if (e[i] >= hillLevel) terrain[i] = T.HILLS;
    else if (m[i] >= forestLevel) terrain[i] = T.FOREST;
    else if (m[i] <= desertLevel) terrain[i] = T.DESERT;
    else terrain[i] = T.PLAINS;
  }

  // Odstraň miniaturní jezera a ostrůvky
  const label = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (label[i] >= 0) continue;
    const water = terrain[i] === T.WATER;
    const comp = [i];
    label[i] = i;
    for (let k = 0; k < comp.length; k++) {
      const cur = comp[k];
      for (let d = 0; d < 6; d++) {
        const n = nb[cur * 6 + d];
        if (n >= 0 && label[n] < 0 && (terrain[n] === T.WATER) === water) { label[n] = i; comp.push(n); }
      }
    }
    if (water && comp.length < 5) for (const j of comp) terrain[j] = T.PLAINS;
    else if (!water && comp.length < 5) for (const j of comp) terrain[j] = T.WATER;
  }

  const rivers = traceRivers(rng, terrain, nb, w, e, m, maxX, maxY);

  let landCount = 0;
  for (let i = 0; i < N; i++) if (terrain[i] !== T.WATER) landCount++;
  const site = placeSites(rng, terrain, nb, w, landCount);

  return { terrain, rivers, site };
}
