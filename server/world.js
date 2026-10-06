// Mapa „Svět“: pevnina podle skutečných kontinentů, pohoří, pouště a lesy podle skutečné geografie.
import { WORLD_RLE } from './world-mask.js';
import { MASK_W, MASK_H, LON0, maskLat } from './world-proj.js';

// Pohoří jako lomené čáry [lon, lat]: { s: síla (1 = velehory), r: poloviční šířka ve stupních }
const RANGES = [
  { s: 1.2, r: 2.2, p: [[73, 35], [78, 32], [84, 28.5], [88, 27.8], [92, 28], [95, 29]] }, // Himálaj
  { s: 1, r: 2, p: [[66, 35], [71, 36.5], [76, 36]] }, // Hindúkuš, Karákóram
  { s: 0.8, r: 2.5, p: [[78, 36], [86, 36], [95, 35.5]] }, // Kchun-lun
  { s: 0.9, r: 2, p: [[70, 41.5], [78, 42], [86, 43], [92, 43]] }, // Ťan-šan
  { s: 0.7, r: 2, p: [[85, 49], [90, 49], [96, 47]] }, // Altaj
  { s: 0.9, r: 1.3, p: [[6, 44.5], [7, 46], [10, 46.5], [13.5, 47]] }, // Alpy
  { s: 0.7, r: 1, p: [[-1.5, 43], [2.5, 42.5]] }, // Pyreneje
  { s: 0.6, r: 1.2, p: [[17.5, 49], [22, 49], [25, 47.5], [25.5, 45.5], [22.5, 45]] }, // Karpaty
  { s: 0.9, r: 1.3, p: [[38, 44], [44, 42.7], [49, 41]] }, // Kavkaz
  { s: 0.7, r: 1.8, p: [[45, 36], [48, 33], [52, 30], [57, 27.5]] }, // Zagros
  { s: 0.6, r: 1.3, p: [[50, 36.5], [56, 37]] }, // Elburz
  { s: 0.6, r: 1.5, p: [[30, 37], [36, 37.5], [41, 38.5]] }, // Taurus
  { s: 0.55, r: 1.5, p: [[59, 51], [59.5, 56], [60, 61], [64, 66]] }, // Ural
  { s: 0.6, r: 1.8, p: [[6, 59], [9, 62], [14, 66], [19, 69]] }, // Skandinávské hory
  { s: 0.8, r: 1.6, p: [[-9, 30.5], [-5, 32.5], [0, 34], [6, 35.5]] }, // Atlas
  { s: 0.8, r: 3.5, p: [[38, 8], [39, 12]] }, // Etiopská vysočina
  { s: 0.6, r: 2, p: [[29, -30], [31, -26]] }, // Dračí hory
  { s: 0.9, r: 2.5, p: [[-152, 63], [-140, 61], [-130, 58], [-122, 52], [-115, 47], [-110, 43], [-106, 38], [-106, 33]] }, // Skalisté hory
  { s: 0.8, r: 1.4, p: [[-121, 48], [-122, 43], [-119, 37.5], [-117, 35]] }, // Kaskádové pohoří, Sierra Nevada
  { s: 0.7, r: 1.8, p: [[-108, 29], [-103, 23], [-98, 19], [-93, 16]] }, // Sierra Madre
  { s: 0.5, r: 2, p: [[-85, 34], [-80, 37.5], [-77, 40.5], [-73, 43], [-69, 46]] }, // Appalačské pohoří
  { s: 1.1, r: 2, p: [[-75, 8], [-77, 2], [-78.5, -2], [-77, -9], [-72, -15], [-69, -19], [-68.5, -25], [-70, -33], [-71.5, -40], [-73, -48], [-73, -53]] }, // Andy
  { s: 0.45, r: 3, p: [[-46, -21], [-43, -15]] }, // Brazilská vysočina
  { s: 0.6, r: 2, p: [[145, -15], [147, -21], [150, -27], [150, -32], [147, -37]] }, // Velké předělové pohoří
  { s: 0.8, r: 1.2, p: [[168, -45], [171.5, -43], [174, -41]] }, // Jižní Alpy
  { s: 0.7, r: 1.3, p: [[131, 32], [135, 35], [138, 36], [140, 39], [141, 42]] }, // Japonsko
  { s: 0.6, r: 2.5, p: [[128, 68], [135, 63], [140, 60]] }, // Verchojanské pohoří
  { s: 0.6, r: 2.5, p: [[143, 67], [152, 65], [160, 64]] }, // Čerského hřbet
  { s: 0.7, r: 1.5, p: [[158, 53], [160, 57]] }, // Kamčatka
  { s: 0.55, r: 1.8, p: [[94, 25], [94, 19], [98, 18], [99, 13]] }, // Arakan, Tenasserim
  { s: 0.45, r: 1.5, p: [[74, 19], [75, 13], [77, 9]] }, // Západní Ghát
  { s: 0.6, r: 7, p: [[-41, 72], [-42, 66]] }, // Grónský ledovec
  { s: 0.5, r: 2.5, p: [[-17, 64.8], [-21, 64.8]] }, // Island
];
// Elipsy [lon, lat, poloosa lon, poloosa lat, síla]
const DESERTS = [
  [10, 23, 23, 7, 1], [47, 22, 9, 7, 1], [59, 31, 7, 4, 0.8], [71, 27, 3.5, 3, 0.8], [61, 42, 7, 4, 0.8],
  [83, 39, 7, 2.8, 1], [105, 43, 11, 4, 0.9], [130, -25, 14, 7, 1], [20, -24, 6, 5, 0.8], [-70, -23, 2, 6, 0.9],
  [-114, 35, 5, 5, 0.8], [-69, -45, 3, 5, 0.6], [46, 6, 5, 4, 0.7],
];
const FORESTS = [
  [-62, -5, 14, 9, 1], [21, 0, 10, 5, 1], [-6, 7, 9, 2.5, 0.8], [104, 15, 9, 9, 0.9], [115, -2, 18, 6, 1],
  [100, 60, 45, 7, 0.8], [-95, 55, 35, 6, 0.8], [30, 60, 15, 5, 0.7], [-83, 38, 9, 6, 0.7], [15, 50, 9, 3, 0.6],
  [-123, 48, 4, 6, 0.8], [-87, 14, 5, 5, 0.8], [113, 26, 8, 5, 0.7], [48, -18, 2, 5, 0.6], [-45, -21, 4, 7, 0.6],
  [-73, -42, 2, 5, 0.7], [146, -6, 6, 4, 0.9], [150, -30, 3, 6, 0.5],
];

let bitsCache = null;
/** Maska pevniny jako součtová tabulka (MASK_W + 1) × (MASK_H + 1) pro rychlé průměry obdélníků */
function maskSAT() {
  if (bitsCache) return bitsCache;
  const W = MASK_W + 1;
  const sat = new Int32Array(W * (MASK_H + 1));
  let pos = 0, v = 0;
  const bits = new Uint8Array(MASK_W * MASK_H);
  for (const s of WORLD_RLE.split(' ')) {
    const n = parseInt(s, 36);
    if (v) bits.fill(1, pos, pos + n);
    pos += n;
    v ^= 1;
  }
  for (let y = 0; y < MASK_H; y++) {
    let row = 0;
    for (let x = 0; x < MASK_W; x++) {
      row += bits[y * MASK_W + x];
      sat[(y + 1) * W + x + 1] = sat[y * W + x + 1] + row;
    }
  }
  return (bitsCache = sat);
}

/** Vzdálenost bodu od úsečky ve stupních (délka zkrácená cos šířky) */
function segDist(lon, lat, a, b, k) {
  const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = lon * k, py = lat;
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

const blob = (lon, lat, list) => {
  let s = 0;
  for (const [x, y, rx, ry, k] of list) {
    const q = ((lon - x) / rx) ** 2 + ((lat - y) / ry) ** 2;
    if (q < 1) s = Math.max(s, k * (1 - q) ** 0.6);
  }
  return s;
};

/**
 * Pro mapu w × h vrátí funkci (u, v) → { land, ridge, dry, wet }, kde u, v jsou poměrné souřadnice (0–1):
 * land = podíl pevniny v okolí hexu (0–1), ridge = síla pohoří, dry/wet = poušť / les (0–1).
 */
export function worldSampler(w) {
  const sat = maskSAT();
  const W = MASK_W + 1;
  const half = Math.max(0.5, (MASK_W / w) * 0.55); // poloměr okna masky = zhruba polovina hexu
  const box = (cx, cy) => {
    const x0 = Math.max(0, Math.round(cx - half)), x1 = Math.min(MASK_W, Math.max(x0 + 1, Math.round(cx + half)));
    const y0 = Math.max(0, Math.round(cy - half)), y1 = Math.min(MASK_H, Math.max(y0 + 1, Math.round(cy + half)));
    const s = sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0];
    return s / ((x1 - x0) * (y1 - y0));
  };
  return (u, v) => {
    const lon = LON0 + u * 360, lat = maskLat(v * MASK_H);
    const k = Math.cos((lat * Math.PI) / 180);
    let ridge = 0;
    for (const rg of RANGES) {
      let d = Infinity;
      for (let j = 1; j < rg.p.length; j++) d = Math.min(d, segDist(lon, lat, rg.p[j - 1], rg.p[j], k));
      if (d < rg.r * 2) ridge = Math.max(ridge, rg.s * Math.exp(-((d / rg.r) ** 2)));
    }
    return { land: box(u * MASK_W, v * MASK_H), ridge, dry: blob(lon, lat, DESERTS), wet: blob(lon, lat, FORESTS) };
  };
}
