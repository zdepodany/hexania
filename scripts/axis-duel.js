// Souboj os útoku: stejná mapa a stejná chvíle hry, útočník pošle stejné vojáky
// (a) širokým útokem, (b) jednou osou, (c) dvěma osami (kleště). Porovná dobyté hexy, cenu a odříznuté území.
// Použití: node scripts/axis-duel.js [seed] [vojáků] [sekund]
import { Game } from '../server/game.js';
import { T } from '../shared/rules.js';
import { hexDist } from '../shared/hex.js';
import { mulberry32 } from '../server/map.js';

const seed = Number(process.argv[2]) || 7;
const send = Number(process.argv[3]) || 3000;
const secs = Number(process.argv[4]) || 40;

function setup() {
  Math.random = mulberry32(seed);
  const g = new Game({ mapSize: 'small', mapType: 'pangea', bots: 2, botLevel: 'normal', speed: 'normal', winPct: 90, timeLimit: 30 }, [], (pid, m) => {
    if (m.t === 'event' && m.kind === 'error' && pid === 0) console.log('  chyba:', m.text);
  });
  while (g.phase !== 'play') g.tick();
  // hrajeme, dokud se oba boti nedotknou a nezmizí většina neutrálu
  while (!g.borders(0, 1) || g.owner.filter((o, i) => o === -1 && g.terrain[i] !== T.WATER).length > g.landTotal * 0.05) {
    g.tick();
    if (g.time > 600) throw new Error('boti se nepotkali');
  }
  for (const p of g.players) {
    p.bot = false; // dál nikdo nemyslí, měříme jen útok
    p.allies.clear(); p.pacts.clear(); p.truce.clear();
  }
  for (const at of [...g.attacks.values()]) g.endAttack(at, true);
  return g;
}

/** Cíl hluboko v území obránce, střed hranice pro jednu osu a dva vzdálené body hranice pro kleště. */
function geometry(g) {
  const { N, w, owner } = g;
  const border = [], defHexes = [];
  for (let i = 0; i < N; i++) {
    if (owner[i] === 1) defHexes.push(i);
    if (owner[i] === 0 && g.touches(i, 1)) border.push(i);
  }
  // cíl: obráncův hex nejdál od hranice (ale ne hlavní město, to by ukončilo měření)
  let deep = -1, dd = -1;
  for (const i of defHexes) {
    let m = Infinity;
    for (const b of border) m = Math.min(m, hexDist(i, b, w));
    if (m > dd && m < 14) { dd = m; deep = i; }
  }
  // střed hranice a dva krajní body pro kleště
  border.sort((a, b) => hexDist(a, deep, w) - hexDist(b, deep, w));
  const mid = border[0];
  let f1 = mid, f2 = mid, best = -1;
  for (const a of border) for (const b of border) {
    const d = hexDist(a, b, w);
    if (d > best && d <= 16 && hexDist(a, deep, w) < dd + 8 && hexDist(b, deep, w) < dd + 8) { best = d; f1 = a; f2 = b; }
  }
  return { deep, depth: dd, mid, f1, f2, borderLen: border.length };
}

function run(name, launch) {
  const g = setup();
  const geo = geometry(g);
  const a = g.players[0], d = g.players[1];
  a.troops = send * 3; d.troops = Math.max(d.troops, send);
  const landA = a.land, landD = d.land, troopsA = a.troops;
  launch(g, geo);
  let ticks = 0, reach = null;
  const pool = () => [...g.attacks.values()].filter((at) => at.a === 0).reduce((s, at) => s + at.troops, 0);
  for (; ticks < secs * 4; ticks++) {
    a.troops = troopsA - send; // příjem během měření neřešíme
    g.tick();
    if (!reach && g.owner[geo.deep] === 0) reach = { t: (ticks + 1) / 4, spent: send - pool(), taken: a.land - landA };
    if (![...g.attacks.values()].some((at) => at.a === 0)) break;
  }
  g.updateSupply();
  const left = [...g.attacks.values()].filter((at) => at.a === 0).reduce((s, at) => s + at.troops, 0);
  const taken = a.land - landA, spent = send - left;
  let cut = 0;
  for (let i = 0; i < g.N; i++) if (g.owner[i] === 1 && g.cut[i]) cut++;
  const r = reach ? `cíl za ${reach.t.toFixed(1).padStart(4)} s / ${String(Math.round(reach.spent)).padStart(4)} vojáků / ${String(reach.taken).padStart(3)} hexů` : 'cíl nedobyt                          ';
  console.log(`${name.padEnd(7)} ${r} | celkem dobyto ${String(taken).padStart(4)} hexů za ${(ticks / 4).toFixed(1).padStart(5)} s` +
    `  utraceno ${String(Math.round(spent)).padStart(5)} (${(spent / Math.max(1, taken)).toFixed(1).padStart(5)}/hex)` +
    `  zbývá ${String(Math.round(left)).padStart(5)}  obránci odříznuto ${String(cut).padStart(4)} hexů  obránce ${landD} → ${d.land}`);
  return geo;
}

const geo = run('široký', (g, o) => g.launchAttack(0, o.deep, send / g.players[0].troops));
console.log(`(hranice ${geo.borderLen} hexů, cíl ${geo.depth} hexů hluboko)`);
run('osa', (g, o) => g.launchAttack(0, o.deep, send / g.players[0].troops, -1, o.mid));
run('kleště', (g, o) => {
  const p = g.players[0];
  const half = send / 2;
  g.launchAttack(0, o.deep, half / p.troops, -1, o.f1);
  g.launchAttack(0, o.deep, half / p.troops, -1, o.f2);
});
