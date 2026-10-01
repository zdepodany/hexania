// Headless simulace hry jen s boty – kontrola tempa a stability.
// Použití: node scripts/simulate.js [bots] [mapSize] [botLevel] [mapType]
import { Game } from '../server/game.js';
import { R } from '../shared/rules.js';

const bots = Number(process.argv[2]) || 6;
const mapSize = process.argv[3] || 'medium';
const botLevel = process.argv[4] || 'normal';
const mapType = process.argv[5] || 'continents';
const settings = { mapSize, mapType, bots, botLevel, speed: 'normal', winPct: 60, timeLimit: 30, spawnTime: 10 };

let over = null;
const events = { attacks: 0, boats: 0, alliances: 0, pacts: 0, pactsEnded: 0, betrayals: 0 };
const g = new Game(settings, [], (pid, msg) => {
  if (msg.t === 'over') over = msg;
  if (msg.t === 'event' && pid === null && /alianci/.test(msg.text)) events.alliances++;
  if (msg.t === 'event' && pid === null && /uzavřeli pakt/.test(msg.text)) events.pacts++;
  if (msg.t === 'event' && pid === null && /vypověděl pakt/.test(msg.text)) events.pactsEnded++;
  if (msg.t === 'event' && pid === null && /zradil/.test(msg.text)) events.betrayals++;
});

const t0 = Date.now();
let lastReport = -1;
let maxTickMs = 0;
while (!over && g.tickCount < 30 * 60 * 4 + 200) {
  const s = performance.now();
  g.tick();
  maxTickMs = Math.max(maxTickMs, performance.now() - s);
  events.boats = Math.max(events.boats, g.boats.length);
  const minute = Math.floor(g.time / 60);
  if (g.phase === 'play' && minute !== lastReport && g.time % 60 < 0.3) {
    lastReport = minute;
    const rows = g.players
      .filter((p) => p.alive)
      .sort((a, b) => b.land - a.land)
      .map((p) => `${p.name}${p.personality ? `[${p.personality[0]}]` : ''}:${((p.land / g.landTotal) * 100).toFixed(0)}%/${Math.floor(p.troops)}`)
      .join('  ');
    const neutral = g.owner.reduce((n, o, i) => n + (o === -1 && g.terrain[i] !== 0 ? 1 : 0), 0);
    console.log(`[${String(minute).padStart(2)} min] neutrál ${((neutral / g.landTotal) * 100).toFixed(0)}%  ${rows}`);
  }
}
console.log('\nKonec:', over ? over.reason : 'bez výsledku', `po ${Math.floor(g.time / 60)} min ${Math.floor(g.time % 60)} s`);
const top = [...g.players].sort((a, b) => b.land - a.land)[0];
console.log(`Vede: ${top.name} (${top.personality || 'člověk'})`);
console.log(`Pevnina: ${g.landTotal} hexů, max. současných lodí: ${events.boats}, aliancí: ${events.alliances}, paktů: ${events.pacts} (vypovězeno ${events.pactsEnded}), zrad: ${events.betrayals}`);
console.log(`Výpočet: ${Date.now() - t0} ms celkem, nejdelší tick ${maxTickMs.toFixed(1)} ms (limit ${R.TICK_MS} ms)`);
