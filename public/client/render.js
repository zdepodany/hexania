import { SQRT3, EDGE_CORNERS, pixelToHex, hexDist, hexesWithin } from '/shared/hex.js';
import { T, TERRAIN, BUILDING_BY_ID, BUILDINGS, SITES, SITE_BY_ID, R, buildError, cityFootprint, isCityId, CITY_WALLED_ID, isCapitalId, CAPITAL_WALLED_ID, buildingAnchor, buildingFootprint, hexCost, fortCovered } from '/shared/rules.js';
import { MAP_ICONS } from './map-icons.js';
import { SCENE_BOX, SITE_NEUTRAL, sceneVariants, sceneSprite, sceneFx } from './scenes.js';

export const S = 14; // poloměr hexu ve světových jednotkách
const CORNERS = Array.from({ length: 6 }, (_, k) => {
  const a = (Math.PI / 180) * (60 * k - 30);
  return [S * Math.cos(a), S * Math.sin(a)];
});
export const FLASH_MS = 700;
const BOAT_LERP_MS = 250;
const ALERT_MS = 3500; // jak dlouho varování o útoku přetrvá po poslední ztrátě
const ALERT_MERGE = S * 22; // ztráty blíž než tohle se slévají do jednoho varování
const CLASH_MS = 1800; // jak dlouho je vidět střet útoku s protiútokem
const BOOM_MS = 2600; // jak dlouho je vidět výbuch atomovky
const HIT_MS = 1200; // jak dlouho štítek útoku po střetu svítí
const TILE_C = 12, TILE_R = 12; // dlaždice vrstvy vlastníků (sloupce × řádky hexů), překreslují se jen změněné
export const FRONT_MIN_MS = 500; // záře na hranici se přebarvuje nejvýš 2× za sekundu
const FLASH_STEPS = 8; // záblesky se seskupují podle stáří, ať se nekreslí každý hex zvlášť
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const SW = S * SQRT3; // vodorovná vzdálenost středů sousedních hexů
// pásmo vojenské základny: hradba s cimbuřím po okraji (hloubky od hrany hexu dovnitř, ve světových jednotkách)
export const WALL_IN = 1.3, WALL_OUT = 4.2, MERLON_IN = 2.6; // půdorys hradby a zubů (zuby na vnější polovině koruny)
export const WALL_H = 3.4, MERLON_H = 2; // „výška“ hradby a zubů, vytažená na obrazovce nahoru
const MERLONS = 7; // dílků po hraně hexu, liché jsou zuby
export const WALL_LIMIT = (S * SQRT3) / 2 - WALL_OUT - 0.5; // vnitřní líc hradby od středu hexu
export const WALL_3D_ZOOM = 0.7; // pod tímhle přiblížením je hradba jen plochý pás
export const BANNER_GAP = 3, POLE_H = 13, FLAG_W = 9, FLAG_H = 5.4; // prapory na hradbách: nejmenší rozestup (v hexech), výška žerdi, rozměr praporu
export const WALL_TOP = '#ebe4d3', MERLON_TOP = '#f5f0e4';
const WALL_SIDES = ['#7c7262', '#958a76', '#aea38c', '#c6bca5']; // boky od nejtmavšího po nejsvětlejší
const WALL_LINE = 'rgba(52,44,32,0.7)';
const SIDE_LIGHT = [0.72, 0.84, 0.96, 1.06]; // jas boků podle sideShade, když se stínuje vlastní barva
// pevnost ve stejném „nalhaném 3D“ jako hradby (světové jednotky, S = poloměr hexu)
export const KEEP_RO = S * 0.82, KEEP_RI = S * 0.64, KEEP_WALL_H = 4.2; // obvodová hradba pevnosti
export const TOWER_R = 1.7, TOWER_H = 6.2, ROOF_H = 5.2; // nárožní šestiboké věže s jehlanovou střechou v barvě vlastníka
// město ve stejném 3D: domky se sedlovou střechou, kostel s věží, stromy (rozměry ve světových jednotkách)
const CITY_PLASTER = ['#f3e6c9', '#efdcb6', '#f7efe0', '#e8d2a8'];
export const CITY_ROOF = '#b9492f', CITY_ROOF_MIX = 0.5; // tašky, napůl do barvy vlastníka
export const HOUSE_H = 3, HOUSE_ROOF = 2, CHURCH_H = 4.4, STEEPLE_W = 2.8, STEEPLE_H = 9.5, STEEPLE_ROOF = 5;
export const DONJON_W = 5.4, DONJON_H = 10.5; // velitelská věž uprostřed (čtverec otočený o 45°)
// palác uprostřed hlavního města (místní souřadnice vůči středu hexu): vzadu vysoká věž se zlatou korunou z cimbuří
// a praporem, před ní palác se střechou v barvě vlastníka a po stranách dvě šestiboké věže
export const PALACE = {
  tower: { x: 0, y: -6, w: 5, h: 13, crown: 2.2 },
  hall: { x: 0, y: 2, w: 10, d: 5.5, h: 5, roof: 3 },
  flanks: [[-8.5, 2], [8.5, 2]], flankR: 2.4, flankH: 5.2,
};
export const PALACE_WALL = '#f4ecd8', GOLD = '#e8c24a';
/** Hroty zlaté koruny na věži paláce s poloviční šířkou o (místní souřadnice věže): [u, v, strana čtverce]. */
export const crownSpikes = (o) => {
  const b = 1.3;
  return [[-o, -o], [-b / 2, -o], [o - b, -o], [o - b, -b / 2], [o - b, o - b], [-b / 2, o - b], [-o, o - b], [-o, -b / 2]].map(([u, v]) => [u, v, b]);
};

/** Odstín boku hranolu podle jeho vnější normály (světlo zleva shora); index do WALL_SIDES. */
function sideShade(nx, ny) {
  return Math.floor(Math.max(0, Math.min(0.999, 0.5 - 0.5 * nx + 0.25 * (1 - ny))) * WALL_SIDES.length);
}

/** Vnější jednotková normála hrany a→b konvexního mnohoúhelníku s těžištěm (cx, cy). */
function outNormal(a, b, cx, cy) {
  let nx = b[1] - a[1], ny = a[0] - b[0];
  const len = Math.hypot(nx, ny) || 1;
  nx /= len; ny /= len;
  return nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0 ? [-nx, -ny] : [nx, ny];
}
export const STONE = '#f1efe8'; // zesvětlení pásma
export const FORT_TINT = 0.1; // zesvětlení výplně za každou základnu, která hex kryje

// ------------------------------------------------------------------ barvy

export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, f) {
  const [r, g, b] = rgb(hex);
  const c = (v) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}
function rgba(hex, a) {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function mix(h1, h2, t) {
  const a = rgb(h1), b = rgb(h2);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`;
}
/** Jako mix, ale vrací #rrggbb, takže se výsledek dá dál předat do shade/rgba. */
export function mixHex(h1, h2, t) {
  const a = rgb(h1), b = rgb(h2);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * t).toString(16).padStart(2, '0')).join('');
}
// síla na hranici: log2(poměr sil) → barva; pořadí od „soused je mnohem silnější“ po „já jsem mnohem silnější“
export const FRONT_COLORS = ['#ff3b30', '#ff9500', '#ffd60a', '#a3e635', '#22c55e'];
const FRONT_STEPS = [-1, -0.35, 0.35, 1];
export const FRONT_GLOW = 2.2; // šířka záře v poloměrech hexu (polovina míří dovnitř mého území)
export const FRONT_ALPHA = 0.8;

export const hash = (i) => ((Math.imul(i + 1, 2654435761) >>> 0) % 10007) / 10007;

/** Chaikinovo vyhlazení lomené čáry bodů [x, y, šířka]; krajní body zůstanou na místě. */
function chaikin(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1];
    out.push(a.map((v, j) => v * 0.75 + b[j] * 0.25), a.map((v, j) => v * 0.25 + b[j] * 0.75));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Ozdoby terénu (stromky, hory, kopce) jako malá předkreslená plátna ve stylu scén budov:
// obrys, světlo zleva shora, stín doprava. Rozměry jsou v poloměrech hexu, `base` = poměr
// výšky plátna, kde objekt stojí na zemi.
const TREE_LEAF = ['#4f8a3c', '#5b9a43', '#447c35'];
const TREE_PINE = ['#2f6b3a', '#38774a'];
let decorCache = null;
function decorSprites(res) {
  if (decorCache?.res === res) return decorCache;
  const px = Math.max(8, Math.ceil(S * res * 1.5)); // trochu nadvzorkovat kvůli zoomu
  const sprite = (W, H, base, draw, shadow = 'rgba(16,36,10,0.32)', sw = 0.19) => {
    const c = document.createElement('canvas');
    c.width = Math.ceil(px * W);
    c.height = Math.ceil(px * H);
    const g = c.getContext('2d');
    g.setTransform(px, 0, 0, px, px * W / 2, px * H * base);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // stín na zemi doprava
    g.fillStyle = shadow;
    g.beginPath(); g.ellipse(sw * 0.4, 0, sw, sw * 0.32, 0, 0, Math.PI * 2); g.fill();
    draw(g);
    return { c, ww: W * S, wh: H * S, base };
  };
  const make = (draw) => sprite(0.62, 0.78, 0.86, draw);
  const OUTLINE = '#1f3a17';
  const leaf = TREE_LEAF.map((col) => make((g) => {
    g.strokeStyle = OUTLINE;
    g.lineWidth = 0.028;
    g.fillStyle = '#6b4a2a';
    g.beginPath(); g.rect(-0.028, -0.16, 0.056, 0.16); g.fill(); g.stroke();
    const blobs = [[0, -0.36, 0.16], [-0.11, -0.27, 0.12], [0.11, -0.26, 0.12], [0.02, -0.22, 0.12]];
    g.beginPath();
    for (const [bx, by, br] of blobs) { g.moveTo(bx + br, by); g.arc(bx, by, br, 0, Math.PI * 2); }
    g.lineWidth = 0.05;
    g.stroke();
    g.fillStyle = shade(col, 0.82);
    g.fill();
    // osvětlená levá horní část koruny
    g.fillStyle = col;
    g.beginPath(); g.arc(-0.03, -0.38, 0.12, 0, Math.PI * 2); g.arc(-0.12, -0.29, 0.08, 0, Math.PI * 2); g.fill();
    g.fillStyle = shade(col, 1.25);
    g.beginPath(); g.arc(-0.06, -0.42, 0.05, 0, Math.PI * 2); g.fill();
  }));
  const pine = TREE_PINE.map((col) => make((g) => {
    g.strokeStyle = OUTLINE;
    g.lineWidth = 0.028;
    g.fillStyle = '#5a3b22';
    g.beginPath(); g.rect(-0.025, -0.09, 0.05, 0.09); g.fill(); g.stroke();
    const tiers = [[-0.08, 0.17, 0.2], [-0.22, 0.14, 0.18], [-0.35, 0.1, 0.17]];
    for (const [ty, hw, th] of tiers) {
      g.fillStyle = shade(col, 0.85);
      g.beginPath(); g.moveTo(-hw, ty); g.lineTo(hw, ty); g.lineTo(0, ty - th); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = shade(col, 1.15);
      g.beginPath(); g.moveTo(-hw + 0.02, ty - 0.01); g.lineTo(0, ty - 0.01); g.lineTo(0, ty - th + 0.02); g.closePath(); g.fill();
    }
  }));

  // hory: tvar štítu (vrchol px, rameno sh), skalní žebra, volitelně sněhová čepice
  const ROCK_L = '#b9b1a9', ROCK_D = '#6c645e', ROCK_OUT = '#3a3430';
  const peak = (pxv, sh, snow) => sprite(1.0, 0.95, 0.92, (g) => {
    const top = -0.82, L = -0.46, R = 0.46;
    const ridge = [[L, 0], [L + 0.12, -0.24], [pxv - 0.14, top + 0.26 + sh], [pxv, top], [pxv + 0.13, top + 0.22], [R - 0.1, -0.3 - sh * 0.5], [R, 0]];
    const mid = pxv + 0.06;
    g.strokeStyle = ROCK_OUT;
    g.lineWidth = 0.028;
    const fillPath = (pts) => { g.beginPath(); g.moveTo(...pts[0]); for (const q of pts.slice(1)) g.lineTo(...q); g.closePath(); };
    fillPath(ridge); g.fillStyle = ROCK_D; g.fill();
    // osvětlená levá stěna až po hřbet od vrcholu dolů
    fillPath([[L, 0], ...ridge.slice(1, 4), [pxv - 0.02, top + 0.3], [mid, 0]]); g.fillStyle = ROCK_L; g.fill();
    // skalní žebra
    g.strokeStyle = 'rgba(61,55,51,0.55)';
    g.lineWidth = 0.02;
    g.beginPath();
    g.moveTo(pxv, top); g.lineTo(pxv - 0.02, top + 0.3); g.lineTo(mid, 0);
    g.moveTo(pxv - 0.12, top + 0.34); g.lineTo(pxv - 0.22, -0.18);
    g.moveTo(pxv + 0.14, top + 0.36); g.lineTo(pxv + 0.24, -0.12);
    g.stroke();
    if (snow) {
      const sy = top + 0.4;
      g.fillStyle = '#f4f6f9';
      fillPath([[pxv, top], [pxv - 0.17, sy - 0.04], [pxv - 0.11, sy - 0.1], [pxv - 0.06, sy], [pxv - 0.01, sy - 0.06], [pxv - 0.02, top + 0.3]]);
      g.fill();
      g.fillStyle = '#cfd7e2';
      fillPath([[pxv, top], [pxv - 0.02, top + 0.3], [pxv + 0.04, sy - 0.04], [pxv + 0.1, sy - 0.01], [pxv + 0.16, top + 0.27]]);
      g.fill();
    }
    g.strokeStyle = ROCK_OUT;
    g.lineWidth = 0.032;
    fillPath(ridge); g.stroke();
  }, 'rgba(30,24,18,0.3)', 0.42);
  const snowy = [peak(-0.04, 0, true), peak(0.06, 0.06, true), peak(-0.1, 0.1, true)];
  const rocky = [peak(-0.04, 0, false), peak(0.06, 0.06, false), peak(-0.1, 0.1, false)];

  // kopce: oblý pahorek se světlou levou stranou a trsy trávy
  const HILL = ['#c2a771', '#b89d68', '#c9b07c'];
  const hill = HILL.map((col, v) => sprite(0.9, 0.5, 0.86, (g) => {
    const w = 0.4, hgt = 0.22 + v * 0.03;
    const dome = () => { g.beginPath(); g.moveTo(-w, 0); g.bezierCurveTo(-w * 0.75, -hgt * 1.3, w * 0.75, -hgt * 1.3, w, 0); g.closePath(); };
    dome();
    g.fillStyle = shade(col, 0.78); g.fill();
    g.save(); dome(); g.clip();
    g.fillStyle = col;
    g.beginPath(); g.ellipse(-w * 0.35, -hgt * 0.35, w * 0.75, hgt * 0.95, -0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = shade(col, 1.12);
    g.beginPath(); g.ellipse(-w * 0.4, -hgt * 0.75, w * 0.32, hgt * 0.22, -0.3, 0, Math.PI * 2); g.fill();
    g.restore();
    g.strokeStyle = '#6e5a36';
    g.lineWidth = 0.028;
    dome(); g.stroke();
    g.strokeStyle = '#7f8a45';
    g.lineWidth = 0.02;
    g.beginPath();
    for (const [tx, ty] of [[-0.18, -0.12], [0.12, -0.2], [0.24, -0.06]]) {
      g.moveTo(tx - 0.03, ty); g.lineTo(tx - 0.045, ty - 0.05); g.moveTo(tx, ty); g.lineTo(tx, ty - 0.06); g.moveTo(tx + 0.03, ty); g.lineTo(tx + 0.045, ty - 0.05);
    }
    g.stroke();
  }, 'rgba(60,45,20,0.28)', 0.36));

  // poušť: duna se zahnutým hřebenem, světlou návětrnou a stinnou závětrnou stranou
  const SAND = ['#e8d79f', '#e2cf92'];
  const dune = SAND.map((col, v) => sprite(1.0, 0.42, 0.8, (g) => {
    const w = 0.44, hgt = 0.2 + v * 0.03, cx = 0.08 - v * 0.12;
    const outline = () => { g.beginPath(); g.moveTo(-w, 0); g.quadraticCurveTo(cx - 0.2, -hgt * 0.9, cx, -hgt); g.quadraticCurveTo(cx + 0.12, -hgt * 0.7, w, 0); g.closePath(); };
    outline();
    g.fillStyle = shade(col, 1.06); g.fill();
    // závětrná strana za hřebenem, ve stínu
    g.fillStyle = shade(col, 0.82);
    g.beginPath(); g.moveTo(cx, -hgt); g.quadraticCurveTo(cx + 0.12, -hgt * 0.7, w, 0); g.quadraticCurveTo(cx + 0.1, -hgt * 0.25, cx, -hgt); g.fill();
    // vlnky v písku na návětrné straně
    g.strokeStyle = shade(col, 0.88);
    g.lineWidth = 0.014;
    g.beginPath();
    for (const k of [0.3, 0.55, 0.78]) {
      g.moveTo(-w + (cx + w) * k * 0.6, -hgt * k * 0.5 + 0.01);
      g.quadraticCurveTo(-w + (cx + w) * (k * 0.6 + 0.12), -hgt * k * 0.68, -w + (cx + w) * (k * 0.6 + 0.28), -hgt * k * 0.55);
    }
    g.stroke();
    g.strokeStyle = '#9c8650';
    g.lineWidth = 0.022;
    g.beginPath(); g.moveTo(-w, 0); g.quadraticCurveTo(cx - 0.2, -hgt * 0.9, cx, -hgt); g.quadraticCurveTo(cx + 0.12, -hgt * 0.7, w, 0); g.stroke();
  }, 'rgba(120,90,30,0.18)', 0.38));

  const cactus = sprite(0.5, 0.7, 0.88, (g) => {
    const col = '#5f9b4a';
    const arm = (sx, dir, y0, y1) => {
      g.beginPath(); g.moveTo(0, y0); g.lineTo(sx * dir, y0); g.lineTo(sx * dir, y1); return g;
    };
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const draw = (w, c) => {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -0.46); g.stroke();
      arm(0.11, -1, -0.18, -0.32).stroke();
      arm(0.1, 1, -0.24, -0.38).stroke();
    };
    draw(0.11, '#1f3a17');
    draw(0.07, col);
    g.strokeStyle = shade(col, 1.25);
    g.lineWidth = 0.02;
    g.beginPath(); g.moveTo(-0.012, -0.04); g.lineTo(-0.012, -0.44); g.stroke();
  }, 'rgba(120,90,30,0.25)', 0.14);

  const rocks = sprite(0.5, 0.3, 0.8, (g) => {
    g.strokeStyle = '#4a4038';
    g.lineWidth = 0.022;
    for (const [rx, ry, rr, c] of [[-0.08, -0.04, 0.08, '#a39686'], [0.07, -0.025, 0.06, '#b5a896'], [0.0, 0.0, 0.04, '#9a8d7c']]) {
      g.fillStyle = c;
      g.beginPath(); g.ellipse(rx, ry, rr, rr * 0.72, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }, 'rgba(120,90,30,0.25)', 0.16);

  const palm = sprite(0.8, 0.85, 0.9, (g) => {
    g.lineCap = 'round';
    g.strokeStyle = '#1f3a17'; g.lineWidth = 0.075;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(0.02, -0.3, 0.09, -0.52); g.stroke();
    g.strokeStyle = '#9a6b3c'; g.lineWidth = 0.045; g.stroke();
    const tx = 0.09, ty = -0.52;
    for (const [ex, ey, cy] of [[-0.26, -0.42, -0.66], [-0.22, -0.6, -0.72], [0.36, -0.44, -0.66], [0.33, -0.62, -0.74], [0.1, -0.72, -0.78]]) {
      g.strokeStyle = '#1f3a17'; g.lineWidth = 0.075;
      g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((tx + ex) / 2, cy, ex, ey); g.stroke();
      g.strokeStyle = '#4f8a3c'; g.lineWidth = 0.045; g.stroke();
    }
    g.fillStyle = '#7a4c28';
    g.beginPath(); g.arc(tx - 0.03, ty + 0.03, 0.03, 0, Math.PI * 2); g.arc(tx + 0.03, ty + 0.035, 0.03, 0, Math.PI * 2); g.fill();
  }, 'rgba(120,90,30,0.25)', 0.24);

  decorCache = { res, leaf, pine, snowy, rocky, hill, dune, cactus, rocks, palm };
  return decorCache;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, z: 1 };
    this.G = null;
    this.flashes = new Map(); // i -> čas
    this.ownersDirty = true;
    this.labels = [];
    this.regLabels = [];
    this.ownersVersion = 0;
    this.boatPos = new Map();
    this.alerts = []; // varování o útocích na mě: { id, key, o, kind, x, y, t0, tHit, tLast }
    this.alertSeq = 0;
    this.clashes = []; // střety útoků: { x, y, n, t0 }
    this.booms = []; // výbuchy atomovek: { x, y, r, t0 }
    this.atLabels = new Map(); // id útoku -> { x, y, v (zobrazený počet), hit (čas střetu) }
    this.frontOn = true;
    this.frontMode = 'glow'; // 'glow' = rozmazaná záře, 'lines' = jen obarvené hrany (levnější)
    this.smoothWater = true; // plynulý přechod barvy vody od pobřeží (vyšší grafika)
    this.fx = true; // false = bez záblesků dobytí, pulzování a rázových vln
    this.maxDpr = Infinity; // strop poměru pixelů plátna (nastavení „Rozlišení“)
    this.frontEdges = null; // moje hranice s hráči: { i, n, d }; null = přepočítat
    this.frontMask = null; // Path2D mého území, ořezává záři
    this.useFrontMask = true; // WebGL masku nepotřebuje, ořízne záři v shaderu
    this.frontLayer = null; // malá vrstva s rozmazanou září
    this.frontDirty = true; // přebarvit (vojáci se mění každý tick)
    this.frontEmpty = true;
    this.pocketsDirty = true; // přestavět obrysy odříznutých kapes
    this.pocketCut = null; // Path2D všech odříznutých hexů
    this.sieges = []; // obklíčené kapsy: { pk, path, x, y }
    this.dirtyTiles = new Set(); // dlaždice vrstvy vlastníků k překreslení
    this.frontAt = -Infinity; // kdy se naposledy přebarvila záře na hranici
    this.frontKs = null; // barvy hran při posledním přebarvení
    this.sprites = new Map(); // předkreslené emoji a SVG ikony: ikona + velikost -> plátno
    this.stats = { owner: 0, ownerN: 0, tiles: 0, front: 0, frontN: 0 }; // pro ukazatel FPS
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.dpr = dpr;
    this.vw = innerWidth;
    this.vh = innerHeight;
    this.canvas.width = Math.round(this.vw * dpr);
    this.canvas.height = Math.round(this.vh * dpr);
    this.canvas.style.width = this.vw + 'px';
    this.canvas.style.height = this.vh + 'px';
  }

  setPixelRatio(max) {
    this.maxDpr = max;
    this.resize();
  }

  /** Režim síly na hranici: 'glow' | 'lines' | 'off'. */
  setFront(mode) {
    this.frontOn = mode !== 'off';
    if (this.frontOn) this.frontMode = mode;
    this.frontKs = null;
    this.frontCleared = false;
    this.frontDirty = true;
    this.frontAt = -Infinity;
  }

  /** Pulzování animací; s omezenými efekty stojí na místě. */
  wave(now, period) {
    return this.fx ? Math.sin(now / period) : 0;
  }

  center(i) {
    const w = this.G.w;
    const c = i % w, r = (i / w) | 0;
    return [S * SQRT3 * (c + 0.5 * (r & 1)) + (S * SQRT3) / 2, S * 1.5 * r + S];
  }

  cursorIcon(ctx, i, icon, ok, color, now) {
    const [x, y] = this.center(i);
    const r = S * (0.72 + (ok ? 0.06 * this.wave(now, 200) : 0));
    ctx.globalAlpha = ok ? 0.9 : 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeStyle = ok ? color : '#ff5a5a';
    ctx.lineWidth = 2.6;
    ctx.setLineDash(ok ? [] : [3, 2]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    this.icon(ctx, icon, x, y, S * 0.9);
    ctx.globalAlpha = 1;
  }

  hexPath(p, x, y, scale = 1) {
    p.moveTo(x + CORNERS[0][0] * scale, y + CORNERS[0][1] * scale);
    for (let k = 1; k < 6; k++) p.lineTo(x + CORNERS[k][0] * scale, y + CORNERS[k][1] * scale);
    p.closePath();
  }

  // ------------------------------------------------------------------ mapa

  setMap(G) {
    this.G = G;
    this.worldW = S * SQRT3 * (G.w + 0.5);
    this.worldH = S * 1.5 * (G.h - 1) + 2 * S;
    this.res = Math.min(2, 4096 / this.worldW, 4096 / this.worldH);
    this.terrainLayer = this.makeLayer();
    this.ownerLayer = this.makeLayer();
    this.tilesX = Math.ceil(this.worldW / (SW * TILE_C));
    this.tilesY = Math.ceil(this.worldH / (S * 1.5 * TILE_R));
    this.dirtyTiles.clear();
    this.hexStamp = new Uint32Array(G.w * G.h);
    this.stampSeq = 0;
    this.flashes.clear();
    this.alerts = [];
    this.clashes = [];
    this.booms = [];
    this.atLabels.clear();
    this.boatPos.clear();
    this.frontEdges = this.frontLayer = this.frontKs = null;
    this.frontDirty = true;
    this.frontAt = -Infinity;
    this.pocketsDirty = true;
    this.fortKey = null;
    this.drawTerrain();
    this.ownersDirty = true;
    this.fit();
  }

  /** Terén se změnil (kráter, vyčištění) → překreslit. */
  refreshTerrain() {
    this.drawTerrain();
  }

  makeLayer() {
    const c = document.createElement('canvas');
    c.width = Math.ceil(this.worldW * this.res);
    c.height = Math.ceil(this.worldH * this.res);
    return c;
  }

  /**
   * Les: 4–5 stromků rozházených po hexu, seřazených odzadu dopředu. U hor a kopců víc smrků.
   * Stromky jsou předkreslené (decorSprites), takže i velká mapa se kreslí rychle.
   */
  drawForest(ctx, i, x, y, trees) {
    const high = this.countNb(i, T.MOUNTAIN) + this.countNb(i, T.HILLS);
    const pineChance = 0.15 + high * 0.14;
    const slots = hash(i + 101) < 0.5
      ? [[-0.36, -0.22], [0.3, -0.26], [-0.02, 0.06], [-0.4, 0.38], [0.36, 0.4]]
      : [[-0.1, -0.32], [0.42, -0.06], [-0.46, 0.04], [0.06, 0.3], [-0.24, 0.52], [0.4, 0.48]];
    const n = slots.length - (hash(i + 211) < 0.35 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const h = (m) => hash(i * 17 + k * 5 + m);
      const tx = x + (slots[k][0] + (h(1) - 0.5) * 0.14) * S;
      const ty = y + (slots[k][1] + (h(2) - 0.5) * 0.12) * S;
      const kind = h(3) < pineChance ? trees.pine : trees.leaf;
      const spr = kind[Math.floor(h(4) * kind.length)];
      this.stamp(ctx, spr, tx, ty, 1.02 + h(5) * 0.3);
    }
  }

  /** Kolik sousedů hexu má daný terén */
  countNb(i, t) {
    const { terrain, nb } = this.G;
    let n = 0;
    for (let d = 0; d < 6; d++) { const q = nb[i * 6 + d]; if (q >= 0 && terrain[q] === t) n++; }
    return n;
  }

  /** Razítko předkresleného stromku/hory/kopce, které stojí patou v (x, y) */
  stamp(ctx, spr, x, y, sc) {
    const w = spr.ww * sc, h = spr.wh * sc;
    ctx.drawImage(spr.c, x - w / 2, y - h * spr.base, w, h);
  }

  /** Hory: velký štít vzadu a menší vpředu; uvnitř pohoří víc sněhu, na okraji holá skála. */
  drawMountain(ctx, i, x, y, spr) {
    const inner = this.countNb(i, T.MOUNTAIN);
    const h = (m) => hash(i * 31 + m);
    const pick = (m) => {
      const set = h(m) < 0.15 + inner * 0.15 ? spr.snowy : spr.rocky;
      return set[Math.floor(h(m + 1) * set.length)];
    };
    const flip = h(9) < 0.5 ? -1 : 1;
    const peaks = [[-0.04 * flip + (h(2) - 0.5) * 0.12, 0.36, 1.35 + h(3) * 0.2, 0]];
    if (h(6) < 0.7) peaks.push([0.44 * flip, 0.62, 0.68 + h(4) * 0.12, 10]);
    for (const [dx, dy, sc, m] of peaks) this.stamp(ctx, pick(m), x + dx * S, y + dy * S, sc);
  }

  /** Kopce: dva až tři oblé pahorky. */
  drawHills(ctx, i, x, y, spr) {
    const h = (m) => hash(i * 29 + m);
    const flip = h(1) < 0.5 ? -1 : 1;
    const mounds = [[0.16 * flip, 0.12, 1.4], [-0.3 * flip, 0.5, 1.05]];
    if (h(2) < 0.4) mounds.push([0.4 * flip, 0.6, 0.7]);
    for (const [k, [dx, dy, sc]] of mounds.entries()) {
      const set = spr.hill;
      this.stamp(ctx, set[Math.floor(h(3 + k) * set.length)], x + (dx + (h(6 + k) - 0.5) * 0.1) * S, y + dy * S, sc * (0.9 + h(9 + k) * 0.2));
    }
  }

  /** Poušť: dvě duny, občas kaktus nebo kameny, u vody palma. */
  drawDesert(ctx, i, x, y, spr) {
    const h = (m) => hash(i * 37 + m);
    const flip = h(1) < 0.5 ? -1 : 1;
    const wet = this.countNb(i, T.WATER) + this.countNb(i, T.RIVER) > 0;
    const items = [
      [0.14 * flip, 0.02, spr.dune[Math.floor(h(2) * spr.dune.length)], 1.05 + h(3) * 0.2],
      [-0.24 * flip, 0.48, spr.dune[Math.floor(h(4) * spr.dune.length)], 0.8 + h(5) * 0.15],
    ];
    const r = h(6);
    if (wet && r < 0.45) items.push([-0.42 * flip, 0.1, spr.palm, 0.95 + h(7) * 0.2]);
    else if (r < 0.32) items.push([0.42 * flip, 0.4, spr.cactus, 0.85 + h(7) * 0.25]);
    else if (r < 0.5) items.push([0.4 * flip, 0.42, spr.rocks, 1.5]);
    items.sort((a, b) => a[1] - b[1]);
    for (const [dx, dy, sp, sc] of items) this.stamp(ctx, sp, x + dx * S, y + dy * S, sc);
  }

  /**
   * Řeky: hladké křivky přes (mírně posunuté) středy hexů toku, šířka roste s počtem hexů proti
   * proudu včetně přítoků, u ústí se koryto rozšíří. Toky jsou od pramene k ústí a hlavní tok
   * je v poli před svými přítoky, takže pozpátku jsou přítoky spočtené dřív než tok, do kterého se vlévají.
   */
  drawRivers(ctx) {
    const { rivers, terrain } = this.G;
    const inflow = new Map();
    const lines = [];
    const mouths = new Set(); // hrany pobřeží (hex * 6 + směr), kudy řeka ústí do moře
    // posun bodu uvnitř hexu, stejný pro všechny toky, aby soutok seděl přesně na hlavní řece
    const point = (i) => {
      const [x, y] = this.center(i);
      const a = hash(i * 17 + 3) * Math.PI * 2, r = hash(i * 23 + 5) * S * 0.24;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    };
    for (let p = rivers.length - 1; p >= 0; p--) {
      const path = rivers[p];
      const pts = [];
      let acc = 0;
      path.forEach((i, k) => {
        const last = k === path.length - 1;
        if (!last) acc += 1 + (inflow.get(i) || 0);
        let x, y;
        if (last && terrain[i] === T.WATER) {
          // ústí: koryto končí přesně na hraně pobřeží, dál pokračuje nálevka do moře
          const [px, py] = this.center(path[k - 1]), [cx, cy] = this.center(i);
          x = (px + cx) / 2; y = (py + cy) / 2;
        } else [x, y] = point(i);
        const width = S * (0.12 + 0.36 * Math.min(1, Math.sqrt(acc / 45)));
        const toSea = terrain[path[path.length - 1]] === T.WATER;
        pts.push([x, y, toSea && last ? width * 2 : toSea && k === path.length - 2 ? width * 1.25 : width]);
      });
      const end = path[path.length - 1];
      inflow.set(end, (inflow.get(end) || 0) + acc);
      const mouth = terrain[end] === T.WATER;
      if (mouth) {
        const land = path[path.length - 2];
        for (let d = 0; d < 6; d++) if (this.G.nb[land * 6 + d] === end) mouths.add(land * 6 + d);
      }
      lines.push({ pts: chaikin(chaikin(pts)), mouth });
    }
    ctx.lineJoin = 'round';
    // nejdřív tmavší břehy všech toků, pak voda, aby soutoky splynuly; u ústí rovný konec na pobřeží
    for (const [color, extra] of [[shade(TERRAIN[T.RIVER].color, 0.62), 2.4], [TERRAIN[T.RIVER].color, 0]]) {
      ctx.strokeStyle = color;
      for (const { pts, mouth } of lines) {
        // břehy se těsně před ústím ztratí, koryto se otevře do moře
        const n = mouth && extra ? pts.length - 2 : pts.length;
        for (let k = 1; k < n; k++) {
          ctx.lineCap = mouth && k === n - 1 ? 'butt' : 'round';
          ctx.lineWidth = (pts[k - 1][2] + pts[k][2]) / 2 + extra;
          ctx.beginPath();
          ctx.moveTo(pts[k - 1][0], pts[k - 1][1]);
          ctx.lineTo(pts[k][0], pts[k][1]);
          ctx.stroke();
        }
      }
    }
    // nálevka ústí: koryto se rozšiřuje do moře a barva řeky se v něm postupně rozpustí
    for (const { pts, mouth } of lines) {
      if (!mouth) continue;
      const [ax, ay] = pts[pts.length - 2], [mx, my, mw] = pts[pts.length - 1];
      const len = Math.hypot(mx - ax, my - ay) || 1;
      const dx = (mx - ax) / len, dy = (my - ay) / len;
      const px = -dy, py = dx, reach = S * 1.1, back = 0.5;
      const sx = mx - dx * back, sy = my - dy * back;
      const ex = mx + dx * reach, ey = my + dy * reach;
      const grad = ctx.createLinearGradient(sx, sy, ex, ey);
      grad.addColorStop(0, TERRAIN[T.RIVER].color);
      grad.addColorStop(0.3, rgba(TERRAIN[T.RIVER].color, 0.55));
      grad.addColorStop(1, rgba('#4a90bf', 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sx + px * mw / 2, sy + py * mw / 2);
      ctx.quadraticCurveTo(mx + dx * reach * 0.45 + px * mw * 0.6, my + dy * reach * 0.45 + py * mw * 0.6, ex + px * mw * 1.25, ey + py * mw * 1.25);
      ctx.lineTo(ex - px * mw * 1.25, ey - py * mw * 1.25);
      ctx.quadraticCurveTo(mx + dx * reach * 0.45 - px * mw * 0.6, my + dy * reach * 0.45 - py * mw * 0.6, sx - px * mw / 2, sy - py * mw / 2);
      ctx.closePath();
      ctx.fill();
    }
    return mouths;
  }

  drawTerrain() {
    const G = this.G;
    const { w, h, terrain, nb } = G;
    const N = w * h;
    const ctx = this.terrainLayer.getContext('2d');
    ctx.setTransform(this.res, 0, 0, this.res, 0, 0);

    // hloubka vody = vzdálenost od pevniny
    const depth = new Uint8Array(N).fill(255);
    let frontier = [];
    for (let i = 0; i < N; i++) if (terrain[i] !== T.WATER) { depth[i] = 0; frontier.push(i); }
    const maxD = this.smoothWater ? 10 : 6;
    for (let dval = 1; dval <= maxD && frontier.length; dval++) {
      const next = [];
      for (const i of frontier) {
        for (let d = 0; d < 6; d++) {
          const n = nb[i * 6 + d];
          if (n >= 0 && depth[n] === 255) { depth[n] = dval; next.push(n); }
        }
      }
      frontier = next;
    }

    // plynulá hloubka: vzdálenost od břehu několikrát zprůměrovaná se sousedy, aby pásy nebyly vidět
    let wd = null;
    if (this.smoothWater) {
      wd = Float32Array.from(depth, (v) => (v === 255 ? maxD + 1 : v));
      let tmp = new Float32Array(N);
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < N; i++) {
          if (terrain[i] !== T.WATER) { tmp[i] = wd[i]; continue; }
          let sum = wd[i], cnt = 1;
          for (let d = 0; d < 6; d++) {
            const n = nb[i * 6 + d];
            if (n >= 0 && terrain[n] === T.WATER) { sum += wd[n]; cnt++; }
          }
          tmp[i] = sum / cnt;
        }
        [wd, tmp] = [tmp, wd];
      }
    }

    ctx.fillStyle = '#1b4468';
    ctx.fillRect(0, 0, this.worldW, this.worldH);

    for (let i = 0; i < N; i++) {
      const [x, y] = this.center(i);
      const t = terrain[i];
      const j = hash(i);
      let color;
      if (t === T.WATER) {
        const k = wd ? Math.max(0, Math.min(1, (wd[i] - 1) / 8)) : Math.min(1, (Math.min(depth[i], 6) - 1) / 5);
        color = mix('#4a90bf', '#1b4468', k);
      }
      else if (t === T.RIVER) color = shade('#95c862', 0.97 + j * 0.06); // úrodná niva
      else color = shade(TERRAIN[t].color, 0.93 + j * 0.12);
      ctx.fillStyle = color;
      ctx.beginPath();
      this.hexPath(ctx, x, y, 1.03);
      ctx.fill();
    }

    // jemná mřížka na pevnině
    ctx.strokeStyle = 'rgba(0,0,0,0.07)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      if (terrain[i] === T.WATER) continue;
      const [x, y] = this.center(i);
      this.hexPath(ctx, x, y, 1);
    }
    ctx.stroke();

    const mouths = this.drawRivers(ctx);

    // dekorace terénu
    const trees = decorSprites(this.res);
    for (let i = 0; i < N; i++) {
      const t = terrain[i];
      const [x, y] = this.center(i);
      if (t === T.FOREST) {
        this.drawForest(ctx, i, x, y, trees);
      } else if (t === T.MOUNTAIN) {
        this.drawMountain(ctx, i, x, y, trees);
      } else if (t === T.HILLS) {
        this.drawHills(ctx, i, x, y, trees);
      } else if (t === T.CRATER) {
        // spálená země: nepravidelné praskliny a pásy popela, žádné kruhy ani díry
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let k = 0; k < 3; k++) {
          const a0 = (hash(i * 7 + k) + k / 3) * Math.PI * 2;
          ctx.strokeStyle = '#1d1512';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a0) * S * 0.12, y + Math.sin(a0) * S * 0.12);
          for (let q = 1; q <= 3; q++) {
            const a1 = a0 + (hash(i * 13 + k * 5 + q) - 0.5) * 1.1;
            ctx.lineTo(x + Math.cos(a1) * S * (0.12 + q * 0.26), y + Math.sin(a1) * S * (0.12 + q * 0.26));
          }
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(150,130,118,0.28)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        const ay = (hash(i + 31) - 0.5) * S * 0.9;
        ctx.moveTo(x - S * 0.55, y + ay);
        ctx.lineTo(x + S * 0.5, y + ay + (hash(i + 57) - 0.5) * S * 0.5);
        ctx.stroke();
      } else if (t === T.DESERT) {
        this.drawDesert(ctx, i, x, y, trees);
      }
    }

    // pobřeží
    ctx.strokeStyle = 'rgba(245,235,200,0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      if (terrain[i] === T.WATER) continue;
      const [x, y] = this.center(i);
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n < 0 || terrain[n] !== T.WATER || mouths.has(i * 6 + d)) continue; // v ústí řeky pobřežní linka chybí
        const [a, b] = EDGE_CORNERS[d];
        ctx.moveTo(x + CORNERS[a][0], y + CORNERS[a][1]);
        ctx.lineTo(x + CORNERS[b][0], y + CORNERS[b][1]);
      }
    }
    ctx.stroke();
  }

  /** Hex změnil vlastníka → označí dlaždice, kterých se dotýká jeho výplň i hranice. */
  markOwner(i) {
    const [x, y] = this.center(i);
    const m = S * 1.5, tw = SW * TILE_C, th = S * 1.5 * TILE_R;
    const tx0 = Math.max(0, Math.floor((x - m) / tw)), tx1 = Math.min(this.tilesX - 1, Math.floor((x + m) / tw));
    const ty0 = Math.max(0, Math.floor((y - m) / th)), ty1 = Math.min(this.tilesY - 1, Math.floor((y + m) / th));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.dirtyTiles.add(ty * this.tilesX + tx);
  }

  /** Výplně a hranice daných hexů. Ořez a transformaci nastaví volající. */
  paintOwners(ctx, hexes) {
    const { owner, nb, players, pid } = this.G;
    const fills = new Map(), borders = new Map();
    for (const i of hexes) {
      const o = owner[i];
      if (o < 0) continue;
      const [x, y] = this.center(i);
      let f = fills.get(o);
      if (!f) { f = new Path2D(); fills.set(o, f); borders.set(o, new Path2D()); }
      this.hexPath(f, x, y, 1.02);
      const b = borders.get(o);
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && owner[n] === o) continue;
        const [ca, cb] = EDGE_CORNERS[d];
        b.moveTo(x + CORNERS[ca][0], y + CORNERS[ca][1]);
        b.lineTo(x + CORNERS[cb][0], y + CORNERS[cb][1]);
      }
    }
    // pevné pořadí podle id → překreslená dlaždice vypadá stejně jako celá vrstva (výplně se nepatrně překrývají)
    const ids = [...fills.keys()].sort((a, b) => a - b);
    for (const o of ids) {
      ctx.fillStyle = rgba(players[o].color, 0.52);
      ctx.fill(fills.get(o));
    }
    ctx.lineCap = 'round';
    for (const o of ids) {
      const b = borders.get(o);
      ctx.strokeStyle = shade(players[o].color, 0.55);
      ctx.lineWidth = 2.4;
      ctx.stroke(b);
      if (o === pid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.2;
        ctx.stroke(b);
      }
    }
  }

  redrawOwners() {
    const ctx = this.ownerLayer.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.ownerLayer.width, this.ownerLayer.height);
    ctx.setTransform(this.res, 0, 0, this.res, 0, 0);
    this.paintOwners(ctx, this.G.owner.keys());
    this.dirtyTiles.clear();
  }

  /** Překreslí jen označené dlaždice; ořez je v celých pixelech vrstvy, takže nevznikají švy. */
  redrawOwnerTiles() {
    const { w, h } = this.G;
    const ctx = this.ownerLayer.getContext('2d');
    const res = this.res, tw = SW * TILE_C, th = S * 1.5 * TILE_R;
    const stamp = this.hexStamp, seq = ++this.stampSeq;
    const hexes = [], clip = new Path2D();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const t of this.dirtyTiles) {
      const tx = t % this.tilesX, ty = (t / this.tilesX) | 0;
      const x0 = tx * tw, y0 = ty * th, x1 = x0 + tw, y1 = y0 + th;
      const px = Math.floor(x0 * res), py = Math.floor(y0 * res);
      const pw = Math.ceil(x1 * res) - px, ph = Math.ceil(y1 * res) - py;
      ctx.clearRect(px, py, pw, ph);
      clip.rect(px, py, pw, ph);
      // hexy, jejichž výplň nebo hranice může do dlaždice zasahovat (rezerva 2 hexy)
      const c0 = Math.max(0, Math.floor(x0 / SW) - 2), c1 = Math.min(w - 1, Math.ceil(x1 / SW) + 2);
      const r0 = Math.max(0, Math.floor(y0 / (S * 1.5)) - 2), r1 = Math.min(h - 1, Math.ceil(y1 / (S * 1.5)) + 2);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * w + c;
          if (stamp[i] !== seq) { stamp[i] = seq; hexes.push(i); }
        }
      }
    }
    ctx.clip(clip);
    ctx.setTransform(res, 0, 0, res, 0, 0);
    this.paintOwners(ctx, hexes);
    ctx.restore();
    this.stats.tiles += this.dirtyTiles.size;
    this.dirtyTiles.clear();
  }

  /**
   * Pozice štítků: v každé oblasti (souvislém kusu území) vlastní hex nejblíže jejímu těžišti. Jméno hráče stojí
   * v jeho největší oblasti (`labels`), ostatní oblasti mají jen počet vojáků své posádky (`regLabels`).
   */
  computeLabels() {
    const { w, h, owner, region } = this.G;
    if (!region) return;
    const sums = new Map();
    for (let r = 0, i = 0; r < h; r++) {
      for (let c = 0; c < w; c++, i++) {
        const id = region[i];
        if (id < 0) continue;
        let s = sums.get(id);
        if (!s) { s = [0, 0, 0]; sums.set(id, s); }
        s[0] += SW * (c + 0.5 * (r & 1)) + SW / 2;
        s[1] += S * 1.5 * r + S;
        s[2]++;
      }
    }
    const best = new Map();
    for (const [id, s] of sums) best.set(id, { cx: s[0] / s[2], cy: s[1] / s[2], d: Infinity, x: 0, y: 0, n: s[2], o: owner[id], rid: id });
    for (let r = 0, i = 0; r < h; r++) {
      for (let c = 0; c < w; c++, i++) {
        const id = region[i];
        if (id < 0) continue;
        const b = best.get(id);
        const x = SW * (c + 0.5 * (r & 1)) + SW / 2, y = S * 1.5 * r + S;
        const d = (x - b.cx) ** 2 + (y - b.cy) ** 2;
        if (d < b.d) { b.d = d; b.x = x; b.y = y; }
      }
    }
    const main = new Map(); // hráč -> oblast s hlavním městem, jinak největší
    for (const b of best.values()) if (!main.has(b.o) || b.n > main.get(b.o).n) main.set(b.o, b);
    for (const p of this.G.players) {
      const b = p.cap >= 0 && owner[p.cap] === p.id && best.get(region[p.cap]);
      if (b) main.set(p.id, b);
    }
    this.labels = [...main.values()].map((b) => ({ o: b.o, x: b.x, y: b.y, n: b.n, rid: b.rid }));
    this.regLabels = [...best.values()].filter((b) => main.get(b.o) !== b).map((b) => ({ o: b.o, x: b.x, y: b.y, n: b.n, rid: b.rid }));
  }

  // ------------------------------------------------------------------ síla na hranici

  /** Hrany mezi mými hexy a hexy jiných hráčů a maska mého území; mění se jen se změnou vlastníků. */
  collectFrontEdges() {
    const { owner, nb, pid } = this.G;
    const edges = [];
    const mask = new Path2D();
    if (pid >= 0) {
      for (let i = 0; i < owner.length; i++) {
        if (owner[i] !== pid) continue;
        if (this.useFrontMask) { const [x, y] = this.center(i); this.hexPath(mask, x, y, 1.02); }
        for (let d = 0; d < 6; d++) {
          const n = nb[i * 6 + d];
          if (n >= 0 && owner[n] >= 0 && owner[n] !== pid) edges.push({ i, n, d });
        }
      }
    }
    this.frontEdges = edges;
    this.frontMask = mask;
  }

  /**
   * Obarví každou hranu podle poměru „kolik jeho hexů dobudu já“ ku „kolik mých dobude on“.
   * Obojí počítá hexCost ze sdílených pravidel, takže zahrnuje terén, hustotu vojáků, obranu i vojenské základny.
   * Vrací { edges, ks } (ks[e] = index do FRONT_COLORS, -1 = nekreslit), nebo null, když se nic nezměnilo.
   */
  frontClasses(now) {
    this.frontDirty = false;
    this.frontAt = now;
    const G = this.G;
    const me = G.players[G.pid];
    if (!me?.alive || G.phase !== 'play') {
      if (!this.frontKs) {
        if (this.frontCleared) return null;
        this.frontCleared = true;
        return { edges: [], ks: new Int8Array(0) };
      }
      this.frontKs = null;
      this.frontCleared = true;
      return { edges: [], ks: new Int8Array(0) };
    }
    this.frontCleared = false;
    const fresh = !this.frontEdges;
    if (fresh) this.collectFrontEdges();
    const { owner, terrain, building, nb } = G;
    // posádka oblasti hexu a cena jeho dobytí podle hustoty té oblasti
    const troopsAt = (i) => G.regTroops.get(G.region[i]) || 0;
    const costOn = (i, q) => hexCost(terrain[i], false, troopsAt(i) / Math.max(1, G.regSize.get(G.region[i]) || 1), q.d / 100, fortCovered(i, owner, building, nb, G.site), G.cut[i] === 1);
    const edges = this.frontEdges;
    const ks = new Int8Array(edges.length); // -1 = hrana se nekreslí (spojenec, mrtvý hráč)
    edges.forEach(({ i, n }, e) => {
      const q = G.players[owner[n]];
      if (!q?.alive || me.al?.includes(q.id)) { ks[e] = -1; return; }
      // síla mé oblasti proti síle jeho oblasti, každá vážená cenou svého hexu
      const mine = troopsAt(i) * costOn(i, me), theirs = troopsAt(n) * costOn(n, q);
      const lr = theirs <= 0 ? 9 : mine <= 0 ? -9 : Math.log2(mine / theirs);
      let k = 0;
      while (k < FRONT_STEPS.length && lr > FRONT_STEPS[k]) k++;
      ks[e] = k;
    });
    // stejné hrany ve stejných barvách → výsledek by vyšel stejně
    const prev = this.frontKs;
    this.frontKs = ks;
    if (!fresh && prev && prev.length === ks.length && prev.every((k, e) => k === ks[e])) return null;
    return { edges, ks };
  }

  /** Hrany se tlustě vykreslí do malé vrstvy, rozmažou a ořízne je moje území → záře od hranice dovnitř. */
  buildFront(now) {
    if (!this.frontLayer) {
      this.frontRes = Math.min(0.3, 1100 / this.worldW, 1100 / this.worldH);
      this.frontLayer = document.createElement('canvas');
      this.frontLayer.width = Math.ceil(this.worldW * this.frontRes);
      this.frontLayer.height = Math.ceil(this.worldH * this.frontRes);
      this.frontKs = null;
      this.frontCleared = false;
    }
    const fc = this.frontClasses(now);
    if (!fc) return;
    const paths = FRONT_COLORS.map(() => new Path2D());
    this.frontEmpty = true;
    fc.edges.forEach(({ i, d }, e) => {
      if (fc.ks[e] < 0) return;
      const [x, y] = this.center(i);
      const [ca, cb] = EDGE_CORNERS[d];
      paths[fc.ks[e]].moveTo(x + CORNERS[ca][0], y + CORNERS[ca][1]);
      paths[fc.ks[e]].lineTo(x + CORNERS[cb][0], y + CORNERS[cb][1]);
      this.frontEmpty = false;
    });
    this.frontLines = paths;
    if (this.frontMode === 'lines') return; // čáry se kreslí rovnou v drawFront, vrstva se nepoužije
    const ctx = this.frontLayer.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.frontLayer.width, this.frontLayer.height);
    if (this.frontEmpty) return;
    const fr = this.frontRes;
    ctx.setTransform(fr, 0, 0, fr, 0, 0);
    ctx.filter = `blur(${Math.max(1, S * FRONT_GLOW * 0.45 * fr).toFixed(1)}px)`;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = S * FRONT_GLOW;
    paths.forEach((p, k) => { ctx.strokeStyle = FRONT_COLORS[k]; ctx.stroke(p); });
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = '#000';
    ctx.fill(this.frontMask);
    ctx.globalCompositeOperation = 'source-over';
  }

  drawFront(ctx, now) {
    if (!this.frontOn) return;
    if (!this.frontLayer || (this.frontDirty && now - this.frontAt >= FRONT_MIN_MS)) {
      const t0 = performance.now();
      this.buildFront(now);
      this.stats.front += performance.now() - t0;
      this.stats.frontN++;
    }
    if (this.frontEmpty) return;
    if (this.frontMode === 'lines') {
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      this.frontLines.forEach((p, k) => { ctx.strokeStyle = FRONT_COLORS[k]; ctx.stroke(p); });
      return;
    }
    ctx.globalAlpha = FRONT_ALPHA;
    ctx.drawImage(this.frontLayer, 0, 0, this.worldW, this.worldH);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ odříznuté a obklíčené kapsy

  buildPockets() {
    this.pocketsDirty = false;
    this.pocketCut = new Path2D();
    this.sieges = [];
    for (const pk of this.G.pockets) {
      const path = pk.to >= 0 ? new Path2D() : null;
      let sx = 0, sy = 0;
      for (const i of pk.h) {
        const [x, y] = this.center(i);
        this.hexPath(this.pocketCut, x, y, 1);
        if (path) this.hexPath(path, x, y, 1);
        sx += x; sy += y;
      }
      if (path) {
        // odpočet na hexu kapsy nejblíže jejímu těžišti
        const cx = sx / pk.h.length, cy = sy / pk.h.length;
        let bx = cx, by = cy, bd = Infinity;
        for (const i of pk.h) {
          const [x, y] = this.center(i);
          const d = (x - cx) ** 2 + (y - cy) ** 2;
          if (d < bd) { bd = d; bx = x; by = y; }
        }
        this.sieges.push({ pk, path, x: bx, y: by });
      }
    }
  }

  /**
   * Kolika vojenskými základnami a hradbami je každý hex krytý, stejně jako fortCovered, max FORT_MAX.
   * Obsazený průsmyk sice brání jako základna, ale nemá hradby, takže se do zón nepočítá (jinak by kolem
   * osamoceného hexu průsmyku vyrostla hradba). Odříznutý hex základny nekryjí (hexCost je u něj ignoruje). Přepočítá se (i s cestami hradeb) jen po změně
   * vlastníků, budov nebo kapes. Vrací true, když se úrovně změnily.
   */
  syncForts() {
    const G = this.G;
    const key = `${G.ownerVer}|${G.buildVer}`;
    if (key === this.fortKey && G.pockets === this.fortPockets) return false;
    this.fortKey = key;
    this.fortPockets = G.pockets;
    const { owner, nb, cut } = G;
    const lv = this.fortLv?.length === owner.length ? this.fortLv.fill(0) : new Uint8Array(owner.length);
    const cover = (i) => {
      const o = owner[i];
      for (const j of hexesWithin(i, 2, nb)) if (owner[j] === o && lv[j] < R.FORT_MAX) lv[j]++;
    };
    for (const b of G.buildingList) if (b.b === BUILDINGS.fort.id && owner[b.i] >= 0) cover(b.i);
    // hradby města kryjí jeho 3 hexy; sousedí-li se zónou základny, hradba mezi nimi zmizí a zóna se rozšíří
    for (const b of G.buildingList) {
      if ((b.b !== CITY_WALLED_ID && b.b !== CAPITAL_WALLED_ID) || owner[b.i] < 0) continue;
      for (const j of buildingFootprint(b.i, nb, G.building, G.terrain, G.site)) if (owner[j] === owner[b.i] && lv[j] < R.FORT_MAX) lv[j]++;
    }
    for (let i = 0; i < lv.length; i++) if (cut[i] === 1) lv[i] = 0;
    this.fortLv = lv;
    this.buildFortPaths();
    return true;
  }

  /** Úroveň krytí základnami u sousedního hexu z pohledu vlastníka `o` (cizí, voda i okraj mapy = 0). */
  fortNb(i, d, o) {
    const n = this.G.nb[i * 6 + d];
    return n >= 0 && this.G.owner[n] === o ? this.fortLv[n] : 0;
  }

  /**
   * Cesty pásem základen: zesvětlení podle úrovně, tenká linka tam, kde se překrývá víc základen, a hradba
   * s cimbuřím po vnějším okraji. Hradba je „nalhané 3D“: každý kus je hranol vytažený na obrazovce nahoru,
   * vidět je vrchní plocha a boky natočené k divákovi (k jihu), světlo jde zleva shora a stín padá doprava dolů.
   * Boky se třídí do WALL_SIDES odstínů podle natočení, ať jde všechno nakreslit pár voláními fill.
   */
  buildFortPaths() {
    const { owner } = this.G, lv = this.fortLv;
    const fills = [null, new Path2D(), new Path2D(), new Path2D()];
    const flat = new Path2D(), shadow = new Path2D();
    const wall = { sides: WALL_SIDES.map(() => new Path2D()), top: new Path2D() };
    const merlon = { sides: WALL_SIDES.map(() => new Path2D()), top: new Path2D() };
    // Konce kusu hradby u rohů hexu: když hradba pokračuje po vedlejší hraně téhož hexu, roh se stahuje ke středu
    // hexu; když pokračuje do sousedního hexu (obtáčí cizí hex), vede spoj po společné hraně obou hexů pryč od něj.
    // V obou případech svírá spoj s hranou 60°, takže `e` dovnitř je e / sin 60° podél spoje.
    let mit = null;
    const end = (x, y, i, d, k, l) => {
      const c = EDGE_CORNERS[d][k];
      const d2 = EDGE_CORNERS.findIndex(([a, b], j) => j !== d && (a === c || b === c));
      let dx, dy;
      if (this.fortNb(i, d2, owner[i]) < l) { dx = -CORNERS[c][0]; dy = -CORNERS[c][1]; }
      else {
        const [a, b] = EDGE_CORNERS[d];
        dx = CORNERS[c][0] - (CORNERS[a][0] + CORNERS[b][0]); // roh minus střed cizího hexu (oba vůči středu i)
        dy = CORNERS[c][1] - (CORNERS[a][1] + CORNERS[b][1]);
      }
      const len = Math.hypot(dx, dy) * SQRT3 / 2;
      return [x + CORNERS[c][0], y + CORNERS[c][1], dx / len, dy / len];
    };
    // bod na hraně ve vzdálenosti t (0–1) od prvního rohu, `e` dovnitř
    const pt = (t, e) => {
      const [ax, ay, amx, amy, bx, by, bmx, bmy] = mit;
      const px = ax + amx * e, py = ay + amy * e;
      return [px + (bx + bmx * e - px) * t, py + (by + bmy * e - py) * t];
    };
    const poly = (path, pts, dx = 0, dy = 0) => {
      path.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let k = 1; k < pts.length; k++) path.lineTo(pts[k][0] + dx, pts[k][1] + dy);
      path.closePath();
    };
    // hranol nad půdorysem `pts` (konvexní) s výškou h; `ends` = kreslit i boky na koncích kusu (u zubů ano, u hradby je zakryje soused)
    const prism = (dst, pts, base, h, ends) => {
      const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
      for (let k = 0; k < pts.length; k++) {
        if (!ends && k % 2 === 1) continue; // strany 1 a 3 jsou konce kusu (napříč hradbou)
        const a = pts[k], b = pts[(k + 1) % pts.length];
        const [nx, ny] = outNormal(a, b, cx, cy);
        if (ny < 0.05) continue; // bok odvrácený od diváka
        const side = dst.sides[sideShade(nx, ny)];
        side.moveTo(a[0], a[1] - base);
        side.lineTo(b[0], b[1] - base);
        side.lineTo(b[0], b[1] - base - h);
        side.lineTo(a[0], a[1] - base - h);
        side.closePath();
      }
      poly(dst.top, pts, 0, -base - h);
    };
    const flags = [], flagged = new Set();
    for (const b of this.G.buildingList) if (isCapitalId(b.b)) flagged.add(b.i); // palác hlavního města má vlastní prapor
    const feet = [], teeth = []; // půdorysy kusů hradby a zubů pro skutečné 3D (render-3d.js)
    let any = false;
    for (let i = 0; i < lv.length; i++) {
      const l = lv[i];
      if (!l) continue;
      any = true;
      // prapor: na hexu se zdí, pokud žádný jiný prapor nestojí blíž než BANNER_GAP; stojí uprostřed koruny za zuby
      const walls = [0, 1, 2, 3, 4, 5].filter((d) => this.fortNb(i, d, owner[i]) === 0);
      if (walls.length && this.G.building[i] === BUILDINGS.fort.id) flagged.add(i); // pevnost má vlastní prapor
      else if (walls.length && !hexesWithin(i, BANNER_GAP - 1, this.G.nb).some((n) => flagged.has(n))) {
        const [x, y] = this.center(i), d = walls[Math.floor(hash(i * 5 + 1) * walls.length)];
        mit = [...end(x, y, i, d, 0, l), ...end(x, y, i, d, 1, l)];
        const [fx, fy] = pt(0.5, (MERLON_IN + WALL_OUT) / 2);
        flags.push({ x: fx, y: fy - WALL_H, o: owner[i], ph: hash(i) * Math.PI * 2 });
        flagged.add(i);
      }
      const [x, y] = this.center(i);
      this.hexPath(fills[Math.min(3, l)], x, y, 1.02);
      for (let d = 0; d < 6; d++) {
        const nl = this.fortNb(i, d, owner[i]);
        if (nl >= l) continue;
        mit = [...end(x, y, i, d, 0, l), ...end(x, y, i, d, 1, l)];
        if (nl > 0) continue;
        const foot = [pt(0, WALL_IN), pt(1, WALL_IN), pt(1, WALL_OUT), pt(0, WALL_OUT)];
        poly(flat, foot);
        poly(shadow, foot, WALL_H * 0.45, WALL_H * 0.3);
        prism(wall, foot, 0, WALL_H, false);
        feet.push(foot);
        // zuby stojí na vnější polovině koruny hradby
        for (let k = 1; k < MERLONS; k += 2) {
          const t0 = k / MERLONS, t1 = (k + 1) / MERLONS;
          const tooth = [pt(t0, WALL_IN), pt(t1, WALL_IN), pt(t1, MERLON_IN), pt(t0, MERLON_IN)];
          prism(merlon, tooth, WALL_H, MERLON_H, true);
          teeth.push(tooth);
        }
      }
    }
    this.fortPaths = any ? { fills, flat, shadow, wall, merlon, flags, feet, teeth } : null;
  }

  /** Zesvětlení pásem základen v ploše mapy (WebGL je kreslí v shaderu). */
  drawForts(ctx) {
    this.syncForts();
    const fp = this.fortPaths;
    if (!fp) return;
    ctx.fillStyle = rgba(STONE, FORT_TINT); // jeden odstín bez ohledu na překryv pásem
    for (let l = 1; l <= 3; l++) ctx.fill(fp.fills[l]);
  }

  /** Hradby kolem pásem základen (při velkém oddálení jen plochý světlý pás) a na nich vlající prapory v barvě vlastníka. */
  drawWalls(ctx, now, vis) {
    const fp = this.fortPaths;
    if (!fp || this.s3dOn) return;
    ctx.lineJoin = 'round';
    if (this.cam.z < WALL_3D_ZOOM) {
      ctx.strokeStyle = 'rgba(40,34,26,0.6)';
      ctx.lineWidth = 1 / this.cam.z;
      ctx.stroke(fp.flat);
      ctx.fillStyle = WALL_TOP;
      ctx.fill(fp.flat);
      return;
    }
    ctx.fillStyle = 'rgba(10,12,20,0.28)';
    ctx.fill(fp.shadow);
    const outline = WALL_LINE, lw = Math.max(0.35, 0.6 / this.cam.z);
    for (const [part, top] of [[fp.wall, WALL_TOP], [fp.merlon, MERLON_TOP]]) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = lw;
      part.sides.forEach((p, k) => {
        ctx.fillStyle = WALL_SIDES[k];
        ctx.fill(p);
        ctx.stroke(p);
      });
      ctx.fillStyle = top;
      ctx.fill(part.top);
      ctx.stroke(part.top);
    }
    this.drawBanners(ctx, fp.flags, now, vis, lw);
  }

  /** Prapory na hradbách. */
  drawBanners(ctx, flags, now, vis, lw) {
    const players = this.G.players;
    for (const f of flags) {
      const color = players[f.o]?.color;
      if (color && vis(f.x, f.y)) this.drawFlag(ctx, f.x, f.y, color, f.ph, now, lw);
    }
  }

  /**
   * Prapor na žerdi stojící v bodě (x, y), vlaje doprava; `k` zvětší žerď i látku. Vlnu nese wave(),
   * takže se při snížených efektech zastaví.
   */
  drawFlag(ctx, x, y, color, ph, now, lw, k = 1) {
    const N = 5, top = [], bot = [];
    const px = x, py = y - POLE_H * k, fw = FLAG_W * k, fh = FLAG_H * k;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#4a3a28';
    ctx.lineWidth = 0.8 * k;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.lineTo(px, py - 0.6 * k);
    ctx.stroke();
    // látka: horní a dolní okraj se vlní, vlna roste od žerdi ke konci; konec je vystřižený do vlaštovčího ocasu
    for (let m = 0; m <= N; m++) {
      const u = m / N;
      const dy = (this.fx ? Math.sin(now / 240 + ph - u * 2.4) : Math.sin(ph)) * 0.9 * k * u;
      top[m] = [px + u * fw, py + dy];
      bot[m] = [px + u * fw * 0.97, py + fh + dy * 1.15];
    }
    const tail = (top[N - 1][1] + bot[N - 1][1]) / 2;
    ctx.beginPath();
    top.forEach(([tx, ty], m) => (m ? ctx.lineTo(tx, ty) : ctx.moveTo(tx, ty)));
    ctx.lineTo(px + fw * 0.72, tail);
    for (let m = N; m >= 0; m--) ctx.lineTo(bot[m][0], bot[m][1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = shade(color, 0.5);
    ctx.lineWidth = lw;
    ctx.stroke();
    // světlý pruh přes prapor
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 0.7 * k;
    ctx.beginPath();
    for (let m = 0; m <= N - 1; m++) {
      const mx = (top[m][0] + bot[m][0]) / 2, my = (top[m][1] + bot[m][1]) / 2;
      if (m) ctx.lineTo(mx, my); else ctx.moveTo(mx, my);
    }
    ctx.stroke();
    ctx.fillStyle = '#e8c24a';
    ctx.beginPath();
    ctx.arc(px, py - 0.7 * k, 0.75 * k, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Hranol nad konvexním půdorysem `pts` od výšky `base` do `base + h`: boky natočené k divákovi a vrch.
   * Boky jsou kamenné (WALL_SIDES), s `side` se místo toho stínuje zadaná barva (omítka).
   */
  prism3D(ctx, pts, base, h, top, lw, side = null) {
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    ctx.strokeStyle = WALL_LINE;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      const [nx, ny] = outNormal(a, b, cx, cy);
      if (ny < 0.05) continue;
      ctx.fillStyle = side ? shade(side, SIDE_LIGHT[sideShade(nx, ny)]) : WALL_SIDES[sideShade(nx, ny)];
      ctx.beginPath();
      ctx.moveTo(a[0], a[1] - base);
      ctx.lineTo(b[0], b[1] - base);
      ctx.lineTo(b[0], b[1] - base - h);
      ctx.lineTo(a[0], a[1] - base - h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = top;
    ctx.beginPath();
    pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y - base - h) : ctx.moveTo(x, y - base - h)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  /** Šestiboký jehlan (střecha věže) nad šestiúhelníkem `pts` ve výšce `base`; stěny odzadu dopředu, stínované podle natočení. */
  pyramid3D(ctx, pts, base, h, color, lw) {
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    const faces = pts.map((a, k) => [a, pts[(k + 1) % pts.length]]).sort((f, g) => f[0][1] + f[1][1] - g[0][1] - g[1][1]);
    ctx.strokeStyle = shade(color, 0.42);
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    for (const [a, b] of faces) {
      const [nx, ny] = outNormal(a, b, cx, cy);
      ctx.fillStyle = shade(color, 0.6 + 0.5 * (0.5 - 0.5 * nx) + 0.12 * ny);
      ctx.beginPath();
      ctx.moveTo(cx, cy - base - h);
      ctx.lineTo(a[0], a[1] - base);
      ctx.lineTo(b[0], b[1] - base);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  /**
   * Vojenská základna jako pevnost ve stejném 3D jako hradby pásma: šestiúhelníková hradba s cimbuřím a bránou,
   * šestiboké nárožní věže se střechami v barvě vlastníka a uprostřed velitelská věž s praporem. Díly se kreslí odzadu
   * dopředu podle polohy půdorysu, hradby jsou u věží zkrácené, ať je věže správně překrývají.
   */
  drawFort3D(ctx, i, x, y, color, now) {
    const lw = Math.max(0.35, 0.6 / this.cam.z);
    const co = (k, r) => [x + (CORNERS[k % 6][0] * r) / S, y + (CORNERS[k % 6][1] * r) / S];
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const hexAt = (r, dx = 0, dy = 0) => {
      const p = new Path2D();
      for (let k = 0; k < 6; k++) { const [px, py] = co(k, r); k ? p.lineTo(px + dx, py + dy) : p.moveTo(px + dx, py + dy); }
      p.closePath();
      return p;
    };
    // stín, udusaná zem, dlážděné nádvoří a lem v barvě vlastníka
    ctx.fillStyle = 'rgba(10,12,20,0.26)';
    ctx.fill(hexAt(KEEP_RO + 0.5, KEEP_WALL_H * 0.55, KEEP_WALL_H * 0.4));
    ctx.fillStyle = '#b6a77f';
    ctx.fill(hexAt(KEEP_RO + 0.6));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke(hexAt(KEEP_RO + 1.2));
    ctx.fillStyle = '#cdbf98';
    ctx.fill(hexAt(KEEP_RI));

    const items = [];
    const trim = TOWER_R / KEEP_RO;
    for (let k = 0; k < 6; k++) {
      const A = co(k, KEEP_RO), B = co(k + 1, KEEP_RO), Ai = co(k, KEEP_RI), Bi = co(k + 1, KEEP_RI);
      const foot = [lerp(A, B, trim), lerp(A, B, 1 - trim), lerp(Ai, Bi, 1 - trim), lerp(Ai, Bi, trim)];
      items.push({ y: (A[1] + B[1]) / 2, draw: () => {
        this.prism3D(ctx, foot, 0, KEEP_WALL_H, WALL_TOP, lw);
        // zuby cimbuří na vnější polovině koruny
        for (let m = 1; m < 7; m += 2) {
          const t0 = trim + ((1 - 2 * trim) * m) / 7, t1 = trim + ((1 - 2 * trim) * (m + 1)) / 7;
          const o0 = lerp(A, B, t0), o1 = lerp(A, B, t1), i0 = lerp(Ai, Bi, t0), i1 = lerp(Ai, Bi, t1);
          this.prism3D(ctx, [o0, o1, lerp(o1, i1, 0.45), lerp(o0, i0, 0.45)], KEEP_WALL_H, MERLON_H, MERLON_TOP, lw);
        }
        if (k === 2) {
          // brána v levé přední hradbě
          const g0 = lerp(A, B, 0.4), g1 = lerp(A, B, 0.6), gh = KEEP_WALL_H * 0.72;
          ctx.fillStyle = '#3a2a1c';
          ctx.strokeStyle = WALL_LINE;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(g0[0], g0[1]);
          ctx.lineTo(g0[0], g0[1] - gh * 0.7);
          ctx.quadraticCurveTo((g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2 - gh * 1.3, g1[0], g1[1] - gh * 0.7);
          ctx.lineTo(g1[0], g1[1]);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } });
      const [tx, ty] = co(k, KEEP_RO);
      const tower = (r) => Array.from({ length: 6 }, (_, m) => [tx + (CORNERS[m][0] * r) / S, ty + (CORNERS[m][1] * r) / S]);
      items.push({ y: ty, draw: () => {
        this.prism3D(ctx, tower(TOWER_R), 0, TOWER_H, WALL_TOP, lw);
        this.prism3D(ctx, tower(TOWER_R + 0.45), TOWER_H, 1, MERLON_TOP, lw); // ochoz
        this.pyramid3D(ctx, tower(TOWER_R + 0.6), TOWER_H + 1, ROOF_H, color, lw);
      } });
    }
    // velitelská věž: čtverec otočený o 45° (k divákovi míří nárožím), s cimbuřím, okny a praporem
    const dx = x, dy = y - 1.2, hw = DONJON_W / 2, c45 = Math.SQRT1_2;
    const rot = (px, py) => [dx + (px - py) * c45, dy + (px + py) * c45];
    const square = (px, py, b) => [rot(px, py), rot(px + b, py), rot(px + b, py + b), rot(px, py + b)];
    items.push({ y: dy, draw: () => {
      const foot = square(-hw, -hw, DONJON_W);
      this.prism3D(ctx, foot, 0, DONJON_H, WALL_TOP, lw);
      // okna na obou předních stěnách (nároží foot[2] je nejblíž divákovi)
      ctx.fillStyle = '#2c2a33';
      for (const [p0, p1] of [[foot[3], foot[2]], [foot[2], foot[1]]]) {
        for (const z of [3, 6.8]) {
          const at = (t, h) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - h];
          ctx.beginPath();
          ctx.moveTo(...at(0.42, z)); ctx.lineTo(...at(0.58, z)); ctx.lineTo(...at(0.58, z + 1.5)); ctx.lineTo(...at(0.42, z + 1.5));
          ctx.closePath();
          ctx.fill();
        }
      }
      const b = 1.3;
      const blocks = [[-hw, -hw], [-b / 2, -hw], [hw - b, -hw], [hw - b, -b / 2], [hw - b, hw - b], [-b / 2, hw - b], [-hw, hw - b], [-hw, -b / 2]]
        .map(([mx, my]) => square(mx, my, b))
        .sort((p, q) => p[0][1] + p[2][1] - q[0][1] - q[2][1]);
      for (const sq of blocks) this.prism3D(ctx, sq, DONJON_H, MERLON_H, MERLON_TOP, lw);
      this.drawFlag(ctx, dx, dy - DONJON_H, color, hash(i) * 6, now, lw, 0.7);
    } });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
  }

  /** Rozvržení města na hexu i (v jednotkách S od středu hexu): kostel vzadu, domky kolem náměstí, pár stromů. */
  cityLayout(i) {
    let st = (i + 1) * 2654435761 >>> 0;
    const rnd = () => (st = (Math.imul(st, 1103515245) + 12345) >>> 0) / 4294967296;
    const j = (a) => (rnd() - 0.5) * 2 * a;
    const items = [];
    const tx = [0, -0.14, 0.12][i % 3] + j(0.02);
    items.push({ k: 'church', x: tx, y: -0.3 });
    const slots = [[-0.5, -0.32], [0.48, -0.34], [-0.62, 0.08], [0.6, 0.06], [-0.34, 0.46], [0.3, 0.48], [-0.02, 0.2]];
    for (const [sx, sy] of slots) {
      if (sy < -0.2 && Math.abs(sx - tx) < 0.36) continue;
      if (rnd() < 0.16) { items.push({ k: 'tree', x: sx + j(0.04), y: sy + j(0.03), r: 2.2 + j(0.3) }); continue; }
      items.push({
        k: 'house', x: sx + j(0.03), y: sy + j(0.03), turn: (rnd(), false), // vždy stejné natočení jako pevnost; rnd() zůstává kvůli posloupnosti náhody
        w: 4.6 + j(0.6), d: 3.6 + j(0.4), h: HOUSE_H + j(0.4),
        wall: CITY_PLASTER[Math.floor(rnd() * CITY_PLASTER.length)], door: rnd() < 0.6,
      });
    }
    for (const [sx, sy] of [[-0.78, -0.1], [0.78, -0.12], [0.02, 0.74], [-0.5, 0.68], [0.52, 0.66]]) {
      if (rnd() < 0.5) items.push({ k: 'tree', x: sx + j(0.02), y: sy + j(0.02), r: 1.8 + j(0.25) });
    }
    const houses = items.filter((it) => it.k === 'house');
    if (houses.length) houses.reduce((m, h) => (h.w * h.d > m.w * m.d ? h : m)).chimney = true;
    return items;
  }

  /**
   * Rozvržení města, které se vyhne hradbě pásma základen: domky, stromy i kostel se od hran hexu s hradbou
   * odsunou dovnitř, ať jimi zeď neprochází. Co se po posunu překrývá s už umístěnou stavbou, se vynechá
   * (nejdřív stromy, kostel zůstává vždy).
   */
  /** Jednotkové normály hran hexu i, na kterých stojí hradba pásma základen (prázdné pole, když žádná). */
  wallNormals(i) {
    const walls = [];
    if (!this.fortLv?.[i]) return walls;
    const o = this.G.owner[i];
    for (let d = 0; d < 6; d++) {
      if (this.fortNb(i, d, o) !== 0) continue;
      const [a, b] = EDGE_CORNERS[d];
      const nx = (CORNERS[a][0] + CORNERS[b][0]) / 2, ny = (CORNERS[a][1] + CORNERS[b][1]) / 2, len = Math.hypot(nx, ny);
      walls.push([nx / len, ny / len]);
    }
    return walls;
  }

  cityLayoutFit(i) {
    const items = this.cityLayout(i);
    const walls = this.wallNormals(i);
    if (!walls.length) return items;
    const limit = WALL_LIMIT;
    // půdorys stavby jako kruh (v jednotkách světa, vůči středu hexu)
    const circle = (it) => it.k === 'church' ? { x: it.x * S, y: it.y * S - 1.6, r: 5 }
      : it.k === 'tree' ? { x: it.x * S, y: it.y * S, r: it.r * 1.05 }
      : { x: it.x * S, y: it.y * S, r: Math.hypot(it.w / 2 + 0.35, it.d / 2 + 0.35) * 0.85 };
    const placed = [];
    const out = [];
    for (const it of [...items].sort((a, b) => (a.k === 'church' ? -1 : b.k === 'church' ? 1 : a.k === 'tree' ? 1 : b.k === 'tree' ? -1 : 0))) {
      const c = circle(it);
      let moved = false;
      for (let pass = 0; pass < 2; pass++) {
        for (const [nx, ny] of walls) {
          const over = c.x * nx + c.y * ny + c.r - limit;
          if (over > 0) { c.x -= nx * over; c.y -= ny * over; moved = true; }
        }
      }
      if (moved && it.k !== 'church' && placed.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < (q.r + c.r) * 0.8)) continue;
      placed.push(c);
      const dy = it.k === 'church' ? 1.6 : 0;
      out.push(moved ? { ...it, x: c.x / S, y: (c.y + dy) / S } : it);
    }
    return out;
  }

  /**
   * Domek ve stylu pevnosti: kvádr otočený o 45° (k divákovi míří nárožím, vidět jsou dvě stěny s různým
   * světlem) se sedlovou střechou. Místní osa u vede podél hřebene, v napříč; `turn` zrcadlí dům na druhou
   * úhlopříčku. Střešní pole a štíty se kreslí odzadu dopředu. Případně komín s kouřem.
   */
  drawHouse3D(ctx, h, cx, cy, roof, now, lw) {
    const c = Math.SQRT1_2, sg = h.turn ? -1 : 1;
    const P = (u, v, z = 0) => [cx + sg * (u - v) * c, cy + (u + v) * c - z];
    const L = h.w / 2, D = h.d / 2, H = h.h, hr = h.roof ?? HOUSE_ROOF;
    const foot = [P(-L, -D), P(L, -D), P(L, D), P(-L, D)];
    this.prism3D(ctx, foot, 0, H, h.wall, lw, h.wall);
    // okna (a dveře) na obou viditelných stěnách: v = +D je dlouhá, u = +L krátká
    const face = (a, b, t0, t1, z0, z1, fill) => {
      const at = (t, z) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - z];
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(...at(t0, z0)); ctx.lineTo(...at(t1, z0)); ctx.lineTo(...at(t1, z1)); ctx.lineTo(...at(t0, z1));
      ctx.closePath();
      ctx.fill();
    };
    const wz = H * 0.42, ww = 0.9 / h.w, wd = 0.9 / h.d;
    for (const t of [0.25, 0.75]) face(P(-L, D), P(L, D), t - ww / 2, t + ww / 2, wz, wz + 0.9, '#3a3440');
    face(P(L, -D), P(L, D), 0.5 - wd / 2, 0.5 + wd / 2, wz, wz + 0.9, '#3a3440');
    if (h.door) face(P(-L, D), P(L, D), 0.5 - 0.55 / h.w, 0.5 + 0.55 / h.w, 0, 1.6, '#6b4426');
    // střecha s přesahem: dvě pole a dva štíty, seřazené podle hloubky (průměrné y půdorysu)
    const eu = L + 0.35, ev = D + 0.35;
    const lit = (nu, nv) => {
      const nx = sg * (nu - nv) * c, ny = (nu + nv) * c;
      return SIDE_LIGHT[sideShade(nx, ny)];
    };
    const parts = [
      { pts: [[-eu, -ev, H], [eu, -ev, H], [eu, 0, H + hr], [-eu, 0, H + hr]], col: shade(roof, lit(0, -1) + 0.08), line: shade(roof, 0.45) },
      { pts: [[-eu, ev, H], [eu, ev, H], [eu, 0, H + hr], [-eu, 0, H + hr]], col: shade(roof, lit(0, 1) + 0.08), line: shade(roof, 0.45) },
      { pts: [[-L, -D, H], [-L, D, H], [-L, 0, H + hr]], col: shade(h.wall, lit(-1, 0)), line: WALL_LINE },
      { pts: [[L, -D, H], [L, D, H], [L, 0, H + hr]], col: shade(h.wall, lit(1, 0)), line: WALL_LINE },
    ];
    const depth = (pt) => pt.reduce((sum, [u, v]) => sum + (u + v), 0) / pt.length;
    parts.sort((p, q) => depth(p.pts) - depth(q.pts));
    ctx.lineWidth = lw;
    for (const part of parts) {
      ctx.fillStyle = part.col;
      ctx.strokeStyle = part.line;
      ctx.beginPath();
      part.pts.forEach(([u, v, z], k) => (k ? ctx.lineTo(...P(u, v, z)) : ctx.moveTo(...P(u, v, z))));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (!h.chimney) return;
    const cu = L * 0.45, cv = -D * 0.45, base = H + hr * 0.45, top = H + hr + 0.9, q = 0.45;
    const chim = [P(cu - q, cv - q), P(cu + q, cv - q), P(cu + q, cv + q), P(cu - q, cv + q)];
    this.prism3D(ctx, chim, base, top - base, '#5c4a40', lw, '#7a6456');
    if (this.fx) {
      const [sx, sy] = P(cu, cv, top);
      for (let m = 0; m < 3; m++) {
        const t = (now / 2400 + m / 3 + hash(Math.round(cx * 7 + cy))) % 1;
        ctx.fillStyle = `rgba(232,232,236,${0.55 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(sx + 1.6 * t + 0.3 * Math.sin(now / 400 + m), sy - 0.6 - 4 * t, 0.5 + 0.9 * t, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Strom: stín, kmen a koruna ze dvou kruhů (světlá strana vlevo nahoře). */
  drawTree3D(ctx, tx, ty, r, lw) {
    ctx.fillStyle = 'rgba(10,12,20,0.22)';
    ctx.beginPath();
    ctx.ellipse(tx + r * 0.6, ty + r * 0.15, r * 1.05, r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4a3a28';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx, ty - r * 1.2);
    ctx.stroke();
    ctx.strokeStyle = '#2c4a22';
    ctx.lineWidth = lw;
    ctx.fillStyle = '#4f8a3c';
    ctx.beginPath();
    ctx.arc(tx, ty - r * 1.6, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6aa84f';
    ctx.beginPath();
    ctx.arc(tx - r * 0.3, ty - r * 1.85, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Díly města s kotvou i: každý z jeho hexů má vlastní rozvržení domků a stromů (cityLayoutFit), kostel stojí jen
   * na kotvě, na ostatních hexech ho nahradí větší domek. U hlavního města stojí na kotvě místo domků palác
   * (`palace` = zmenšení kvůli hradbě, viz palaceScale). Souřadnice x, y jsou střed hexu ve světě.
   */
  cityParts(i) {
    const G = this.G, cap = isCapitalId(G.building[i]);
    const fp = buildingFootprint(i, G.nb, G.building, G.terrain, G.site);
    return fp.map((h) => {
      const [x, y] = this.center(h);
      if (cap && h === i) return { h, x, y, items: [], palace: this.palaceScale(i) };
      const items = this.cityLayoutFit(h).map((it) => it.k !== 'church' || (h === i && !cap) ? it
        : { k: 'house', x: it.x, y: it.y, turn: false, w: 5.4, d: 4, h: HOUSE_H + 0.8, wall: CITY_PLASTER[h % CITY_PLASTER.length], door: true });
      return { h, x, y, items };
    });
  }

  /** Zmenšení paláce na hexu se zdí pásma základen, ať věže ani palác nezasahují do hradby (1 = bez zmenšení). */
  palaceScale(i) {
    const walls = this.wallNormals(i);
    if (!walls.length) return 1;
    const { tower: t, hall: h, flanks, flankR } = PALACE, c = Math.SQRT1_2, L = h.w / 2, D = h.d / 2;
    const pts = [[t.x, t.y, (t.w / 2) * Math.SQRT2], ...flanks.map(([x, y]) => [x, y, flankR + 0.6])];
    for (const [u, v] of [[-L, -D], [L, -D], [L, D], [-L, D]]) pts.push([h.x + (u - v) * c, h.y + (u + v) * c, 0.4]);
    let k = 1;
    for (const [nx, ny] of walls) for (const [px, py, r] of pts) k = Math.min(k, WALL_LIMIT / (px * nx + py * ny + r));
    return Math.max(0.5, k);
  }

  /**
   * Zem města přes všechny jeho hexy: dlážděná náměstí (šestiúhelníky o poloměru 0,86), mosty přes společné hrany
   * a lem v barvě vlastníka jen na vnějších hranách. Body ve světě; `hex` = šestiúhelníky, `bridge` = čtyřúhelníky,
   * `ring` = úsečky lemu (dvojice bodů).
   */
  cityGround(i, parts) {
    const nb = this.G.nb, fp = parts.map((p) => p.h);
    const corner = (p, k, r) => [p.x + (CORNERS[k][0] * r) / S, p.y + (CORNERS[k][1] * r) / S];
    const hex = [], bridge = [], ring = [];
    for (const p of parts) {
      hex.push(Array.from({ length: 6 }, (_, k) => corner(p, k, S * 0.86)));
      for (let d = 0; d < 6; d++) {
        const n = nb[p.h * 6 + d];
        const [a, b] = EDGE_CORNERS[d];
        if (!fp.includes(n)) { ring.push([corner(p, a, S * 0.92), corner(p, b, S * 0.92)]); continue; }
        if (n < p.h) continue; // společnou hranu vyřídí hex s menším indexem
        const q = parts.find((x) => x.h === n);
        const [a2, b2] = EDGE_CORNERS[(d + 3) % 6];
        bridge.push([corner(p, a, S * 0.86), corner(p, b, S * 0.86), corner(q, a2, S * 0.86), corner(q, b2, S * 0.86)]);
      }
    }
    // mezery ve společných vrcholech: trojúhelník z rohů každé trojice navzájem sousedních hexů
    for (const p of parts) {
      for (let d = 0; d < 6; d++) {
        const n1 = nb[p.h * 6 + d], n2 = nb[p.h * 6 + (d + 1) % 6];
        if (!fp.includes(n1) || !fp.includes(n2) || n1 < p.h || n2 < p.h) continue;
        const tri = [p, parts.find((x) => x.h === n1), parts.find((x) => x.h === n2)];
        const cx = (tri[0].x + tri[1].x + tri[2].x) / 3, cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
        bridge.push(tri.map((q) => {
          let best = 0, bd = Infinity;
          for (let k = 0; k < 6; k++) {
            const c = corner(q, k, S), dd = Math.hypot(c[0] - cx, c[1] - cy);
            if (dd < bd) { bd = dd; best = k; }
          }
          return corner(q, best, S * 0.86);
        }));
      }
    }
    return { hex, bridge, ring };
  }

  /**
   * Město ve stejném 3D jako hradby a pevnost: dlážděná náměstí s cestami přes tři hexy, domky se sedlovými střechami
   * (tašky dobarvené do barvy vlastníka), kostel s věží a stromy. Díly se kreslí odzadu dopředu.
   */
  drawCity3D(ctx, i, x, y, color, now) {
    const lw = Math.max(0.35, 0.6 / this.cam.z);
    const roof = mixHex(CITY_ROOF, color, CITY_ROOF_MIX);
    const parts = this.cityParts(i);
    const ground = this.cityGround(i, parts);
    const poly = (pts) => { const p = new Path2D(); pts.forEach(([px, py], k) => (k ? p.lineTo(px, py) : p.moveTo(px, py))); p.closePath(); return p; };
    ctx.fillStyle = '#d6c9a2';
    for (const pts of [...ground.hex, ...ground.bridge]) ctx.fill(poly(pts));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of ground.ring) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
    // cesty přes náměstí
    ctx.strokeStyle = '#c2ae82';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (const { h, x, y, palace } of parts) {
      if (palace) continue; // nádvoří paláce zůstává bez cesty
      if (h % 2) { ctx.moveTo(x - S * 0.8, y + S * 0.3); ctx.quadraticCurveTo(x, y - S * 0.05, x + S * 0.8, y + S * 0.2); }
      else { ctx.moveTo(x - S * 0.75, y + S * 0.05); ctx.quadraticCurveTo(x + S * 0.1, y + S * 0.35, x + S * 0.78, y - S * 0.05); }
    }
    ctx.stroke();

    const items = parts.flatMap(({ x, y, items, palace }) => palace ? this.palaceItems(ctx, i, x, y, palace, color, now, lw) : items.map((it) => {
      const cx = x + it.x * S, cy = y + it.y * S;
      if (it.k === 'tree') return { y: cy, draw: () => this.drawTree3D(ctx, cx, cy, it.r, lw) };
      if (it.k === 'house') return { y: cy + (it.w + it.d) * 0.35, draw: () => this.drawHouse3D(ctx, it, cx, cy, roof, now, lw) };
      return { y: cy + 3, draw: () => {
        // kostel: vzadu věž s jehlanovou střechou v barvě vlastníka, před ní loď se sedlovou střechou podél osy y
        // věž: čtverec otočený o 45° jako velitelská věž pevnosti
        const sx = cx, sy = cy - 4, hw = STEEPLE_W / 2, c45 = Math.SQRT1_2;
        const R = (u, v) => [sx + (u - v) * c45, sy + (u + v) * c45];
        const foot = [R(-hw, -hw), R(hw, -hw), R(hw, hw), R(-hw, hw)];
        this.prism3D(ctx, foot, 0, STEEPLE_H, '#f4ecd8', lw, '#f4ecd8');
        // zvukové okno na obou předních stěnách
        ctx.fillStyle = '#3a3440';
        for (const [a, b2] of [[foot[3], foot[2]], [foot[2], foot[1]]]) {
          const at = (t, z) => [a[0] + (b2[0] - a[0]) * t, a[1] + (b2[1] - a[1]) * t - z];
          ctx.beginPath();
          ctx.moveTo(...at(0.35, STEEPLE_H - 3)); ctx.lineTo(...at(0.65, STEEPLE_H - 3)); ctx.lineTo(...at(0.65, STEEPLE_H - 1.4)); ctx.lineTo(...at(0.35, STEEPLE_H - 1.4));
          ctx.closePath();
          ctx.fill();
        }
        const roofFoot = [R(-hw - 0.4, -hw - 0.4), R(hw + 0.4, -hw - 0.4), R(hw + 0.4, hw + 0.4), R(-hw - 0.4, hw + 0.4)];
        this.pyramid3D(ctx, roofFoot, STEEPLE_H, STEEPLE_ROOF, color, lw);
        ctx.fillStyle = '#e8c24a';
        ctx.beginPath();
        ctx.arc(sx, sy - STEEPLE_H - STEEPLE_ROOF - 0.4, 0.5, 0, Math.PI * 2);
        ctx.fill();
        // loď je před věží, kreslí se až po ní
        this.drawHouse3D(ctx, { w: 6.4, d: 4.2, h: CHURCH_H, turn: false, wall: '#f4ecd8', door: true, roof: 3 }, cx, cy + 0.8, roof, now, lw);
      } };
    }));
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
  }

  /**
   * Palác hlavního města na hexu se středem (x, y), zmenšený o k: díly { y, draw } k seřazení odzadu dopředu
   * spolu s domky okolních hexů. Věž je čtverec otočený o 45° jako velitelská věž pevnosti.
   */
  palaceItems(ctx, i, x, y, k, color, now, lw) {
    const { tower: t, hall: h, flanks, flankR, flankH } = PALACE, c45 = Math.SQRT1_2;
    const P = (px, py) => [x + px * k, y + py * k];
    const items = [];
    const [tx, ty] = P(t.x, t.y), tH = t.h * k;
    const sq = (px, py, b) => {
      const rot = (u, v) => [tx + (u - v) * c45 * k, ty + (u + v) * c45 * k];
      return [rot(px, py), rot(px + b, py), rot(px + b, py + b), rot(px, py + b)];
    };
    items.push({ y: ty, draw: () => {
      const hw = t.w / 2, foot = sq(-hw, -hw, t.w);
      this.prism3D(ctx, foot, 0, tH, PALACE_WALL, lw, PALACE_WALL);
      ctx.fillStyle = '#3a3440';
      for (const [p0, p1] of [[foot[3], foot[2]], [foot[2], foot[1]]]) {
        for (const z of [4, 7.5, 10]) {
          const at = (u, zz) => [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u - zz * k];
          ctx.beginPath();
          ctx.moveTo(...at(0.4, z)); ctx.lineTo(...at(0.6, z)); ctx.lineTo(...at(0.6, z + 1.3)); ctx.lineTo(...at(0.4, z + 1.3));
          ctx.closePath();
          ctx.fill();
        }
      }
      // zlatá koruna: obruč a hroty v rozích a uprostřed stran
      const e = 0.35;
      this.prism3D(ctx, sq(-hw - e, -hw - e, t.w + 2 * e), tH, 0.7 * k, GOLD, lw, GOLD);
      const spikes = crownSpikes(hw + e).map(([mx, my, b]) => sq(mx, my, b)).sort((p, q) => p[0][1] + p[2][1] - q[0][1] - q[2][1]);
      for (const sp of spikes) this.pyramid3D(ctx, sp, tH + 0.7 * k, t.crown * k, GOLD, lw);
      this.drawFlag(ctx, tx, ty - tH - 0.7 * k, color, hash(i) * 6, now, lw, 0.9 * k);
    } });
    const [hx, hy] = P(h.x, h.y);
    const hall = { w: h.w * k, d: h.d * k, h: h.h * k, roof: h.roof * k, turn: false, wall: PALACE_WALL, door: true };
    items.push({ y: hy + (hall.w + hall.d) * 0.35, draw: () => this.drawHouse3D(ctx, hall, hx, hy, color, now, lw) });
    for (const [fx, fy] of flanks) {
      const [cx, cy] = P(fx, fy);
      const hex = (r) => Array.from({ length: 6 }, (_, m) => [cx + (CORNERS[m][0] * r * k) / S, cy + (CORNERS[m][1] * r * k) / S]);
      items.push({ y: cy, draw: () => {
        this.prism3D(ctx, hex(flankR), 0, flankH * k, WALL_TOP, lw);
        this.prism3D(ctx, hex(flankR + 0.45), flankH * k, 1 * k, MERLON_TOP, lw);
        this.pyramid3D(ctx, hex(flankR + 0.6), (flankH + 1) * k, ROOF_H * k, color, lw);
      } });
    }
    return items;
  }

  /** Odříznuté území je šrafované, obklíčené kapsy blikají (odpočet do kapitulace kreslí drawSiegeTimers). */
  drawPockets(ctx, now) {
    if (!this.G.pockets.length) return;
    if (!this.hatch) {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const h = c.getContext('2d');
      h.strokeStyle = 'rgba(0,0,0,0.38)';
      h.lineWidth = 2;
      h.beginPath();
      h.moveTo(-2, 10); h.lineTo(10, -2);
      h.moveTo(-2, 2); h.lineTo(2, -2);
      h.moveTo(6, 10); h.lineTo(10, 6);
      h.stroke();
      this.hatch = ctx.createPattern(c, 'repeat');
    }
    ctx.fillStyle = this.hatch;
    ctx.fill(this.pocketCut);
    const blink = 0.5 + 0.5 * this.wave(now, 180);
    for (const s of this.sieges) {
      ctx.fillStyle = `rgba(255,40,40,${0.12 + 0.28 * blink})`;
      ctx.fill(s.path);
      ctx.strokeStyle = `rgba(255,80,80,${0.5 + 0.5 * blink})`;
      ctx.lineWidth = 2 / this.cam.z + 0.5;
      ctx.stroke(s.path);
    }
  }

  drawSiegeTimers(ctx) {
    for (const s of this.sieges) {
      const left = Math.max(0, Math.ceil(s.pk.end - this.G.time));
      this.iconText(ctx, '🔒', `${left} s`, s.x, s.y, this.siegeSize(), '#ffd6d6', 700);
    }
  }

  siegeSize() {
    return Math.max(S * 0.8, 11 / this.cam.z);
  }

  /** Spodní okraj odpočtu kapsy, který by zakryl štítek velikosti fs na (x, y), jinak null. */
  siegeBelow(x, y, fs) {
    const ts = this.siegeSize();
    for (const s of this.sieges) {
      if (Math.abs(s.x - x) < Math.max(fs, ts) * 2.5 && Math.abs(s.y - y) < (fs + ts) * 1.2) return s.y + ts * 0.6;
    }
    return null;
  }

  flash(i) {
    if (this.fx) this.flashes.set(i, performance.now());
  }

  /** Výbuch atomovky: záblesk a rázová vlna o poloměru r hexů. */
  boom(i, r) {
    const [x, y] = this.center(i);
    this.booms.push({ x, y, r, t0: performance.now() });
  }

  drawBooms(ctx, now) {
    this.booms = this.booms.filter((b) => now - b.t0 < BOOM_MS);
    for (const b of this.booms) {
      const k = (now - b.t0) / BOOM_MS;
      const rad = S * SQRT3 * (b.r + 0.6);
      if (this.fx) {
        ctx.fillStyle = `rgba(255,235,190,${0.85 * Math.max(0, 1 - k * 2.2)})`;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rad * Math.min(1, 0.4 + k * 2), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(255,120,40,${0.9 * (1 - k)})`;
        ctx.lineWidth = (8 * (1 - k) + 1) / this.cam.z + 1;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rad * (0.3 + 1.3 * k), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
      this.iconText(ctx, 'nuke', '', b.x, b.y - S * (1 + 2 * k), Math.max(S * 1.6, 22 / this.cam.z), '#ffb36b', 800);
      ctx.globalAlpha = 1;
    }
  }

  /** Atomovky ve vzduchu: pulzující okruh výbuchu a odpočet dopadu. */
  drawNukes(ctx, now) {
    const G = this.G;
    const pulse = 0.5 + 0.5 * this.wave(now, 150);
    for (const n of G.nukes) {
      const [x, y] = this.center(n.i);
      const rad = S * SQRT3 * (R.NUKE_RADIUS + 0.5);
      ctx.fillStyle = `rgba(255,60,40,${0.12 + 0.1 * pulse})`;
      ctx.strokeStyle = `rgba(255,70,50,${0.7 + 0.3 * pulse})`;
      ctx.lineWidth = 2.5 / this.cam.z + 1;
      ctx.setLineDash([S * 0.5, S * 0.3]);
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      this.iconText(ctx, 'nuke', `${n.e} s`, x, y, Math.max(S * 1.1, 15 / this.cam.z), '#fff', 800);
    }
  }

  // Střet útoku s protiútokem: záblesk v místě srážky a plovoucí ztráta; přeživší útok krátce zrudne.
  clash(m) {
    const now = performance.now();
    const [x, y] = this.center(m.i);
    this.clashes.push({ x, y, n: m.n, t0: now });
    const l = m.id >= 0 && this.atLabels.get(m.id);
    if (l) l.hit = now;
    else if (m.id >= 0) this.atLabels.set(m.id, { x, y, v: null, hit: now });
  }

  // Nahlásí útok na mě ve světových souřadnicích. Blízká varování téhož útočníka se slévají.
  // `hit` = skutečná ztráta (rozsvítí výrazný záblesk), jinak jen udržuje varování naživu.
  alert(x, y, o, kind, key = null, hit = true) {
    const now = performance.now();
    let a = key ? this.alerts.find((q) => q.key === key)
      : this.alerts.find((q) => !q.key && q.o === o && Math.hypot(q.x - x, q.y - y) < ALERT_MERGE);
    if (!a) {
      a = { id: ++this.alertSeq, key, o, kind, x, y, t0: now, tHit: now, tLast: now };
      this.alerts.push(a);
      return a;
    }
    a.x += (x - a.x) * 0.25;
    a.y += (y - a.y) * 0.25;
    a.tLast = now;
    if (hit) a.tHit = now;
    return a;
  }

  toScreen(x, y) {
    return [(x - this.cam.x) * this.cam.z, (y - this.cam.y) * this.cam.z];
  }

  onScreen(x, y, margin = 0) {
    const [sx, sy] = this.toScreen(x, y);
    return sx >= margin && sy >= margin && sx <= this.vw - margin && sy <= this.vh - margin;
  }

  updateBoats(boats) {
    const now = performance.now();
    const next = new Map();
    for (const b of boats) {
      const [ax, ay] = this.center(b.a);
      const [bx, by] = this.center(b.b);
      const f = Math.min(1, b.f);
      const to = [ax + (bx - ax) * f, ay + (by - ay) * f];
      const prev = this.boatPos.get(b.id);
      const from = prev ? this.currentBoat(prev, now) : to;
      next.set(b.id, { from, to, t0: now, dir: bx - ax, dy: by - ay });
    }
    this.boatPos = next;
  }

  // loď: trup s kýlem, paluba, stěžeň s plachtou v barvě hráče, vlnící se kýl a pěna za zádí
  drawBoat(ctx, x, y, bp, color, now, id) {
    const dirX = bp.dir >= 0 ? 1 : -1;
    const bob = this.fx ? Math.sin(now / 340 + id * 1.7) : 0;
    ctx.save();
    ctx.translate(x, y + bob * S * 0.05);
    ctx.scale(dirX, 1);

    // stín a pěna na hladině
    ctx.fillStyle = 'rgba(0,20,40,0.28)';
    ctx.beginPath(); ctx.ellipse(0, S * 0.5, S * 0.95, S * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    if (this.fx) {
      const w = 0.5 + 0.5 * Math.sin(now / 160 + id);
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.2 * w})`;
      ctx.lineWidth = Math.max(1, S * 0.07);
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const len = S * (0.5 + 0.35 * k) * (0.8 + 0.2 * w);
        ctx.beginPath();
        ctx.moveTo(-S * 0.85 - k * S * 0.12, S * (0.28 + k * 0.1));
        ctx.lineTo(-S * 0.85 - len, S * (0.3 + k * 0.1) + (k - 1) * S * 0.04);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, S * 0.08);
    ctx.beginPath();
    ctx.moveTo(-S * 0.7, S * 0.5); ctx.quadraticCurveTo(0, S * 0.62, S * 0.8, S * 0.46);
    ctx.stroke();

    // trup (špičatý příď vpravo)
    const hull = ctx.createLinearGradient(0, 0, 0, S * 0.5);
    hull.addColorStop(0, '#8a5a30'); hull.addColorStop(1, '#4e301a');
    ctx.fillStyle = hull;
    ctx.strokeStyle = 'rgba(20,10,0,0.9)';
    ctx.lineWidth = Math.max(1, S * 0.07);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-S * 0.85, 0);
    ctx.lineTo(S * 0.7, 0);
    ctx.quadraticCurveTo(S * 1.0, S * 0.02, S * 1.12, -S * 0.14);   // zdvižený příď
    ctx.quadraticCurveTo(S * 0.95, S * 0.42, S * 0.4, S * 0.5);
    ctx.lineTo(-S * 0.55, S * 0.5);
    ctx.quadraticCurveTo(-S * 0.85, S * 0.38, -S * 0.85, 0);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // pruh v barvě hráče podél boku
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-S * 0.82, S * 0.06); ctx.lineTo(S * 0.82, S * 0.06);
    ctx.quadraticCurveTo(S * 0.9, S * 0.13, S * 0.8, S * 0.2);
    ctx.lineTo(-S * 0.78, S * 0.2); ctx.closePath(); ctx.fill();
    // paluba a zábradlí
    ctx.fillStyle = '#d9b680';
    ctx.beginPath(); ctx.ellipse(0, -S * 0.02, S * 0.8, S * 0.1, 0, 0, Math.PI * 2); ctx.fill();

    // stěžeň
    ctx.strokeStyle = '#3a2512';
    ctx.lineWidth = Math.max(1.2, S * 0.09);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -S * 1.25); ctx.stroke();
    // hlavní plachta (nadmutá)
    const flap = this.fx ? Math.sin(now / 260 + id) * S * 0.05 : 0;
    ctx.fillStyle = '#f6f1e4';
    ctx.strokeStyle = 'rgba(40,30,20,0.8)';
    ctx.lineWidth = Math.max(1, S * 0.05);
    ctx.beginPath();
    ctx.moveTo(S * 0.05, -S * 1.2);
    ctx.quadraticCurveTo(S * (0.8 + 0.1), -S * 0.75 + flap, S * 0.7, -S * 0.22);
    ctx.lineTo(S * 0.05, -S * 0.22);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // znak hráče na plachtě
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(S * 0.32, -S * 0.68, S * 0.17, 0, Math.PI * 2); ctx.fill();
    // zadní kosatka
    ctx.fillStyle = shade(color, 0.85);
    ctx.beginPath();
    ctx.moveTo(-S * 0.05, -S * 1.0); ctx.lineTo(-S * 0.62, -S * 0.25); ctx.lineTo(-S * 0.05, -S * 0.25);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // vlajka na stěžni
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -S * 1.25); ctx.lineTo(-S * 0.38, -S * (1.17 + (this.fx ? 0.03 * Math.sin(now / 120 + id) : 0))); ctx.lineTo(0, -S * 1.08);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  currentBoat(bp, now) {
    const k = Math.min(1, (now - bp.t0) / BOAT_LERP_MS);
    return [bp.from[0] + (bp.to[0] - bp.from[0]) * k, bp.from[1] + (bp.to[1] - bp.from[1]) * k];
  }

  // ------------------------------------------------------------------ kamera

  fit() {
    const z = Math.min(this.vw / this.worldW, this.vh / this.worldH) * 0.92;
    this.cam.z = z;
    this.cam.x = this.worldW / 2 - this.vw / 2 / z;
    this.cam.y = this.worldH / 2 - this.vh / 2 / z;
  }

  focus(x, y, z) {
    if (z) this.cam.z = z;
    this.cam.x = x - this.vw / 2 / this.cam.z;
    this.cam.y = y - this.vh / 2 / this.cam.z;
    this.clamp();
  }

  screenToWorld(sx, sy) {
    return [sx / this.cam.z + this.cam.x, sy / this.cam.z + this.cam.y];
  }

  hexAt(sx, sy) {
    if (!this.G) return -1;
    const [x, y] = this.screenToWorld(sx, sy);
    return pixelToHex(x, y, this.G.w, this.G.h, S);
  }

  // můj útok, jehož zaměřovač leží pod kurzorem (nejbližší), jinak null
  attackAt(sx, sy) {
    if (!this.G) return null;
    const [wx, wy] = this.screenToWorld(sx, sy);
    const r = Math.max(S * 1.1, 12 / this.cam.z);
    let best = null, bd = r * r;
    for (const at of this.G.attacks) {
      if (at.a !== this.G.pid) continue;
      const [x, y] = this.center(at.tg);
      const d = (x - wx) ** 2 + (y - wy) ** 2;
      if (d <= bd) { bd = d; best = at; }
    }
    return best;
  }

  zoomAt(sx, sy, factor) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    const minZ = Math.min(this.vw / this.worldW, this.vh / this.worldH) * 0.5;
    this.cam.z = Math.max(minZ, Math.min(6, this.cam.z * factor));
    this.cam.x = wx - sx / this.cam.z;
    this.cam.y = wy - sy / this.cam.z;
    this.clamp();
  }

  pan(dx, dy) {
    this.cam.x -= dx / this.cam.z;
    this.cam.y -= dy / this.cam.z;
    this.clamp();
  }

  clamp() {
    const vw = this.vw / this.cam.z, vh = this.vh / this.cam.z;
    this.cam.x = Math.max(-vw * 0.6, Math.min(this.worldW - vw * 0.4, this.cam.x));
    this.cam.y = Math.max(-vh * 0.6, Math.min(this.worldH - vh * 0.4, this.cam.y));
  }

  // ------------------------------------------------------------------ vykreslení snímku

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#132f4a';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.G) return;
    this.syncOwners();
    if (this.pocketsDirty) this.buildPockets();
    const now = performance.now();
    const vis = this.viewTest();
    const z = this.cam.z * this.dpr;
    ctx.setTransform(z, 0, 0, z, -this.cam.x * z, -this.cam.y * z);
    ctx.imageSmoothingEnabled = true;
    this.drawMap(ctx, now, vis);
    this.drawObjects(ctx, now, vis);
  }

  /** Změna vlastníků → překreslit vrstvu území, přepočítat jména a hranice. */
  syncOwners() {
    if (!this.ownersDirty && !this.dirtyTiles.size) return;
    const t0 = performance.now();
    this.paintOwnerChanges();
    this.ownersDirty = false;
    this.dirtyTiles.clear();
    this.computeLabels();
    this.ownersVersion++;
    this.frontEdges = null;
    this.stats.owner += performance.now() - t0;
    this.stats.ownerN++;
  }

  paintOwnerChanges() {
    if (this.ownersDirty) this.redrawOwners(); else this.redrawOwnerTiles();
  }

  /** Viditelný výřez světa s rezervou; co je mimo, se nekreslí. */
  viewTest() {
    const m = S * 2;
    const vx0 = this.cam.x - m, vy0 = this.cam.y - m;
    const vx1 = this.cam.x + this.vw / this.cam.z + m, vy1 = this.cam.y + this.vh / this.cam.z + m;
    return (x, y) => x >= vx0 && x <= vx1 && y >= vy0 && y <= vy1;
  }

  /** Plocha mapy: terén, území, záře na hranici, kapsy, záblesky a náhledy pod kurzorem. */
  drawMap(ctx, now, vis) {
    const G = this.G;
    ctx.drawImage(this.terrainLayer, 0, 0, this.worldW, this.worldH);
    ctx.drawImage(this.ownerLayer, 0, 0, this.worldW, this.worldH);
    this.drawFront(ctx, now);
    this.drawForts(ctx);
    this.drawPockets(ctx, now);

    // záblesky čerstvě dobytých hexů
    if (this.flashes.size) {
      const steps = [];
      for (const [i, t] of this.flashes) {
        const age = now - t;
        if (age > FLASH_MS) { this.flashes.delete(i); continue; }
        const [x, y] = this.center(i);
        if (!vis(x, y)) continue;
        const k = Math.min(FLASH_STEPS - 1, Math.floor((age / FLASH_MS) * FLASH_STEPS));
        this.hexPath(steps[k] ??= new Path2D(), x, y, 1);
      }
      steps.forEach((p, k) => {
        ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - (k + 0.5) / FLASH_STEPS)})`;
        ctx.fill(p);
      });
    }

    // náhled: odhad území, které útok dobude
    const hv = G.hover;
    if (hv >= 0 && G.previewOn && G.preview?.hexes.length) {
      const me = G.players[G.pid];
      ctx.fillStyle = rgba(me.color, 0.3 + 0.12 * this.wave(now, 260));
      ctx.beginPath();
      for (const i of G.preview.hexes) { const [x, y] = this.center(i); this.hexPath(ctx, x, y, 0.98); }
      ctx.fill();
    }

    // náhled: dosah pevnosti / spawnu
    if (hv >= 0) {
      const { area, bad, nuke } = this.hoverArea();
      const color = bad ? 'rgba(255,90,90,0.95)' : 'rgba(255,255,255,0.95)';
      if (area) {
        ctx.fillStyle = nuke ? `rgba(255,60,40,${bad ? 0.1 : 0.3})` : 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        for (const i of area) { const [x, y] = this.center(i); this.hexPath(ctx, x, y, 0.98); }
        ctx.fill();
      }
      const [x, y] = this.center(hv);
      ctx.strokeStyle = this.hoverAttack() ? 'rgba(255,70,70,0.95)' : color;
      ctx.lineWidth = 2 / this.cam.z;
      ctx.beginPath();
      this.hexPath(ctx, x, y, 1);
      ctx.stroke();
    }
  }

  /** Klik na hex pod kurzorem zaútočí (po souši i lodí) → obrys hexu je červený, ikonu nese kurzor myši. */
  hoverAttack() {
    return this.G.hoverAct === 'attack' || this.G.hoverAct === 'boat';
  }

  /** Dosah pevnosti / spawnu pod kurzorem (area = null, když se nic neukazuje); bad = spawn tu nejde. */
  hoverArea() {
    const G = this.G, hv = G.hover;
    if (hv < 0) return { area: null, bad: false };
    if (G.phase === 'spawn') return { area: G.hexesAround(hv, 2), bad: !G.spawnOk(hv) };
    if (G.mode === 'nuke') {
      const silos = G.buildingList.filter((b) => b.b === BUILDINGS.silo.id && G.owner[b.i] === G.pid && G.cut[b.i] !== 1);
      const d = Math.min(Infinity, ...silos.map((b) => hexDist(b.i, hv, G.w)));
      return { area: G.hexesAround(hv, R.NUKE_RADIUS), bad: d > R.NUKE_RANGE || G.terrain[hv] === T.WATER, nuke: true };
    }
    if (G.mode === 'select' && G.owner[hv] === G.pid) {
      const a = buildingAnchor(hv, G.nb, G.building, G.terrain, G.site);
      if (a >= 0) return { area: buildingFootprint(a, G.nb, G.building, G.terrain, G.site), bad: false };
    }
    if (G.mode === 'city') {
      const fp = cityFootprint(hv, G.nb);
      const pl = G.players[G.pid];
      return { area: fp || [hv], bad: !fp || !pl || !!buildError('city', hv, G.pid, G.owner, G.building, G.terrain, G.nb, pl.g, pl.c.city, G.site) };
    }
    if (G.mode === 'fort' || G.building[hv] === BUILDINGS.fort.id) return { area: G.hexesAround(hv, 2), bad: false };
    return { area: null, bad: false };
  }

  /** Vše nad plochou mapy: budovy, ikony, lodě, popisky, efekty a varování. */
  drawObjects(ctx, now, vis) {
    const G = this.G;
    const hv = G.hover;
    if (this.alerts.length) this.alerts = this.alerts.filter((a) => now - a.tLast < ALERT_MS);
    this.drawWalls(ctx, now, vis);
    this.drawSiegeTimers(ctx);

    // cíle mých útoků
    const pulse = 0.5 + 0.5 * this.wave(now, 220);
    const myColor = G.players[G.pid]?.color || '#fff';
    for (const at of G.attacks) {
      if (at.a !== G.pid) continue;
      const hot = at.id === G.hoverAttack;
      if (at.ax != null) {
        this.drawAxis(ctx, at.ax, at.tg, hot ? '#ff6b6b' : myColor, hot ? 0.75 : 0.45 + 0.15 * pulse);
        continue;
      }
      const [x, y] = this.center(at.tg);
      ctx.strokeStyle = hot ? '#ff6b6b' : `rgba(255,255,255,${0.5 + 0.4 * pulse})`;
      ctx.lineWidth = 2 / this.cam.z + 0.5;
      ctx.beginPath();
      ctx.arc(x, y, S * (0.55 + 0.2 * pulse), 0, Math.PI * 2);
      ctx.moveTo(x - S * 1.1, y); ctx.lineTo(x - S * 0.4, y);
      ctx.moveTo(x + S * 0.4, y); ctx.lineTo(x + S * 1.1, y);
      ctx.moveTo(x, y - S * 1.1); ctx.lineTo(x, y - S * 0.4);
      ctx.moveTo(x, y + S * 0.4); ctx.lineTo(x, y + S * 1.1);
      ctx.stroke();
    }

    // právě tažená osa útoku
    if (G.axis >= 0 && hv >= 0 && hv !== G.axis) {
      this.drawAxis(ctx, G.axis, hv, G.hoverAct === 'attack' ? myColor : '#888', 0.6);
    }
    // trasa lodi, kterou by vyslal klik
    if (G.hoverRoute) this.drawRoute(ctx, G.hoverRoute.path, myColor, now);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // zajímavá místa: scéna na podstavci, při velkém oddálení zlatý kosočtverec, u obsazených s okrajem v barvě vlastníka
    for (const { i, s } of G.siteList) {
      const [x, y] = this.center(i);
      if (!vis(x, y)) continue;
      const o = G.owner[i];
      if (this.drawScene(ctx, SITE_BY_ID[s], i, x, y, o >= 0 ? G.players[o].color : SITE_NEUTRAL, now)) continue;
      const r = S * 0.82;
      ctx.fillStyle = 'rgba(255,244,210,0.94)';
      ctx.strokeStyle = o >= 0 ? G.players[o].color : '#d4a72c';
      ctx.lineWidth = o >= 0 ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      this.icon(ctx, SITES[SITE_BY_ID[s]].icon, x, y, S * 0.8);
    }

    // budovy
    for (const { i, b } of G.buildingList) {
      const [x, y] = this.center(i);
      if (!vis(x, y)) continue;
      const o = G.owner[i];
      const color = o >= 0 ? G.players[o].color : '#888888';
      if ((b === BUILDINGS.fort.id || b === BUILDINGS.factory.id || b === BUILDINGS.port.id || isCityId(b) || isCapitalId(b)) && this.s3dOn) continue;
      // hlavní město (7 hexů s palácem) se kreslí ve 3D při každém přiblížení, jen při úplném oddálení ne
      if (isCapitalId(b)) { if (S * this.cam.z * this.dpr >= 6) this.drawCity3D(ctx, i, x, y, color, now); continue; }
      if (b === BUILDINGS.fort.id && this.cam.z >= WALL_3D_ZOOM) { this.drawFort3D(ctx, i, x, y, color, now); continue; }
      if (isCityId(b) && this.cam.z >= WALL_3D_ZOOM) { this.drawCity3D(ctx, i, x, y, color, now); continue; }
      if (isCityId(b)) {
        let drawn = false; // město zabírá 3 hexy, sprite se kreslí na každý
        for (const h of cityFootprint(i, G.nb) || [i]) { const [hx, hy] = this.center(h); drawn = this.drawScene(ctx, 'city', h, hx, hy, color, now) || drawn; }
        if (drawn) continue;
      } else if (this.drawScene(ctx, BUILDING_BY_ID[b], i, x, y, color, now)) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = o >= 0 ? G.players[o].color : '#888';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x, y, S * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      this.icon(ctx, BUILDINGS[BUILDING_BY_ID[b]].icon, x, y, S * 0.95);
    }
    // kouř z komínů továren ve 3D (vrchol komínu je na obrazovce o svou výšku výš)
    if (this.s3dOn && this.fx) for (const s of this.s3d.smoke) if (vis(s.x, s.y)) this.drawSmoke(ctx, s.i, s.x, s.y, s.s, true, now);

    // vybraný přístav, ze kterého poplují lodě, nebo hex s otevřenými akcemi
    for (const sel of [G.port, G.selHex]) {
      if (sel == null || sel < 0) continue;
      // město je jeden celek o třech hexech: výběr obtáhne celý trojúhelník, ostatní hexy jen sebe
      const city = isCityId(G.building[sel]) || isCapitalId(G.building[sel]);
      const parts = city ? this.cityParts(sel) : null;
      ctx.fillStyle = `rgba(255,255,255,${0.1 + 0.06 * pulse})`;
      ctx.beginPath();
      if (city) for (const p of parts) this.hexPath(ctx, p.x, p.y, 0.98);
      else { const [x, y] = this.center(sel); this.hexPath(ctx, x, y, 0.98); }
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`;
      ctx.lineWidth = 2.5 / this.cam.z + 1;
      ctx.setLineDash([S * 0.35, S * 0.25]);
      ctx.beginPath();
      if (city) for (const [a, b] of this.cityGround(sel, parts).ring) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      else { const [x, y] = this.center(sel); this.hexPath(ctx, x, y, 0.96); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // ikona „nesená“ kurzorem, přichycená k hexu pod myší: budova ve stavebním režimu
    // (při útoku stačí červený obrys hexu a kurzor myši s mečem / lodí, viz #map[data-act])
    const pl = G.players[G.pid];
    if (hv >= 0 && G.phase === 'play' && pl && BUILDINGS[G.mode]) {
      const ok = !buildError(G.mode, hv, G.pid, G.owner, G.building, G.terrain, G.nb, pl.g, pl.c[G.mode], G.site);
      this.cursorIcon(ctx, hv, BUILDINGS[G.mode].icon, ok, pl.color, now);
    }

    // zaměřování atomovky: okruh výbuchu (v GL se plocha kreslí jen bíle, proto i zde)
    if (hv >= 0 && G.phase === 'play' && G.mode === 'nuke') {
      const { area, bad } = this.hoverArea();
      ctx.fillStyle = `rgba(255,50,30,${bad ? 0.14 : 0.32 + 0.08 * pulse})`;
      ctx.beginPath();
      for (const i of area) { const [x, y] = this.center(i); this.hexPath(ctx, x, y, 0.98); }
      ctx.fill();
    }

    // lodě
    for (const b of G.boats) {
      const bp = this.boatPos.get(b.id);
      if (!bp) continue;
      const [x, y] = this.currentBoat(bp, now);
      this.drawBoat(ctx, x, y, bp, G.players[b.o].color, now, b.id);
      this.text(ctx, fmt(b.tr), x, y - S * 1.7, S * 0.75, '#fff');
    }

    this.drawAttackLabels(ctx, now);
    if (this.clashes.length) this.drawClashes(ctx, now);
    if (G.nukes?.length) this.drawNukes(ctx, now);
    if (this.booms.length) this.drawBooms(ctx, now);

    // jména a vojáci
    for (const l of this.labels) {
      const p = G.players[l.o];
      if (!p) continue;
      const fs = Math.max(S * 0.55, Math.min(S * 3.2, Math.sqrt(l.n) * S * 0.24));
      if (fs * this.cam.z < 8) continue;
      // štítek na hlavním městě by zakryl korunku → posunout pod ni
      let ly = l.y;
      if (p.cap >= 0 && G.owner[p.cap] === p.id) {
        const [cx, cy] = this.center(p.cap);
        if (Math.hypot(cx - l.x, cy - l.y) < fs * 1.2) { ly = cy + S * 0.8 + fs * 0.75; }
      }
      // obklíčená kapsa: štítek pod odpočet kapitulace
      const sb = this.siegeBelow(l.x, ly, fs);
      if (sb !== null) ly = sb + fs * 0.85;
      this.text(ctx, p.name, l.x, ly - fs * 0.35, fs, '#fff', 700);
      // posádka oblasti, ve které štítek stojí (hráč s jedinou oblastí: všichni jeho vojáci)
      this.text(ctx, fmt(G.regTroops.get(l.rid) ?? p.tr ?? 0), l.x, ly + fs * 0.62, fs * 0.72, '#fff', 500);
    }
    // posádky ostatních oblastí (ostrovy, kolonie, předmostí, kapsy)
    for (const l of this.regLabels) {
      const fs = Math.max(S * 0.5, Math.min(S * 2, Math.sqrt(l.n) * S * 0.2));
      if (fs * this.cam.z < 8) continue;
      // obklíčená kapsa: posádka pod odpočtem kapitulace
      const sb = this.siegeBelow(l.x, l.y, fs * 0.8);
      const ly = sb !== null ? sb + fs * 0.55 : l.y;
      this.text(ctx, fmt(G.regTroops.get(l.rid) ?? 0), l.x, ly, fs * 0.8, '#fff', 500);
    }

    if (this.alerts.length) this.drawAlerts(ctx, now);
  }

  /** Šipka osy útoku ze středu hexu `from` na střed hexu `to`. */
  /** Náhled plavby: přerušovaná čára z přístavu přes moře (vyhlazená přes středy hran) a šipka do cíle. */
  drawRoute(ctx, path, color, now) {
    if (path.length < 2) return;
    const pts = path.map((i) => this.center(i));
    const line = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length - 1; k++) {
        const [x, y] = pts[k], [nx, ny] = pts[k + 1];
        ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      const [lx, ly] = pts[pts.length - 1];
      ctx.lineTo(lx, ly);
    };
    const lw = S * 0.28;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    line();
    ctx.strokeStyle = 'rgba(0,15,30,0.55)';
    ctx.lineWidth = lw * 2;
    ctx.stroke();
    ctx.setLineDash([S * 0.7, S * 0.6]);
    ctx.lineDashOffset = this.fx ? -((now / 40) % (S * 1.3)) : 0; // pochodující čárky ve směru plavby
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
    // šipka u cílového pobřeží
    const [bx, by] = pts[pts.length - 1], [ax, ay] = pts[pts.length - 2];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const ux = (bx - ax) / len, uy = (by - ay) / len, hw = S * 0.6, hl = S * 0.9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - ux * hl - uy * hw, by - uy * hl + ux * hw);
    ctx.lineTo(bx - ux * hl + uy * hw, by - uy * hl - ux * hw);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,15,30,0.7)';
    ctx.lineWidth = S * 0.12;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  drawAxis(ctx, from, to, color, alpha) {
    const [ax, ay] = this.center(from), [bx, by] = this.center(to);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-3) return;
    const ux = (bx - ax) / len, uy = (by - ay) / len, vx = -uy, vy = ux;
    const head = Math.min(len * 0.6, S * 2.6), hw = S * 1.5, sw = S * 0.5;
    const nx = bx - ux * head, ny = by - uy * head;
    ctx.beginPath();
    ctx.moveTo(ax + vx * sw, ay + vy * sw);
    ctx.lineTo(nx + vx * sw, ny + vy * sw);
    ctx.lineTo(nx + vx * hw, ny + vy * hw);
    ctx.lineTo(bx, by);
    ctx.lineTo(nx - vx * hw, ny - vy * hw);
    ctx.lineTo(nx - vx * sw, ny - vy * sw);
    ctx.lineTo(ax - vx * sw, ay - vy * sw);
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = Math.min(1, alpha + 0.3);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5 / this.cam.z + 0.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Síla útoků mezi hráči, kterých se účastním (divák vidí všechny), u místa, kde útok naposledy postoupil.
  drawAttackLabels(ctx, now) {
    const G = this.G;
    const live = new Set();
    const fs = Math.max(S * 0.8, 12 / this.cam.z);
    for (const at of G.attacks) {
      if (at.t < 0 || at.fx < 0 || (G.pid >= 0 && at.a !== G.pid && at.t !== G.pid)) continue;
      live.add(at.id);
      const [tx, ty] = this.center(at.fx);
      let l = this.atLabels.get(at.id);
      if (!l) { l = { x: tx, y: ty, v: at.tr, hit: 0 }; this.atLabels.set(at.id, l); }
      if (l.v == null) l.v = at.tr;
      l.x += (tx - l.x) * 0.08;
      l.y += (ty - l.y) * 0.08;
      l.v += (at.tr - l.v) * 0.15;
      const hit = Math.max(0, 1 - (now - l.hit) / HIT_MS);
      const size = fs * (1 + 0.35 * hit);
      const y = l.y - S * 1.3;
      const base = at.a === G.pid ? '#ffffff' : '#ffb4b4';
      const tw = this.iconText(ctx, '⚔', fmt(l.v), l.x, y, size, hit > 0 ? mix(base, '#ff3b30', Math.min(1, hit * 1.5)) : base, 700);
      // podtržení barvou útočníka, ať je jasné, čí útok to je
      ctx.strokeStyle = G.players[at.a].color;
      ctx.lineWidth = Math.max(1.5, size * 0.12);
      ctx.beginPath();
      ctx.moveTo(l.x - tw / 2, y + size * 0.62);
      ctx.lineTo(l.x + tw / 2, y + size * 0.62);
      ctx.stroke();
      if (at.sl > 0) this.iconText(ctx, '🐌', `−${at.sl} %`, l.x, y + size * 1.15, size * 0.7, '#ffb74d', 700);
    }
    for (const id of this.atLabels.keys()) if (!live.has(id) && now - this.atLabels.get(id).hit > HIT_MS) this.atLabels.delete(id);
  }

  drawClashes(ctx, now) {
    this.clashes = this.clashes.filter((c) => now - c.t0 < CLASH_MS);
    for (const c of this.clashes) {
      const k = (now - c.t0) / CLASH_MS;
      // rázová vlna (jen s plnými efekty)
      if (this.fx) {
        const ring = Math.min(1, k * 3);
        ctx.strokeStyle = `rgba(255,200,80,${0.9 * (1 - ring)})`;
        ctx.lineWidth = (5 * (1 - ring) + 1) / this.cam.z + 1;
        ctx.beginPath();
        ctx.arc(c.x, c.y, S * (0.6 + 3.2 * ring), 0, Math.PI * 2);
        ctx.stroke();
        if (k < 0.25) {
          ctx.fillStyle = `rgba(255,240,200,${0.8 * (1 - k * 4)})`;
          ctx.beginPath();
          ctx.arc(c.x, c.y, S * (0.5 + 1.2 * k * 4), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // plovoucí ztráta
      const fs = Math.max(S * 1.1, 16 / this.cam.z) * (k < 0.12 ? 0.6 + k / 0.12 * 0.6 : 1.2 - 0.2 * Math.min(1, (k - 0.12) * 3));
      ctx.globalAlpha = k > 0.65 ? (1 - k) / 0.35 : 1;
      this.iconText(ctx, '💥', `−${fmt(c.n)}`, c.x, c.y - S * (0.8 + 2.4 * k), fs, '#ff6b5a', 800);
      ctx.globalAlpha = 1;
    }
  }

  // Varování o útocích: na mapě rudé vlny, mimo výhled rudá záře na okraji obrazovky
  // ve směru útoku (šipky ke kliknutí kreslí HTML vrstva v main.js).
  drawAlerts(ctx, now) {
    for (const a of this.alerts) {
      if (!this.onScreen(a.x, a.y)) continue;
      const fade = Math.max(0, 1 - (now - a.tHit) / ALERT_MS);
      ctx.lineWidth = 3 / this.cam.z;
      for (let k = 0; k < 2; k++) {
        const ph = ((now - a.t0) / 1100 + k / 2) % 1;
        ctx.strokeStyle = `rgba(255,50,50,${(1 - ph) * (0.35 + 0.65 * fade)})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, (14 + 70 * ph) / this.cam.z, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const cx = this.vw / 2, cy = this.vh / 2;
    for (const a of this.alerts) {
      if (this.onScreen(a.x, a.y)) continue;
      const [sx, sy] = this.toScreen(a.x, a.y);
      // průsečík paprsku ze středu obrazovky s okrajem
      const dx = sx - cx, dy = sy - cy;
      const t = Math.min(Math.abs(cx / (dx || 1e-6)), Math.abs(cy / (dy || 1e-6)));
      const ex = cx + dx * t, ey = cy + dy * t;
      const since = now - a.tHit;
      const burst = Math.max(0, 1 - (now - a.t0) / 650); // první rychlý záblesk
      const hot = Math.max(0, 1 - since / 1400);
      const pulse = 0.5 + 0.5 * Math.sin(now / 130);
      const alpha = Math.min(0.85, 0.12 + 0.35 * hot * (0.6 + 0.4 * pulse) + 0.6 * burst);
      const r = 140 + 220 * burst + 60 * hot;
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, r);
      g.addColorStop(0, `rgba(255,30,30,${alpha})`);
      g.addColorStop(1, 'rgba(255,30,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(ex - r, ey - r, r * 2, r * 2);
    }
    // nové varování: krátce zrudne celý okraj obrazovky
    const burst = Math.max(0, ...this.alerts.map((a) => 1 - (now - a.t0) / 450));
    if (burst > 0) {
      const w = 26 + 30 * burst;
      ctx.strokeStyle = `rgba(255,40,40,${0.55 * burst})`;
      ctx.lineWidth = w;
      ctx.strokeRect(w / 2, w / 2, this.vw - w, this.vh - w);
    }
  }

  /**
   * Emoji přes fillText jsou drahé, takže se každá ikona vykreslí jednou do malého plátna
   * (velikost zaokrouhlená na mocninu dvou podle zoomu) a dál se jen kopíruje.
   */
  icon(ctx, str, x, y, size) {
    const px = size * this.cam.z * this.dpr;
    if (px < 3) return; // při velkém oddálení by stejně nebyla vidět
    const b = Math.min(256, 2 ** Math.ceil(Math.log2(Math.max(8, px))));
    const key = str + b;
    let c = this.sprites.get(key);
    if (!c) {
      const img = MAP_ICONS.get(str);
      if (img && !img.complete) return; // vlastní SVG ikona se ještě načítá
      c = document.createElement('canvas');
      c.width = c.height = Math.ceil(b * 1.3);
      const g = c.getContext('2d');
      if (img) {
        const d = b * 1.12; // SVG vyplní plochu, emoji glyf je o něco menší
        g.drawImage(img, (c.width - d) / 2, (c.width - d) / 2, d, d);
      } else {
        g.font = `${b}px ${EMOJI_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#000';
        g.fillText(str, c.width / 2, c.width / 2 + b / 13); // posun jako dřív „y + 1“ u velikosti ~S
      }
      this.sprites.set(key, c);
    }
    const s = size * 1.3;
    ctx.drawImage(c, x - s / 2, y - s / 2, s, s);
  }

  /**
   * Budova nebo místo jako malá scéna na podstavci (scenes.js) s kouřem, světly a třpytkami. Při velkém
   * oddálení vrací false a místo ní se kreslí běžný odznak s ikonou, protože detaily by splynuly.
   */
  drawScene(ctx, type, i, x, y, color, now) {
    const n = sceneVariants(type);
    const px = S * this.cam.z * this.dpr;
    if (!n || px < 11) return false;
    const b = Math.min(128, 2 ** Math.ceil(Math.log2(px)));
    const v = Math.floor(hash(i) * n);
    const key = `${type}${v}${color}${b}`;
    let c = this.sprites.get(key);
    if (!c) {
      c = sceneSprite(type, v, color, b);
      this.sprites.set(key, c);
    }
    const k = S / b;
    ctx.drawImage(c, x + SCENE_BOX.x0 * S, y + SCENE_BOX.y0 * S, c.width * k, c.height * k);
    const { smoke, lights, glints } = sceneFx(type, v);
    if (this.fx && px >= 16) for (const sm of smoke) this.drawSmoke(ctx, i, x + sm.x * S, y + sm.y * S, sm.s, sm.dark, now);
    if (this.fx && glints && px >= 16) {
      // třpytky: čtyřcípé hvězdičky, které postupně problikávají
      ctx.fillStyle = '#fffbe6';
      glints.forEach((gl, m) => {
        const a = Math.sin(now / 420 + m * 2.3 + hash(i) * 6);
        if (a <= 0.3) return;
        const r = 0.09 * S * (a - 0.3) / 0.7, q = r * 0.22, gx = x + gl.x * S, gy = y + gl.y * S;
        ctx.beginPath();
        ctx.moveTo(gx, gy - r); ctx.lineTo(gx + q, gy - q); ctx.lineTo(gx + r, gy); ctx.lineTo(gx + q, gy + q);
        ctx.lineTo(gx, gy + r); ctx.lineTo(gx - q, gy + q); ctx.lineTo(gx - r, gy); ctx.lineTo(gx - q, gy - q);
        ctx.closePath(); ctx.fill();
      });
    }
    for (const l of lights) {
      ctx.fillStyle = `rgba(255,59,48,${0.65 + 0.35 * this.wave(now, 260)})`;
      ctx.beginPath();
      ctx.arc(x + l.x * S, y + l.y * S, 0.035 * S, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }

  /** Tři obláčky kouře stoupající z bodu (x, y); `s` = velikost, `dark` = tmavý tovární kouř. */
  drawSmoke(ctx, i, x, y, s, dark, now) {
    for (let m = 0; m < 3; m++) {
      const t = (now / 2400 + m / 3 + hash(i + 7)) % 1;
      ctx.fillStyle = dark ? `rgba(110,110,116,${0.6 * (1 - t)})` : `rgba(232,232,236,${0.55 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(x + (0.12 * t + 0.02 * Math.sin(now / 400 + m)) * S, y - 0.3 * t * S, (0.03 + 0.05 * t) * s * S, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Ikona z MAP_ICONS vlevo od textu, dvojice vystředěná na x; vrací celkovou šířku */
  iconText(ctx, key, str, x, y, size, color, weight = 500) {
    ctx.font = `${weight} ${size}px Rubik, system-ui, sans-serif`;
    const iw = size * 1.05, gap = size * 0.22;
    const w = iw + gap + ctx.measureText(str).width;
    this.icon(ctx, key, x - w / 2 + iw / 2, y, iw / 1.3);
    this.text(ctx, str, x + (iw + gap) / 2, y, size, color, weight);
    return w;
  }

  text(ctx, str, x, y, size, color, weight = 500) {
    ctx.font = `${weight} ${size}px Rubik, system-ui, sans-serif`;
    ctx.lineWidth = Math.max(2, size * 0.18);
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineJoin = 'round';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
}

export function fmt(n) {
  n = Math.floor(n);
  if (n >= 100000) return Math.round(n / 1000) + 'k';
  if (n >= 10000) return (n / 1000).toFixed(1).replace('.', ',') + 'k';
  return String(n);
}
