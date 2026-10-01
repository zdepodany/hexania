import { SQRT3 } from '/shared/hex.js';
import { T, TERRAIN } from '/shared/rules.js';
import { S } from './render.js';

const CSS_W = 220;
const BASE_MIN_MS = 500;

// Zjednodušená mapa celého světa: podklad se překresluje jen při změně území,
// výřez kamery a lodě se kreslí každý snímek.
export class Minimap {
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.r = renderer;
    this.base = document.createElement('canvas');
    this.version = -1;
    this.baseAt = -Infinity;
    this.G = null;

    const move = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * this.r.worldW;
      const y = ((e.clientY - rect.top) / rect.height) * this.r.worldH;
      this.r.focus(x, y);
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.dragging = true;
      move(e);
    });
    canvas.addEventListener('pointermove', (e) => { if (this.dragging) move(e); });
    canvas.addEventListener('pointerup', () => { this.dragging = false; });
    canvas.addEventListener('pointercancel', () => { this.dragging = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setMap(G) {
    this.G = G;
    const dpr = window.devicePixelRatio || 1;
    const cssH = Math.round((CSS_W * this.r.worldH) / this.r.worldW);
    this.canvas.style.width = CSS_W + 'px';
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = this.base.width = Math.round(CSS_W * dpr);
    this.canvas.height = this.base.height = Math.round(cssH * dpr);
    this.k = this.canvas.width / this.r.worldW;
    this.version = -1;
    this.baseAt = -Infinity;
  }

  redrawBase() {
    const { G, k } = this;
    const ctx = this.base.getContext('2d');
    ctx.fillStyle = '#1b4468';
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    const hw = S * SQRT3 * k + 0.6, hh = S * 1.5 * k + 0.6;
    for (let i = 0; i < G.owner.length; i++) {
      const t = G.terrain[i];
      const o = G.owner[i];
      if (t === T.WATER) continue;
      const c = i % G.w, row = (i / G.w) | 0;
      const x = S * SQRT3 * (c + 0.5 * (row & 1)) * k;
      const y = (S * 1.5 * row + S * 0.25) * k;
      ctx.fillStyle = o >= 0 ? G.players[o].color : TERRAIN[t === T.RIVER ? T.PLAINS : t].color;
      ctx.globalAlpha = o >= 0 ? 1 : 0.55;
      ctx.fillRect(x, y, hw, hh);
    }
    ctx.globalAlpha = 1;
  }

  draw() {
    const { G, ctx, k } = this;
    if (!G || !G.owner) return;
    const now = performance.now();
    // podklad je malý a změny území na něm nejsou poznat hned → stačí 2× za sekundu
    if (this.version !== this.r.ownersVersion && now - this.baseAt >= BASE_MIN_MS) {
      this.version = this.r.ownersVersion;
      this.baseAt = now;
      this.redrawBase();
    }
    ctx.drawImage(this.base, 0, 0);

    // moje území zvýrazněné bílým obrysem kolem těžiště
    const mine = this.r.labels.find((l) => l.o === G.pid);
    if (mine) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mine.x * k, mine.y * k, Math.max(4, Math.sqrt(mine.n) * S * k * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const b of G.boats) {
      const bp = this.r.boatPos.get(b.id);
      if (!bp) continue;
      const [x, y] = this.r.currentBoat(bp, performance.now());
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x * k, y * k, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // útoky na mě: pulzující rudé vlny, při nové ztrátě zrudne rámeček
    const dpr = this.canvas.width / CSS_W;
    let hot = 0;
    for (const a of this.r.alerts) {
      const x = a.x * k, y = a.y * k;
      for (let j = 0; j < 2; j++) {
        const ph = ((now - a.t0) / 900 + j / 2) % 1;
        ctx.strokeStyle = `rgba(255,50,50,${1 - ph})`;
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.arc(x, y, (3 + 13 * ph) * dpr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = Math.sin(now / 110) > 0 ? '#ff3b3b' : '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 2.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
      hot = Math.max(hot, 1 - (now - a.tHit) / 800);
    }
    if (hot > 0) {
      ctx.strokeStyle = `rgba(255,40,40,${hot})`;
      ctx.lineWidth = 4 * dpr;
      ctx.strokeRect(0, 0, this.canvas.width, this.canvas.height);
    }

    // výřez kamery
    const { cam, vw, vh } = this.r;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cam.x * k, cam.y * k, (vw / cam.z) * k, (vh / cam.z) * k);
  }
}
