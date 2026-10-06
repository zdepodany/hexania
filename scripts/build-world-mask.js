// Vygeneruje server/world-mask.js (maska pevniny pro mapu „Svět“) z TopoJSONu Natural Earth.
// Použití: curl -sLO https://cdn.jsdelivr.net/npm/world-atlas@2/land-50m.json
//          node scripts/build-world-mask.js land-50m.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MASK_W, MASK_H, LON0, maskLat } from '../server/world-proj.js';

const topo = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
// Oblouky TopoJSONu jsou delta-kódované a kvantované
const arcs = topo.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
});
const ring = (ids) => {
  const pts = [];
  for (const id of ids) {
    const a = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
    pts.push(...(pts.length ? a.slice(1) : a));
  }
  return pts;
};
const rings = [];
for (const g of topo.objects.land.geometries) {
  const polys = g.type === 'Polygon' ? [g.arcs] : g.arcs;
  for (const p of polys) for (const r of p) rings.push(ring(r));
}

// Rasterizace scanline metodou sudý–lichý. Prstence přes 180. poledník se rozbalí do spojitých délek,
// každý prstenec se do řádku XORuje zvlášť (díry pak fungují i přes šev) a sloupec se bere modulo 360°.
for (const r of rings) {
  for (let k = 1; k < r.length; k++) {
    const d = r[k][0] - r[k - 1][0];
    if (Math.abs(d) > 180) r[k] = [r[k][0] - Math.sign(d) * 360, r[k][1]];
  }
}
const bits = new Uint8Array(MASK_W * MASK_H);
for (let row = 0; row < MASK_H; row++) {
  const lat = maskLat(row + 0.5);
  for (const r of rings) {
    const xs = [];
    for (let k = 0; k < r.length - 1; k++) {
      const [x1, y1] = r[k], [x2, y2] = r[k + 1];
      if ((y1 <= lat) !== (y2 <= lat)) xs.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // středy buněk v rozsahu [xs[k], xs[k+1])
      const c0 = Math.ceil(((xs[k] - LON0) / 360) * MASK_W - 0.5), c1 = Math.ceil(((xs[k + 1] - LON0) / 360) * MASK_W - 0.5);
      for (let c = c0; c < c1; c++) bits[row * MASK_W + (((c % MASK_W) + MASK_W) % MASK_W)] ^= 1;
    }
  }
}

// RLE: střídavé běhy moře a pevniny (začíná se mořem) v base36, řádky jdou za sebou
const runs = [];
let cur = 0, len = 0;
for (const b of bits) {
  if (b === cur) len++;
  else { runs.push(len.toString(36)); cur = b; len = 1; }
}
runs.push(len.toString(36));
const out = fileURLToPath(new URL('../server/world-mask.js', import.meta.url));
writeFileSync(out, `// Vygenerováno skriptem scripts/build-world-mask.js z Natural Earth (public domain). Neupravovat ručně.
// Maska ${MASK_W}×${MASK_H} v Millerově projekci, RLE běhy moře/pevniny v base36.
export const WORLD_RLE = '${runs.join(' ')}';
`);
console.log(`${out}: ${runs.length} běhů, pevnina ${(100 * bits.reduce((s, b) => s + b, 0) / bits.length).toFixed(1)} %`);
