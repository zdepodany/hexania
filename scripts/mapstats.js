// Statistika ostrovů: node scripts/mapstats.js [typ] [velikost] [počet seedů]
import { generateMap } from '../server/map.js';
import { mapDims } from '../server/game.js';
import { T } from '../shared/rules.js';
import { buildNeighbors } from '../shared/hex.js';

const [type = 'islands', size = 'medium', runs = '8'] = process.argv.slice(2);
const [w, h] = mapDims(size, type);
const nb = buildNeighbors(w, h);
for (let s = 1; s <= +runs; s++) {
  const { terrain } = generateMap({ w, h, type, seed: s * 7919 });
  const seen = new Uint8Array(w * h), sizes = [];
  let land = 0;
  for (let i = 0; i < w * h; i++) {
    if (terrain[i] === T.WATER || seen[i]) continue;
    const q = [i]; seen[i] = 1;
    for (let k = 0; k < q.length; k++) for (let d = 0; d < 6; d++) {
      const n = nb[q[k] * 6 + d];
      if (n >= 0 && !seen[n] && terrain[n] !== T.WATER) { seen[n] = 1; q.push(n); }
    }
    sizes.push(q.length); land += q.length;
  }
  sizes.sort((a, b) => b - a);
  console.log(`seed ${s}: land ${(100 * land / (w * h)).toFixed(0)} %, ostrovů ${sizes.length}, největší ${(100 * sizes[0] / land).toFixed(0)} %, top: ${sizes.slice(0, 8).join(' ')}`);
}
