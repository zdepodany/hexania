import { rgb } from './render.js';

// Budovy na mapě jako malé scény na šestiúhelníkovém podstavci (město, základna, silo,
// přístav, továrna). Všechno se vejde dovnitř hexu, hranice hexu zůstává čistá.
// Scéna se kreslí jednou do plátna pro čtveřici typ + varianta + barva vlastníka + velikost
// a dál se jen kopíruje (Renderer.drawScene); kouř a blikající světla kreslí renderer živě
// podle `sceneFx`. Souřadnice jsou v poloměrech hexu, počátek ve středu hexu; světlo zleva shora.

// barvy jako #rrggbb, ať se dají dál tónovat (shade/mix v render.js vracejí rgb())
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const shade = (h, f) => hex(rgb(h).map((v) => (f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
const mix = (h1, h2, t) => { const b = rgb(h2); return hex(rgb(h1).map((v, k) => v + (b[k] - v) * t)); };

const OUT = '#1d1a16';
const SHADOW = 'rgba(30,22,8,0.3)';
const WALLS = ['#f3e6c9', '#efdcb6', '#f7efe0', '#e8d2a8'];
const BASE = 0.9; // poloměr podstavce
const DEPTH = 0.05; // tloušťka podstavce

// výřez plátna = opsaný obdélník hexu
export const SCENE_BOX = { x0: -0.87, x1: 0.87, y0: -1, y1: 1 };

// ------------------------------------------------------------------ kreslicí pomůcky

function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
  g.closePath();
  g.fill();
  g.stroke();
}

function hexPts(r, cy = 0) {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 30);
    return [r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

function hexPath(g, r, cy = 0) {
  g.beginPath();
  for (const [x, y] of hexPts(r, cy)) g.lineTo(x, y);
  g.closePath();
}

// posun „do hloubky“ (dozadu doprava) pro hloubku d
const depth = (d) => [d * 0.75, -d * 0.45];

/** Stín vržený doprava od pravé hrany objektu */
function castShadow(g, R, y, dx, dy, len) {
  g.fillStyle = SHADOW;
  g.beginPath();
  g.moveTo(R, y); g.lineTo(R + dx, y + dy); g.lineTo(R + dx + len, y + dy + len * 0.3); g.lineTo(R + len, y + len * 0.3);
  g.closePath(); g.fill();
}

/** Kvádr s plochou střechou; vrací užitečné souřadnice */
function box(g, b, front, lw, top = shade(front, 1.12), side = shade(front, 0.78)) {
  const { x, y, w, h, d } = b;
  const [dx, dy] = depth(d);
  const L = x - w / 2, R = x + w / 2, T = y - h;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  g.fillStyle = side;
  poly(g, [[R, y], [R + dx, y + dy], [R + dx, T + dy], [R, T]]);
  g.fillStyle = top;
  poly(g, [[L, T], [R, T], [R + dx, T + dy], [L + dx, T + dy]]);
  g.fillStyle = front;
  poly(g, [[L, y], [R, y], [R, T], [L, T]]);
  return { L, R, T, dx, dy };
}

/** Cimbuří podél přední horní hrany od (x0, y) do (x1, y) */
function merlons(g, x0, x1, y, s, fill, lw) {
  const n = Math.max(2, Math.round((x1 - x0) / (s * 2)));
  const step = (x1 - x0) / n;
  g.fillStyle = fill;
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.8;
  for (let k = 0; k < n; k++) {
    g.beginPath(); g.rect(x0 + k * step + step * 0.2, y - s, step * 0.6, s); g.fill(); g.stroke();
  }
}

/** Vlajka vlastníka na stožáru od (x, y) nahoru */
function flag(g, x, y, len, color, lw) {
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - len); g.stroke();
  g.fillStyle = color;
  poly(g, [[x, y - len], [x + len * 1.1, y - len * 0.78], [x, y - len * 0.52]]);
}

/** Válec (věž, nádrž) se základnou ve (x, y) */
function cylinder(g, x, y, r, h, fill, lw, topFill = shade(fill, 1.15)) {
  const ry = r * 0.45;
  const grad = g.createLinearGradient(x - r, 0, x + r, 0);
  grad.addColorStop(0, shade(fill, 1.08)); grad.addColorStop(0.45, fill); grad.addColorStop(1, shade(fill, 0.68));
  g.fillStyle = grad;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath();
  g.moveTo(x - r, y - h); g.lineTo(x - r, y); g.ellipse(x, y, r, ry, 0, Math.PI, 0, true); g.lineTo(x + r, y - h);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = topFill;
  g.beginPath(); g.ellipse(x, y - h, r, ry, 0, 0, Math.PI * 2); g.fill(); g.stroke();
}

function tree(g, t, lw) {
  g.fillStyle = 'rgba(30,22,8,0.28)';
  g.beginPath(); g.ellipse(t.x + t.r * 0.6, t.y + 0.01, t.r * 1.1, t.r * 0.45, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = '#6b4a2a';
  g.beginPath(); g.rect(t.x - t.r * 0.2, t.y - t.r * 0.9, t.r * 0.4, t.r * 0.9); g.fill(); g.stroke();
  g.fillStyle = '#4f8a3c';
  g.beginPath(); g.arc(t.x, t.y - t.r * 1.5, t.r, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#74b257';
  g.beginPath(); g.arc(t.x - t.r * 0.3, t.y - t.r * 1.75, t.r * 0.45, 0, Math.PI * 2); g.fill();
}

/** Bedna */
function crate(g, x, y, s, lw) {
  const c = box(g, { x, y, w: s, h: s, d: s * 0.8 }, '#cf9c5e', lw * 0.6);
  g.strokeStyle = shade('#cf9c5e', 0.6);
  g.lineWidth = lw * 0.5;
  g.beginPath(); g.moveTo(c.L, y); g.lineTo(c.R, c.T); g.stroke();
}

/** Podstavec: hex s bokem v tmavším tónu vlastníka a lemem v jeho barvě; `ground(g)` kreslí povrch (už ořezaný) */
function pedestal(g, color, top, lw, ground) {
  g.fillStyle = shade(mix(top, color, 0.45), 0.62);
  hexPath(g, BASE, DEPTH);
  g.fill();
  g.save();
  hexPath(g, BASE);
  g.fillStyle = top;
  g.fill();
  g.clip();
  if (ground) ground(g);
  g.restore();
  g.strokeStyle = mix(top, color, 0.7);
  g.lineWidth = Math.max(lw, 0.04);
  hexPath(g, BASE - 0.02);
  g.stroke();
}

function road(g, color, width, draw) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.beginPath();
  draw();
  g.stroke();
}

// ------------------------------------------------------------------ město

const CITY_VARIANTS = 6;

function cityLayout(v) {
  let s = (v + 1) * 2654435761 >>> 0;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const j = (a) => (rnd() - 0.5) * 2 * a;
  const items = [];
  // kostel vzadu uprostřed, u některých variant posunutý stranou
  const tx = [0, -0.12, 0.1][v % 3] + j(0.02);
  items.push({ k: 'church', x: tx, y: 0.04, w: 0.18, h: 0.36 + j(0.02), r: 0.27, d: 0.14 });
  const slots = [[-0.46, -0.22], [0.38, -0.24], [-0.54, 0.18], [0.4, 0.2], [-0.28, 0.52], [0.22, 0.55], [-0.03, 0.34]];
  for (const [sx, sy] of slots) {
    if (sy < 0 && sx > tx - 0.3 && sx < tx + 0.3) continue;
    if (rnd() < 0.18) {
      items.push({ k: 'tree', x: sx + j(0.04), y: sy + j(0.03), r: 0.09 + j(0.015) });
      continue;
    }
    items.push({
      k: 'house', x: sx + j(0.03), y: sy + j(0.03),
      w: 0.28 + j(0.03), h: 0.18 + j(0.02), r: 0.15 + j(0.02), d: 0.15 + j(0.02),
      wall: WALLS[Math.floor(rnd() * WALLS.length)], tone: 0.88 + rnd() * 0.24,
    });
  }
  // pár stromů na okraji
  for (const [sx, sy] of [[-0.72, -0.02], [0.72, -0.04], [0, 0.76], [-0.48, 0.62], [0.5, 0.6]]) {
    if (rnd() < 0.5) items.push({ k: 'tree', x: sx + j(0.02), y: sy + j(0.02), r: 0.075 + j(0.01) });
  }
  items.sort((a, b) => a.y - b.y);
  // komín na největším domku, z něj se kouří
  const houses = items.filter((it) => it.k === 'house');
  const ch = houses.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), houses[0]);
  if (ch) ch.chimney = true;
  const smoke = ch ? [{ ...chimneyTop(ch), s: 1, dark: false }] : [];
  return { items, road: v % 2, fx: { smoke, lights: [] } };
}

function chimneyTop(h) {
  const [dx, dy] = depth(h.d);
  const top = h.y - h.h, apex = top - h.r;
  // bod na boční střeše: kus dozadu podél hřebene a kus dolů po spádu
  const u = 0.55, w = 0.35;
  const px = h.x + u * dx + w * (h.w / 2), py = apex + u * dy + w * h.r;
  return { x: px + 0.02, y: py - 0.1, bx: px, by: py };
}

/** Domek se štítem čelem k divákovi */
function house(g, h, roof, lw) {
  const { x, y, w, d } = h;
  const [dx, dy] = depth(d);
  const L = x - w / 2, R = x + w / 2, top = y - h.h, apex = top - h.r;
  const e = w * 0.08; // přesah střechy
  const rf = shade(roof, h.tone ?? 1);
  castShadow(g, R, y, dx, dy, w * 0.4);

  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  g.fillStyle = shade(h.wall, 0.78);
  poly(g, [[R, y], [R + dx, y + dy], [R + dx, top + dy], [R, top]]);
  g.fillStyle = rf;
  poly(g, [[x, apex], [R + e, top + e], [R + dx + e, top + dy + e], [x + dx, apex + dy]]);
  // tašky: pár čar podél spádu
  g.strokeStyle = shade(rf, 0.72);
  g.lineWidth = lw * 0.6;
  g.beginPath();
  for (const t of [0.35, 0.68]) {
    g.moveTo(x + t * (R - x), apex + t * (top - apex));
    g.lineTo(x + t * (R - x) + dx, apex + t * (top - apex) + dy);
  }
  g.stroke();
  if (h.chimney) {
    const c = chimneyTop(h);
    g.fillStyle = '#9c5b3f';
    g.strokeStyle = OUT;
    g.lineWidth = lw;
    g.beginPath(); g.rect(c.bx, c.by - w * 0.32, w * 0.15, w * 0.36); g.fill(); g.stroke();
  }
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = h.wall;
  poly(g, [[L, y], [R, y], [R, top], [x, apex], [L, top]]);
  // okraj střechy nad štítem
  g.strokeStyle = shade(rf, 0.78);
  g.lineWidth = Math.max(lw * 1.6, w * 0.13);
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(L - e, top + e); g.lineTo(x, apex); g.lineTo(R + e, top + e); g.stroke();
  // dveře a okna (svítí)
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  if (!h.noDoor) {
    g.fillStyle = '#6b4426';
    g.beginPath(); g.rect(x - w * 0.11, y - h.h * 0.55, w * 0.22, h.h * 0.55); g.fill(); g.stroke();
  }
  g.fillStyle = '#ffd36b';
  const ws = w * 0.18;
  g.beginPath(); g.rect(x - ws / 2, top - h.r * 0.55, ws, ws); g.fill(); g.stroke();
  poly(g, [[R + dx * 0.3, y - h.h * 0.62 + dy * 0.3], [R + dx * 0.62, y - h.h * 0.62 + dy * 0.62], [R + dx * 0.62, y - h.h * 0.3 + dy * 0.62], [R + dx * 0.3, y - h.h * 0.3 + dy * 0.3]]);
}

function church(g, t, roof, color, lw) {
  const { x, y, w, d } = t;
  const [dx, dy] = depth(d);
  const L = x - w / 2, R = x + w / 2, top = y - t.h;
  const ax = x + dx / 2, ay = top - t.r + dy / 2;
  castShadow(g, R, y, dx, dy, 0.2);
  // loď kostela za věží
  house(g, { x: x + 0.15, y: y - 0.02, w: 0.22, h: 0.17, r: 0.13, d: 0.24, wall: '#ece4d4', tone: 0.9 }, roof, lw);
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = '#c9c1b2';
  poly(g, [[R, y], [R + dx, y + dy], [R + dx, top + dy], [R, top]]);
  g.fillStyle = '#ece4d4';
  poly(g, [[L, y], [R, y], [R, top], [L, top]]);
  const spire = mix('#4f5866', color, 0.3);
  g.fillStyle = shade(spire, 0.75);
  poly(g, [[R, top], [R + dx, top + dy], [ax, ay]]);
  g.fillStyle = spire;
  poly(g, [[L - 0.015, top], [R + 0.015, top], [ax, ay]]);
  // hodiny a okno zvonice
  g.fillStyle = '#fff6dc';
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.arc(x, top + 0.08, 0.04, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#2c2a33';
  g.beginPath(); g.moveTo(x - 0.03, top + 0.27); g.lineTo(x - 0.03, top + 0.19); g.arc(x, top + 0.19, 0.03, Math.PI, 0); g.lineTo(x + 0.03, top + 0.27); g.closePath(); g.fill(); g.stroke();
  flag(g, ax, ay, 0.13, color, lw);
}

function drawCity(g, v, color, lw) {
  const { items, road: r } = CITY[v];
  const roof = mix('#b9492f', color, 0.65);
  pedestal(g, color, '#cdb98b', lw, () => road(g, '#e6d8ae', 0.11, () => {
    if (r) { g.moveTo(-1, 0.42); g.quadraticCurveTo(0, 0.06, 1, 0.3); g.moveTo(-0.05, 1); g.lineTo(0, 0.12); }
    else { g.moveTo(-1, 0.2); g.quadraticCurveTo(0.1, 0.38, 1, 0.02); g.moveTo(0.1, 1); g.quadraticCurveTo(-0.1, 0.55, 0.04, 0.16); }
  }));
  for (const it of items) {
    if (it.k === 'house') house(g, it, roof, lw);
    else if (it.k === 'church') church(g, it, roof, color, lw);
    else tree(g, it, lw);
  }
}

const CITY = Array.from({ length: CITY_VARIANTS }, (_, v) => cityLayout(v));

// ------------------------------------------------------------------ vojenská základna

// hradby po obvodu, nárožní věže, uprostřed velitelská věž a stany v barvě vlastníka
const FORT_R = 0.62, FORT_H = 0.17, FORT_T = 0.1;
const STONE = '#c9c2b8';

function drawFort(g, color, lw) {
  pedestal(g, color, '#bfb38a', lw, () => {
    road(g, '#d9cfa8', 0.12, () => { g.moveTo(-0.45, 1); g.lineTo(-0.27, 0.46); });
    g.fillStyle = '#b3a77d';
    hexPath(g, FORT_R - FORT_T);
    g.fill();
  });
  const out = hexPts(FORT_R), inn = hexPts(FORT_R - FORT_T);
  const up = ([x, y], h = FORT_H) => [x, y - h];
  // hrany k → k+1: 0 pravá, 1 a 2 přední, 3 levá, 4 a 5 zadní
  const wallTop = (k) => {
    const a = k, b = (k + 1) % 6;
    g.fillStyle = shade(STONE, 1.12);
    poly(g, [up(out[a]), up(out[b]), up(inn[b]), up(inn[a])]);
  };
  const tower = (k) => {
    const [x, y] = out[k];
    cylinder(g, x, y, 0.085, FORT_H + 0.09, STONE, lw);
    g.fillStyle = '#4a4540';
    g.beginPath(); g.ellipse(x, y - FORT_H - 0.09, 0.05, 0.022, 0, 0, Math.PI * 2); g.fill();
  };
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  // zadní hradby: vidíme jejich vnitřní líc
  for (const k of [4, 5]) {
    const a = k, b = (k + 1) % 6;
    g.fillStyle = shade(STONE, 0.9);
    poly(g, [inn[a], inn[b], up(inn[b]), up(inn[a])]);
    wallTop(k);
  }
  wallTop(0); wallTop(3);
  for (const k of [4, 5, 0]) tower(k);

  // nádvoří: stany a velitelská věž
  tent(g, -0.3, -0.08, 0.2, color, lw);
  tent(g, 0.32, 0.02, 0.18, color, lw);
  const keep = box(g, { x: -0.04, y: 0.16, w: 0.24, h: 0.34, d: 0.18 }, STONE, lw);
  merlons(g, keep.L, keep.R, keep.T, 0.035, STONE, lw);
  g.fillStyle = '#2c2a33';
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  for (const yy of [0.1, 0.2]) { g.beginPath(); g.rect(-0.055, keep.T + yy, 0.03, 0.05); g.fill(); g.stroke(); }
  flag(g, -0.04 + keep.dx / 2, keep.T + keep.dy / 2, 0.2, color, lw);
  tent(g, -0.28, 0.3, 0.17, color, lw);
  crate(g, 0.3, 0.32, 0.07, lw);
  crate(g, 0.38, 0.36, 0.06, lw);

  // přední hradby s bránou
  for (const k of [1, 2]) {
    const a = k, b = (k + 1) % 6;
    g.strokeStyle = OUT;
    g.lineWidth = lw;
    g.fillStyle = k === 1 ? shade(STONE, 0.8) : STONE;
    poly(g, [out[a], out[b], up(out[b]), up(out[a])]);
    wallTop(k);
  }
  // cimbuří na předních hradbách
  g.fillStyle = shade(STONE, 1.05);
  g.lineWidth = lw * 0.8;
  for (const k of [1, 2]) {
    const [x0, y0] = up(out[k]), [x1, y1] = up(out[(k + 1) % 6]);
    for (let t = 0.12; t < 0.95; t += 0.19) {
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      g.beginPath(); g.rect(x - 0.025, y - 0.035, 0.05, 0.035); g.fill(); g.stroke();
    }
  }
  // brána v levé přední hradbě, k ní vede cesta
  const gx = (out[2][0] + out[3][0]) / 2, gy = (out[2][1] + out[3][1]) / 2, sl = 0.577; // sklon hradby (tan 30°)
  g.fillStyle = '#3a2a1c';
  g.beginPath();
  g.moveTo(gx - 0.05, gy - 0.05 * sl); g.lineTo(gx - 0.05, gy - 0.05 * sl - 0.07);
  g.arc(gx, gy - 0.08, 0.05, Math.PI, 0); g.lineTo(gx + 0.05, gy + 0.05 * sl);
  g.closePath(); g.fill(); g.stroke();
  for (const k of [1, 2, 3]) tower(k);
}

/** Stan v barvě vlastníka: trojboký hranol čelem k divákovi */
function tent(g, x, y, w, color, lw) {
  const [dx, dy] = depth(w * 0.9);
  const h = w * 0.7;
  castShadow(g, x + w / 2, y, dx, dy, w * 0.3);
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = shade(color, 0.8);
  poly(g, [[x, y - h], [x + w / 2, y], [x + w / 2 + dx, y + dy], [x + dx, y - h + dy]]);
  g.fillStyle = mix('#efe6cf', color, 0.35);
  poly(g, [[x - w / 2, y], [x + w / 2, y], [x, y - h]]);
  g.fillStyle = '#3a2a1c';
  poly(g, [[x - w * 0.12, y], [x + w * 0.12, y], [x, y - h * 0.5]]);
}

// ------------------------------------------------------------------ raketové silo

function drawSilo(g, color, lw) {
  const conc = '#a9adb2';
  pedestal(g, color, '#9da2a7', lw, () => {
    // betonové desky
    g.strokeStyle = 'rgba(60,64,70,0.35)';
    g.lineWidth = 0.012;
    g.beginPath();
    for (let k = -0.8; k <= 0.8; k += 0.27) { g.moveTo(k, -1); g.lineTo(k + 0.3, 1); g.moveTo(-1, k); g.lineTo(1, k - 0.1); }
    g.stroke();
  });
  // řídicí bunkr s radarem vzadu vlevo
  const bk = box(g, { x: -0.38, y: -0.12, w: 0.32, h: 0.13, d: 0.2 }, conc, lw);
  g.fillStyle = color;
  g.beginPath(); g.rect(bk.L + 0.03, bk.T + 0.05, 0.26, 0.03); g.fill();
  g.fillStyle = '#ffd36b';
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.rect(-0.47, bk.T + 0.025, 0.05, 0.022); g.rect(-0.39, bk.T + 0.025, 0.05, 0.022); g.fill(); g.stroke();
  const rx = -0.36 + bk.dx / 2, ry = bk.T + bk.dy / 2;
  g.lineWidth = lw;
  g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx, ry - 0.1); g.stroke();
  g.fillStyle = '#e8ecf1';
  g.beginPath(); g.ellipse(rx - 0.01, ry - 0.15, 0.11, 0.06, -0.5, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#b8c0ca';
  g.beginPath(); g.ellipse(rx - 0.005, ry - 0.148, 0.07, 0.035, -0.5, 0, Math.PI * 2); g.fill();

  // šachta: výstražný prstenec, otevřená vrata
  const hx = 0.04, hy = 0.32, hr = 0.28;
  g.fillStyle = '#2b2d31';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath(); g.ellipse(hx, hy, hr, hr * 0.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.save();
  g.beginPath(); g.ellipse(hx, hy, hr, hr * 0.5, 0, 0, Math.PI * 2); g.ellipse(hx, hy, hr * 0.78, hr * 0.39, 0, 0, Math.PI * 2, true); g.clip();
  g.fillStyle = '#f2c230';
  g.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
  g.strokeStyle = '#1d1a16';
  g.lineWidth = 0.035;
  g.beginPath();
  for (let k = -0.5; k < 0.6; k += 0.08) { g.moveTo(hx + k, hy - hr); g.lineTo(hx + k + 0.12, hy + hr); }
  g.stroke();
  g.restore();
  g.fillStyle = '#121316';
  g.beginPath(); g.ellipse(hx, hy, hr * 0.74, hr * 0.37, 0, 0, Math.PI * 2); g.fill();
  // odsunutá víka
  g.fillStyle = conc;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  poly(g, [[hx - hr - 0.12, hy - 0.02], [hx - hr + 0.04, hy - 0.1], [hx - hr + 0.06, hy + 0.06], [hx - hr - 0.1, hy + 0.12]]);
  poly(g, [[hx + hr - 0.03, hy + 0.1], [hx + hr + 0.13, hy + 0.04], [hx + hr + 0.15, hy + 0.18], [hx + hr - 0.01, hy + 0.24]]);

  // obslužná věž (příhradová) vpravo za raketou
  const tx = 0.24, ty = 0.18, th = 0.66;
  g.strokeStyle = '#7a2a22';
  g.lineWidth = Math.max(lw, 0.025);
  g.beginPath();
  g.moveTo(tx, ty); g.lineTo(tx, ty - th); g.moveTo(tx + 0.1, ty - 0.04); g.lineTo(tx + 0.1, ty - th - 0.04);
  for (let k = 0; k < 5; k++) {
    const y0 = ty - k * th / 5, y1 = ty - (k + 1) * th / 5;
    g.moveTo(tx, y0); g.lineTo(tx + 0.1, y1 - 0.04); g.moveTo(tx, y1); g.lineTo(tx + 0.1, y1 - 0.04);
  }
  g.stroke();
  g.strokeStyle = '#d1493a';
  g.lineWidth = Math.max(lw * 0.6, 0.012);
  g.stroke();

  // raketa vysunutá ze šachty
  const mx = hx, base = hy, top = -0.48, rw = 0.075;
  g.fillStyle = '#121316';
  g.beginPath(); g.ellipse(mx, base, rw * 1.4, rw * 0.55, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  const body = g.createLinearGradient(mx - rw, 0, mx + rw, 0);
  body.addColorStop(0, '#ffffff'); body.addColorStop(0.5, '#e3e7ec'); body.addColorStop(1, '#a8b0ba');
  g.fillStyle = body;
  g.beginPath(); g.rect(mx - rw, top, rw * 2, base - top); g.fill(); g.stroke();
  g.fillStyle = color;
  g.beginPath(); g.rect(mx - rw, top + 0.2, rw * 2, 0.06); g.fill(); g.stroke();
  g.fillStyle = '#e5484d';
  poly(g, [[mx - rw, top], [mx + rw, top], [mx + rw * 0.4, top - 0.12], [mx, top - 0.17], [mx - rw * 0.4, top - 0.12]]);
  // ramena věže k raketě
  g.strokeStyle = '#7a2a22';
  g.lineWidth = Math.max(lw, 0.02);
  g.beginPath(); g.moveTo(tx, -0.1); g.lineTo(mx + rw, -0.1); g.moveTo(tx, -0.3); g.lineTo(mx + rw, -0.3); g.stroke();

  // výstražná světla a plot vpředu
  g.strokeStyle = '#5a5f66';
  g.lineWidth = Math.max(lw * 0.8, 0.015);
  g.beginPath();
  g.moveTo(-0.62, 0.3); g.lineTo(-0.3, 0.62); g.moveTo(0.62, 0.3); g.lineTo(0.42, 0.62);
  for (const [x, y] of [[-0.62, 0.3], [-0.46, 0.46], [-0.3, 0.62], [0.62, 0.3], [0.52, 0.46], [0.42, 0.62]]) { g.moveTo(x, y); g.lineTo(x, y - 0.08); }
  g.stroke();
}

// ------------------------------------------------------------------ přístav

function drawPort(g, color, lw) {
  const water = '#4f8fc9';
  pedestal(g, color, '#cdb98b', lw, () => {
    // moře v přední části podstavce s písčitým břehem
    const shore = () => { g.moveTo(-1, 0.3); g.quadraticCurveTo(-0.3, 0.1, 0.1, 0.16); g.quadraticCurveTo(0.5, 0.22, 1, 0.02); };
    g.fillStyle = '#e3cf98';
    g.beginPath(); shore(); g.lineTo(1, 1); g.lineTo(-1, 1); g.closePath(); g.fill();
    g.fillStyle = water;
    g.save(); g.translate(0, 0.06);
    g.beginPath(); shore(); g.lineTo(1, 1); g.lineTo(-1, 1); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 0.02;
    g.lineCap = 'round';
    g.beginPath();
    for (const [x, y] of [[-0.5, 0.5], [-0.15, 0.72], [0.55, 0.42], [0.3, 0.75], [-0.6, 0.72]]) {
      g.moveTo(x - 0.07, y); g.quadraticCurveTo(x - 0.035, y - 0.025, x, y); g.quadraticCurveTo(x + 0.035, y + 0.025, x + 0.07, y);
    }
    g.stroke();
  });
  // bok podstavce pod vodou modře
  g.save();
  hexPath(g, BASE, DEPTH);
  g.clip();
  g.fillStyle = shade(water, 0.6);
  g.beginPath(); g.moveTo(-1, 0.5); g.lineTo(1, 0.3); g.lineTo(1, 1); g.lineTo(-1, 1); g.closePath(); g.fill();
  g.restore();
  hexPath(g, BASE);
  g.save(); g.clip();
  g.fillStyle = water;
  g.beginPath(); g.moveTo(-1, 0.5); g.quadraticCurveTo(-0.3, 0.26, 0.1, 0.32); g.quadraticCurveTo(0.5, 0.38, 1, 0.18); g.lineTo(1, 1); g.lineTo(-1, 1); g.closePath(); g.fill();
  g.restore();
  g.strokeStyle = mix(water, color, 0.6);
  g.lineWidth = Math.max(lw, 0.04);
  hexPath(g, BASE - 0.02);
  g.stroke();

  // sklad se střechou v barvě vlastníka
  const roof = mix('#b9492f', color, 0.65);
  house(g, { x: -0.3, y: 0.02, w: 0.42, h: 0.2, r: 0.16, d: 0.26, wall: '#d9b98a', tone: 1, noDoor: true }, roof, lw);
  g.fillStyle = '#6b4426';
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.rect(-0.38, -0.12, 0.16, 0.14); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(-0.3, -0.12); g.lineTo(-0.3, 0.02); g.stroke();

  // jeřáb: sloup, rameno nad vodou, lano s nákladem
  const cx = 0.36, cy = 0.04;
  g.strokeStyle = OUT;
  g.lineWidth = Math.max(lw * 2.6, 0.05);
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 0.5); g.lineTo(cx - 0.3, cy - 0.38); g.moveTo(cx, cy - 0.5); g.lineTo(cx + 0.14, cy - 0.44); g.stroke();
  g.strokeStyle = '#e5a13a';
  g.lineWidth = Math.max(lw * 1.4, 0.028);
  g.stroke();
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.moveTo(cx - 0.27, cy - 0.39); g.lineTo(cx - 0.27, cy - 0.2); g.stroke();
  crate(g, cx - 0.27, cy - 0.12, 0.08, lw);
  g.fillStyle = '#7f93a8';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath(); g.rect(cx + 0.1, cy - 0.46, 0.07, 0.07); g.fill(); g.stroke();

  // molo do moře
  const px = -0.02, py0 = 0.12, py1 = 0.66, pw = 0.13;
  g.fillStyle = '#5a3b22';
  for (const yy of [0.34, 0.5, 0.64]) { g.beginPath(); g.rect(px - pw / 2 - 0.01, yy, 0.03, 0.06); g.rect(px + pw / 2 - 0.02, yy, 0.03, 0.06); g.fill(); g.stroke(); }
  g.fillStyle = '#b8895a';
  g.beginPath(); g.rect(px - pw / 2, py0, pw, py1 - py0); g.fill(); g.stroke();
  g.strokeStyle = shade('#b8895a', 0.65);
  g.lineWidth = lw * 0.5;
  g.beginPath();
  for (let yy = py0 + 0.05; yy < py1; yy += 0.05) { g.moveTo(px - pw / 2, yy); g.lineTo(px + pw / 2, yy); }
  g.stroke();
  crate(g, -0.4, 0.2, 0.08, lw);
  crate(g, -0.3, 0.24, 0.065, lw);

  // loďka u mola s plachtou v barvě vlastníka
  const bx = 0.32, by = 0.5;
  g.fillStyle = 'rgba(0,20,40,0.25)';
  g.beginPath(); g.ellipse(bx + 0.02, by + 0.05, 0.22, 0.05, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#7a4c28';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath(); g.moveTo(bx - 0.2, by - 0.05); g.lineTo(bx + 0.22, by - 0.05); g.quadraticCurveTo(bx + 0.16, by + 0.06, bx + 0.08, by + 0.06); g.lineTo(bx - 0.12, by + 0.06); g.quadraticCurveTo(bx - 0.19, by + 0.03, bx - 0.2, by - 0.05); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = color;
  g.beginPath(); g.rect(bx - 0.19, by - 0.04, 0.4, 0.025); g.fill();
  g.beginPath(); g.moveTo(bx, by - 0.05); g.lineTo(bx, by - 0.42); g.stroke();
  g.fillStyle = '#f6f1e4';
  poly(g, [[bx + 0.02, by - 0.4], [bx + 0.17, by - 0.1], [bx + 0.02, by - 0.1]]);
  g.fillStyle = color;
  poly(g, [[bx - 0.02, by - 0.36], [bx - 0.02, by - 0.1], [bx - 0.15, by - 0.1]]);
}

// ------------------------------------------------------------------ továrna

const FACTORY_CHIMNEY = { x: -0.4, y: -0.12, r: 0.065, h: 0.6 };

function drawFactory(g, color, lw) {
  pedestal(g, color, '#b4ad9f', lw, () => {
    road(g, '#cfc8b8', 0.14, () => { g.moveTo(0.1, 1); g.lineTo(0.06, 0.35); });
    // koleje vpravo
    g.strokeStyle = '#6d6458';
    g.lineWidth = 0.018;
    g.beginPath(); g.moveTo(0.4, 1); g.lineTo(0.9, 0.2); g.moveTo(0.5, 1); g.lineTo(1, 0.25); g.stroke();
  });
  // komín (pruhovaný) a nádrže vzadu
  const ch = FACTORY_CHIMNEY;
  cylinder(g, ch.x, ch.y, ch.r, ch.h, '#b5583c', lw);
  g.fillStyle = '#e9e4da';
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  for (const yy of [0.12, 0.32]) { g.beginPath(); g.rect(ch.x - ch.r, ch.y - ch.h + yy, ch.r * 2, 0.04); g.fill(); g.stroke(); }
  g.fillStyle = '#2b2d31';
  g.beginPath(); g.ellipse(ch.x, ch.y - ch.h, ch.r * 0.6, ch.r * 0.25, 0, 0, Math.PI * 2); g.fill();
  cylinder(g, 0.4, -0.22, 0.1, 0.2, '#b8c0ca', lw);
  cylinder(g, 0.58, -0.08, 0.08, 0.16, '#b8c0ca', lw);

  // hala se šedovou (pilovou) střechou
  const brick = '#b5583c';
  const hall = { x: -0.04, y: 0.36, w: 0.72, h: 0.24, d: 0.3 };
  const [dx, dy] = depth(hall.d);
  const L = hall.x - hall.w / 2, R = hall.x + hall.w / 2, T = hall.y - hall.h;
  castShadow(g, R, hall.y, dx, dy, 0.18);
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  g.fillStyle = shade(brick, 0.75);
  poly(g, [[R, hall.y], [R + dx, hall.y + dy], [R + dx, T + dy], [R, T]]);
  const n = 3, tw = hall.w / n, th = 0.11;
  const roof = mix('#5d6672', color, 0.45);
  for (let k = 0; k < n; k++) {
    const x0 = L + k * tw, x1 = x0 + tw;
    // šikmá plocha střechy a prosklená svislá strana zubu
    g.fillStyle = roof;
    poly(g, [[x0, T], [x1, T - th], [x1 + dx, T - th + dy], [x0 + dx, T + dy]]);
    g.fillStyle = '#9cc6e8';
    poly(g, [[x1, T], [x1, T - th], [x1 + dx, T - th + dy], [x1 + dx, T + dy]]);
    g.fillStyle = brick;
    poly(g, [[x0, T], [x1, T], [x1, T - th]]);
  }
  g.fillStyle = brick;
  poly(g, [[L, hall.y], [R, hall.y], [R, T], [L, T]]);
  // okna a vrata
  g.fillStyle = '#ffd36b';
  g.lineWidth = lw * 0.7;
  for (const x of [L + 0.05, L + 0.15, R - 0.2, R - 0.1]) { g.beginPath(); g.rect(x, T + 0.05, 0.06, 0.07); g.fill(); g.stroke(); }
  g.fillStyle = '#5d6672';
  g.beginPath(); g.rect(hall.x - 0.07, hall.y - 0.15, 0.14, 0.15); g.fill(); g.stroke();
  g.strokeStyle = shade('#5d6672', 0.7);
  g.beginPath();
  for (let yy = hall.y - 0.12; yy < hall.y; yy += 0.03) { g.moveTo(hall.x - 0.07, yy); g.lineTo(hall.x + 0.07, yy); }
  g.stroke();
  // pruh v barvě vlastníka pod střechou
  g.fillStyle = color;
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.rect(L, T + 0.005, hall.w, 0.025); g.fill(); g.stroke();
  crate(g, 0.44, 0.5, 0.08, lw);
  crate(g, 0.54, 0.54, 0.065, lw);
  crate(g, -0.52, 0.5, 0.07, lw);
}

// ------------------------------------------------------------------ zlatý důl (zajímavé místo)

/** Barva podstavce u neobsazeného místa (bez vlajky) */
export const SITE_NEUTRAL = '#d4a72c';
const GOLD = '#f3c26b';

/** Hroudy zlata: kolečka s odleskem */
function nuggets(g, pts, lw) {
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  for (const [x, y, r] of pts) {
    g.fillStyle = GOLD;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#fff3d0';
    g.lineWidth = lw * 0.6;
    g.beginPath(); g.arc(x, y, r * 0.55, Math.PI * 1.05, Math.PI * 1.55); g.stroke();
    g.strokeStyle = OUT;
    g.lineWidth = lw * 0.7;
  }
}

function drawMine(g, color, lw) {
  const rock = '#9a8f86';
  pedestal(g, color, '#c2ad80', lw, () => {
    // koleje ze štoly dopředu
    g.strokeStyle = '#6b4a2a';
    g.lineWidth = 0.035;
    g.beginPath();
    for (let y = 0.24; y < 1; y += 0.09) { const w = 0.1 + (y - 0.2) * 0.12; g.moveTo(0.02 - w, y); g.lineTo(0.02 + w + 0.02, y); }
    g.stroke();
    g.strokeStyle = '#4a4f57';
    g.lineWidth = 0.022;
    g.beginPath(); g.moveTo(-0.05, 0.2); g.lineTo(-0.12, 1); g.moveTo(0.09, 0.2); g.lineTo(0.18, 1); g.stroke();
  });

  // skalnatý kopec
  const hill = () => {
    g.beginPath();
    g.moveTo(-0.74, 0.16);
    g.quadraticCurveTo(-0.7, -0.2, -0.42, -0.38);
    g.quadraticCurveTo(-0.28, -0.66, -0.06, -0.62);
    g.quadraticCurveTo(0.12, -0.7, 0.26, -0.5);
    g.quadraticCurveTo(0.62, -0.36, 0.74, 0.12);
    g.quadraticCurveTo(0, 0.24, -0.74, 0.16);
    g.closePath();
  };
  g.fillStyle = SHADOW;
  g.save(); g.translate(0.08, 0.04); hill(); g.fill(); g.restore();
  const grad = g.createLinearGradient(-0.6, -0.6, 0.6, 0.2);
  grad.addColorStop(0, shade(rock, 1.15)); grad.addColorStop(0.55, rock); grad.addColorStop(1, shade(rock, 0.72));
  g.fillStyle = grad;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  hill(); g.fill(); g.stroke();
  g.save();
  hill(); g.clip();
  // vrstvy skály a zlaté žíly
  g.strokeStyle = shade(rock, 0.75);
  g.lineWidth = lw * 0.7;
  g.beginPath();
  g.moveTo(-0.6, -0.12); g.quadraticCurveTo(-0.3, -0.2, -0.12, -0.14);
  g.moveTo(0.3, -0.3); g.quadraticCurveTo(0.5, -0.22, 0.64, -0.04);
  g.moveTo(-0.36, -0.42); g.quadraticCurveTo(-0.2, -0.46, -0.04, -0.4);
  g.stroke();
  g.strokeStyle = '#c2b8ae';
  g.lineWidth = lw * 0.9;
  g.beginPath(); g.moveTo(-0.5, -0.3); g.quadraticCurveTo(-0.35, -0.5, -0.12, -0.56); g.stroke();
  g.restore();
  // zlato vrostlé ve skále
  nuggets(g, [[-0.5, -0.04, 0.04], [-0.42, -0.1, 0.03], [-0.36, -0.03, 0.035], [0.4, -0.16, 0.04], [0.49, -0.1, 0.032], [0.14, -0.42, 0.035], [0.22, -0.36, 0.028]], lw);

  // štola s dřevěným rámem
  const ex = 0.02, ey = 0.2, ew = 0.17, eh = 0.32;
  g.fillStyle = '#231d1a';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath();
  g.moveTo(ex - ew, ey); g.lineTo(ex - ew, ey - eh + ew); g.arc(ex, ey - eh + ew, ew, Math.PI, 0); g.lineTo(ex + ew, ey);
  g.closePath(); g.fill(); g.stroke();
  const beam = (pts, w) => {
    g.lineCap = 'round';
    g.strokeStyle = OUT; g.lineWidth = w + lw * 2;
    g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.stroke();
    g.strokeStyle = '#a8703c'; g.lineWidth = w;
    g.stroke();
  };
  beam([[ex - ew, ey], [ex - ew, ey - eh]], 0.05);
  beam([[ex + ew, ey], [ex + ew, ey - eh]], 0.05);
  beam([[ex - ew - 0.05, ey - eh], [ex + ew + 0.05, ey - eh]], 0.055);
  // lucerna na rámu
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.moveTo(ex + ew + 0.03, ey - eh); g.lineTo(ex + ew + 0.03, ey - eh + 0.05); g.stroke();
  g.fillStyle = '#ffd36b';
  g.beginPath(); g.rect(ex + ew + 0.005, ey - eh + 0.05, 0.05, 0.06); g.fill(); g.stroke();

  // vlajka vlastníka na vrcholu
  if (color !== SITE_NEUTRAL) flag(g, -0.08, -0.6, 0.2, color, lw);

  // hromada zlata vlevo a vozík na kolejích
  g.fillStyle = SHADOW;
  g.beginPath(); g.ellipse(-0.36, 0.5, 0.2, 0.06, 0, 0, Math.PI * 2); g.fill();
  nuggets(g, [[-0.48, 0.47, 0.055], [-0.38, 0.49, 0.06], [-0.27, 0.47, 0.05], [-0.43, 0.41, 0.05], [-0.33, 0.41, 0.055], [-0.38, 0.35, 0.05]], lw);

  const cx = 0.06, cy = 0.56, cw = 0.32, ch = 0.16;
  g.fillStyle = SHADOW;
  g.beginPath(); g.ellipse(cx + 0.06, cy + 0.06, cw * 0.65, 0.05, 0, 0, Math.PI * 2); g.fill();
  nuggets(g, [[cx - 0.09, cy - ch, 0.05], [cx, cy - ch - 0.02, 0.055], [cx + 0.09, cy - ch, 0.05], [cx - 0.04, cy - ch - 0.06, 0.045], [cx + 0.05, cy - ch - 0.06, 0.045]], lw);
  g.fillStyle = '#7a6a5a';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  poly(g, [[cx - cw / 2, cy - ch], [cx + cw / 2, cy - ch], [cx + cw / 2 - 0.04, cy], [cx - cw / 2 + 0.04, cy]]);
  g.strokeStyle = shade('#7a6a5a', 0.6);
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.moveTo(cx - cw / 2 + 0.02, cy - ch * 0.5); g.lineTo(cx + cw / 2 - 0.02, cy - ch * 0.5); g.stroke();
  g.fillStyle = '#3a3f47';
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  for (const wx of [cx - 0.09, cx + 0.09]) { g.beginPath(); g.arc(wx, cy + 0.01, 0.04, 0, Math.PI * 2); g.fill(); g.stroke(); }

  // krumpáč opřený o kopec
  g.lineCap = 'round';
  g.strokeStyle = OUT; g.lineWidth = 0.05;
  g.beginPath(); g.moveTo(0.44, 0.34); g.lineTo(0.56, 0.04); g.stroke();
  g.strokeStyle = '#a8703c'; g.lineWidth = 0.028; g.stroke();
  g.strokeStyle = OUT; g.lineWidth = 0.055;
  g.beginPath(); g.moveTo(0.44, 0.0); g.quadraticCurveTo(0.56, 0.0, 0.66, 0.1); g.stroke();
  g.strokeStyle = '#aab4c0'; g.lineWidth = 0.03; g.stroke();
}

// ------------------------------------------------------------------ svatyně (zajímavé místo)

const TORII = '#d9443a';

/** Kamenná lucerna (tóró) se svítícím okénkem */
function lantern(g, x, y, lw) {
  const stone = '#b9b4aa';
  g.fillStyle = SHADOW;
  g.beginPath(); g.ellipse(x + 0.04, y + 0.01, 0.07, 0.025, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.8;
  g.fillStyle = stone;
  poly(g, [[x - 0.05, y], [x + 0.05, y], [x + 0.04, y - 0.03], [x - 0.04, y - 0.03]]);
  poly(g, [[x - 0.018, y - 0.03], [x + 0.018, y - 0.03], [x + 0.018, y - 0.11], [x - 0.018, y - 0.11]]);
  poly(g, [[x - 0.045, y - 0.11], [x + 0.045, y - 0.11], [x + 0.045, y - 0.125], [x - 0.045, y - 0.125]]);
  g.fillStyle = '#ffd36b';
  poly(g, [[x - 0.035, y - 0.125], [x + 0.035, y - 0.125], [x + 0.035, y - 0.18], [x - 0.035, y - 0.18]]);
  g.fillStyle = shade(stone, 0.85);
  poly(g, [[x - 0.07, y - 0.18], [x + 0.07, y - 0.18], [x + 0.02, y - 0.22], [x - 0.02, y - 0.22]]);
}

/** Sakura: kmen a růžová koruna z několika kruhů */
function sakura(g, x, y, r, lw) {
  g.fillStyle = 'rgba(30,22,8,0.28)';
  g.beginPath(); g.ellipse(x + r * 0.6, y + 0.01, r * 1.2, r * 0.4, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = '#5a3b2a';
  poly(g, [[x - r * 0.15, y], [x + r * 0.15, y], [x + r * 0.08, y - r * 1.1], [x - r * 0.08, y - r * 1.1]]);
  const blobs = [[0, -1.6, 0.75], [-0.6, -1.3, 0.6], [0.6, -1.35, 0.6], [-0.3, -2.0, 0.55], [0.35, -1.95, 0.55]];
  g.fillStyle = '#f1a7c0';
  g.beginPath();
  for (const [bx, by, br] of blobs) { g.moveTo(x + bx * r + br * r, y + by * r); g.arc(x + bx * r, y + by * r, br * r, 0, Math.PI * 2); }
  g.fill(); g.stroke();
  g.fill();
  g.fillStyle = '#fbd3e0';
  for (const [bx, by, br] of blobs.slice(3)) { g.beginPath(); g.arc(x + bx * r - br * r * 0.25, y + by * r - br * r * 0.25, br * r * 0.45, 0, Math.PI * 2); g.fill(); }
}

function drawShrine(g, color, lw) {
  pedestal(g, color, '#b4bf86', lw, () => {
    // kamenná cesta od kraje k chrámu
    g.fillStyle = '#d6d1c4';
    g.strokeStyle = 'rgba(60,55,45,0.35)';
    g.lineWidth = 0.012;
    for (let k = 0; k < 7; k++) {
      const y = 0.9 - k * 0.11, w = 0.13 - k * 0.006;
      g.beginPath(); g.ellipse(Math.sin(k * 1.7) * 0.015, y, w, 0.04, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  });
  sakura(g, -0.52, 0.06, 0.15, lw);
  tree(g, { x: 0.58, y: 0.0, r: 0.09 }, lw);

  // chrám: dřevěná stavba na kamenné podezdívce, prohnutá střecha v tónu vlastníka
  const roof = mix('#3d4552', color, 0.4);
  const hy = -0.1;
  box(g, { x: 0.02, y: hy + 0.05, w: 0.5, h: 0.05, d: 0.2 }, '#b9b4aa', lw * 0.7);
  const hall = box(g, { x: 0.02, y: hy, w: 0.4, h: 0.17, d: 0.14 }, '#f2e8d4', lw, '#f2e8d4', '#c9bfa8');
  g.strokeStyle = '#7a3b2a';
  g.lineWidth = Math.max(lw * 1.2, 0.025);
  g.beginPath();
  for (const x of [hall.L + 0.01, hall.L + 0.14, hall.R - 0.14, hall.R - 0.01]) { g.moveTo(x, hy); g.lineTo(x, hall.T); }
  g.moveTo(hall.L, hall.T + 0.02); g.lineTo(hall.R, hall.T + 0.02);
  g.stroke();
  g.fillStyle = '#7a3b2a';
  g.beginPath(); g.rect(-0.06, hall.T + 0.05, 0.16, 0.12); g.fill();
  g.fillStyle = '#ffd36b';
  g.beginPath(); g.rect(-0.04, hall.T + 0.07, 0.05, 0.05); g.rect(0.03, hall.T + 0.07, 0.05, 0.05); g.fill();
  // střecha: zadní plocha, čelní lichoběžník s vytaženými rohy
  const { L, R, T, dx, dy } = hall;
  const e = 0.09, ry = T - 0.2;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = shade(roof, 0.85);
  poly(g, [[R + e + 0.02, T - 0.03], [R + e + 0.02 + dx, T - 0.03 + dy], [R - 0.08 + dx, ry + dy], [R - 0.08, ry]]);
  g.fillStyle = roof;
  g.beginPath();
  g.moveTo(L - e - 0.02, T - 0.03);
  g.quadraticCurveTo(L - e + 0.04, T + 0.03, L + 0.04, T + 0.02);
  g.lineTo(R - 0.04, T + 0.02);
  g.quadraticCurveTo(R + e - 0.04, T + 0.03, R + e + 0.02, T - 0.03);
  g.quadraticCurveTo(R - 0.02, T - 0.06, R - 0.08, ry);
  g.lineTo(L + 0.08, ry);
  g.quadraticCurveTo(L + 0.02, T - 0.06, L - e - 0.02, T - 0.03);
  g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = shade(roof, 0.7);
  g.lineWidth = lw * 0.6;
  g.beginPath();
  for (let k = 1; k < 6; k++) { const x = L + 0.08 + (R - L - 0.16) * k / 6; g.moveTo(x, ry); g.lineTo(L + (R - L) * k / 6, T + 0.02); }
  g.stroke();
  g.strokeStyle = OUT;
  g.lineWidth = Math.max(lw * 1.6, 0.03);
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(L + 0.08, ry); g.lineTo(R - 0.08, ry); g.stroke();

  // prapor vlastníka u cesty
  if (color !== SITE_NEUTRAL) {
    const bx = 0.3, by = 0.3;
    g.strokeStyle = OUT;
    g.lineWidth = lw;
    g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, by - 0.42); g.moveTo(bx, by - 0.4); g.lineTo(bx + 0.1, by - 0.4); g.stroke();
    g.fillStyle = color;
    poly(g, [[bx + 0.01, by - 0.39], [bx + 0.1, by - 0.39], [bx + 0.1, by - 0.13], [bx + 0.055, by - 0.17], [bx + 0.01, by - 0.13]]);
  }
  lantern(g, -0.36, 0.36, lw);
  lantern(g, 0.42, 0.42, lw);

  // brána torii přes cestu
  const tx = 0, ty = 0.58, half = 0.17, th = 0.34;
  g.fillStyle = SHADOW;
  g.beginPath(); g.ellipse(tx + 0.06, ty + 0.02, 0.28, 0.04, 0, 0, Math.PI * 2); g.fill();
  const beam = (pts, w, fill) => {
    g.lineCap = 'butt';
    g.strokeStyle = OUT; g.lineWidth = w + lw * 2;
    g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.stroke();
    g.strokeStyle = fill; g.lineWidth = w;
    g.stroke();
  };
  beam([[tx - half, ty], [tx - half + 0.02, ty - th]], 0.045, TORII);
  beam([[tx + half, ty], [tx + half - 0.02, ty - th]], 0.045, TORII);
  beam([[tx - half - 0.07, ty - th + 0.1], [tx + half + 0.07, ty - th + 0.1]], 0.035, TORII);
  g.fillStyle = TORII;
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.beginPath();
  g.moveTo(tx - half - 0.13, ty - th - 0.04);
  g.quadraticCurveTo(tx, ty - th + 0.02, tx + half + 0.13, ty - th - 0.04);
  g.lineTo(tx + half + 0.11, ty - th + 0.03);
  g.quadraticCurveTo(tx, ty - th + 0.07, tx - half - 0.11, ty - th + 0.03);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#2c2630';
  g.beginPath();
  g.moveTo(tx - half - 0.14, ty - th - 0.07);
  g.quadraticCurveTo(tx, ty - th - 0.01, tx + half + 0.14, ty - th - 0.07);
  g.lineTo(tx + half + 0.13, ty - th - 0.035);
  g.quadraticCurveTo(tx, ty - th + 0.025, tx - half - 0.13, ty - th - 0.035);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#f3c26b';
  g.beginPath(); g.rect(tx - 0.035, ty - th + 0.02, 0.07, 0.07); g.fill(); g.stroke();
}

// ------------------------------------------------------------------ průsmyk (zajímavé místo)

/** Hora se světlou a stinnou stranou a sněhovou čepicí */
function peak(g, x0, x1, px, py, base, rock, lw) {
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  const mid = px + (x1 - px) * 0.15;
  g.fillStyle = shade(rock, 1.1);
  poly(g, [[x0, base], [px, py], [mid, base]]);
  g.fillStyle = shade(rock, 0.78);
  poly(g, [[mid, base], [px, py], [x1, base]]);
  // sníh: kopíruje svahy do třetiny výšky, spodní okraj zubatý
  const k = 0.32, h = base - py;
  const lx = px + (x0 - px) * k, rx = px + (x1 - px) * k, sy = py + h * k;
  g.fillStyle = '#f4f6f9';
  g.beginPath();
  g.moveTo(px, py); g.lineTo(rx, sy);
  g.lineTo(rx - (rx - px) * 0.3, sy - h * 0.06); g.lineTo(px + (rx - px) * 0.35, sy + h * 0.04);
  g.lineTo(px - (px - lx) * 0.2, sy - h * 0.07); g.lineTo(lx + (px - lx) * 0.3, sy + h * 0.03); g.lineTo(lx, sy);
  g.closePath(); g.fill(); g.stroke();
}

/** Jehličnatý strom */
function pine(g, x, y, r, lw) {
  g.fillStyle = 'rgba(30,22,8,0.28)';
  g.beginPath(); g.ellipse(x + r * 0.6, y + 0.01, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = '#6b4a2a';
  g.beginPath(); g.rect(x - r * 0.12, y - r * 0.5, r * 0.24, r * 0.5); g.fill(); g.stroke();
  g.fillStyle = '#3f7a46';
  poly(g, [[x - r * 0.75, y - r * 0.4], [x + r * 0.75, y - r * 0.4], [x, y - r * 1.6]]);
  g.fillStyle = '#4f9254';
  poly(g, [[x - r * 0.55, y - r * 1.0], [x + r * 0.55, y - r * 1.0], [x, y - r * 2.1]]);
}

/** Dřevěná strážní věž s jehlanovou stříškou */
function watchtower(g, x, y, roof, lw) {
  const t = box(g, { x, y, w: 0.13, h: 0.26, d: 0.1 }, '#a8703c', lw);
  g.strokeStyle = shade('#a8703c', 0.6);
  g.lineWidth = lw * 0.6;
  g.beginPath(); g.moveTo(t.L, y); g.lineTo(t.R, t.T + 0.08); g.moveTo(t.R, y); g.lineTo(t.L, t.T + 0.08); g.stroke();
  g.fillStyle = '#2c2a33';
  g.strokeStyle = OUT;
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.rect(x - 0.035, t.T + 0.025, 0.07, 0.04); g.fill(); g.stroke();
  const ax = x + t.dx / 2, ay = t.T - 0.12 + t.dy / 2;
  g.lineWidth = lw;
  g.fillStyle = shade(roof, 0.75);
  poly(g, [[t.R + 0.02, t.T + 0.01], [t.R + t.dx + 0.02, t.T + t.dy + 0.01], [ax, ay]]);
  g.fillStyle = roof;
  poly(g, [[t.L - 0.02, t.T + 0.01], [t.R + 0.02, t.T + 0.01], [ax, ay]]);
  return [ax, ay];
}

function drawPass(g, color, lw) {
  const rock = '#8f8781';
  pedestal(g, color, '#b9ab8e', lw, () => {
    // klikatá cesta soutěskou
    road(g, '#e6d3a2', 0.12, () => { g.moveTo(0.06, 1); g.quadraticCurveTo(0.2, 0.62, 0.0, 0.42); g.quadraticCurveTo(-0.14, 0.24, 0.02, 0.0); });
  });
  // vzdálený hřbet v soutěsce
  peak(g, -0.32, 0.36, 0.04, -0.48, 0.02, shade(rock, 0.88), lw);
  peak(g, -0.82, -0.04, -0.4, -0.7, 0.24, rock, lw);
  peak(g, 0.06, 0.82, 0.44, -0.56, 0.2, rock, lw);
  pine(g, -0.66, 0.3, 0.09, lw);
  pine(g, -0.52, 0.36, 0.08, lw);
  pine(g, 0.66, 0.3, 0.085, lw);

  // strážní brána přes cestu: dvě věže a závora
  const roof = mix('#b9492f', color, 0.65);
  watchtower(g, -0.18, 0.3, roof, lw);
  const [fx, fy] = watchtower(g, 0.22, 0.3, roof, lw);
  g.lineCap = 'round';
  g.strokeStyle = OUT; g.lineWidth = 0.05;
  g.beginPath(); g.moveTo(-0.1, 0.2); g.lineTo(0.15, 0.2); g.stroke();
  g.strokeStyle = '#e8e2d6'; g.lineWidth = 0.028; g.stroke();
  g.strokeStyle = '#d9443a'; g.setLineDash([0.04, 0.04]); g.stroke(); g.setLineDash([]);
  if (color !== SITE_NEUTRAL) flag(g, fx, fy, 0.16, color, lw);

  // balvany u cesty
  g.strokeStyle = OUT;
  g.lineWidth = lw;
  g.fillStyle = shade(rock, 0.95);
  for (const [x, y, r] of [[-0.34, 0.62, 0.06], [0.36, 0.66, 0.05], [0.28, 0.72, 0.035]]) {
    g.beginPath(); g.ellipse(x, y - r * 0.5, r, r * 0.7, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  }
}

// ------------------------------------------------------------------ veřejné API

const SCENES = {
  city: { n: CITY_VARIANTS, draw: (g, v, c, lw) => drawCity(g, v, c, lw), fx: (v) => CITY[v].fx },
  fort: { n: 1, draw: (g, v, c, lw) => drawFort(g, c, lw), fx: () => NO_FX },
  silo: { n: 1, draw: (g, v, c, lw) => drawSilo(g, c, lw), fx: () => ({ smoke: [], lights: [{ x: 0.29, y: -0.54 }] }) },
  port: { n: 1, draw: (g, v, c, lw) => drawPort(g, c, lw), fx: () => NO_FX },
  factory: {
    n: 1, draw: (g, v, c, lw) => drawFactory(g, c, lw),
    fx: () => ({ smoke: [{ x: FACTORY_CHIMNEY.x, y: FACTORY_CHIMNEY.y - FACTORY_CHIMNEY.h - 0.02, s: 1.5, dark: true }], lights: [] }),
  },
  shrine: { n: 1, draw: (g, v, c, lw) => drawShrine(g, c, lw), fx: () => NO_FX },
  pass: { n: 1, draw: (g, v, c, lw) => drawPass(g, c, lw), fx: () => NO_FX },
  mine: {
    n: 1, draw: (g, v, c, lw) => drawMine(g, c, lw),
    fx: () => ({ smoke: [], lights: [], glints: [{ x: -0.38, y: 0.36 }, { x: 0.02, y: 0.34 }, { x: -0.44, y: -0.06 }, { x: 0.46, y: -0.17 }] }),
  },
};
const NO_FX = { smoke: [], lights: [] };

/** Počet variant scény, nebo 0, když typ budovy scénu nemá */
export const sceneVariants = (type) => SCENES[type]?.n ?? 0;
/** Živé efekty scény: kouř `{ x, y, s, dark }`, blikající světla `{ x, y }` a třpytky na zlatě `{ x, y }` */
export const sceneFx = (type, v) => SCENES[type].fx(v);

/** Plátno se scénou; `b` = pixelů na poloměr hexu. */
export function sceneSprite(type, v, color, b) {
  const B = SCENE_BOX;
  const c = document.createElement('canvas');
  c.width = Math.ceil((B.x1 - B.x0) * b);
  c.height = Math.ceil((B.y1 - B.y0) * b);
  const g = c.getContext('2d');
  g.setTransform(b, 0, 0, b, -B.x0 * b, -B.y0 * b);
  // pojistka: nic nesmí přes hranu hexu
  hexPath(g, 0.99);
  g.clip();
  SCENES[type].draw(g, v, color, Math.max(0.03, 0.9 / b));
  return c;
}
