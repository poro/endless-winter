// Mesh builder and every static model: pines, rocks, cabins, lifts, kickers, rails, snowmobile.
// Vertex: position, normal, colour + gloss, and (u, v, snow cover, special).
// special > 0: fur length in metres. -1: needles (cut out from u, v). <= -2: glows by -(special) - 1.
import { shopZone } from './shopmodel.js';
import { add, sub, mul, mad, dot, cross, norm, len, mix, clamp, rng, noise2, flat, TAU } from './math.js';

export class Builder {
  constructor(maxV = 4000, maxI = maxV * 5) {
    this.pos = new Float32Array(maxV * 3);
    this.nor = new Float32Array(maxV * 3);
    this.col = new Float32Array(maxV * 4);
    this.ext = new Float32Array(maxV * 4);
    this.idx = new Uint32Array(maxI);
    this.clear();
  }
  clear() { this.n = 0; this.k = 0; this.snow = 0; this.special = 0; this.o = [0, 0, 0]; return this; }
  grow() {
    for (const k of ['pos', 'nor', 'col', 'ext']) { const a = new Float32Array(this[k].length * 2); a.set(this[k]); this[k] = a; }
  }
  vert(p, n, c, g = 0.1, u = 0, v = 0) {
    const i = this.n++, o = this.o;
    if (i * 3 + 3 > this.pos.length) this.grow();
    this.pos[i * 3] = p[0] + o[0]; this.pos[i * 3 + 1] = p[1] + o[1]; this.pos[i * 3 + 2] = p[2] + o[2];
    this.nor[i * 3] = n[0]; this.nor[i * 3 + 1] = n[1]; this.nor[i * 3 + 2] = n[2];
    this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = g;
    this.ext[i * 4] = u; this.ext[i * 4 + 1] = v; this.ext[i * 4 + 2] = this.snow; this.ext[i * 4 + 3] = this.special;
    return i;
  }
  tri(a, b, c) {
    if (this.k + 3 > this.idx.length) { const t = new Uint32Array(this.idx.length * 2); t.set(this.idx); this.idx = t; }
    this.idx[this.k++] = a; this.idx[this.k++] = b; this.idx[this.k++] = c;
  }
  quad(a, b, c, d, col, g = 0.1, n = norm(cross(sub(b, a), sub(d, a)))) {
    const i = this.vert(a, n, col, g, 0, 0);
    this.vert(b, n, col, g, 1, 0); this.vert(c, n, col, g, 1, 1); this.vert(d, n, col, g, 0, 1);
    this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3);
  }
  /** Oriented box: centre, half extents along the frame x, y, z. */
  box(c, h, col, g = 0.1, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], taper = 1) {
    const p = (x, y, z) => { const t = y > 0 ? taper : 1; return mad(mad(mad(c, X, x * h[0] * t), Y, y * h[1]), Z, z * h[2] * t); };
    const f = (a, b, d, e) => this.quad(p(...a), p(...b), p(...d), p(...e), col, g);
    f([-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]);
    f([-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]);
    f([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]);
    f([1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]);
    f([1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]);
    f([-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]);
  }
  /** Sweep an elliptical tube through pts with Catmull-Rom joints. flat: depth/width ratio. */
  tube(pts, r, color, { flat: fl = 1, side = null, sub: div = 4, gloss = 0.15, seg = 12, cap = true } = {}) {
    const n = pts.length, base = this.n, rings = [];
    const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    const at = (arr, i) => arr[clamp(i, 0, n - 1)];
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < div + (i === n - 2 ? 1 : 0); k++) {
        const t = k / div, q0 = at(pts, i - 1), q1 = at(pts, i), q2 = at(pts, i + 1), q3 = at(pts, i + 2);
        rings.push({
          p: [cr(q0[0], q1[0], q2[0], q3[0], t), cr(q0[1], q1[1], q2[1], q3[1], t), cr(q0[2], q1[2], q2[2], q3[2], t)],
          r: Math.max(cr(at(r, i - 1), at(r, i), at(r, i + 1), at(r, i + 2), t), 0.004), t: (i + t) / (n - 1),
        });
      }
    let list = rings;
    const dn = norm(sub(rings.at(-1).p, rings.at(-2).p));
    if (cap) {
      const end = (g, dir) => [0.97, 0.75, 0.42].map((h, i) => ({ p: mad(g.p, dir, g.r * h * 0.8), r: g.r * [0.25, 0.66, 0.91][i], t: g.t }));
      list = [...end(rings[0], norm(sub(rings[0].p, rings[1].p))), ...rings, ...end(rings.at(-1), dn).reverse()];
    }
    let ref = side || (Math.abs(dn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
    for (let i = 0; i < list.length; i++) {
      const g = list[i], a = list[Math.max(i - 1, 0)], b = list[Math.min(i + 1, list.length - 1)];
      const t = norm(sub(b.p, a.p)), x = flat(ref, t), y = cross(t, x);
      if (!side) ref = x;
      const slope = clamp((a.r - b.r) / (len(sub(b.p, a.p)) || 1), -2.5, 2.5);
      for (let j = 0; j <= seg; j++) {
        const an = (j / seg) * TAU, c = Math.cos(an), s = Math.sin(an);
        const off = mad(mul(x, c * g.r), y, s * g.r * fl);
        this.vert(add(g.p, off), norm(mad(mad(mul(x, c), y, s / fl), t, slope)), typeof color === 'function' ? color(g.t, an) : color, gloss, j / seg, g.t);
      }
    }
    const W = seg + 1;
    for (let i = 0; i < list.length - 1; i++)
      for (let j = 0; j < seg; j++) {
        const a = base + i * W + j, b = a + W;
        this.tri(a, b, a + 1); this.tri(a + 1, b, b + 1);
      }
  }
  ball(c, r, col, g = 0.1, fl = [1, 1, 1], seg = 12) {
    const base = this.n, R = Math.max(5, seg >> 1);
    for (let i = 0; i <= R; i++)
      for (let j = 0; j <= seg; j++) {
        const a = (i / R) * Math.PI, b = (j / seg) * TAU, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
        this.vert([c[0] + n[0] * r * fl[0], c[1] + n[1] * r * fl[1], c[2] + n[2] * r * fl[2]], norm([n[0] / fl[0], n[1] / fl[1], n[2] / fl[2]]), typeof col === 'function' ? col(i / R, b) : col, g, j / seg, i / R);
      }
    for (let i = 0; i < R; i++) for (let j = 0; j < seg; j++) { const a = base + i * (seg + 1) + j, b = a + seg + 1; this.tri(a, b, a + 1); this.tri(a + 1, b, b + 1); }
  }
  /** Trimmed copies for a static upload. */
  attrs() { return [[3, this.pos.slice(0, this.n * 3)], [3, this.nor.slice(0, this.n * 3)], [4, this.col.slice(0, this.n * 4)], [4, this.ext.slice(0, this.n * 4)]]; }
  index() { return this.idx.slice(0, this.k); }
}

const TRUNK = [0.10, 0.062, 0.042], BARK = TRUNK, GREEN = [0.028, 0.075, 0.048], WOOD = [0.30, 0.165, 0.080], STEEL = [0.32, 0.35, 0.39], DARK = [0.03, 0.033, 0.04];

/** A spruce made of whorls of drooping boughs. Each bough is a small ridged leaf the shader cuts into needles. */
function pine({ h = 9, r = 1.9, tiers = 15, seed = 1, skirt = 0.10, droop = 0.42, full = true, needle: NEEDLE = GREEN, bark: BARK = TRUNK, frost = 0 }) {
  const b = new Builder(full ? 3600 : 700), R = rng(seed, 5);
  b.tube([[0, -1.2, 0], [0, h * 0.4, 0], [0, h * 0.96, 0]], [0.17 * h / 9 + 0.05, 0.12, 0.02], BARK, { seg: full ? 7 : 4, sub: 1, cap: false });
  if (!full) {
    // Distant version: nested ragged skirts.
    for (let t = 0; t < 8; t++) {
      const f = t / 7.6, y = mix(skirt * h + 0.25, h * 0.93, f), rad = r * 1.02 * Math.pow(1 - f * 0.93, 0.85), hh = h * 0.20 * (1 - f * 0.45), N = 9, base = b.n, tw = R() * TAU;
      b.snow = 0.95 + frost; b.special = -1;
      b.vert([0, y + hh, 0], [0, 1, 0], NEEDLE, 0.05, 0, 0.3);
      for (let j = 0; j < N; j++) {
        const a = (j / N) * TAU + tw, q = rad * (j % 2 ? 1.08 : 0.74), n = norm([Math.cos(a), 0.75, Math.sin(a)]);
        b.vert([Math.cos(a) * q, y - q * droop * (j % 2 ? 0.75 : 0.45), Math.sin(a) * q], n, mul(NEEDLE, 0.9), 0.05, 0.75, 1);
      }
      for (let j = 0; j < N; j++) b.tri(base, base + 1 + ((j + 1) % N), base + 1 + j);
    }
    return b;
  }
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 0.4), y = mix(skirt * h, h * 0.95, f), rad = r * Math.pow(1 - f * 0.95, 0.85) * (0.9 + 0.2 * R()), N = Math.round(mix(9, 5, f)), tw = R() * TAU;
    for (let j = 0; j < N; j++) {
      const a = tw + ((j + (R() - 0.5) * 0.5) / N) * TAU, L = rad * (0.82 + 0.34 * R()), y0 = y + (R() - 0.5) * 0.3, dr = droop * (0.75 + 0.5 * R());
      const D = [Math.cos(a), 0, Math.sin(a)], S = [-D[2], 0, D[0]], tint = 0.75 + 0.5 * R(), base = b.n;
      const W = Math.min(L * 0.46, 0.62) + 0.06;
      b.snow = 0.75 + 0.35 * R() + frost; b.special = -1;
      for (let k = 0; k <= 3; k++) {
        const u = k / 3, x = L * u, yy = y0 + 0.16 * L * u - dr * L * u * u * 1.05, w = W * [0.42, 1, 0.82, 0.16][k], sag = w * 0.42;
        const T = norm(mad(D, [0, 1, 0], 0.16 - 2.1 * dr * u)), N0 = cross(S, T)[1] > 0 ? cross(S, T) : mul(cross(S, T), -1), c = mul(NEEDLE, tint * (0.55 + 0.75 * u));
        b.vert([D[0] * x - S[0] * w, yy - sag, D[2] * x - S[2] * w], norm(mad(N0, S, -0.75)), c, 0.05, -1, u);
        b.vert([D[0] * x, yy + 0.05, D[2] * x], N0, c, 0.05, 0, u);
        b.vert([D[0] * x + S[0] * w, yy - sag, D[2] * x + S[2] * w], norm(mad(N0, S, 0.75)), c, 0.05, 1, u);
      }
      for (let k = 0; k < 3; k++) for (const e of [0, 1]) { const p = base + k * 3 + e; b.tri(p, p + 3, p + 1); b.tri(p + 1, p + 3, p + 4); }
    }
  }
  b.special = 0; b.snow = 1;
  b.tube([[0, h * 0.90, 0], [0, h * 0.97, 0], [0, h * 1.03, 0]], [0.10, 0.06, 0.012], NEEDLE, { seg: 5, sub: 1 });
  return b;
}

function snag() {
  const b = new Builder(900), R = rng(9, 9);
  b.snow = 0.35;
  b.tube([[0, -1, 0], [0.08, 2, 0.05], [-0.06, 4.4, 0.1], [0.1, 6.2, 0]], [0.24, 0.18, 0.12, 0.03], mul(BARK, 1.7), { seg: 7, sub: 2 });
  for (let i = 0; i < 13; i++) {
    const y = 1.5 + i * 0.35, a = R() * TAU, L = (0.5 + R()) * (1.25 - i * 0.06);
    b.tube([[0, y, 0], [Math.cos(a) * L * 0.6, y + 0.12, Math.sin(a) * L * 0.6], [Math.cos(a) * L, y + 0.42 * R(), Math.sin(a) * L]], [0.05, 0.03, 0.008], mul(BARK, 1.6), { seg: 5, sub: 1 });
  }
  return b;
}

/** Fractured boulder: a ball clipped by random planes, with flat facets kept hard. */
function rock(seed) {
  const b = new Builder(2400), R = rng(seed, 3), planes = [];
  for (let i = 0; i < 15; i++) { const a = R() * TAU, y = R() * 1.5 - 0.5; planes.push([norm([Math.cos(a), y, Math.sin(a)]), 0.62 + 0.32 * R()]); }
  const shape = (n) => { let r = 1.15; for (const [p, d] of planes) { const c = dot(p, n); if (c > 0.05) r = Math.min(r, d / c); } return mul(n, r * (1 + 0.10 * noise2(n[0] * 3 + 9, n[2] * 3 + n[1] * 4, seed))); };
  const NU = 18, NV = 11, pt = (i, j) => { const a = (i / NU) * TAU, e = (j / NV) * Math.PI * 0.72, p = shape([Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)]); return [p[0] * 1.15, p[1] * 0.95 - 0.06, p[2]]; };
  b.snow = 1.05;
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const p = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)], q = j ? cross(sub(p[1], p[0]), sub(p[3], p[0])) : cross(sub(p[2], p[0]), sub(p[3], p[0]));
    const t = 0.8 + 0.4 * R(), n = norm(q);
    b.quad(...p, [0.165 * t, 0.155 * t, 0.155 * t], 0.12, norm(add(mul(dot(n, p[2]) < 0 ? mul(n, -1) : n, 1.1), norm(p[2]))));
  }
  return b;
}

function cabin() {
  const b = new Builder(5000), W = 2.7, D = 3.3, H = 2.5;
  // Stacked logs with crossing ends.
  for (let i = -5; i < 9; i++) {
    const y = 0.15 + i * 0.29, c = mul(WOOD, 0.72 + 0.3 * rng(i + 20, 1)());
    for (const s of [-1, 1]) {
      b.tube([[-W - 0.3, y, s * D], [W + 0.3, y, s * D]], [0.165, 0.165], c, { seg: 8, sub: 1 });
      b.tube([[s * W, y + 0.145, -D - 0.3], [s * W, y + 0.145, D + 0.3]], [0.165, 0.165], c, { seg: 8, sub: 1 });
    }
  }
  const gable = (z) => { const i = b.vert([-W, H, z], [0, 0, Math.sign(z)], WOOD); b.vert([W, H, z], [0, 0, Math.sign(z)], WOOD); b.vert([0, H + 1.9, z], [0, 0, Math.sign(z)], WOOD); b.tri(i, i + 1, i + 2); };
  gable(D); gable(-D);
  // Roof with a thick quilt of snow.
  for (const s of [-1, 1]) {
    const X = norm([s * 1.0, -0.70, 0]), Y = norm([s * 0.70, 1.0, 0]);
    b.box(add([0, H + 1.95, 0], mul(X, 1.95)), [2.05, 0.07, D + 0.75], mul(WOOD, 0.5), 0.05, X, Y);
    b.snow = 2;
    b.tube([[X[0] * 0.05, H + 2.05, 0], add([0, H + 2.1, 0], mul(X, 1.9)), add([0, H + 2.0, 0], mul(X, 3.95))].map((p) => mad(p, Y, 0.08)), [0.20, 0.30, 0.20], [0.9, 0.92, 0.95], { side: [0, 0, 1], flat: 1, seg: 6, sub: 2 });
    b.box(add(mad([0, H + 2.0, 0], Y, 0.22), mul(X, 1.95)), [1.98, 0.19, D + 0.66], [0.9, 0.92, 0.95], 0.05, X, Y, [0, 0, 1], 0.96);
    b.snow = 0;
  }
  // Warm windows and a door on every face you might pass.
  const glow = [1.0, 0.56, 0.20];
  for (const s of [-1, 1]) {
    for (const z of [-1.5, 1.5]) {
      b.box([s * (W + 0.14), 1.35, z], [0.06, 0.52, 0.58], mul(WOOD, 0.42));
      b.special = -4.2; b.box([s * (W + 0.17), 1.35, z], [0.05, 0.42, 0.48], glow); b.special = 0;
      b.box([s * (W + 0.20), 1.35, z], [0.045, 0.42, 0.03], mul(WOOD, 0.42)); b.box([s * (W + 0.20), 1.35, z], [0.045, 0.03, 0.48], mul(WOOD, 0.42));
      b.snow = 2; b.box([s * (W + 0.26), 0.86, z], [0.13, 0.07, 0.62], [0.9, 0.92, 0.95]); b.snow = 0;
    }
    b.box([-1.1, 1.05, s * (D + 0.14)], [0.55, 1.0, 0.07], mul(WOOD, 0.4));
    b.special = -4.2; b.box([1.1, 1.4, s * (D + 0.16)], [0.52, 0.45, 0.06], glow); b.special = 0;
    b.box([1.1, 1.4, s * (D + 0.20)], [0.03, 0.45, 0.045], mul(WOOD, 0.42)); b.box([1.1, 1.4, s * (D + 0.20)], [0.52, 0.03, 0.045], mul(WOOD, 0.42));
  }
  b.box([1.35, H + 1.7, -1.4], [0.42, 1.5, 0.42], [0.20, 0.18, 0.175]);
  b.snow = 2; b.box([1.35, H + 3.25, -1.4], [0.48, 0.12, 0.48], [0.9, 0.92, 0.95]);
  return b;
}

/** Two posts and a board; the renderer letters it. Faces uphill (+z). */
function sign() {
  const b = new Builder(700);
  for (const s of [-1, 1]) b.box([s * 2.15, 1.2, -0.06], [0.10, 2.2, 0.10], mul(WOOD, 0.6));
  b.box([0, 2.75, 0], [2.7, 0.58, 0.07], mul(WOOD, 0.7));
  b.snow = 2; b.box([0, 3.40, 0], [2.74, 0.08, 0.15], [0.9, 0.92, 0.95]);
  return b;
}
/** Base lodge: stone footing, timber walls, lit windows and a deep snow roof. Front faces uphill (+z). */
function lodge() {
  const b = new Builder(6000), W = 10, D = 5, H = 6.4, glow = [1.0, 0.56, 0.20], STONE = [0.17, 0.155, 0.15], WHITE = [0.9, 0.92, 0.95];
  b.box([0, -1.6, 0], [W + 0.25, 3.0, D + 0.25], STONE);
  b.box([0, 3.9, 0], [W, 2.5, D], mul(WOOD, 0.85));
  for (let y = 1.7; y < H; y += 0.42) b.box([0, y, 0], [W + 0.06, 0.05, D + 0.06], mul(WOOD, 0.5));
  for (const s of [-1, 1]) {
    for (const x of [-W, 0, W]) b.box([x, 3.5, s * (D + 0.05)], [0.22, 2.9, 0.22], mul(WOOD, 0.45));
    for (let i = -4; i <= 4; i++) {
      const x = i * 2.1; if (Math.abs(x) < 0.3) continue;
      b.box([x, 2.75, s * (D + 0.08)], [0.78, 0.86, 0.06], mul(WOOD, 0.4));
      b.special = -4.0; b.box([x, 2.75, s * (D + 0.12)], [0.66, 0.74, 0.06], glow); b.special = 0;
      b.box([x, 2.75, s * (D + 0.17)], [0.03, 0.74, 0.04], mul(WOOD, 0.4)); b.box([x, 2.75, s * (D + 0.17)], [0.66, 0.03, 0.04], mul(WOOD, 0.4));
    }
    for (const z of [-2.4, 0, 2.4]) { b.special = -4.0; b.box([s * (W + 0.06), 2.9, z], [0.06, 0.8, 0.7], glow); b.special = 0; }
    // Roof halves along the long axis, then the snow on them.
    const Z = norm([0, -0.62, s]), Y = norm([0, 1, s * 0.62]), at = (k, up) => add([0, H + 3.45 + up, 0], mul(Z, k));
    b.box(at(3.35, 0), [W + 1.1, 0.12, 3.5], mul(WOOD, 0.45), 0.05, [1, 0, 0], Y, Z);
    b.snow = 2; b.box(at(3.3, 0.42), [W + 1.0, 0.30, 3.45], WHITE, 0.05, [1, 0, 0], Y, Z, 0.97); b.snow = 0;
    const i = b.vert([s * W, H - 0.1, -D], [s, 0, 0], WOOD); b.vert([s * W, H - 0.1, D], [s, 0, 0], WOOD); b.vert([s * W, H + 3.2, 0], [s, 0, 0], WOOD); b.tri(i, i + 1, i + 2);
  }
  b.box([0, 5.15, D + 0.2], [4.75, 1.0, 0.08], mul(WOOD, 0.45));
  b.box([0, 1.2, D + 1.4], [W, 0.10, 1.3], mul(WOOD, 0.7));
  for (let x = -W; x <= W; x += 2) b.box([x, 1.75, D + 2.6], [0.06, 0.55, 0.06], mul(WOOD, 0.6));
  b.snow = 1.2; b.box([0, 2.3, D + 2.6], [W, 0.06, 0.09], mul(WOOD, 0.7));
  b.snow = 0; b.box([6, H + 3.2, -1], [0.75, 2.2, 0.75], STONE);
  b.snow = 2; b.box([6, H + 5.5, -1], [0.85, 0.14, 0.85], WHITE);
  return b;
}

export const TOWER = { h: 11.4, arm: 2.6 };
function tower() {
  const b = new Builder(1800), { h, arm } = TOWER;
  b.tube([[0, -3, 0], [0, h * 0.5, 0], [0, h, 0]], [0.36, 0.30, 0.23], STEEL, { seg: 12, sub: 1, gloss: 0.4 });
  b.snow = 1;
  b.box([0, h, 0], [arm + 0.3, 0.17, 0.2], STEEL, 0.4);
  for (const s of [-1, 1]) {
    b.box([s * arm, h + 0.22, 0], [0.10, 0.12, 1.5], [0.85, 0.36, 0.06], 0.4);
    for (let i = -3; i <= 3; i++) b.ball([s * arm, h + 0.36, i * 0.42], 0.17, DARK, 0.3, [0.4, 1, 1], 8);
  }
  b.snow = 0;
  for (let y = 0.4; y < h - 0.6; y += 0.42) b.box([0, y, 0.42], [0.2, 0.02, 0.02], STEEL, 0.3);
  b.box([0, 2.1, 0], [0.5, 0.34, 0.5], [0.95, 0.55, 0.04], 0.1); // padded collar
  return b;
}
/** Hangs from the rope at its origin and faces -z. The occupied one has its safety bar down. */
export const SEAT = 2.57; // from the rope down to the cushion
function chair(bar) {
  const b = new Builder(1200);
  b.tube([[0, 0, 0], [0, -0.9, 0.28], [0, -2.05, 0.30]], [0.035, 0.035, 0.035], STEEL, { seg: 6, sub: 2, gloss: 0.5 });
  b.box([0, -2.05, 0.3], [0.95, 0.03, 0.03], STEEL, 0.4);
  b.snow = 1;
  b.box([0, -2.62, 0], [0.92, 0.05, 0.27], [0.06, 0.10, 0.16], 0.3);
  b.box([0, -2.30, 0.27], [0.92, 0.27, 0.035], [0.06, 0.10, 0.16], 0.3);
  b.snow = 0;
  for (const s of [-1, 1]) b.tube([[s * 0.93, -2.05, 0.3], [s * 0.95, -2.35, -0.1], [s * 0.93, -2.66, 0]], [0.03, 0.03, 0.03], STEEL, { seg: 5, sub: 2 });
  if (bar) {
    for (const s of [-1, 1]) b.tube([[s * 0.90, -2.05, 0.28], [s * 0.92, -2.08, -0.12], [s * 0.88, -2.19, -0.42]], [0.022, 0.022, 0.022], STEEL, { seg: 6, sub: 2, gloss: 0.6 });
    b.tube([[-0.88, -2.19, -0.42], [0.88, -2.19, -0.42]], [0.03, 0.03], [0.95, 0.42, 0.06], { seg: 8, sub: 1, gloss: 0.4 });
  }
  return b;
}

/** Trail sled with a driver, nose toward -z. */
function snowmobile() {
  const b = new Builder(9000), RED = [0.72, 0.035, 0.025], GR = [0.045, 0.05, 0.06], O = [1.0, 0.42, 0.03];
  b.tube([[0, 0.34, 1.35], [0, 0.42, 0.6], [0, 0.46, -0.2]], [0.20, 0.25, 0.27], GR, { flat: 0.85, side: [1, 0, 0], seg: 12 });
  // Drive track.
  b.tube([[0, 0.17, 1.35], [0, 0.13, 0.7], [0, 0.17, 0.0], [0, 0.30, -0.25]], [0.21, 0.23, 0.22, 0.14], DARK, { flat: 0.62, side: [1, 0, 0], seg: 10 });
  for (let z = -0.1; z < 1.5; z += 0.13) b.box([0, 0.035, z], [0.22, 0.03, 0.02], GR);
  // Hood, belly and cowl.
  b.tube([[0, 0.62, 0.25], [0, 0.70, -0.30], [0, 0.62, -0.85], [0, 0.44, -1.32]], [0.30, 0.40, 0.37, 0.17], (t, a) => (Math.sin(a) > 0.55 || Math.abs(Math.cos(a)) > 0.93 ? O : RED), { flat: 0.62, side: [1, 0, 0], seg: 20, gloss: 0.85, sub: 6 });
  b.tube([[0, 0.40, 0.2], [0, 0.36, -0.5], [0, 0.40, -1.15]], [0.33, 0.36, 0.16], GR, { flat: 0.45, side: [1, 0, 0], gloss: 0.4 });
  // Windshield.
  const g = [0.10, 0.16, 0.22];
  b.quad([-0.30, 0.90, -0.42], [0.30, 0.90, -0.42], [0.22, 1.27, -0.10], [-0.22, 1.27, -0.10], g, 1);
  b.quad([-0.30, 0.90, -0.42], [-0.22, 1.27, -0.10], [-0.36, 1.12, 0.08], [-0.40, 0.84, -0.10], g, 1);
  b.quad([0.30, 0.90, -0.42], [0.40, 0.84, -0.10], [0.36, 1.12, 0.08], [0.22, 1.27, -0.10], g, 1);
  // Lamps.
  for (const s of [-1, 1]) {
    b.special = -15; b.ball([s * 0.17, 0.66, -1.10], 0.085, [1, 0.93, 0.78], 0.1, [1.35, 0.8, 0.6], 10);
    b.special = -6; b.box([s * 0.13, 0.66, 1.52], [0.08, 0.03, 0.02], [1, 0.03, 0.02]); b.special = 0;
    // Skis and suspension arms.
    b.tube([[s * 0.52, 0.05, -0.25], [s * 0.52, 0.03, -0.8], [s * 0.52, 0.05, -1.3], [s * 0.52, 0.24, -1.62]], [0.09, 0.095, 0.085, 0.05], GR, { flat: 0.25, side: [1, 0, 0], gloss: 0.4 });
    b.tube([[s * 0.52, 0.08, -0.85], [s * 0.42, 0.42, -0.72], [s * 0.2, 0.5, -0.6]], [0.035, 0.035, 0.035], STEEL, { seg: 6, sub: 2, gloss: 0.6 });
    b.tube([[s * 0.52, 0.10, -0.95], [s * 0.2, 0.36, -0.9]], [0.025, 0.025], RED, { seg: 6, sub: 1 });
    b.box([s * 0.30, 0.27, 0.45], [0.09, 0.025, 0.55], GR);
    b.tube([[0, 1.02, -0.02], [s * 0.2, 1.05, 0.03], [s * 0.38, 1.0, 0.12]], [0.022, 0.022, 0.03], DARK, { seg: 6, sub: 2 });
    // Driver limbs.
    b.tube([[s * 0.11, 0.80, 0.62], [s * 0.27, 0.80, 0.22], [s * 0.29, 0.34, 0.30]], [0.115, 0.095, 0.065], [0.03, 0.035, 0.05], { gloss: 0.1 });
    b.tube([[s * 0.30, 0.30, 0.38], [s * 0.30, 0.30, 0.14]], [0.07, 0.06], DARK, { gloss: 0.4, sub: 1 });
    b.tube([[s * 0.19, 1.30, 0.46], [s * 0.36, 1.10, 0.28], [s * 0.36, 1.02, 0.10]], [0.078, 0.062, 0.05], [0.10, 0.62, 0.20], { gloss: 0.1 });
  }
  b.tube([[0, 0.62, 1.3], [0, 0.70, 0.8], [0, 0.68, 0.3]], [0.15, 0.17, 0.14], DARK, { flat: 0.6, side: [1, 0, 0], gloss: 0.3 });
  b.snow = 0.6; b.box([0, 0.40, 1.62], [0.24, 0.02, 0.18], GR); b.snow = 0;
  b.tube([[0, 0.80, 0.64], [0, 1.04, 0.60], [0, 1.30, 0.48], [0, 1.42, 0.42]], [0.155, 0.16, 0.19, 0.07], [0.10, 0.62, 0.20], { flat: 0.72, side: [1, 0, 0], gloss: 0.1 });
  b.ball([0, 1.60, 0.37], 0.155, [0.92, 0.93, 0.95], 0.9, [0.95, 1.05, 1.1], 16);
  b.ball([0, 1.60, 0.29], 0.13, [0.02, 0.025, 0.03], 1, [0.95, 0.62, 0.95], 14);
  b.box([0, 1.71, 0.20], [0.10, 0.015, 0.09], [0.1, 0.62, 0.2], 0.4);
  return b;
}

/** Kickers, rails and lift cables that must fit the snow, built per chunk relative to its origin. */
export function buildExtras(world, seg, origin) {
  // misplacedExtras keeps the first release's sign slip, which draws kickers and rails far down the hill from where they are ridden.
  const b = new Builder(1500), dz = world.m.misplacedExtras ? origin[2] : -origin[2], P = (x, y, d) => [x - origin[0], y - origin[1], dz - d];
  const at = (x, y, d) => [x - origin[0], y - origin[1], -origin[2] - d]; // ropes and loading zones always go where the lift is
  for (const f of world.features(seg)) {
    if (f.type === 'kicker') {
      const N = 10, w = f.w / 2;
      for (let i = 0; i < N; i++) {
        const d0 = f.d - f.len + (f.len * i) / N, d1 = f.d - f.len + (f.len * (i + 0.93)) / N, y0 = world.deck(f, d0) + 0.02, y1 = world.deck(f, d1) + 0.02;
        const last = i === N - 1, c = last ? [0.95, 0.20, 0.04] : mul(WOOD, 1.25 + 0.4 * ((i * 7) % 3) / 3);
        b.snow = last || i % 4 === 3 ? 0 : 0.28;
        b.quad(P(f.x - w, y0, d0), P(f.x + w, y0, d0), P(f.x + w, y1, d1), P(f.x - w, y1, d1), c, 0.15);
        b.snow = 0;
        for (const s of [-1, 1]) {
          const x = f.x + s * w, g = world.height(x, d0) - 0.6, c2 = mul(WOOD, 0.75);
          b.quad(P(x, g, d0), P(x, world.height(x, d1) - 0.6, d1), P(x, y1, d1), P(x, y0, d0), c2, 0.1);
        }
      }
      const yt = world.deck(f, f.d), g = Math.min(world.height(f.x - w, f.d), world.height(f.x + w, f.d)) - 0.8;
      for (let k = 0; k < 5; k++) { const x = f.x - w + (f.w * (k + 0.5)) / 5; b.quad(P(x - f.w * 0.09, g, f.d), P(x + f.w * 0.09, g, f.d), P(x + f.w * 0.09, yt, f.d), P(x - f.w * 0.09, yt, f.d), mul(WOOD, 0.6 + 0.12 * (k % 2)), 0.1, [0, 0, -1]); }
      // Flags mark the takeoff from far away.
      for (const s of [-1, 1]) {
        const x = f.x + s * (w + 0.2), y = world.height(x, f.d);
        b.tube([P(x, y - 0.5, f.d), P(x, y + f.h + 1.7, f.d)], [0.03, 0.025], STEEL, { seg: 5, sub: 1 });
        b.quad(P(x, y + f.h + 1.65, f.d), P(x + s * 0.75, y + f.h + 1.5, f.d + 0.12), P(x + s * 0.7, y + f.h + 1.05, f.d + 0.2), P(x, y + f.h + 1.1, f.d), [0.98, 0.25, 0.03], 0.1);
      }
    } else if (f.type === 'rail') {
      world.rail(f);
      const A = P(f.x, f.y0, f.d), B = P(f.x, f.y1, f.d + f.len), at = (k) => [mix(A[0], B[0], k), mix(A[1], B[1], k), mix(A[2], B[2], k)];
      if (f.kind === 'log') {
        b.snow = 0.45;
        b.tube([mad(A, [0, 1, 0], -0.24), mad(at(0.5), [0, 1, 0], -0.24), mad(B, [0, 1, 0], -0.24)], [0.27, 0.25, 0.22], (t, a) => mul(BARK, 1.7 + 0.7 * Math.sin(a * 5 + t * 9)), { seg: 12, sub: 5, cap: false });
        b.snow = 0;
        for (const [p, s] of [[A, 1], [B, -1]]) b.ball(mad(p, [0, 1, 0], -0.24), 0.262 - (s < 0 ? 0.045 : 0), [0.62, 0.42, 0.22], 0.1, [1, 1, 0.06], 14);
      } else if (f.kind === 'rail') {
        for (const s of [-0.09, 0.09]) b.tube([mad(A, [1, 0, 0], s), mad(B, [1, 0, 0], s)], [0.05, 0.05], [0.95, 0.62, 0.05], { seg: 8, sub: 1, gloss: 0.9 });
      } else {
        const T = norm(sub(B, A)), Y = norm(cross([1, 0, 0], T)), U = Y[1] < 0 ? mul(Y, -1) : Y;
        b.box(mad(at(0.5), U, -0.12), [0.34, 0.11, f.len / 2], [0.05, 0.42, 0.75], 0.8, [1, 0, 0], U, T);
        for (const s of [-1, 1]) b.box(mad(mad(at(0.5), U, -0.01), [1, 0, 0], s * 0.34), [0.03, 0.03, f.len / 2], STEEL, 0.8, [1, 0, 0], U, T);
      }
      for (let k = 0.04; k < 1; k += 0.23) { const p = at(k); b.box([p[0], p[1] - 0.95, p[2]], [0.06, 0.8, 0.06], f.kind === 'log' ? mul(WOOD, 0.7) : STEEL, 0.3); }
    }
  }
  // Haul ropes from this tower to the next.
  const a = world.props(seg).find((p) => p.type === 'tower'), c = a && world.props(seg + 1).find((p) => p.type === 'tower');
  if (c && a.line === c.line) for (const s of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 6; k++) pts.push(at(...cableAt(world, a, c, s, k / 6)));
    b.tube(pts, pts.map(() => 0.035), DARK, { seg: 4, sub: 1, cap: false });
  }
  for (const p of world.pads(Math.floor((seg * 48 + 24) / world.zlen))) if (Math.floor(p.d / 48) === seg) loadingZone(b, world, p, at);
  for (const s of world.shops(Math.floor((seg * 48 + 24) / world.zlen))) if (Math.floor(s.pad.d / 48) === seg) shopZone(b, world, s, at);
  return b;
}
/** Half the gap between the i-th pair of lanterns. */
export const lantern = (p, i) => p.r - 0.6 + i * 0.7;
/** A glowing ring on the snow with arrows pointing uphill and a lamp post on each side. */
function loadingZone(b, world, p, at) {
  const glow = [1.0, 0.52, 0.14], N = 40, on = (x, d, up = 0.07) => at(p.x + x, world.height(p.x + x, p.d + d) + up, p.d + d), UP = [0, 1, 0];
  b.snow = 0; b.special = -5.5;
  const ring = (r0, r1) => { for (let i = 0; i < N; i++) { const q = [i, i + 1].map((k) => [Math.cos((k / N) * TAU), Math.sin((k / N) * TAU)]); b.quad(on(q[0][0] * r0, q[0][1] * r0), on(q[0][0] * r1, q[0][1] * r1), on(q[1][0] * r1, q[1][1] * r1), on(q[1][0] * r0, q[1][1] * r0), glow, 0.1, UP); } };
  ring(p.r - 0.45, p.r); ring(p.r - 0.85, p.r - 0.68);
  for (const d of [1.3, 0.2, -0.9]) for (const s of [-1, 1]) b.quad(on(0, d - 0.55), on(0, d - 0.15), on(s * 1.15, d + 0.75), on(s * 1.15, d + 0.35), glow, 0.1, UP);
  b.special = 0;
  for (const s of [-1, 1]) {
    const x = s * (p.r + 0.5);
    b.tube([on(x, 0, -0.6), on(x, 0, 3.0)], [0.09, 0.07], mul(WOOD, 0.7), { seg: 7, sub: 1 });
    b.special = -7; b.ball(on(x, 0, 3.2), 0.22, glow, 0.1, [1, 1.25, 1], 10); b.special = 0;
    // Lanterns on the snow lead in from up the run.
    for (let i = 1; i < 4; i++) { b.special = -7; b.ball(on(s * lantern(p, i), -4 * i - 2, 0.28), 0.19, glow, 0.1, [1, 1.2, 1], 8); b.special = 0; b.box(on(s * lantern(p, i), -4 * i - 2, 0.04), [0.16, 0.08, 0.16], mul(WOOD, 0.6)); }
    b.snow = 2; b.ball(on(x, 0, 3.5), 0.2, [0.9, 0.92, 0.95], 0.05, [1, 0.45, 1], 8); b.snow = 0;
  }
}
/** Point on the haul rope between two towers: [x, y, d]. */
export function cableAt(world, a, c, side, t) {
  a.gy ??= world.height(a.x, a.d); c.gy ??= world.height(c.x, c.d);
  const y = TOWER.h + 0.5;
  return [mix(a.x, c.x, t) + side * TOWER.arm, mix(a.gy, c.gy, t) + y - 1.5 * 4 * t * (1 - t), mix(a.d, c.d, t)];
}

/** [near, far] builders for everything drawn by instancing. */
export function staticModels() {
  const A = { h: 9.6, r: 1.95, tiers: 17, seed: 2 }, B = { h: 7.6, r: 2.15, tiers: 13, seed: 5, skirt: 0.06, droop: 0.55 }, C = { h: 3.1, r: 1.15, tiers: 8, seed: 8, skirt: 0.04, droop: 0.5 };
  // Rime-crusted "snow ghosts": tall, thin and nearly white.
  const RIME = { needle: [0.40, 0.44, 0.50], bark: [0.26, 0.24, 0.24], frost: 0.22 };
  const X = { h: 11.5, r: 1.02, tiers: 22, seed: 14, skirt: 0.10, droop: 0.62, ...RIME }, Y = { h: 8.6, r: 1.22, tiers: 16, seed: 21, skirt: 0.05, droop: 0.72, ...RIME };
  const one = (b) => [b, b];
  return {
    pineA: [pine(A), pine({ ...A, full: false })], pineB: [pine(B), pine({ ...B, full: false })], pineC: [pine(C), pine({ ...C, full: false })],
    pineX: [pine(X), pine({ ...X, full: false })], pineY: [pine(Y), pine({ ...Y, full: false })],
    sign: one(sign()), lodge: one(lodge()),
    snag: one(snag()), rockA: one(rock(3)), rockB: one(rock(12)), cabin: one(cabin()), tower: one(tower()), chair: one(chair()), seat: one(chair(true)), sled: one(snowmobile()),
  };
}
export const isTree = (t) => t[0] === 'p' || t === 'snag';
