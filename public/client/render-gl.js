import { SQRT3, EDGE_CORNERS } from '/shared/hex.js';
import { Renderer, S, rgb, FLASH_MS, FRONT_MIN_MS, FRONT_COLORS, FRONT_ALPHA, FRONT_GLOW, STONE, FORT_TINT } from './render.js';

// Plocha mapy ve WebGL2: jeden průchod přes celou obrazovku, kde shader pro každý pixel najde hex
// a z malých datových textur (jeden texel = jeden hex) složí terén, území, hranice, záři síly na hranici,
// kapsy, záblesky i náhledy. Cena snímku tak skoro nezávisí na velikosti mapy ani délce hranic.
// Ikony, text, lodě a efekty kreslí dál 2D vrstva nad tím (zděděné drawObjects).

const BG = [0x13 / 255, 0x2f / 255, 0x4a / 255];
// příznaky v kanálu G textury hexů
const UNITS = { uTerrain: 0, uHex: 1, uFront: 2, uFlash: 3, uPal: 4, uTerrainFlat: 5 }; // texturové jednotky
const F_CUT = 1, F_SIEGE = 2, F_PREVIEW = 4, F_AREA = 8, F_NEAR_FRONT = 16;

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const corner = (k) => {
  const a = (Math.PI / 180) * (60 * k - 30);
  return `vec2(${(S * Math.cos(a)).toFixed(5)}, ${(S * Math.sin(a)).toFixed(5)})`;
};
const vec3s = (list) => list.map((c) => `vec3(${rgb(c).map((v) => (v / 255).toFixed(4)).join(', ')})`).join(', ');

const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform sampler2D uTerrain;
uniform sampler2D uTerrainFlat; // terén s lesy bez stromků (stromy kreslí 3D vrstva)
uniform int uFlat;
uniform usampler2D uHex;   // r = vlastník + 1, g = příznaky, b = úroveň krytí základnami
uniform usampler2D uFront; // rgb = 6 × 3 bity: třída hrany ve směru d (0 = žádná, jinak index barvy + 1)
uniform sampler2D uFlash;  // r = čas záblesku v sekundách
uniform sampler2D uPal;    // barvy hráčů podle vlastník + 1
uniform vec2 uCam;         // levý horní roh výřezu ve světě
uniform float uPx;         // velikost pixelu plátna ve světě
uniform float uCss;        // velikost CSS pixelu ve světě
uniform float uCanvasH;
uniform vec2 uWorld;
uniform ivec2 uSize;
uniform int uPid;          // můj vlastník + 1, 0 = divák
uniform int uHover;
uniform vec4 uHoverColor;
uniform vec3 uMe;
uniform float uTime;
uniform float uPreviewA;
uniform float uBlink;
uniform int uFrontMode;    // 0 = vypnuto, 1 = záře, 2 = obarvené hrany
out vec4 outColor;

const float S = ${S.toFixed(1)};
const float SQRT3 = 1.7320508;
const float SW = S * SQRT3;
const float INR = SW * 0.5;
const vec3 BG = vec3(${BG.map((v) => v.toFixed(4)).join(', ')});
const ivec2 D_EVEN[6] = ivec2[6](ivec2(1, 0), ivec2(0, -1), ivec2(-1, -1), ivec2(-1, 0), ivec2(-1, 1), ivec2(0, 1));
const ivec2 D_ODD[6] = ivec2[6](ivec2(1, 0), ivec2(1, -1), ivec2(0, -1), ivec2(-1, 0), ivec2(0, 1), ivec2(1, 1));
// jednotkové normály hran ve směru sousedů (V, SV, SZ, Z, JZ, JV; osa y míří dolů)
const vec2 NRM[6] = vec2[6](vec2(1.0, 0.0), vec2(0.5, -0.8660254), vec2(-0.5, -0.8660254),
                            vec2(-1.0, 0.0), vec2(-0.5, 0.8660254), vec2(0.5, 0.8660254));
const vec2 CORNER[6] = vec2[6](${[0, 1, 2, 3, 4, 5].map(corner).join(', ')});
const ivec2 EDGE[6] = ivec2[6](${EDGE_CORNERS.map(([a, b]) => `ivec2(${a}, ${b})`).join(', ')});
const vec3 FRONT[${FRONT_COLORS.length}] = vec3[${FRONT_COLORS.length}](${vec3s(FRONT_COLORS)});
const float FRONT_ALPHA = ${FRONT_ALPHA.toFixed(3)};
const float GLOW_R = S * ${(FRONT_GLOW * 0.73).toFixed(3)};
const float FLASH_S = ${(FLASH_MS / 1000).toFixed(3)};
const vec3 STONE = ${vec3s([STONE])};

ivec2 toHex(vec2 p) {
  float px = p.x - SW * 0.5, py = p.y - S;
  float q = (SQRT3 / 3.0 * px - py / 3.0) / S;
  float r = (2.0 / 3.0 * py) / S;
  float s = -q - r;
  float rq = round(q), rr = round(r), rs = round(s);
  float dq = abs(rq - q), dr = abs(rr - r), ds = abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  int row = int(rr);
  return ivec2(int(rq) + ((row - (row & 1)) / 2), row);
}

vec2 center(ivec2 h) {
  return vec2(SW * (float(h.x) + 0.5 * float(h.y & 1)) + SW * 0.5, 1.5 * S * float(h.y) + S);
}

bool valid(ivec2 h) { return h.x >= 0 && h.y >= 0 && h.x < uSize.x && h.y < uSize.y; }
ivec2 nbr(ivec2 h, int d) { return h + ((h.y & 1) == 1 ? D_ODD[d] : D_EVEN[d]); }
int ownerAt(ivec2 h) { return valid(h) ? int(texelFetch(uHex, h, 0).r) : 0; }
// úroveň krytí základnami u souseda, pokud patří stejnému vlastníkovi
int fortAt(ivec2 h, int own) {
  if (!valid(h)) return 0;
  uvec4 t = texelFetch(uHex, h, 0);
  return int(t.r) == own ? int(t.b) : 0;
}
vec3 pal(int o) { return texelFetch(uPal, ivec2(o, 0), 0).rgb; }

// podíl pixelu (šířka uPx, střed ve vzdálenosti d od osy čáry), který pokryje čára poloviční šířky hw
float cover(float d, float hw) {
  return clamp((min(d + uPx * 0.5, hw) - max(d - uPx * 0.5, -hw)) / uPx, 0.0, 1.0);
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}

void main() {
  vec2 p = uCam + vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y) * uPx;
  vec3 col = BG;
  if (p.x >= 0.0 && p.y >= 0.0 && p.x <= uWorld.x && p.y <= uWorld.y) col = (uFlat == 1 ? texture(uTerrainFlat, p / uWorld) : texture(uTerrain, p / uWorld)).rgb;
  ivec2 h = toHex(p);
  if (!valid(h)) { outColor = vec4(col, 1.0); return; }

  uvec4 hd = texelFetch(uHex, h, 0);
  int own = int(hd.r);
  uint fl = hd.g;
  vec2 loc = p - center(h);
  float ed[6];
  float edMin = 1e9;
  for (int d = 0; d < 6; d++) { ed[d] = INR - dot(loc, NRM[d]); edMin = min(edMin, ed[d]); }

  if (own > 0) col = mix(col, pal(own), 0.52);

  // hranice území: čára v barvě vlastníka napůl na každé straně hrany, u mě navíc bílá linka
  if (edMin < 1.2 + uPx) {
    for (int d = 0; d < 6; d++) {
      if (ed[d] > 1.2 + uPx) continue;
      int no = ownerAt(nbr(h, d));
      if (no == own) continue;
      col = mix(col, pal(own > 0 ? own : no) * 0.55, cover(ed[d], 1.2));
      if (uPid > 0 && (own == uPid || no == uPid)) col = mix(col, vec3(1.0), 0.9 * cover(ed[d], 0.6));
    }
  }

  // síla na hranici jako čáry: moje hrany s nepřáteli obarvené z mé strany
  if (uFrontMode == 2 && own == uPid && uPid > 0) {
    uvec4 f = texelFetch(uFront, h, 0);
    uint bits = f.r | (f.g << 8) | (f.b << 16);
    for (int d = 0; d < 6 && bits != 0u; d++) {
      int k = int((bits >> uint(3 * d)) & 7u);
      if (k > 0) col = mix(col, FRONT[k - 1], 0.95 * cover(ed[d], 2.6));
    }
  }

  // síla na hranici: záře od mých hran s nepřáteli směrem dovnitř mého území
  if (uFrontMode == 1 && own == uPid && uPid > 0 && (fl & ${F_NEAR_FRONT}u) != 0u) {
    float a[${FRONT_COLORS.length}];
    for (int k = 0; k < ${FRONT_COLORS.length}; k++) a[k] = 0.0;
    for (int j = 0; j < 7; j++) {
      ivec2 x = j == 6 ? h : nbr(h, j);
      if (!valid(x)) continue;
      uvec4 f = texelFetch(uFront, x, 0);
      uint bits = f.r | (f.g << 8) | (f.b << 16);
      if (bits == 0u) continue;
      vec2 c = center(x);
      for (int d = 0; d < 6; d++) {
        int k = int((bits >> uint(3 * d)) & 7u);
        if (k == 0) continue;
        float dist = segDist(p, c + CORNER[EDGE[d].x], c + CORNER[EDGE[d].y]);
        a[k - 1] = max(a[k - 1], 0.73 * exp(-(dist * dist) / (GLOW_R * GLOW_R)));
      }
    }
    vec3 gc = vec3(0.0);
    float ga = 0.0;
    for (int k = 0; k < ${FRONT_COLORS.length}; k++) {
      gc = FRONT[k] * a[k] + gc * (1.0 - a[k]);
      ga = a[k] + ga * (1.0 - a[k]);
    }
    col = col * (1.0 - ga * FRONT_ALPHA) + gc * FRONT_ALPHA;
  }

  // pásmo vojenské základny: světlejší výplň (stejná i při překryvu víc základen) (hradby kreslí 2D vrstva nad mapou)
  int lv = int(hd.b);
  if (lv > 0 && own > 0) {
    col = mix(col, STONE, ${FORT_TINT.toFixed(3)});
  }

  // odříznuté území: šrafování
  if ((fl & ${F_CUT}u) != 0u) {
    float t = abs(fract((p.x + p.y) / 8.0 + 0.5) - 0.5) * 8.0 * 0.70710678;
    col = mix(col, vec3(0.0), 0.38 * cover(t, 1.0));
  }
  // obklíčená kapsa: bliká
  if ((fl & ${F_SIEGE}u) != 0u) {
    col = mix(col, vec3(1.0, 0.157, 0.157), 0.12 + 0.28 * uBlink);
    col = mix(col, vec3(1.0, 0.314, 0.314), (0.5 + 0.5 * uBlink) * cover(edMin, uCss + 0.25));
  }

  float ft = texelFetch(uFlash, h, 0).r;
  float age = uTime - ft;
  if (age >= 0.0 && age < FLASH_S) col = mix(col, vec3(1.0), 0.55 * (1.0 - age / FLASH_S));

  if ((fl & ${F_PREVIEW}u) != 0u) col = mix(col, uMe, uPreviewA);
  if ((fl & ${F_AREA}u) != 0u) col = mix(col, vec3(1.0), 0.14);
  if (h.y * uSize.x + h.x == uHover) col = mix(col, uHoverColor.rgb, uHoverColor.a * cover(edMin, uCss * 1.5));

  outColor = vec4(col, 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error('Shader: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

export class GLRenderer extends Renderer {
  constructor(canvas) {
    super(canvas); // #map zůstává jako průhledná 2D vrstva nad WebGL a přijímá vstup
    this.useFrontMask = false;
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.id = 'map-gl';
    canvas.before(this.glCanvas);
    this.glCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; });
    this.glCanvas.addEventListener('webglcontextrestored', () => {
      this.initGL();
      if (this.gl && this.G) this.uploadMap();
    });
    this.initGL();
    if (!this.gl) {
      this.glCanvas.remove();
      throw new Error('WebGL2 není k dispozici');
    }
    this.resize();
  }

  initGL() {
    const gl = this.glCanvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
    this.gl = null;
    if (!gl) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (gl.isContextLost()) return;
      throw new Error('Shader: ' + gl.getProgramInfoLog(prog));
    }
    gl.useProgram(prog);
    this.u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < n; k++) {
      const name = gl.getActiveUniform(prog, k).name;
      this.u[name] = gl.getUniformLocation(prog, name);
    }
    this.tex = {};
    Object.entries(UNITS).forEach(([name, unit]) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      const terrain = name.startsWith('uTerrain'), filter = terrain ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, terrain ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(this.u[name], unit);
      this.tex[name] = t;
    });
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.gl = gl;
  }

  resize() {
    super.resize();
    if (!this.glCanvas) return;
    this.glCanvas.width = this.canvas.width;
    this.glCanvas.height = this.canvas.height;
    this.glCanvas.style.width = this.vw + 'px';
    this.glCanvas.style.height = this.vh + 'px';
  }

  setMap(G) {
    const N = G.w * G.h;
    this.hexData = new Uint8Array(N * 4);
    this.frontData = new Uint8Array(N * 4);
    this.flashData = new Float32Array(N).fill(-1e9);
    this.marked = { preview: null, area: null, areaKey: -2 };
    this.palN = -1;
    this.flatDirty = true;
    super.setMap(G); // nakreslí terén do 2D plátna; to se nahraje jako textura a uvolní
    this.ownerLayer = null;
    if (this.gl) this.uploadMap();
    this.releaseTerrain();
  }

  releaseTerrain() {
    if (!this.terrainLayer) return;
    this.terrainLayer.width = this.terrainLayer.height = 0;
    this.terrainLayer = null;
  }

  /** Terén se změnil : překreslit ho do 2D plátna a nahrát jako novou texturu. */
  refreshTerrain() {
    if (!this.gl) return super.refreshTerrain();
    const gl = this.gl;
    this.terrainLayer = this.makeLayer();
    this.drawTerrain();
    this.bind('uTerrain');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.terrainLayer);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.releaseTerrain();
    this.flatDirty = true;
  }

  /**
   * Terén bez stromků v lesech pro přiblížení, kde stromy kreslí 3D vrstva. Vzniká až při prvním přiblížení,
   * ať klasická verze a hráči, kteří nepřibližují, nemají v paměti druhou velkou texturu.
   */
  uploadFlatTerrain() {
    const gl = this.gl;
    this.terrainLayer = this.makeLayer();
    this.drawTerrain(true);
    this.bind('uTerrainFlat');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.terrainLayer);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.releaseTerrain();
    this.flatDirty = false;
  }

  /** Všechny textury znovu (nová mapa nebo obnovený kontext). */
  uploadMap() {
    const gl = this.gl, G = this.G;
    if (!this.terrainLayer) { this.terrainLayer = this.makeLayer(); this.drawTerrain(); }
    this.bind('uTerrain');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.terrainLayer);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.releaseTerrain();
    const alloc = (name, ifmt, fmt, type, data) => {
      this.bind(name);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, G.w, G.h, 0, fmt, type, data);
    };
    alloc('uHex', gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.hexData);
    alloc('uFront', gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.frontData);
    alloc('uFlash', gl.R32F, gl.RED, gl.FLOAT, this.flashData);
    this.palN = -1;
    this.flatDirty = true;
    this.hexDirty = this.frontDataDirty = this.flashDirty = false;
  }

  bind(name) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + UNITS[name]);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
  }

  upload(name, fmt, type, data) {
    const gl = this.gl;
    this.bind(name);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.G.w, this.G.h, fmt, type, data);
  }

  // ------------------------------------------------------------------ data hexů

  // Celá textura vlastníků má jen w × h texelů, takže ji stačí po každé změně přepsat celou.
  markOwner() {
    this.ownersDirty = true;
  }

  paintOwnerChanges() {
    const { owner } = this.G, d = this.hexData;
    for (let i = 0; i < owner.length; i++) d[i * 4] = owner[i] + 1;
    this.hexDirty = true;
  }

  flash(i) {
    if (!this.fx) return;
    this.flashData[i] = performance.now() / 1000;
    this.flashDirty = true;
  }

  buildPockets() {
    super.buildPockets();
    const d = this.hexData;
    for (let i = 1; i < d.length; i += 4) d[i] &= ~(F_CUT | F_SIEGE);
    for (const pk of this.G.pockets) {
      const f = pk.to >= 0 ? F_CUT | F_SIEGE : F_CUT;
      for (const i of pk.h) d[i * 4 + 1] |= f;
    }
    this.hexDirty = true;
  }

  setFlag(list, flag, on) {
    if (!list) return;
    const d = this.hexData;
    for (const i of list) { if (on) d[i * 4 + 1] |= flag; else d[i * 4 + 1] &= ~flag; }
    this.hexDirty = true;
  }

  /** Náhled dobytí a dosah pevnosti/spawnu pod kurzorem jako příznaky hexů; mění se jen při pohybu myši. */
  syncHover() {
    const G = this.G, m = this.marked, hv = G.hover;
    const preview = hv >= 0 && G.previewOn && G.preview?.hexes.length ? G.preview.hexes : null;
    if (preview !== m.preview) {
      this.setFlag(m.preview, F_PREVIEW, false);
      this.setFlag(preview, F_PREVIEW, true);
      m.preview = preview;
    }
    const { area, bad } = this.hoverArea();
    const key = area ? hv : -1;
    if (key !== m.areaKey) {
      this.setFlag(m.area, F_AREA, false);
      this.setFlag(area, F_AREA, true);
      m.area = area;
      m.areaKey = key;
    }
    return bad;
  }

  /** Třídy mých hran s nepřáteli zabalené po hexech (3 bity na směr) + příznak „u fronty“ pro shader. */
  syncFront(now) {
    if (!this.frontOn || !this.frontDirty || now - this.frontAt < FRONT_MIN_MS) return;
    const fc = this.frontClasses(now);
    if (!fc) return;
    const { nb } = this.G, fd = this.frontData, hd = this.hexData;
    const bits = new Map();
    fc.edges.forEach(({ i, d }, e) => {
      if (fc.ks[e] >= 0) bits.set(i, (bits.get(i) || 0) | ((fc.ks[e] + 1) << (3 * d)));
    });
    fd.fill(0);
    for (let i = 1; i < hd.length; i += 4) hd[i] &= ~F_NEAR_FRONT;
    for (const [i, b] of bits) {
      fd[i * 4] = b & 255;
      fd[i * 4 + 1] = (b >> 8) & 255;
      fd[i * 4 + 2] = (b >> 16) & 255;
      hd[i * 4 + 1] |= F_NEAR_FRONT;
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0) hd[n * 4 + 1] |= F_NEAR_FRONT;
      }
    }
    this.frontDataDirty = this.hexDirty = true;
    this.stats.frontN++;
  }

  syncPalette() {
    const players = this.G.players;
    if (players.length === this.palN) return;
    this.palN = players.length;
    const data = new Uint8Array(256 * 4);
    players.forEach((p, k) => {
      if (k > 254) return;
      const [r, g, b] = rgb(p.color);
      data.set([r, g, b, 255], (k + 1) * 4);
    });
    const gl = this.gl;
    this.bind('uPal');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  // ------------------------------------------------------------------ snímek

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const gl = this.gl;
    if (!this.G) {
      if (gl) { gl.clearColor(BG[0], BG[1], BG[2], 1); gl.clear(gl.COLOR_BUFFER_BIT); }
      return;
    }
    this.syncOwners();
    if (this.pocketsDirty) this.buildPockets();
    const now = performance.now();
    if (gl) this.drawGL(now);
    this.s3dOn = !!this.s3d?.render(now); // pevnosti a hradby ve skutečném 3D (?three=1)
    const z = this.cam.z * this.dpr;
    ctx.setTransform(z, 0, 0, z, -this.cam.x * z, -this.cam.y * z);
    this.drawObjects(ctx, now, this.viewTest());
  }

  drawGL(now) {
    const gl = this.gl, G = this.G, u = this.u;
    const t0 = performance.now();
    this.syncFront(now);
    this.stats.front += performance.now() - t0;
    const bad = this.syncHover();
    this.syncPalette();
    if (this.syncForts()) {
      const d = this.hexData, lv = this.fortLv;
      for (let i = 0; i < lv.length; i++) d[i * 4 + 2] = lv[i];
      this.hexDirty = true;
    }
    if (this.hexDirty) { this.upload('uHex', gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.hexData); this.hexDirty = false; }
    if (this.frontDataDirty) { this.upload('uFront', gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.frontData); this.frontDataDirty = false; }
    if (this.flashDirty) { this.upload('uFlash', gl.RED, gl.FLOAT, this.flashData); this.flashDirty = false; }

    const me = G.players[G.pid];
    const [mr, mg, mb] = me ? rgb(me.color) : [255, 255, 255];
    gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    gl.uniform2f(u.uCam, this.cam.x, this.cam.y);
    gl.uniform1f(u.uPx, 1 / (this.cam.z * this.dpr));
    gl.uniform1f(u.uCss, 1 / this.cam.z);
    gl.uniform1f(u.uCanvasH, this.glCanvas.height);
    gl.uniform2f(u.uWorld, this.worldW, this.worldH);
    gl.uniform2i(u.uSize, G.w, G.h);
    gl.uniform1i(u.uPid, G.pid >= 0 ? G.pid + 1 : 0);
    gl.uniform1i(u.uHover, G.hover);
    if (this.hoverAttack()) gl.uniform4f(u.uHoverColor, 1, 70 / 255, 70 / 255, 0.95);
    else if (bad) gl.uniform4f(u.uHoverColor, 1, 90 / 255, 90 / 255, 0.95);
    else gl.uniform4f(u.uHoverColor, 1, 1, 1, 0.95);
    gl.uniform3f(u.uMe, mr / 255, mg / 255, mb / 255);
    gl.uniform1f(u.uTime, now / 1000);
    gl.uniform1f(u.uPreviewA, 0.3 + 0.12 * this.wave(now, 260));
    gl.uniform1f(u.uBlink, 0.5 + 0.5 * this.wave(now, 180));
    const front = this.frontOn && me?.alive && G.phase === 'play';
    gl.uniform1i(u.uFrontMode, front ? (this.frontMode === 'lines' ? 2 : 1) : 0);
    const flat = !!this.s3d?.flatForest();
    if (flat && this.flatDirty) this.uploadFlatTerrain();
    gl.uniform1i(u.uFlat, flat ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
