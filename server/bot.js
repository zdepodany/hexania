import { T, R, buildCost } from '../shared/rules.js';
import { hexDist } from '../shared/hex.js';

// interval = po kolika ticích bot přemýšlí; attackAt = od jaké zaplněnosti armády útočí;
// send = jakou část vojáků posílá; boldness = ochota útočit na silnější soupeře;
// maxActive = kolik útoků najednou vede; betray = násobitel šance zradit slabého spojence.
// Sílu určuje hlavně trpělivost a malé dávky (vojáci doma nesou úrok a zdražují útok na bota),
// rychlost reakcí méně. Vyladěno turnaji bot proti botovi (300 her na dvojici, 3 + 3 boti,
// podíl území na konci proti normální): lehká ~40 %, těžká ~60 %, extrémní ~70 %.
const LEVELS = {
  easy: { interval: 14, attackAt: 0.45, send: 0.6, boldness: 0.7, build: 0.4, maxActive: 1, betray: 0.3 },
  normal: { interval: 9, attackAt: 0.55, send: 0.45, boldness: 0.9, build: 0.7, maxActive: 2, betray: 1 },
  hard: { interval: 5, attackAt: 0.65, send: 0.35, boldness: 0.9, build: 1, maxActive: 2, betray: 1.5 },
  extreme: { interval: 4, attackAt: 0.75, send: 0.18, boldness: 1, build: 1, maxActive: 3, betray: 1.5 },
};

// Povahy upravují úroveň obtížnosti: attackAt/send/boldness/build jsou násobitele, split je rozdělení produkce
// (normální / při plné armádě), accept = šance přijmout alianci, factories/forts = kolik budov na jedno město,
// propose = šance za přemýšlení nabídnout alianci sousedovi, betray = šance za přemýšlení zradit slabého spojence,
// pactAccept / pactPropose = ochota k paktu o neútočení, pactBreak = šance vypovědět pakt slabšímu sousedovi.
const PERSONALITY = {
  aggressor: {
    attackAt: 0.9, send: 1.1, boldness: 1.35, build: 0.85, accept: 0.12, bigger: 1.8,
    split: { army: 70, eco: 22, def: 8 }, splitFull: { army: 40, eco: 52, def: 8 },
    factories: 0.7, forts: 0.5, propose: 0, betray: 0.02, pactAccept: 0.7, pactPropose: 0.04, pactBreak: 0.04,
  },
  builder: {
    attackAt: 1.2, send: 0.9, boldness: 0.75, build: 1.4, accept: 0.4, bigger: 1.3,
    split: { army: 55, eco: 33, def: 12 }, splitFull: { army: 25, eco: 62, def: 13 },
    factories: 1.5, forts: 1, propose: 0.01, betray: 0.004, pactAccept: 0.85, pactPropose: 0.04, pactBreak: 0.005,
  },
  diplomat: {
    attackAt: 1, send: 1, boldness: 0.9, build: 0.9, accept: 0.7, bigger: 1.1,
    split: { army: 62, eco: 26, def: 12 }, splitFull: { army: 35, eco: 52, def: 13 },
    factories: 1, forts: 1, propose: 0.03, betray: 0, pactAccept: 0.65, pactPropose: 0.015, pactBreak: 0,
  },
};
const DEFAULT_PERSONALITY = { ...PERSONALITY.builder, attackAt: 1, send: 1, boldness: 1, build: 1, accept: 0.35, bigger: 1.4, split: { army: 65, eco: 25, def: 10 }, splitFull: { army: 35, eco: 55, def: 10 }, factories: 1, propose: 0, betray: 0.01, pactAccept: 0.6, pactPropose: 0, pactBreak: 0.01 };
const persOf = (p) => PERSONALITY[p.personality] || DEFAULT_PERSONALITY;

const aliveCount = (g) => g.players.reduce((n, q) => n + (q.alive ? 1 : 0), 0);

const isTraitor = (g, q) => q.traitorUntil > g.time || q.nukerUntil > g.time;

/** Bot bere nejvýš 2 spojence a ke konci hry (≤ 5 přeživších) už nové aliance neuzavírá. Zrádcům nevěří. */
function allianceOk(g, p, q) {
  return p.allies.size < 2 && aliveCount(g) > 5 && !(q && isTraitor(g, q));
}

export function botOnPactRequest(g, bot, fromId) {
  const from = g.players[fromId];
  const pe = persOf(bot);
  const accept = from.joey || (bot.pacts.size < R.MAX_PACTS && !isTraitor(g, from)
    && (from.land > bot.land * 1.5 || Math.random() < pe.pactAccept));
  bot.pendingAlly.push({ from: fromId, at: g.tickCount + 8 + Math.floor(Math.random() * 12), accept, pact: true });
}

export function botOnAllyRequest(g, bot, fromId) {
  const from = g.players[fromId];
  const pe = persOf(bot);
  const accept = from.joey || (allianceOk(g, bot, from) && (from.land > bot.land * pe.bigger || Math.random() < pe.accept));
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
  const lv = LEVELS[g.settings.botLevel] || LEVELS.normal;
  const pe = persOf(p);
  const cfg = {
    interval: lv.interval,
    attackAt: Math.min(0.95, lv.attackAt * pe.attackAt),
    send: Math.min(0.9, lv.send * pe.send),
    boldness: lv.boldness * pe.boldness,
    build: Math.min(1, lv.build * pe.build),
    maxActive: lv.maxActive,
  };
  p.nextThink = g.tickCount + cfg.interval + Math.floor(Math.random() * 4);

  // Odpovědi na nabídky aliance
  p.pendingAlly = p.pendingAlly.filter((req) => {
    if (req.at > g.tickCount) return true;
    if (req.pact) {
      if (!p.pactReqs.has(req.from)) return false;
      if (req.accept) g.proposePact(p.id, req.from);
      else g.declinePact(p.id, req.from);
      return false;
    }
    if (!p.reqs.has(req.from)) return false;
    if (req.accept) g.proposeAlly(p.id, req.from);
    else g.declineAlly(p.id, req.from);
    return false;
  });

  const { N, owner, terrain, nb, building, region } = g;
  const info = new Map(); // vlastník souseda -> { count, sample } (celá říše, pro stavby a diplomacii)
  // oblasti: každá útočí jen svými vojáky; vlastník souseda -> { count, sample }, hranice, pobřeží, přístavy
  const regs = new Map();
  const interior = [], border = [], coast = [];
  for (let i = 0; i < N; i++) {
    if (owner[i] !== p.id) continue;
    let ri = regs.get(region[i]);
    if (!ri) {
      const r = g.regs.get(region[i]);
      ri = { r, info: new Map(), border: [], coast: [], ports: [] };
      if (r) regs.set(region[i], ri); // hex získaný v tomto ticku bez vlastního souseda ještě oblast nemá
    }
    let isBorder = false;
    for (let d = 0; d < 6; d++) {
      const n = nb[i * 6 + d];
      if (n < 0 || terrain[n] === T.WATER) continue;
      const o = owner[n];
      if (o === p.id) continue;
      isBorder = true;
      for (const m of [info, ri.info]) {
        let e = m.get(o);
        if (!e) { e = { count: 0, sample: n }; m.set(o, e); }
        e.count++;
        if (Math.random() < 1 / e.count) e.sample = n;
      }
    }
    (isBorder ? border : interior).push(i);
    if (isBorder) ri.border.push(i);
    if (g.coastal[i]) { coast.push(i); ri.coast.push(i); }
    if (building[i] === 3 && !g.cut[i]) ri.ports.push(i);
  }

  const fill = p.troops / Math.max(1, p.max);
  p.split = fill > 0.92 ? pe.splitFull : pe.split;

  let active = 0;
  for (const at of g.attacks.values()) if (at.a === p.id) active++;

  if (active < cfg.maxActive && fill > cfg.attackAt) {
    // neutrální země z oblasti s nejvíc vojáky, která na ni naráží
    let neutral = null;
    for (const ri of regs.values()) if (ri.info.has(-1) && ri.r.troops >= 20 && (!neutral || ri.r.troops > neutral.r.troops)) neutral = ri;
    if (neutral) {
      const st = siteTarget(g, neutral.border, -1, 6);
      g.launchAttack(p.id, st >= 0 ? st : neutral.info.get(-1).sample, cfg.send);
    } else {
      let best = null, bestRi = null, bestScore = 0;
      for (const ri of regs.values()) {
        for (const [o, e] of ri.info) {
          if (o < 0 || g.peaceReason(p.id, o)) continue;
          const est = g.costOf(e.sample) * 1.6; // vzorový hex hranice: terén, hustota, obrana i základny
          const canTake = (ri.r.troops * cfg.send) / est;
          const score = canTake * cfg.boldness * (e.count / (e.count + 8));
          if (canTake > 5 && score > bestScore) { best = e; bestRi = ri; bestScore = score; }
        }
      }
      if (best && bestScore > 2) {
        const st = siteTarget(g, bestRi.border, g.owner[best.sample], 4);
        g.launchAttack(p.id, st >= 0 ? st : best.sample, cfg.send);
      } else {
        // výsadek z oblasti s přístavem a nejvíc vojáky (loď uveze jen omezeně, proto častěji než dřív)
        let src = null;
        for (const ri of regs.values()) if (ri.ports.length && (!src || ri.r.troops > src.r.troops)) src = ri;
        if (src && g.boats.filter((b) => b.o === p.id).length < R.MAX_BOATS && Math.random() < 0.35) {
          for (let k = 0; k < 60; k++) {
            const i = Math.floor(Math.random() * N);
            const o = owner[i];
            if (!g.coastal[i] || o === p.id || (o >= 0 && g.peaceReason(p.id, o))) continue;
            if (o >= 0 && k < 40 && g.isFort(i)) continue; // pobřežní obranu raději obeplout
            g.launchAttack(p.id, i, cfg.send * 0.7, src.ports[Math.floor(Math.random() * src.ports.length)]);
            break;
          }
        }
      }
    }
  }

  // Posily: ohrožená oblast s pobřežím a slabou posádkou dostane lodí vojáky z oblasti s přístavem, která jich má víc
  if (regs.size > 1 && g.boats.filter((b) => b.o === p.id).length < R.MAX_BOATS && Math.random() < 0.3) {
    let src = null, weak = null;
    for (const ri of regs.values()) if (ri.ports.length && (!src || ri.r.troops > src.r.troops)) src = ri;
    for (const ri of regs.values()) {
      if (ri === src || !ri.coast.length) continue;
      const enemy = [...ri.info.keys()].some((o) => o >= 0 && !g.peaceReason(p.id, o));
      if (enemy && (!weak || ri.r.troops < weak.r.troops)) weak = ri;
    }
    if (src && weak && weak.r.troops < src.r.troops * 0.25) {
      g.launchAttack(p.id, weak.coast[Math.floor(Math.random() * weak.coast.length)], 0.3, src.ports[Math.floor(Math.random() * src.ports.length)]);
    }
  }

  if (g.phase === 'play' && Math.random() < cfg.build) {
    const noNeutral = !info.has(-1);
    // Kdo sousedí s možným útočníkem, staví základny přednostně
    const threatened = [...info.keys()].some((o) => o >= 0 && !g.peaceReason(p.id, o));
    const fortsWanted = Math.max(1, p.counts.city * pe.forts);
    if (p.counts.port === 0 && noNeutral && coast.length && p.gold >= buildCost('port', 0)) {
      tryBuild(g, p, 'port', coast);
    } else if (threatened && p.counts.fort < fortsWanted && p.gold >= buildCost('fort', p.counts.fort)) {
      tryBuild(g, p, 'fort', border);
    } else if (p.counts.port > 0 && p.counts.port <= p.counts.city / 2 && coast.length && p.gold >= buildCost('port', p.counts.port)) {
      tryBuild(g, p, 'port', coast);
    } else if (p.counts.city >= 1 && p.counts.factory < p.counts.city * pe.factories && p.gold >= buildCost('factory', p.counts.factory)) {
      tryBuild(g, p, 'factory', interior.length ? interior : border);
    } else if (p.gold >= buildCost('city', p.counts.city)) {
      tryBuild(g, p, 'city', interior.length ? interior : border);
    } else if (p.counts.fort < p.counts.city * pe.forts && p.gold >= buildCost('fort', p.counts.fort)) {
      tryBuild(g, p, 'fort', border);
    }
  }

  // Diplomat (a občas budovatel) nabízí alianci sousedovi, se kterým ještě spojený není
  if (g.phase === 'play' && Math.random() < pe.propose && allianceOk(g, p)) {
    const cands = [...info.keys()].filter((o) => o >= 0 && !p.allies.has(o) && !p.reqs.has(o)
      && !g.players[o].reqs.has(p.id) && g.players[o].alive);
    if (cands.length) g.proposeAlly(p.id, cands[Math.floor(Math.random() * cands.length)]);
  }

  // Pakt o neútočení se silnějším sousedem kryje záda; zrádcům boti pakt nenabízí
  if (g.phase === 'play' && p.pacts.size < R.MAX_PACTS && Math.random() < pe.pactPropose) {
    const cands = [...info.keys()].filter((o) => {
      if (o < 0) return false;
      const q = g.players[o];
      return q.alive && !p.allies.has(o) && !p.pacts.has(o) && !p.pactReqs.has(o) && !q.pactReqs.has(p.id)
        && !isTraitor(g, q) && q.land > p.land * 0.8;
    });
    if (cands.length) g.proposePact(p.id, cands[Math.floor(Math.random() * cands.length)]);
  }

  // Vypovězení paktu: buď soused výrazně zeslábl, nebo bot nemá kam jinam růst (jinak by hra zamrzla)
  if (p.pacts.size) {
    const open = [...info.keys()].some((o) => o < 0 || !g.peaceReason(p.id, o));
    let weakest = -1;
    for (const [o, end] of p.pacts) {
      if (end !== Infinity || !info.has(o)) continue;
      if (weakest < 0 || g.players[o].land < g.players[weakest].land) weakest = o;
    }
    if (weakest >= 0) {
      const weak = g.players[weakest].land < p.land * 0.6 && Math.random() < pe.pactBreak;
      const stuck = !open && fill > cfg.attackAt && Math.random() < 0.2;
      if (weak || stuck) g.cancelPact(p.id, weakest);
    }
  }

  // Ve finále (≤ 5 přeživších) boti ruší aliance s jinými boty, jinak by hra skončila předčasnou společnou výhrou botů.
  // Aliance s lidmi drží dál – společná výhra s člověkem je legitimní konec.
  if (p.allies.size && aliveCount(g) <= 5 && Math.random() < 0.3) {
    for (const a of p.allies) if (g.players[a].bot) { g.breakAlly(p.id, a); break; }
  }

  // Občas zradí mnohem slabšího spojence (na vyšší obtížnost častěji)
  if (Math.random() < pe.betray * lv.betray) {
    for (const a of p.allies) {
      if (g.players[a].land < p.land * 0.35) { g.breakAlly(p.id, a); break; }
    }
  }
}
