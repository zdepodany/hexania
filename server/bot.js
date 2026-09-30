import { T, R, buildCost } from '../shared/rules.js';
import { hexDist } from '../shared/hex.js';

// interval = po kolika ticích bot přemýšlí; attackAt = od jaké zaplněnosti armády útočí;
// send = jakou část vojáků posílá; boldness = ochota útočit na silnější soupeře
const LEVELS = {
  easy: { interval: 14, attackAt: 0.75, send: 0.3, boldness: 0.6, build: 0.4 },
  normal: { interval: 9, attackAt: 0.55, send: 0.45, boldness: 0.9, build: 0.7 },
  hard: { interval: 5, attackAt: 0.4, send: 0.6, boldness: 1.3, build: 1 },
};

export function botOnAllyRequest(g, bot, fromId) {
  const from = g.players[fromId];
  const accept = from.land > bot.land * 1.4 || Math.random() < 0.35;
  bot.pendingAlly.push({ from: fromId, at: g.tickCount + 8 + Math.floor(Math.random() * 12), accept });
}

function tryBuild(g, p, type, list) {
  if (!list.length) return false;
  for (let k = 0; k < 25; k++) {
    const i = list[Math.floor(Math.random() * list.length)];
    if (!g.buildError(p.id, type, i)) { g.build(p.id, type, i); return true; }
  }
  return false;
}

/** Zajímavé místo vlastníka `o` do vzdálenosti `maxD` od mé hranice – přirozený cíl útoku. */
function siteTarget(g, border, o, maxD) {
  let best = -1, bestD = maxD + 1;
  for (let k = 0; k < g.siteHexes.length; k++) {
    const i = g.siteHexes[k];
    if (g.owner[i] !== o) continue;
    for (const b of border) {
      const d = hexDist(i, b, g.w);
      if (d < bestD) { bestD = d; best = i; if (d <= 1) return best; }
    }
  }
  return best;
}

export function botThink(g, p) {
  if (g.tickCount < p.nextThink) return;
  const cfg = LEVELS[g.settings.botLevel] || LEVELS.normal;
  p.nextThink = g.tickCount + cfg.interval + Math.floor(Math.random() * 4);

  // Odpovědi na nabídky aliance
  p.pendingAlly = p.pendingAlly.filter((req) => {
    if (req.at > g.tickCount) return true;
    if (!p.reqs.has(req.from)) return false;
    if (req.accept) g.proposeAlly(p.id, req.from);
    else g.declineAlly(p.id, req.from);
    return false;
  });

  const { N, owner, terrain, nb } = g;
  const info = new Map(); // vlastník souseda -> { count, sample }
  const interior = [], border = [], coast = [];
  for (let i = 0; i < N; i++) {
    if (owner[i] !== p.id) continue;
    let isBorder = false;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n < 0 || terrain[n] === T.WATER) continue;
      const o = owner[n];
      if (o === p.id) continue;
      isBorder = true;
      let e = info.get(o);
      if (!e) { e = { count: 0, sample: n }; info.set(o, e); }
      e.count++;
      if (Math.random() < 1 / e.count) e.sample = n;
    }
    (isBorder ? border : interior).push(i);
    if (g.coastal[i]) coast.push(i);
  }

  const fill = p.troops / Math.max(1, p.max);
  p.split = fill > 0.92 ? { army: 35, eco: 55, def: 10 } : { army: 65, eco: 25, def: 10 };

  let active = 0;
  for (const at of g.attacks.values()) if (at.a === p.id) active++;

  if (active < 2 && fill > cfg.attackAt) {
    const neutral = info.get(-1);
    if (neutral) {
      const st = siteTarget(g, border, -1, 6);
      g.launchAttack(p.id, st >= 0 ? st : neutral.sample, cfg.send);
    } else {
      let best = null, bestScore = 0;
      for (const [o, e] of info) {
        if (o < 0 || p.allies.has(o)) continue;
        if ((p.truce.get(o) || 0) > g.time) continue;
        const q = g.players[o];
        const est = (R.ATTACK_BASE + g.density(q) * R.DENSITY_MULT) * (1 + q.def) * 1.6;
        const canTake = (p.troops * cfg.send) / est;
        const score = canTake * cfg.boldness * (e.count / (e.count + 8));
        if (canTake > 5 && score > bestScore) { best = e; bestScore = score; }
      }
      if (best && bestScore > 2) {
        const st = siteTarget(g, border, g.owner[best.sample], 4);
        g.launchAttack(p.id, st >= 0 ? st : best.sample, cfg.send);
      } else if (p.counts.port > 0 && active === 0 && Math.random() < 0.2) {
        for (let k = 0; k < 60; k++) {
          const i = Math.floor(Math.random() * N);
          const o = owner[i];
          if (!g.coastal[i] || o === p.id || (o >= 0 && (p.allies.has(o) || (p.truce.get(o) || 0) > g.time))) continue;
          g.launchAttack(p.id, i, cfg.send * 0.7);
          break;
        }
      }
    }
  }

  if (g.phase === 'play' && Math.random() < cfg.build) {
    const noNeutral = !info.has(-1);
    if (p.counts.port === 0 && noNeutral && coast.length && p.gold >= buildCost('port', 0)) {
      tryBuild(g, p, 'port', coast);
    } else if (p.counts.port > 0 && p.counts.port <= p.counts.city / 2 && coast.length && p.gold >= buildCost('port', p.counts.port)) {
      tryBuild(g, p, 'port', coast);
    } else if (p.gold >= buildCost('city', p.counts.city)) {
      tryBuild(g, p, 'city', interior.length ? interior : border);
    } else if (p.counts.fort < p.counts.city && p.gold >= buildCost('fort', p.counts.fort)) {
      tryBuild(g, p, 'fort', border);
    }
  }

  // Občas zradí mnohem slabšího spojence
  if (g.settings.botLevel === 'hard' && Math.random() < 0.01) {
    for (const a of p.allies) {
      if (g.players[a].land < p.land * 0.35) { g.breakAlly(p.id, a); break; }
    }
  }
}
