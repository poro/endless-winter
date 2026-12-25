// The close-up of the skis or board on the easel: the artwork at full sharpness, the model, how it lies in the frame and how it turns.
// Model axes: x to its right, y to the tip, z out of the top sheet. The camera of the Design tab looks straight along -z.
import { Builder } from './models.js';
import { gearShape } from './body.js';
import { mad, clamp, norm } from './math.js';

// --- Rotations as quaternions [x, y, z, w] ---
export const STILL = [0, 0, 0, 1];
export const qaxis = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** Part of the way from a to b, the short way round. */
export function qmix(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1, w = Math.acos(Math.min(1, (d *= s))), k = Math.sin(w), u = k < 1e-4 ? 1 - t : Math.sin((1 - t) * w) / k, v = (k < 1e-4 ? t : Math.sin(t * w) / k) * s;
  const q = a.map((x, i) => x * u + b[i] * v), l = Math.hypot(...q) || 1;
  return q.map((x) => x / l);
}
export const qturn = (q, p) => { const m = qmat(q); return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]]; };
/** Column-major mat4. */
export function qmat([x, y, z, w]) {
  return new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]);
}

/** A row of numbers that eases to its goals without a jolt, even when the goals change half way. */
export class Glide {
  constructor(x) { this.x = [...x]; this.v = x.map(() => 0); }
  step(goal, dt, rate) {
    const e = Math.exp(-rate * dt);
    goal.forEach((g, i) => { const y = this.x[i] - g, c = (this.v[i] + rate * y) * dt; this.x[i] = g + (y + c) * e; this.v[i] = (this.v[i] - rate * c) * e; });
    return this.x;
  }
}

// --- Artwork ---
const LUT = Uint8Array.from({ length: 4097 }, (_, i) => { const v = i / 4096; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });
/** The graphic as a picture: once round the ski, top sheet in the first half and base in the second, tail to tip. A rough version is there at once, the sharp one a few frames later. */
export class Artwork {
  constructor(rows) { this.h = rows; this.version = 0; this.item = null; this.next = null; this.sheets = {}; }
  /** Ask for the graphic of an item. */
  want(kind, item) {
    const key = kind + (item.mesh || item.id), w = kind === 'ski' ? 256 : 512;
    if ((this.next?.key ?? this.key) === key) return;
    const [rough, fine] = (this.sheets[w] ??= [0, 1].map(() => new Uint8Array(w * this.h * 4)));
    this.next = { key, item, y: 0, w, rows: [], rough, data: fine };
    this.key = null; this.kind = kind; this.item = item; this.w = w;
  }
  /** Paint for up to ms milliseconds. */
  work(ms = Infinity) {
    const n = this.next, end = performance.now() + ms;
    if (!n) return;
    if (!n.y && ms < Infinity) { this.sketch(n); this.data = n.rough; this.version++; }
    while (n.y <= this.h) { this.row(n); n.y++; if (n.y <= this.h && performance.now() > end) return; }
    this.key = n.key; this.data = n.data; this.version++; this.next = null;
  }
  /** One sample for every 4 by 4 texels. */
  sketch(n) {
    const px = new Uint32Array(n.rough.buffer), c = new Uint8Array(4), one = new Uint32Array(c.buffer);
    c[3] = 255;
    for (let y = 0; y < this.h; y += 4) {
      for (let x = 0; x < n.w; x += 4) { const q = this.at(n, x + 2, y + 2); for (let i = 0; i < 3; i++) c[i] = LUT[(clamp(q[i]) * 4096) | 0]; px.fill(one[0], y * n.w + x, y * n.w + x + 4); }
      for (let i = 1; i < 4; i++) px.copyWithin((y + i) * n.w, y * n.w, (y + 1) * n.w);
    }
  }
  at(n, x, y) {
    const s = (x / n.w) % 1, top = s < 0.5;
    return n.item.art((y / this.h) * 2 - 1, clamp(top ? 1 - s * 4 : s * 4 - 3, -1, 1), top);
  }
  /** Sample row y, then finish the row before it: texels on a colour edge are averaged, all others are already exact. */
  row(n) {
    const { w, rows, y } = n, line = (rows[y % 3] ??= new Float32Array(w * 3));
    if (y < this.h) for (let x = 0; x < w; x++) line.set(this.at(n, x + 0.5, y + 0.5), x * 3);
    if (!y) return;
    const j = y - 1, mid = rows[j % 3], up = y < this.h ? line : mid, down = j ? rows[(j + 2) % 3] : mid, far = (a, i, b, k) => Math.abs(a[i] - b[k]) + Math.abs(a[i + 1] - b[k + 1]) + Math.abs(a[i + 2] - b[k + 2]) > 0.04;
    for (let x = 0; x < w; x++) {
      const i = x * 3, o = (j * w + x) * 4;
      let r = mid[i], g = mid[i + 1], b = mid[i + 2];
      if (far(mid, i, up, i) || far(mid, i, down, i) || (x && far(mid, i, mid, i - 3)) || (x < w - 1 && far(mid, i, mid, i + 3))) {
        r = g = b = 0;
        for (let q = 0; q < 16; q++) { const c = this.at(n, x + ((q & 3) + 0.5) / 4, j + ((q >> 2) + 0.5) / 4); r += c[0] / 16; g += c[1] / 16; b += c[2] / 16; }
      }
      n.data[o] = LUT[(clamp(r) * 4096) | 0]; n.data[o + 1] = LUT[(clamp(g) * 4096) | 0]; n.data[o + 2] = LUT[(clamp(b) * 4096) | 0]; n.data[o + 3] = 255;
    }
  }
}

// --- The model ---
const DARK = [0.035, 0.037, 0.045], SOOT = [0.075, 0.08, 0.09], STEEL = [0.42, 0.45, 0.50], Y = [0, 0, 1];
export const gap = (s) => s.w + 0.028; // from the middle of the pair to the middle of one ski
/** A pair of skis or a board with bindings. The planks carry special 3: their colour comes from the Artwork. */
export function gearModel(b, kind, shape) {
  b.clear();
  const m = gearShape(shape), brick = (x, y, z, hx, hy, hz, c, g = 0.5, X = [1, 0, 0]) => b.box([x, y, z], [hx, hz, hy], c, g, X, Y, [X[1], -X[0], 0], 0.86);
  for (const cx of kind === 'ski' ? [-gap(shape), gap(shape)] : [0]) {
    const base = b.n;
    b.special = 3;
    m.p.forEach((p, i) => b.vert([cx + p[0], p[2], p[1]], [m.n[i][0], m.n[i][2], m.n[i][1]], [1, 1, 1], 0.45, m.s[i], (m.t[i] + 1) / 2));
    b.special = 0;
    for (let i = 0; i < m.i.length; i += 3) b.tri(base + m.i[i], base + m.i[i + 1], base + m.i[i + 2]);
    const wire = (pts, r, c) => b.tube(pts, pts.map(() => r), c, { seg: 8, sub: 3, gloss: 0.8 });
    if (kind === 'ski') {
      brick(cx, -0.02, 0.016, 0.021, 0.165, 0.005, SOOT);                                                // rail
      brick(cx, 0.112, 0.034, 0.024, 0.030, 0.015, DARK); brick(cx, 0.128, 0.053, 0.015, 0.016, 0.006, STEEL, 0.85); // toe
      for (const s of [-1, 1]) brick(cx + s * 0.019, 0.076, 0.044, 0.008, 0.016, 0.009, STEEL, 0.8, norm([1, s * 0.35, 0]));
      brick(cx, -0.150, 0.036, 0.023, 0.036, 0.017, DARK); brick(cx, -0.118, 0.060, 0.018, 0.014, 0.009, DARK); // heel
      brick(cx, -0.185, 0.058, 0.012, 0.030, 0.004, STEEL, 0.85);
      for (const s of [-1, 1]) wire([[cx + s * 0.022, -0.075, 0.024], [cx + s * (shape.w - 0.006), -0.095, 0.022], [cx + s * (shape.w - 0.004), -0.150, 0.020]], 0.0032, STEEL); // brakes
    } else for (const s of [-1, 1]) {
      const a = s * 0.21, X = [Math.cos(a), Math.sin(a), 0], V = [-X[1], X[0], 0], at = (x, y, z) => mad(mad([0, s * 0.27, z], X, x), V, y), part = (x, y, z, ...r) => brick(...at(x, y, z), ...r, X);
      part(0, 0, 0.017, 0.098, 0.040, 0.005, SOOT, 0.4); part(0.022, 0, 0.024, 0.024, 0.026, 0.003, DARK, 0.3);
      for (const i of [-1, 1]) for (const j of [-1, 1]) part(0.022 + i * 0.013, j * 0.014, 0.028, 0.0035, 0.0035, 0.002, STEEL, 0.8); // screws
      for (const v of [-1, 1]) part(0, v * 0.045, 0.030, 0.100, 0.005, 0.016, DARK, 0.5);
      b.box(at(-0.112, 0, 0.085), [0.040, 0.066, 0.006], DARK, 0.5, V, norm(mad([0, 0, 1], X, -0.22)), norm(mad(X, [0, 0, 1], 0.22)), 0.72); // highback
      for (const [x, h, r] of [[-0.030, 0.078, 0.020], [0.070, 0.056, 0.016]]) b.tube([at(x, -0.047, 0.036), at(x, -0.036, h * 0.86), at(x, 0, h), at(x, 0.036, h * 0.86), at(x, 0.047, 0.036)], Array(5).fill(r), x < 0 ? SOOT : DARK, { side: X, flat: 0.3, seg: 12, sub: 5, gloss: 0.4 });
      part(-0.030, 0.043, 0.066, 0.010, 0.006, 0.010, STEEL, 0.85);
    }
  }
  return b;
}
export const heroBuilder = () => new Builder(26000, 150000);

// --- Framing ---
/** Points that must stay in the picture. */
function outline(kind, s) {
  const c = kind === 'ski' ? gap(s) : 0, out = [];
  for (const k of c ? [-c, c] : [0]) for (const t of [-1, -0.9, -0.6, 0, 0.6, 0.9, 1]) for (const x of [-1, 1]) { const a = Math.max(0, Math.abs(t) - 0.72) / 0.28; out.push([k + x * s.w * (Math.abs(t) === 1 ? 0.2 : 1), t * s.L, s.rise * a * a * (t > 0 ? 1 : s.tail)]); }
  for (const x of [-1, 1]) for (const y of [-0.3, 0.3]) out.push([x * (c + 0.03), y, kind === 'ski' ? 0.06 : 0.09]);
  if (kind !== 'ski') for (const y of [-0.27, 0.27]) out.push([-0.14, y, 0.17]);
  return out;
}
/** Sway while nobody touches it. k: how much of it. */
export const sway = (t, k) => qmul(qaxis(0, 1, 0, 0.26 * k * Math.sin(t * 0.7)), qaxis(1, 0, 0, 0.09 * k * Math.sin(t * 0.47 + 1)));
const lie = (roll) => qmul(qmul(qaxis(0, 1, 0, 0.16), qaxis(1, 0, 0, -0.40)), qaxis(0, 0, 1, -roll));
/** How far away the lens must be for the points to fit a window of half height tan and width/height wide, and the middle it should look at. */
function fit(pts, tan, wide, mid = null) {
  const c = mid ? [...mid] : [0, 0], need = () => pts.reduce((d, [x, y, z]) => Math.max(d, z + Math.abs(x - c[0]) / (tan * wide), z + Math.abs(y - c[1]) / tan), 0);
  let d = need();
  for (let i = 0; i < 8 && !mid; i++) {
    for (const k of [0, 1]) { const u = pts.map((p) => (p[k] - c[k]) / (d - p[2])); c[k] += ((Math.min(...u) + Math.max(...u)) / 2) * d; }
    d = need();
  }
  return { d, mid: c };
}
/** The best way to lay the gear in a w by h window: as upright or flat as makes it largest. */
export class Framing {
  constructor(kind, shape, w, h, tan) {
    Object.assign(this, { tan: tan * 0.93, wide: w / h, pts: outline(kind, shape), d: 1e9 });
    for (let a = 20; a <= 84; a += 4) {
      const rest = lie((a * Math.PI) / 180), all = [];
      for (const t of [-1, 0, 1]) { const q = qmul(qaxis(0, 1, 0, 0.26 * t), rest); for (const p of this.pts) all.push(qturn(q, p)); }
      const f = fit(all, this.tan, this.wide);
      if (f.d < this.d) Object.assign(this, f, { rest, roll: a });
    }
  }
  /** Distance for the gear turned by q: closer never, further when a tip swings towards the lens. */
  far(q) { return Math.max(this.d, fit(this.pts.map((p) => qturn(q, p)), this.tan, this.wide, this.mid).d); }
}
