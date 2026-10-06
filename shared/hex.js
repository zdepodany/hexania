// Hexová geometrie: "pointy-top" hexy v offsetovém rozložení "odd-r"
// (liché řádky jsou posunuté o půl hexu doprava). Index hexu = row * w + col.

export const SQRT3 = Math.sqrt(3);

// Směry sousedů v pořadí: V, SV, SZ, Z, JZ, JV (východ, severovýchod, ...)
const DIRS_EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
const DIRS_ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

// Rohy hexu k: úhel (60k - 30)°, osa y míří dolů.
// Hrana ke sousedovi ve směru d leží mezi rohy EDGE_CORNERS[d].
export const EDGE_CORNERS = [[0, 1], [5, 0], [4, 5], [3, 4], [2, 3], [1, 2]];

/** Předpočítá sousedy: nb[i * 6 + d] = index souseda nebo -1. */
export function buildNeighbors(w, h) {
  const nb = new Int32Array(w * h * 6).fill(-1);
  for (let r = 0; r < h; r++) {
    const dirs = r & 1 ? DIRS_ODD : DIRS_EVEN;
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      for (let d = 0; d < 6; d++) {
        const nc = c + dirs[d][0];
        const nr = r + dirs[d][1];
        if (nc >= 0 && nc < w && nr >= 0 && nr < h) nb[i * 6 + d] = nr * w + nc;
      }
    }
  }
  return nb;
}

export function hexDist(a, b, w) {
  const ra = (a / w) | 0, rb = (b / w) | 0;
  const qa = (a % w) - ((ra - (ra & 1)) >> 1);
  const qb = (b % w) - ((rb - (rb & 1)) >> 1);
  const dq = qa - qb, dr = ra - rb;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/**
 * Poloha středu hexu `i` vůči úsečce mezi středy hexů `a` a `b`, v hexech (rozteč středů = 1):
 * `left` = kolik zbývá podél úsečky do `b` (průmět, oříznutý na úsečku), `off` = vzdálenost od úsečky.
 */
export function segPos(i, a, b, w) {
  const [px, py] = hexCenter(i, w, 1), [ax, ay] = hexCenter(a, w, 1), [bx, by] = hexCenter(b, w, 1);
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return { left: (1 - k) * Math.sqrt(len2) / SQRT3, off: Math.hypot(px - ax - dx * k, py - ay - dy * k) / SQRT3 };
}

/** Všechny hexy do vzdálenosti `radius` (včetně středu). */
export function hexesWithin(start, radius, nb) {
  const seen = new Set([start]);
  let frontier = [start];
  for (let k = 0; k < radius; k++) {
    const next = [];
    for (const i of frontier) {
      for (let d = 0; d < 6; d++) {
        const n = nb[i * 6 + d];
        if (n >= 0 && !seen.has(n)) { seen.add(n); next.push(n); }
      }
    }
    frontier = next;
  }
  return [...seen];
}

/** Střed hexu v souřadnicích světa pro poloměr hexu S. */
export function hexCenter(i, w, S) {
  const c = i % w, r = (i / w) | 0;
  return [S * SQRT3 * (c + 0.5 * (r & 1)) + (S * SQRT3) / 2, S * 1.5 * r + S];
}

/** Převod bodu světa na index hexu (nebo -1 mimo mapu). */
export function pixelToHex(x, y, w, h, S) {
  const px = x - (S * SQRT3) / 2;
  const py = y - S;
  const q = ((SQRT3 / 3) * px - py / 3) / S;
  const r = ((2 / 3) * py) / S;
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  const row = rr;
  const col = rq + ((rr - (rr & 1)) >> 1);
  if (col < 0 || col >= w || row < 0 || row >= h) return -1;
  return row * w + col;
}
