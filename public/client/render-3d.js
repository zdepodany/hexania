// Pokus: pevnosti, města, hradby pásem základen a prapory ve skutečném 3D přes three.js.
// Kamera zůstává stejná jako ve 2D: šikmá (oblique) projekce, kde světový bod (x, y, výška z) leží na obrazovce
// v (x, y − z), takže modely sedí přesně tam, kde je kreslilo „nalhané 3D“. Navíc je tu opravdové světlo a stíny.
// Souřadnice three.js: X = x, Y = −y (sever nahoru, pravotočivá soustava), Z = výška.
import * as THREE from 'three';
import { BUILDINGS, isCityId } from '/shared/rules.js';
import {
  S, WALL_H, MERLON_H, WALL_3D_ZOOM, POLE_H, FLAG_W, FLAG_H, WALL_TOP, MERLON_TOP,
  KEEP_RO, KEEP_RI, KEEP_WALL_H, TOWER_R, TOWER_H, ROOF_H, DONJON_W, DONJON_H, hash, mixHex,
  CITY_ROOF, CITY_ROOF_MIX, HOUSE_ROOF, CHURCH_H, STEEPLE_W, STEEPLE_H, STEEPLE_ROOF,
} from './render.js';

const CORNERS = Array.from({ length: 6 }, (_, k) => {
  const a = (Math.PI / 180) * (60 * k - 30);
  return [S * Math.cos(a), S * Math.sin(a)];
});
const STONE_SIDE = '#d6ccb6'; // boky kamene; tmavší odstíny dodá světlo
const LIGHT_DIR = new THREE.Vector3(-0.45, 0.3, 1).normalize(); // ke světlu: zleva shora, stín padá doprava dolů jako ve 2D
const SHADOW_MAP = [4096, 2048];
const FLAG_N = 5; // dílků látky praporu

const col = (hex) => new THREE.Color(hex);
// nízkopolygonová koruna stromu (jednotkový dvacetistěn, trojúhelníky za sebou)
const ICO = new THREE.IcosahedronGeometry(1, 0).getAttribute('position').array;
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Skládá plošně stínované trojúhelníky s barvami vrcholů a obrysové úsečky do jedné geometrie. */
class Mesher {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.lines = []; }

  /** Trojúhelník z bodů [X, Y, Z]; když je `out` zadané, otočí se tak, aby normála mířila jeho směrem. */
  tri(a, b, c, color, out = null) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (out && n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) { [b, c] = [c, b]; n = n.map((x) => -x); }
    const len = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0] / len, n[1] / len, n[2] / len);
      this.col.push(color.r, color.g, color.b);
    }
  }

  /** Konvexní mnohoúhelník jako vějíř trojúhelníků. */
  poly(pts, color, out = null) {
    for (let k = 1; k + 1 < pts.length; k++) this.tri(pts[0], pts[k], pts[k + 1], color, out);
  }

  edge(a, b) { this.lines.push(a[0], a[1], a[2], b[0], b[1], b[2]); }

  /** Hranol nad konvexním půdorysem `pts` (herní souřadnice x, y) od výšky `base` do `base + h`. */
  prism(pts, base, h, top, side = top) {
    let q = pts.map((p) => [p[0], -p[1]]);
    let area = 0;
    for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) q = q.reverse(); // proti směru hodinových ručiček zvenku shora
    const z0 = base, z1 = base + h;
    this.poly(q.map(([x, y]) => [x, y, z1]), top);
    for (let k = 0; k < q.length; k++) {
      const a = q[k], b = q[(k + 1) % q.length];
      const a0 = [a[0], a[1], z0], b0 = [b[0], b[1], z0], b1 = [b[0], b[1], z1], a1 = [a[0], a[1], z1];
      this.tri(a0, b0, b1, side);
      this.tri(a0, b1, a1, side);
      this.edge(a1, b1);
      this.edge(a0, b0);
      this.edge(a0, a1);
    }
  }

  /** Jehlan nad konvexním půdorysem `pts` ve výšce `base` (střecha věže). */
  pyramid(pts, base, h, color) {
    const q = pts.map((p) => [p[0], -p[1], base]);
    const c = q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length, base], [0, 0, base]);
    const tip = [c[0], c[1], base + h];
    for (let k = 0; k < q.length; k++) {
      const a = q[k], b = q[(k + 1) % q.length];
      const out = [(a[0] + b[0]) / 2 - c[0], (a[1] + b[1]) / 2 - c[1], h * 0.5];
      this.tri(a, b, tip, color, out);
      this.edge(a, b);
      this.edge(a, tip);
    }
  }

  /** Koruna stromu: dvacetistěn se středem [X, Y, Z] a poloměrem r, mírně zploštělý. */
  blob(c, r, color) {
    for (let k = 0; k < ICO.length; k += 9) {
      const v = [0, 3, 6].map((o) => [c[0] + ICO[k + o] * r, c[1] + ICO[k + o + 1] * r, c[2] + ICO[k + o + 2] * r * 0.85]);
      this.tri(v[0], v[1], v[2], color, [v[0][0] - c[0], v[0][1] - c[1], v[0][2] - c[2]]);
    }
  }

  /** Vodorovná plocha (konvexní, herní souřadnice) ve výšce z. */
  flat(pts, z, color) {
    this.poly(pts.map((p) => [p[0], -p[1], z]), color, [0, 0, 1]);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }

  lineGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.lines, 3));
    return g;
  }
}

/** Pevnost na hexu se středem (x, y): stejné díly jako drawFort3D ve 2D, jen jako skutečná tělesa. */
function addFort(m, i, x, y, owner, flags) {
  const co = (k, r) => [x + (CORNERS[k % 6][0] * r) / S, y + (CORNERS[k % 6][1] * r) / S];
  const hex = (r, cx = x, cy = y) => Array.from({ length: 6 }, (_, k) => [cx + (CORNERS[k][0] * r) / S, cy + (CORNERS[k][1] * r) / S]);
  const stone = col(WALL_TOP), side = col(STONE_SIDE), merlon = col(MERLON_TOP);
  // lem v barvě vlastníka, udusaná zem a dlážděné nádvoří
  const ringIn = hex(KEEP_RO + 0.5), ringOut = hex(KEEP_RO + 1.9);
  for (let k = 0; k < 6; k++) {
    const n = (k + 1) % 6;
    m.flat([ringIn[k], ringOut[k], ringOut[n], ringIn[n]], 0.02, owner);
  }
  m.flat(hex(KEEP_RO + 0.5), 0.03, col('#b6a77f'));
  m.flat(hex(KEEP_RI), 0.05, col('#cdbf98'));

  const trim = TOWER_R / KEEP_RO;
  for (let k = 0; k < 6; k++) {
    const A = co(k, KEEP_RO), B = co(k + 1, KEEP_RO), Ai = co(k, KEEP_RI), Bi = co(k + 1, KEEP_RI);
    m.prism([lerp(A, B, trim), lerp(A, B, 1 - trim), lerp(Ai, Bi, 1 - trim), lerp(Ai, Bi, trim)], 0, KEEP_WALL_H, stone, side);
    for (let n = 1; n < 7; n += 2) {
      const t0 = trim + ((1 - 2 * trim) * n) / 7, t1 = trim + ((1 - 2 * trim) * (n + 1)) / 7;
      const o0 = lerp(A, B, t0), o1 = lerp(A, B, t1), i0 = lerp(Ai, Bi, t0), i1 = lerp(Ai, Bi, t1);
      m.prism([o0, o1, lerp(o1, i1, 0.45), lerp(o0, i0, 0.45)], KEEP_WALL_H, MERLON_H, merlon, side);
    }
    if (k === 2) {
      // brána v levé přední hradbě: tmavý oblouk těsně před vnější stěnou
      const mx = (A[0] + B[0]) / 2 - x, my = (A[1] + B[1]) / 2 - y, ml = Math.hypot(mx, my);
      const off = [(mx / ml) * 0.06, (my / ml) * 0.06];
      const g0 = lerp(A, B, 0.4), g1 = lerp(A, B, 0.6), gh = KEEP_WALL_H * 0.72;
      const P = (p, z) => [p[0] + off[0], -(p[1] + off[1]), z];
      const pts = [P(g0, 0), P(g0, gh * 0.7)];
      for (let s = 1; s < 6; s++) {
        const t = s / 6, mid = lerp(g0, g1, 0.5);
        const bx = (1 - t) ** 2 * g0[0] + 2 * (1 - t) * t * mid[0] + t * t * g1[0];
        const by = (1 - t) ** 2 * g0[1] + 2 * (1 - t) * t * mid[1] + t * t * g1[1];
        pts.push(P([bx, by], (1 - t) ** 2 * gh * 0.7 + 2 * (1 - t) * t * gh * 1.3 + t * t * gh * 0.7));
      }
      pts.push(P(g1, gh * 0.7), P(g1, 0));
      m.poly(pts, col('#3a2a1c'), [mx, -my, 0]);
    }
    const [tx, ty] = co(k, KEEP_RO);
    m.prism(hex(TOWER_R, tx, ty), 0, TOWER_H, stone, side);
    m.prism(hex(TOWER_R + 0.45, tx, ty), TOWER_H, 1, merlon, side); // ochoz
    m.pyramid(hex(TOWER_R + 0.6, tx, ty), TOWER_H + 1, ROOF_H, owner);
  }
  // velitelská věž: čtverec otočený o 45°, s okny, cimbuřím a praporem
  const dx = x, dy = y - 1.2, hw = DONJON_W / 2, c45 = Math.SQRT1_2;
  const rot = (px, py) => [dx + (px - py) * c45, dy + (px + py) * c45];
  const square = (px, py, b) => [rot(px, py), rot(px + b, py), rot(px + b, py + b), rot(px, py + b)];
  const foot = square(-hw, -hw, DONJON_W);
  m.prism(foot, 0, DONJON_H, stone, side);
  const dark = col('#2c2a33');
  for (const [p0, p1] of [[foot[3], foot[2]], [foot[2], foot[1]]]) {
    const mx = (p0[0] + p1[0]) / 2 - dx, my = (p0[1] + p1[1]) / 2 - dy, ml = Math.hypot(mx, my);
    const at = (t, z) => [p0[0] + (p1[0] - p0[0]) * t + (mx / ml) * 0.06, -(p0[1] + (p1[1] - p0[1]) * t + (my / ml) * 0.06), z];
    for (const z of [3, 6.8]) m.poly([at(0.42, z), at(0.58, z), at(0.58, z + 1.5), at(0.42, z + 1.5)], dark, [mx, -my, 0]);
  }
  const b = 1.3;
  for (const [mx, my] of [[-hw, -hw], [-b / 2, -hw], [hw - b, -hw], [hw - b, -b / 2], [hw - b, hw - b], [-b / 2, hw - b], [-hw, hw - b], [-hw, -b / 2]]) {
    m.prism(square(mx, my, b), DONJON_H, MERLON_H, merlon, side);
  }
  flags.push({ x: dx, y: dy, z: DONJON_H, color: owner, ph: hash(i) * 6, k: 0.7 });
}

/**
 * Domek: kvádr otočený o 45° se sedlovou střechou, okny, dveřmi a případně komínem (jako drawHouse3D ve 2D).
 * Místní osa u vede podél hřebene, v napříč; `turn` zrcadlí dům na druhou úhlopříčku.
 */
function addHouse(m, h, cx, cy, roof) {
  const c = Math.SQRT1_2, sg = h.turn ? -1 : 1;
  const G2 = (u, v) => [cx + sg * (u - v) * c, cy + (u + v) * c]; // herní souřadnice
  const W = (u, v, z) => { const [x, y] = G2(u, v); return [x, -y, z]; }; // three.js
  const dir = (u, v, z = 0) => { const a = W(0, 0, 0), b = W(u, v, z); return [b[0] - a[0], b[1] - a[1], z]; };
  const L = h.w / 2, D = h.d / 2, H = h.h, hr = h.roof ?? HOUSE_ROOF;
  const wall = col(h.wall);
  m.prism([G2(-L, -D), G2(L, -D), G2(L, D), G2(-L, D)], 0, H, wall, wall);
  // okna a dveře těsně před stěnou: v = ±D jsou dlouhé stěny, u = ±L krátké
  const win = col('#3a3440'), door = col('#6b4426'), e = 0.06;
  const onLong = (s, t0, t1, z0, z1, color) => {
    const a = (t) => -L + 2 * L * t;
    m.poly([W(a(t0), s * (D + e), z0), W(a(t1), s * (D + e), z0), W(a(t1), s * (D + e), z1), W(a(t0), s * (D + e), z1)], color, dir(0, s));
  };
  const onShort = (s, t0, t1, z0, z1, color) => {
    const b = (t) => -D + 2 * D * t;
    m.poly([W(s * (L + e), b(t0), z0), W(s * (L + e), b(t1), z0), W(s * (L + e), b(t1), z1), W(s * (L + e), b(t0), z1)], color, dir(s, 0));
  };
  const wz = H * 0.42, ww = 0.9 / h.w, wd = 0.9 / h.d;
  for (const s of [1, -1]) {
    for (const t of [0.25, 0.75]) onLong(s, t - ww / 2, t + ww / 2, wz, wz + 0.9, win);
    onShort(s, 0.5 - wd / 2, 0.5 + wd / 2, wz, wz + 0.9, win);
  }
  if (h.door) onLong(1, 0.5 - 0.55 / h.w, 0.5 + 0.55 / h.w, 0, 1.6, door);
  // střecha s přesahem: dvě pole a dva štíty
  const eu = L + 0.35, ev = D + 0.35;
  for (const s of [-1, 1]) {
    const pts = [W(-eu, s * ev, H), W(eu, s * ev, H), W(eu, 0, H + hr), W(-eu, 0, H + hr)];
    m.poly(pts, roof, dir(0, s * hr, ev));
    m.edge(pts[0], pts[1]); m.edge(pts[2], pts[3]); m.edge(pts[0], pts[3]); m.edge(pts[1], pts[2]);
    m.tri(W(s * L, -D, H), W(s * L, D, H), W(s * L, 0, H + hr), wall, dir(s, 0));
  }
  if (!h.chimney) return;
  const cu = L * 0.45, cv = -D * 0.45, base = H + hr * 0.45, top = H + hr + 0.9, q = 0.45;
  m.prism([G2(cu - q, cv - q), G2(cu + q, cv - q), G2(cu + q, cv + q), G2(cu - q, cv + q)], base, top - base, col('#5c4a40'), col('#7a6456'));
}

/** Strom: kmen a nízkopolygonová koruna. */
function addTree(m, x, y, r) {
  const t = 0.35;
  m.prism([[x - t, y - t], [x + t, y - t], [x + t, y + t], [x - t, y + t]], 0, r * 1.2, col('#4a3a28'), col('#4a3a28'));
  m.blob([x, -y, r * 1.6], r, col('#4f8a3c'));
  m.blob([x - r * 0.25, -y + r * 0.1, r * 2.05], r * 0.55, col('#6aa84f'));
}

/** Město: náměstí s lemem v barvě vlastníka a cestami, domky, kostel s věží a stromy (rozvržení z cityLayoutFit). */
function addCity(m, host, i, color) {
  const owner = col(color), roof = col(mixHex(CITY_ROOF, color, CITY_ROOF_MIX));
  const parts = host.cityParts(i);
  const ground = host.cityGround(i, parts);
  for (const [a, b] of ground.ring) {
    // lem v barvě vlastníka: pás šířky 1.4 podél vnější hrany
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / len) * 0.7, ny = ((b[0] - a[0]) / len) * 0.7;
    m.flat([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], 0.02, owner);
  }
  const plaza = col('#d6c9a2');
  for (const pts of [...ground.hex, ...ground.bridge]) m.flat(pts, 0.03, plaza);
  // cesty přes náměstí: lomená čára z kvadratické křivky jako pás šířky 2.4
  const road = col('#c2ae82');
  const strip = (pts) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1], len = Math.hypot(bx - ax, by - ay) || 1;
      const nx = (-(by - ay) / len) * 1.2, ny = ((bx - ax) / len) * 1.2;
      m.flat([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]], 0.05 + k * 0.001, road);
    }
  };
  const quad = (p0, p1, p2) => Array.from({ length: 9 }, (_, k) => {
    const t = k / 8;
    return [0, 1].map((j) => (1 - t) ** 2 * p0[j] + 2 * (1 - t) * t * p1[j] + t * t * p2[j]);
  });
  for (const { h, x, y } of parts) {
    if (h % 2) strip(quad([x - S * 0.8, y + S * 0.3], [x, y - S * 0.05], [x + S * 0.8, y + S * 0.2]));
    else strip(quad([x - S * 0.75, y + S * 0.05], [x + S * 0.1, y + S * 0.35], [x + S * 0.78, y - S * 0.05]));
  }

  for (const part of parts) for (const it of part.items) {
    const cx = part.x + it.x * S, cy = part.y + it.y * S;
    if (it.k === 'tree') { addTree(m, cx, cy, it.r); continue; }
    if (it.k === 'house') { addHouse(m, it, cx, cy, roof); continue; }
    // kostel: vzadu věž (čtverec otočený o 45°) s jehlanovou střechou v barvě vlastníka, před ní loď
    const sx = cx, sy = cy - 4, hw = STEEPLE_W / 2, c45 = Math.SQRT1_2;
    const R = (u, v) => [sx + (u - v) * c45, sy + (u + v) * c45];
    const plaster = col('#f4ecd8');
    const foot = [R(-hw, -hw), R(hw, -hw), R(hw, hw), R(-hw, hw)];
    m.prism(foot, 0, STEEPLE_H, plaster, plaster);
    const dark = col('#3a3440');
    for (const [a, b] of [[foot[3], foot[2]], [foot[2], foot[1]], [foot[0], foot[3]], [foot[1], foot[0]]]) {
      const mx = (a[0] + b[0]) / 2 - sx, my = (a[1] + b[1]) / 2 - sy, ml = Math.hypot(mx, my);
      const at = (t, z) => [a[0] + (b[0] - a[0]) * t + (mx / ml) * 0.06, -(a[1] + (b[1] - a[1]) * t + (my / ml) * 0.06), z];
      m.poly([at(0.35, STEEPLE_H - 3), at(0.65, STEEPLE_H - 3), at(0.65, STEEPLE_H - 1.4), at(0.35, STEEPLE_H - 1.4)], dark, [mx, -my, 0]);
    }
    m.pyramid([R(-hw - 0.4, -hw - 0.4), R(hw + 0.4, -hw - 0.4), R(hw + 0.4, hw + 0.4), R(-hw - 0.4, hw + 0.4)], STEEPLE_H, STEEPLE_ROOF, owner);
    const top = STEEPLE_H + STEEPLE_ROOF, g = 0.45;
    m.prism([[sx - g, sy - g], [sx + g, sy - g], [sx + g, sy + g], [sx - g, sy + g]], top - 0.2, 0.9, col('#e8c24a'), col('#e8c24a'));
    addHouse(m, { w: 6.4, d: 4.2, h: CHURCH_H, turn: i % 2 === 1, wall: '#f4ecd8', door: true, roof: 3 }, cx, cy + 0.8, roof);
  }
}

export class Scene3D {
  constructor(host) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'map-3d';
    host.canvas.before(this.canvas); // mezi WebGL mapou a 2D vrstvou s popisky a vstupem
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    this.gl.setClearColor(0x000000, 0);
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera(); // projekci skládáme sami, pohledová matice je jednotková

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#9a8f7c', 1.9));
    const sun = new THREE.DirectionalLight('#fff3dc', 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(...SHADOW_MAP);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 2000;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.lineMat = new THREE.LineBasicMaterial({ color: '#342c20', transparent: true, opacity: 0.5 });
    this.flagMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.solid = null;
    this.lines = null;
    this.ground = null;
    this.flagMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.flagMat);
    this.flagMesh.castShadow = true;
    this.flagMesh.frustumCulled = false;
    this.scene.add(this.flagMesh);
    this.flags = [];
    this.fp = undefined;
    this.sig = null;
    this.shown = false;
  }

  /** Vykreslí snímek; vrací true, když 3D vrstva kreslí hradby a pevnosti (2D je pak vynechá). */
  render(now) {
    const h = this.host, G = h.G;
    this.syncSize();
    if (!G) return false;
    if (h.fortPaths !== this.fp || G.buildVer !== this.buildVer) { this.fp = h.fortPaths; this.buildVer = G.buildVer; this.rebuild(); }
    const on = h.cam.z >= WALL_3D_ZOOM && !!this.solid;
    if (!on) {
      if (this.shown) { this.gl.clear(); this.shown = false; }
      return false;
    }
    this.shown = true;
    this.updateCamera();
    this.updateFlags(now);
    this.gl.render(this.scene, this.camera);
    return true;
  }

  syncSize() {
    const h = this.host;
    if (this.canvas.width === h.canvas.width && this.canvas.height === h.canvas.height) return;
    this.gl.setPixelRatio(h.dpr);
    this.gl.setSize(h.vw, h.vh, false);
    this.canvas.style.width = h.vw + 'px';
    this.canvas.style.height = h.vh + 'px';
  }

  /** Šikmá ortografická projekce: obrazovka = (x, y − z) × zoom; hloubka roste k divákovi (na jih a nahoru). */
  updateCamera() {
    const h = this.host, { x, y, z } = h.cam;
    const sx = (2 * z) / h.vw, sy = (2 * z) / h.vh, k = 2 / (h.worldH + 400);
    const P = this.camera.projectionMatrix;
    P.set(
      sx, 0, 0, -sx * x - 1,
      0, sy, sy, sy * y + 1,
      0, k, -k, 1 - k * 100,
      0, 0, 0, 1,
    );
    this.camera.projectionMatrixInverse.copy(P).invert();
    // stínová kamera pokrývá jen výřez (objekty sahají kvůli výšce i kousek pod spodní okraj)
    const vw = h.vw / z, vh = h.vh / z;
    const cx = x + vw / 2, cy = -(y + vh / 2 + 15);
    this.sun.target.position.set(cx, cy, 0);
    this.sun.position.set(cx + LIGHT_DIR.x * 800, cy + LIGHT_DIR.y * 800, LIGHT_DIR.z * 800);
    const sc = this.sun.shadow.camera, hw = vw / 2 + 60, hh = vh / 2 * 1.15 + 60;
    if (sc.right !== hw || sc.top !== hh) {
      sc.left = -hw; sc.right = hw; sc.top = hh; sc.bottom = -hh;
      sc.updateProjectionMatrix();
    }
  }

  /** Otisk pásem a pevností; geometrie se přestaví jen při skutečné změně (fortPaths vzniká znovu každý tick). */
  signature() {
    const { G, fortLv } = this.host;
    let s = 2166136261;
    const add = (v) => { s = Math.imul(s ^ v, 16777619); };
    if (fortLv) for (let i = 0; i < fortLv.length; i++) if (fortLv[i]) { add(i); add(fortLv[i]); add(G.owner[i]); }
    for (const b of G.buildingList) if (b.b === BUILDINGS.fort.id || isCityId(b.b)) { add(b.i); add(b.b); add(G.owner[b.i]); }
    for (const p of G.players) add(parseInt(p.color.slice(1), 16));
    return s >>> 0;
  }

  rebuild() {
    const h = this.host, G = h.G, fp = this.fp;
    const sig = this.signature();
    if (sig === this.sig) return;
    this.sig = sig;
    for (const o of [this.solid, this.lines]) if (o) { this.scene.remove(o); o.geometry.dispose(); }
    this.solid = this.lines = null;
    this.flags = [];
    if (!this.ground) {
      // průhledná zem, na kterou dopadají stíny
      this.ground = new THREE.Mesh(new THREE.PlaneGeometry(h.worldW, h.worldH), new THREE.ShadowMaterial({ opacity: 0.3 }));
      this.ground.position.set(h.worldW / 2, -h.worldH / 2, 0);
      this.ground.receiveShadow = true;
      this.scene.add(this.ground);
    }
    const m = new Mesher();
    const stone = col(WALL_TOP), side = col(STONE_SIDE), merlon = col(MERLON_TOP);
    for (const foot of fp?.feet ?? []) m.prism(foot, 0, WALL_H, stone, side);
    for (const tooth of fp?.teeth ?? []) m.prism(tooth, WALL_H, MERLON_H, merlon, side);
    for (const f of fp?.flags ?? []) {
      const c = G.players[f.o]?.color;
      if (c) this.flags.push({ x: f.x, y: f.y + WALL_H, z: WALL_H, color: col(c), ph: f.ph, k: 1 });
    }
    for (const { i, b } of G.buildingList) {
      if (b !== BUILDINGS.fort.id && !isCityId(b)) continue;
      const o = G.owner[i], [x, y] = h.center(i), c = o >= 0 ? G.players[o].color : '#888888';
      if (b === BUILDINGS.fort.id) addFort(m, i, x, y, col(c), this.flags);
      else addCity(m, h, i, c);
    }
    if (!m.pos.length) return;
    this.solid = new THREE.Mesh(m.geometry(), this.solidMat);
    this.solid.castShadow = this.solid.receiveShadow = true;
    this.solid.frustumCulled = false;
    this.lines = new THREE.LineSegments(m.lineGeometry(), this.lineMat);
    this.lines.frustumCulled = false;
    this.scene.add(this.solid, this.lines);
  }

  /** Prapory se přestavují každý snímek: látka vlaje doprava a trochu i do hloubky; se sníženými efekty stojí. */
  updateFlags(now) {
    const m = new Mesher(), fx = this.host.fx;
    const pole = col('#4a3a28'), gold = col('#e8c24a');
    const box = (cx, cy, z0, z1, r, c) => m.prism([[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]], z0, z1 - z0, c, c);
    for (const f of this.flags) {
      const { x, y, z, k } = f, top = z + POLE_H * k, fw = FLAG_W * k, fh = FLAG_H * k;
      box(x, y, z, top + 0.6 * k, 0.35 * k, pole);
      box(x, y, top + 0.3 * k, top + 1.3 * k, 0.6 * k, gold);
      const T = [], B = [];
      for (let n = 0; n <= FLAG_N; n++) {
        const u = n / FLAG_N, w = fx ? Math.sin(now / 240 + f.ph - u * 2.4) : Math.sin(f.ph);
        const dz = w * 0.9 * k * u, dy = (fx ? Math.cos(now / 240 + f.ph - u * 2.4) : 0) * 0.8 * k * u;
        T[n] = [x + u * fw, -y + dy, top + dz];
        B[n] = [x + u * fw * 0.97, -y + dy, top - fh + dz * 1.15];
      }
      const N = FLAG_N, tail = [x + fw * 0.72, (T[N - 1][1] + B[N - 1][1]) / 2, (T[N - 1][2] + B[N - 1][2]) / 2];
      const front = [0, -1, 0];
      for (let n = 0; n < N - 2; n++) {
        m.tri(B[n], B[n + 1], T[n + 1], f.color, front);
        m.tri(B[n], T[n + 1], T[n], f.color, front);
      }
      m.tri(T[N - 2], tail, T[N - 1], f.color, front);
      m.tri(T[N - 1], tail, T[N], f.color, front);
      m.tri(T[N - 2], B[N - 2], tail, f.color, front);
      m.tri(B[N - 2], B[N - 1], tail, f.color, front);
      m.tri(B[N - 1], B[N], tail, f.color, front);
    }
    const old = this.flagMesh.geometry;
    this.flagMesh.geometry = m.geometry();
    old.dispose();
  }
}
