// The Ski & Bow Rack: the storefront on the mountain, the room inside it, and Gus.
// Storefront axes: the corner of the building points to +x +z; +z faces up the hill, +x is the face with the arched entry.
import { Builder } from './models.js';
import { SKIS, BOARDS } from './gear.js';
import { gearMesh, addGear, SKIN } from './body.js';
import { add, sub, mul, mad, cross, norm, len, mix, clamp, rng, lerp3, ik, TAU } from './math.js';

const UP = [0, 1, 0], W = 7, D = 6.6, H = 6.2, EAVE = 3.15, AWN = 4.0, OUT = 2.4; // half width, half depth, height; awning edge, awning top, overhang
const BARN = [[0.27, 0.25, 0.23], [0.36, 0.33, 0.30], [0.25, 0.125, 0.06], [0.33, 0.18, 0.09], [0.62, 0.58, 0.52], [0.55, 0.50, 0.44], [0.32, 0.065, 0.04], [0.40, 0.10, 0.06], [0.12, 0.10, 0.09], [0.19, 0.13, 0.09]];
const RUST = [0.64, 0.20, 0.048], TIMBER = [0.13, 0.075, 0.042], FRAME = [0.018, 0.018, 0.022], WHITE = [0.9, 0.92, 0.95], WARM = [1.0, 0.56, 0.20], STEEL = [0.32, 0.35, 0.39];
const STONES = [[0.20, 0.18, 0.165], [0.27, 0.235, 0.20], [0.15, 0.14, 0.135], [0.30, 0.20, 0.125], [0.235, 0.15, 0.10], [0.34, 0.31, 0.27]];
const pick = (a, R) => a[Math.floor(R() * a.length) % a.length];

/** A wall seen from outside: u runs right, y up, n out. */
const face = (o, X, N, L) => ({ o, X, N, L, at: (u, y, n = 0) => mad(mad(mad(o, X, u), UP, y), N, n) });
const LEFT = face([-W, 0, D], [1, 0, 0], [0, 0, 1], 2 * W), RIGHT = face([W, 0, D], [0, 0, -1], [1, 0, 0], 2 * D);
const BACK = face([W, 0, -D], [-1, 0, 0], [0, 0, -1], 2 * W), FAR = face([-W, 0, -D], [0, 0, 1], [-1, 0, 0], 2 * D);
const slab = (b, f, u, y, n, hu, hy, hn, col, g = 0.1) => b.box(f.at(u, y, n), [hu, hy, hn], col, g, f.X, UP, f.N);

/** Vertical barn boards of every colour, some patched half way up, each with its own weathering. */
function barn(b, f, u0, u1, y0, y1, seed, wide = 0.30, pal = BARN) {
  const R = rng(seed, 77);
  let prev = -1;
  for (let u = u0; u < u1 - 0.02;) {
    const w = Math.min(wide * (0.75 + 0.6 * R()), u1 - u), cut = y1 - y0 > 1.4 && R() < 0.45 ? mix(y0, y1, 0.25 + 0.5 * R()) : 0;
    for (const [a, c] of cut ? [[y0, cut], [cut + 0.012, y1]] : [[y0, y1]]) {
      let i = Math.floor(R() * pal.length); if (i === prev) i = (i + 3) % pal.length; prev = i;
      const col = pal[i], n = 0.03 + 0.045 * R(), rows = Math.max(2, Math.round((c - a) / 0.5)), first = b.n;
      for (let r = 0; r <= rows; r++) for (const s of [0, 1]) {
        const k = 0.72 + 0.5 * R(), wear = R() < 0.16 ? 0.35 : 0, q = col.map((v) => mix(v * k, 0.33, wear));
        b.vert(f.at(u + 0.012 + s * (w - 0.024), mix(a, c, r / rows), n), f.N, q, 0.05);
      }
      for (let r = 0; r < rows; r++) { const q = first + r * 2; b.tri(q, q + 1, q + 3); b.tri(q, q + 3, q + 2); }
      for (const [s, e] of [[u + 0.012, -1], [u + w - 0.012, 1]]) b.quad(f.at(s, a, 0), f.at(s, a, n), f.at(s, c, n), f.at(s, c, 0), mul(col, 0.45), 0.05, mul(f.X, e));
    }
    u += w;
  }
}
/** River rock laid in courses, two stones to a side. */
function pillar(b, c, h, half, seed) {
  const R = rng(seed, 31);
  b.box(add(c, [0, h / 2 - 0.6, 0]), [half * 0.88, h / 2 + 0.55, half * 0.88], [0.09, 0.085, 0.08]);
  for (let y = -0.9; y < h - 0.05;) {
    const t = Math.min(0.15 + 0.13 * R(), h - y), sx = (R() - 0.5) * half * 0.7, sz = (R() - 0.5) * half * 0.7;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const x0 = i < 0 ? -half : sx, x1 = i < 0 ? sx : half, z0 = j < 0 ? -half : sz, z1 = j < 0 ? sz : half, e = 0.05 * R();
      b.box(add(c, [(x0 + x1) / 2 + i * e, y + t / 2, (z0 + z1) / 2 + j * e]), [(x1 - x0) / 2 - 0.012, t / 2 - 0.012, (z1 - z0) / 2 - 0.012], mul(pick(STONES, R), 0.75 + 0.5 * R()), 0.12, undefined, undefined, undefined, 0.95);
    }
    y += t;
  }
  b.snow = 0.8; b.box(add(c, [0, h + 0.05, 0]), [half + 0.09, 0.06, half + 0.09], [0.30, 0.27, 0.24]); b.snow = 0;
}
/** Dark-framed glass with the lit shop behind it. */
function glass(b, f, u0, u1, y0, y1, panes, transom, seed) {
  const R = rng(seed, 5), w = u1 - u0, mid = (u0 + u1) / 2;
  // The back wall of the shop, brightest near the ceiling lamps.
  b.special = -2; { const Y = [y0 - 0.3, mix(y0, y1, 0.35), mix(y0, y1, 0.8), y1 + 0.3], K = [0.20, 0.42, 0.95, 0.7]; for (let i = 0; i < 3; i++) { const a = Math.max(u0 - 0.7, 1.3), c = Math.min(u1 + 0.7, f.L - 1.3), k = b.vert(f.at(a, Y[i], -1.25), f.N, mul([0.86, 0.37, 0.115], K[i])); b.vert(f.at(c, Y[i], -1.25), f.N, mul([0.86, 0.37, 0.115], K[i])); b.vert(f.at(c, Y[i + 1], -1.25), f.N, mul([0.86, 0.37, 0.115], K[i + 1])); b.vert(f.at(a, Y[i + 1], -1.25), f.N, mul([0.86, 0.37, 0.115], K[i + 1])); b.tri(k, k + 1, k + 2); b.tri(k, k + 2, k + 3); } }
  // Skis and boards standing in the window, lit from the ceiling.
  const COL = [[0.8, 0.05, 0.05], [0.05, 0.35, 0.75], [0.9, 0.62, 0.05], [0.08, 0.45, 0.2], [0.85, 0.85, 0.8], [0.35, 0.1, 0.5]];
  b.special = -2;
  for (let u = u0 + 0.25; u < u1 - 0.1; u += 0.24 + 0.34 * R()) { const h = 0.65 + 0.32 * R(); b.box(f.at(u, y0 + h, -0.75), [0.045 + 0.06 * (R() < 0.3), h, 0.015], mul(pick(COL, R), 0.42), 0.1, f.X, UP, f.N); }
  slab(b, f, mid, y0 + 0.32, -0.62, w / 2, 0.05, 0.10, [0.30, 0.13, 0.05]);
  b.special = -7; for (let u = u0 + 0.5; u < u1; u += 1.1) b.ball(f.at(u, y1 - 0.42, -0.6), 0.075, [1, 0.66, 0.30], 0.1, [1, 1.1, 1], 6);
  b.special = 0;
  for (let i = 0; i <= panes; i++) slab(b, f, mix(u0, u1, i / panes), (y0 + y1) / 2, 0, i % panes ? 0.045 : 0.075, (y1 - y0) / 2, 0.075, FRAME, 0.35);
  for (const y of [y0, y1, ...(transom ? [transom] : [])]) slab(b, f, mid, y, 0.005, w / 2 + 0.07, y === transom ? 0.045 : 0.075, 0.075, FRAME, 0.35);
}
/** Corrugated sheet as ridges running down the slope: p(u, k) is a point at u along the eave, k from wall to edge. */
function ribs(b, u0, u1, p, col, step = 0.2) {
  const n = Math.max(1, Math.round((u1 - u0) / step));
  for (let i = 0; i < n; i++) for (const h of [0, 1]) {
    const a = mix(u0, u1, (i + h * 0.5) / n), c = mix(u0, u1, (i + h * 0.5 + 0.5) / n), up = [0, 0.055, 0], hi = (q, on) => (on ? add(q, up) : q), k = (0.80 + 0.34 * h) * (0.9 + 0.2 * ((i * 7) % 5) / 5);
    b.quad(hi(p(a, 1), h), hi(p(c, 1), !h), hi(p(c, 0), !h), hi(p(a, 0), h), mul(col, k), 0.35);
  }
}
const bulbs = (b, from, to, gap, sag = 0.12, r = 0.062) => {
  const L = len(sub(to, from)), n = Math.max(2, Math.round(L / gap)), at = (t) => mad(lerp3(from, to, t), UP, -sag * Math.abs(Math.sin(t * Math.PI * Math.max(1, Math.round(L / 2.4)))));
  b.tube(Array.from({ length: n + 1 }, (_, i) => mad(at(i / n), UP, 0.07)), Array(n + 1).fill(0.012), FRAME, { seg: 4, sub: 1, cap: false });
  b.special = -9; for (let i = 0; i <= n; i++) b.ball(at(i / n), r, [1, 0.62, 0.24], 0.1, [1, 1.25, 1], 6); b.special = 0;
};

const ARCH = { u: 8.2, a: 2.45, y: EAVE + 0.05, rise: 1.3, n: OUT + 0.55 };
/** An Adirondack chair made from old skis. */
function skiChair(b, c, F) {
  const R = cross(F, UP), P = (f, s, u) => mad(mad(mad(c, F, f), R, s), UP, u), COL = [[0.75, 0.03, 0.04], [0.95, 0.65, 0.03], [0.03, 0.30, 0.70], [0.92, 0.92, 0.90], [0.04, 0.42, 0.22], [0.85, 0.24, 0.03], [0.10, 0.55, 0.62]];
  const ski = (p, dir, up, L, w, col, tip) => { b.box(mad(p, dir, L / 2), [w, 0.014, L / 2], col, 0.6, norm(cross(up, dir)), up, dir); b.box(mad(p, dir, L * 0.62), [w * 1.02, 0.016, L * 0.05], tip, 0.6, norm(cross(up, dir)), up, dir); b.tube([mad(p, dir, L * 0.97), mad(mad(p, dir, L + 0.07), up, 0.03), mad(mad(p, dir, L + 0.14), up, 0.09)], [w, w * 0.8, w * 0.25], tip, { side: norm(cross(up, dir)), flat: 0.25, seg: 8, sub: 2, gloss: 0.6 }); };
  for (let i = 0; i < 7; i++) { const s = (i - 3) * 0.108, d = norm(mad(mad(mul(F, -0.42), UP, 1), R, s * 0.42)); ski(P(-0.22, s, 0.30), d, norm(cross(d, R)), 0.98 - 0.045 * Math.abs(i - 3) ** 1.6, 0.047, COL[i], COL[(i + 3) % 7]); }
  for (let i = 0; i < 5; i++) b.box(P(-0.16 + i * 0.125, 0, 0.30 + i * 0.022), [0.40, 0.014, 0.05], COL[(i * 2 + 1) % 7], 0.6, R, UP, F);
  for (const s of [-1, 1]) {
    ski(P(-0.42, s * 0.46, 0.58), F, UP, 0.86, 0.055, COL[s > 0 ? 0 : 2], COL[1]);
    for (const [f, h] of [[0.36, 0.56], [-0.34, 0.56]]) b.box(P(f, s * 0.42, h / 2), [0.035, h / 2, 0.045], TIMBER, 0.1, R, UP, F);
  }
  b.box(P(-0.30, 0, 0.62), [0.44, 0.03, 0.02], TIMBER, 0.1, R, UP, F);
}

/** The storefront. About fourteen metres a side, floor at y 0. */
export function shopExterior() {
  const b = new Builder(26000), A = ARCH;
  // Core, slab, and stone footing that runs down into the hill.
  b.special = -2; b.box([0, 2.1, 0], [W - 1.35, 2.1, D - 1.35], [0.26, 0.115, 0.045]); b.special = 0;
  b.box([0, -2.1, 0], [W, 2.1, D], [0.15, 0.14, 0.135]);
  b.snow = 0.5; b.box([OUT / 2, -1.98, OUT / 2], [W + OUT / 2 + 0.1, 2.03, D + OUT / 2 + 0.1], [0.27, 0.26, 0.25]); b.snow = 0;
  b.box([0, 4.0, 0], [W - 0.02, 0.22, D - 0.02], TIMBER);
  b.special = -2; b.box([0, 0.05, 0], [W - 0.06, 0.07, D - 0.06], [0.17, 0.07, 0.025]); b.special = 0; // lit floorboards
  // Upper siding all round, plain walls behind.
  [[LEFT, 1], [RIGHT, 2], [BACK, 3], [FAR, 4]].forEach(([f, s]) => {
    barn(b, f, 0, f.L, s < 3 ? AWN - 0.25 : 0, H, s, s < 3 ? 0.30 : 0.55);
    slab(b, f, f.L / 2, H / 2 + 2, -0.06, f.L / 2, H / 2 - 2, 0.05, TIMBER);
    slab(b, f, f.L / 2, H + 0.03, 0.02, f.L / 2 + 0.12, 0.07, 0.15, mul(RUST, 0.9), 0.35);
    b.snow = 2; slab(b, f, f.L / 2, H + 0.16, -0.03, f.L / 2 + 0.08, 0.07 + 0.02 * s, 0.15, WHITE); b.snow = 0;
  });
  b.snow = 2; b.box([0, H - 0.25, 0], [W - 0.1, 0.18, D - 0.1], WHITE); b.snow = 0;

  // Ground floor, left face: siding, a long bank of windows, more glass by the corner.
  for (const [f, spans, seed] of [[LEFT, [[0, 1.3], [6.1, 7.4], [13.7, 14]], 21], [RIGHT, [[0, 0.3], [5.5, 6.3], [10.1, 10.9], [12.7, 13.2]], 41]])
    spans.forEach(([a, c], i) => { barn(b, f, a, c, 0.5, AWN - 0.2, seed + i); slab(b, f, (a + c) / 2, 0.24, 0.06, (c - a) / 2, 0.3, 0.1, STONES[i % 3]); slab(b, f, (a + c) / 2, 2, -0.08, (c - a) / 2, 2, 0.06, TIMBER); });
  glass(b, LEFT, 1.3, 6.1, 0.35, 3.3, 4, 2.55, 1); glass(b, LEFT, 7.4, 13.7, 0.12, 3.3, 5, 2.55, 2);
  glass(b, RIGHT, 0.3, 5.5, 0.12, 3.3, 4, 2.55, 3); glass(b, RIGHT, 6.3, 10.1, 0.08, 3.3, 4, 2.45, 4); glass(b, RIGHT, 10.9, 12.7, 0.9, 3.1, 2, 0, 5);
  for (const f of [LEFT, RIGHT]) slab(b, f, f.L / 2, 3.6, 0, f.L / 2, 0.26, 0.05, TIMBER);
  for (const s of [-1, 1]) { slab(b, RIGHT, A.u + s * 0.13, 1.2, 0.12, 0.022, 0.32, 0.022, [0.7, 0.6, 0.4], 0.8); slab(b, RIGHT, A.u + s * 0.5, 0.3, 0.03, 0.42, 0.18, 0.05, FRAME, 0.35); }

  // Rust-coloured corrugated awning, mitred round the corner and broken by the arch.
  const roof = (f, corner) => (u, k) => { const over = corner > 0 ? Math.max(u - f.L, 0) : Math.max(-u, 0), n = mix(Math.min(over, OUT), OUT, k); return f.at(u, AWN - (AWN - EAVE) * (n / OUT), n); };
  b.snow = 0.14;
  ribs(b, -0.1, 2 * W + OUT, roof(LEFT, 1), RUST); ribs(b, -OUT, A.u - A.a, roof(RIGHT, -1), RUST); ribs(b, A.u + A.a, 2 * D + 0.1, roof(RIGHT, -1), RUST);
  b.snow = 0;
  for (const [f, spans] of [[LEFT, [[-0.1, 2 * W + OUT]]], [RIGHT, [[-OUT, A.u - A.a], [A.u + A.a, 2 * D + 0.1]]]]) for (const [a, c] of spans) {
    slab(b, f, (a + c) / 2, EAVE - 0.05, OUT, (c - a) / 2, 0.15, 0.035, mul(RUST, 0.85), 0.35);
    slab(b, f, (a + c) / 2, EAVE - 0.02, OUT + 0.03, (c - a) / 2, 0.025, 0.035, mul(RUST, 1.3), 0.35);
    b.quad(f.at(a, EAVE - 0.12, OUT), f.at(c, EAVE - 0.12, OUT), f.at(Math.min(c, f.L), AWN - 0.24, 0), f.at(Math.max(a, 0), AWN - 0.24, 0), mul(TIMBER, 0.9), 0.05);
  }
  // Curved arch over the entry.
  const arc = (t, n, r = 0) => { const a = Math.PI * (1 - t); return RIGHT.at(A.u + Math.cos(a) * (A.a + r), A.y - 0.05 + Math.pow(Math.sin(a), 0.85) * (A.rise + r), n); };
  const N = 26;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, k = 0.82 + 0.34 * (i % 2);
    b.snow = 0.14; b.quad(arc(t0, A.n), arc(t1, A.n), arc(t1, 0), arc(t0, 0), mul(RUST, k), 0.35); b.snow = 0;
    b.quad(arc(t0, A.n - 0.02, -0.12), arc(t1, A.n - 0.02, -0.12), arc(t1, 0, -0.12), arc(t0, 0, -0.12), mul(TIMBER, 1.1), 0.05);
    b.quad(arc(t0, A.n + 0.03, -0.27), arc(t1, A.n + 0.03, -0.27), arc(t1, A.n + 0.03, 0.05), arc(t0, A.n + 0.03, 0.05), mul(RUST, 0.95), 0.35, RIGHT.N);
    b.quad(arc(t0, A.n + 0.03, 0.05), arc(t1, A.n + 0.03, 0.05), arc(t1, A.n - 0.1, 0.05), arc(t0, A.n - 0.1, 0.05), mul(RUST, 1.35), 0.35);
  }
  slab(b, RIGHT, A.u, A.y - 0.06, A.n - 0.08, A.a, 0.13, 0.09, TIMBER);
  for (const u of [-1.2, 0, 1.2]) slab(b, RIGHT, A.u + u, A.y + 0.5, A.n - 0.08, 0.06, 0.55 - 0.12 * Math.abs(u), 0.06, TIMBER);

  // Stone pillars with timber posts up to the eaves.
  const post = (c, h, seed) => { pillar(b, c, h, 0.44, seed); b.box(add(c, [0, (h + EAVE) / 2, 0]), [0.14, (EAVE - h) / 2 + 0.06, 0.14], TIMBER); };
  const n = OUT - 0.42;
  post([W + n, 0, D + n], 2.25, 1);
  [0.4, 5.0, 9.6].forEach((u, i) => post(LEFT.at(u, 0, n), 1.9, 2 + i));
  [A.u - A.a, A.u + A.a, 13.0].forEach((u, i) => post(RIGHT.at(u, 0, i < 2 ? A.n - 0.45 : n), 2.05, 6 + i));

  // Lights under the eaves, and round the arch.
  const e = OUT - 0.12, y = EAVE - 0.3;
  bulbs(b, LEFT.at(0, y, e), LEFT.at(2 * W + e, y, e), 0.52); bulbs(b, RIGHT.at(-e, y, e), RIGHT.at(A.u - A.a - 0.1, y, e), 0.52); bulbs(b, RIGHT.at(A.u + A.a + 0.1, y, e), RIGHT.at(2 * D, y, e), 0.52);
  b.special = -9; for (let i = 1; i < 13; i++) b.ball(arc(i / 13, A.n + 0.08, -0.36), 0.06, [1, 0.62, 0.24], 0.1, [1, 1.2, 1], 6); b.special = 0;

  // Out front: the famous chair, a rack of rentals, and backs for the two small FISHERS signs.
  skiChair(b, RIGHT.at(3.7, 0.05, 1.55), norm([1, 0, 0.35]));
  b.box(LEFT.at(11.6, 0.95, 1.0), [1.1, 0.04, 0.05], TIMBER); for (const s of [-1, 1]) b.box(LEFT.at(11.6 + s * 1.05, 0.5, 1.0), [0.04, 0.5, 0.05], TIMBER);
  for (let i = 0; i < 7; i++) { const m = i % 3 === 2 ? gearMesh('board', BOARDS[i % 5].id) : gearMesh('ski', SKIS[i % 5].id), F = norm([0, 1, -0.16]); addGear(b, m, LEFT.at(10.7 + i * 0.3, 0.9, 1.12), [1, 0, 0], norm(cross([1, 0, 0], F)), F); }
  for (const [f, u] of [[RIGHT, 1.35], [LEFT, 1.75]]) { slab(b, f, u, H + 0.42, 0.10, 1.16, 0.31, 0.05, [0.02, 0.02, 0.025], 0.3); for (const s of [-0.8, 0.8]) slab(b, f, u + s, H + 0.1, 0.06, 0.04, 0.3, 0.03, FRAME, 0.3); }
  return b;
}
/** Lettering on the storefront and the zone banner, in the same axes: centre, half vectors, atlas key. */
export const SHOP_SIGNS = [
  { c: LEFT.at(7.4, 5.12, 0.17), w: mul(LEFT.X, 4.3), h: 0.84, key: 'main' }, { c: RIGHT.at(3.95, 5.32, 0.17), w: mul(RIGHT.X, 3.65), h: 0.713, key: 'main' },
  { c: RIGHT.at(1.35, H + 0.42, 0.17), w: mul(RIGHT.X, 1.12), h: 0.28, key: 'fishers' }, { c: LEFT.at(1.75, H + 0.42, 0.17), w: mul(LEFT.X, 1.12), h: 0.28, key: 'fishers' },
  { c: RIGHT.at(9.15, 1.75, 0.13), w: mul(RIGHT.X, 0.36), h: 0.18, key: 'open', glow: 1.3 },
];
export const BANNER = { y: 3.55, w: 3.1, h: 0.727, back: 0.09 };

/** A glowing red and gold ring on the snow, a pointer to the door, and a lit banner behind it. */
export function shopZone(b, world, s, at) {
  const p = s.pad, on = (x, d, up = 0.08) => at(p.x + x, world.height(p.x + x, p.d + d) + up, p.d + d), RED = [1.0, 0.018, 0.012], GOLD = [1.0, 0.46, 0.09], N = 44;
  const ring = (r0, r1) => { for (let i = 0; i < N; i++) { const q = [i, i + 1].map((k) => [Math.cos((k / N) * TAU), Math.sin((k / N) * TAU)]); b.quad(on(q[0][0] * r0, q[0][1] * r0), on(q[0][0] * r1, q[0][1] * r1), on(q[1][0] * r1, q[1][1] * r1), on(q[1][0] * r0, q[1][1] * r0), i % 4 < 2 || r1 < p.r ? GOLD : RED, 0.1, UP); } };
  b.snow = 0; b.special = -3.6; ring(p.r - 0.5, p.r); ring(p.r - 0.92, p.r - 0.74);
  // Crossed skis in the middle.
  for (const k of [-1, 1]) for (let i = 0; i < 6; i++) { const q = (j, w) => { const t = (j / 6) * 3.4 - 1.7, x = k * (t * 0.62 + (j === 6 ? 0.1 : 0)); return on(x + w * 0.13, -t * 0.78 + w * 0.08 * k, 0.09); }; b.quad(q(i, -1), q(i, 1), q(i + 1, 1), q(i + 1, -1), RED, 0.1, UP); }
  b.special = 0;
  const y = world.height(p.x, p.d + p.r) + BANNER.y, d = p.d + p.r + 0.5, c = at(p.x, y, d);
  for (const e of [-1, 1]) {
    const x = e * (BANNER.w + 0.12), g = world.height(p.x + x, d);
    b.box(at(p.x + x, (g + y + 0.9) / 2 - 0.4, d), [0.11, (y + 0.9 - g) / 2 + 0.4, 0.11], TIMBER);
    b.special = -8; b.ball(at(p.x + x, y + 1.12, d), 0.2, GOLD, 0.1, [1, 1.2, 1], 10); b.special = 0;
    b.snow = 2; b.ball(at(p.x + x, y + 1.36, d), 0.18, WHITE, 0.05, [1, 0.45, 1], 8); b.snow = 0;
    for (let i = 1; i < 4; i++) { b.special = -7; b.ball(on(e * (p.r - 0.4 + i * 0.6), -3.6 * i - 2, 0.26), 0.17, i % 2 ? RED : GOLD, 0.1, [1, 1.2, 1], 8); b.special = 0; }
  }
  b.box(c, [BANNER.w + 0.06, BANNER.h + 0.06, 0.05], [0.03, 0.03, 0.035], 0.2);
  b.snow = 2; b.box(add(c, [0, BANNER.h + 0.12, 0]), [BANNER.w + 0.1, 0.06, 0.13], WHITE); b.snow = 0;
  bulbs(b, add(c, [-BANNER.w, -BANNER.h - 0.2, 0.05]), add(c, [BANNER.w, -BANNER.h - 0.2, 0.05]), 0.45, 0.08);
}

// --- Inside ---
export const FLOOR = -0.17, STAND = [0.95, 0, 0.25], HERO = [2.02, 0, -0.42], GUS = [-1.42, FLOOR, -1.22], TILL = 0.72; // TILL: how far the counter stands into the room
const LUMBER = [[0.20, 0.165, 0.135], [0.25, 0.21, 0.175], [0.15, 0.09, 0.055], [0.20, 0.125, 0.078], [0.36, 0.31, 0.25], [0.30, 0.25, 0.20], [0.19, 0.045, 0.03], [0.10, 0.075, 0.06], [0.13, 0.088, 0.062], [0.18, 0.125, 0.085]];
export const ROOM_SIGNS = [{ c: [-0.1, 3.42, -3.24], w: [2.35, 0, 0], h: 0.459, key: 'main' }, { c: [-1.42, 0.47, -0.205], w: [0.74, 0, 0], h: 0.185, key: 'fishers' }];
/** Warm light painted into the vertices: every lamp adds a pool that falls off with distance. */
function bake(b, lamps, amb) {
  for (let i = 0; i < b.n; i++) {
    if (b.ext[i * 4 + 3] <= -2) continue;
    const p = b.pos.subarray(i * 3, i * 3 + 3), n = b.nor.subarray(i * 3, i * 3 + 3);
    let k = amb;
    for (const [x, y, z, pow] of lamps) { const d = [x - p[0], y - p[1], z - p[2]], l = Math.hypot(...d) || 1; k += (pow * (0.35 + 0.65 * Math.abs((d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / l))) / (0.6 + l * l); }
    for (let c = 0; c < 3; c++) b.col[i * 4 + c] *= Math.min(k, 1.7) * [1.05, 0.98, 0.86][c];
  }
  return b;
}
/** A recurve bow with its string, standing in the plane of the back wall. */
function bow(b, c, s, col, flip = 1) {
  const P = (x, y) => add(c, [x * s * flip, y * s, 0]);
  b.tube([P(0.20, 0.86), P(0.07, 0.80), P(-0.02, 0.62), P(-0.15, 0.30), P(-0.16, 0), P(-0.15, -0.30), P(-0.02, -0.62), P(0.07, -0.80), P(0.20, -0.86)], [0.012, 0.018, 0.022, 0.027, 0.034, 0.027, 0.022, 0.018, 0.012], (t) => (Math.abs(t - 0.5) < 0.09 ? [0.05, 0.03, 0.02] : col), { side: [0, 0, 1], flat: 0.8, seg: 8, sub: 4, gloss: 0.6 });
  b.tube([P(0.085, 0.80), P(0.085, -0.80)], [0.005, 0.005], [0.9, 0.88, 0.8], { seg: 4, sub: 1 });
}
/** Two builders: the walls, which cast no shadow, and everything standing in the room. */
export function shopRoom() {
  const a = new Builder(16000), b = new Builder(30000), Z = -3.4, X = 6.4, TOP = 3.95, R = rng(8, 8);
  const back = face([-X, 0, Z], [1, 0, 0], [0, 0, 1], 2 * X), left = face([-X, 0, 8], [0, 0, -1], [1, 0, 0], 11.4), right = face([X, 0, Z], [0, 0, 1], [-1, 0, 0], 11.4);
  barn(a, back, 0, 2 * X, FLOOR, TOP, 11, 0.24, LUMBER); barn(a, left, 0, 11.4, FLOOR, TOP, 12, 0.36, LUMBER); barn(a, right, 0, 11.4, FLOOR, TOP, 13, 0.36, LUMBER);
  for (let x = -X; x < X; x += 0.32) for (let z = Z; z < 8; z += 1.9) { const o = (Math.round(x * 3) % 2) * 0.8, k = 0.7 + 0.5 * R(); a.quad([x, FLOOR, z + 1.89 + o], [x + 0.31, FLOOR, z + 1.89 + o], [x + 0.31, FLOOR, z + o], [x, FLOOR, z + o], [0.17 * k, 0.095 * k, 0.052 * k], 0.38, UP); }
  a.box([0, FLOOR - 0.06, 2.3], [X, 0.04, 6], [0.03, 0.02, 0.015]);
  a.quad([-X, TOP, Z], [X, TOP, Z], [X, TOP, 8], [-X, TOP, 8], [0.10, 0.06, 0.035], 0.05, [0, -1, 0]);
  for (let z = Z + 0.6; z < 7; z += 1.5) a.box([0, TOP - 0.13, z], [X, 0.13, 0.11], TIMBER);
  a.box([0, FLOOR + 0.1, Z + 0.1], [X, 0.12, 0.03], TIMBER);
  // A snowy window on the right.
  a.special = -2.6; a.box([4.75, 2.55, Z + 0.09], [0.85, 0.62, 0.01], [0.50, 0.72, 1.0]); a.special = 0;
  for (const x of [-0.88, 0, 0.88]) a.box([4.75 + x, 2.55, Z + 0.12], [0.05, 0.70, 0.05], TIMBER); for (const y of [-0.66, 0, 0.66]) a.box([4.75, 2.55 + y, Z + 0.12], [0.92, 0.05, 0.05], TIMBER);
  // Boards on the wall, two bows, arrows and a target.
  BOARDS.forEach((g, i) => addGear(a, gearMesh('board', g.id, 1), [0.62 + i * 0.50, 1.92, Z + 0.16], [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.98, 0.6));
  a.box([1.62, 1.14, Z + 0.12], [1.35, 0.04, 0.07], TIMBER);
  bow(a, [-2.72, 1.95, Z + 0.16], 0.92, [0.42, 0.15, 0.04]); bow(a, [-0.18, 1.95, Z + 0.16], 0.92, [0.16, 0.28, 0.12], -1);
  for (let i = 0; i < 3; i++) {
    const y = 2.80 + i * 0.075;
    a.tube([[-1.9, y, Z + 0.13], [-0.75, y, Z + 0.13]], [0.010, 0.010], [0.75, 0.60, 0.35], { seg: 5, sub: 1 }); a.box([-1.84, y, Z + 0.13], [0.075, 0.028, 0.006], [[0.9, 0.04, 0.03], [1, 0.5, 0.02], [0.9, 0.9, 0.9]][i]); a.tube([[-0.76, y, Z + 0.13], [-0.66, y, Z + 0.13]], [0.02, 0.004], STEEL, { seg: 5, sub: 1, gloss: 0.8 });
  }
  [[0.62, [0.85, 0.80, 0.66]], [0.50, [0.03, 0.03, 0.035]], [0.38, [0.04, 0.25, 0.60]], [0.25, [0.80, 0.03, 0.03]], [0.12, [1.0, 0.68, 0.04]]].forEach(([r, c], i) => a.tube([[-4.25, 2.35, Z + 0.10 + i * 0.012], [-4.25, 2.35, Z + 0.12 + i * 0.012]], [r, r], c, { side: [1, 0, 0], seg: 28, sub: 1 }));

  // Ski rack along the right of the back wall, hats and goggles on shelves at the left.
  for (const y of [0.35, 1.35]) b.box([4.75, y, Z + 0.42], [1.25, 0.045, 0.06], TIMBER);
  for (const x of [3.5, 6.0]) b.box([x, 0.7, Z + 0.42], [0.05, 0.88, 0.09], TIMBER);
  for (let i = 0; i < 9; i++) { const F = norm([0, 1, -0.10]), g = SKIS[(i * 2) % 5], x = 3.72 + i * 0.26; for (const k of [-0.05, 0.05]) addGear(b, gearMesh('ski', g.id), [x + k * 1.15, FLOOR + 0.90, Z + 0.56], [1, 0, 0], norm(cross([1, 0, 0], F)), F, 0.98); }
  for (const y of [0.55, 1.15, 1.75]) {
    b.box([-4.3, y, Z + 0.42], [1.15, 0.03, 0.28], TIMBER);
    for (let i = 0; i < 5; i++) {
      const p = [-5.2 + i * 0.45, y + 0.12, Z + 0.45], c = [[0.75, 0.04, 0.04], [0.04, 0.22, 0.55], [0.95, 0.60, 0.05], [0.05, 0.35, 0.18], [0.85, 0.85, 0.85]][(i + Math.round(y * 5)) % 5];
      if (y < 1) b.box(add(p, [0, 0.0, 0]), [0.15, 0.09, 0.17], mul(c, 0.8)); else { b.ball(p, 0.13, c, y > 1.5 ? 0.75 : 0.05, [1, 0.95, 1], 12); if (y > 1.5) b.box(add(p, [0, 0, 0.115]), [0.09, 0.04, 0.03], [0.02, 0.02, 0.03], 1); else b.ball(add(p, [0, 0.15, 0]), 0.045, WHITE, 0.05, [1, 1, 1], 8); }
    }
  }
  // The counter: barn boards, a thick top, a till, a mug, wax and a brass bell.
  b.o = [-0.10, 0, TILL];
  const front = face([-2.75, 0, -1.02], [1, 0, 0], [0, 0, 1], 2.5), end = face([-0.25, 0, -1.02], [0, 0, -1], [1, 0, 0], 0.62);
  b.box([-1.5, 0.35, -1.34], [1.24, 0.52, 0.30], TIMBER); barn(b, front, 0, 2.5, FLOOR, 0.88, 51, 0.24, LUMBER); barn(b, end, 0, 0.62, FLOOR, 0.88, 52, 0.2, LUMBER);
  b.box([-1.5, 0.92, -1.34], [1.38, 0.045, 0.42], [0.24, 0.12, 0.05], 0.55);
  b.box([-1.32, 0.47, -0.945], [0.79, 0.21, 0.012], [0.02, 0.02, 0.025], 0.3);
  b.box([-2.42, 1.08, -1.36], [0.20, 0.12, 0.17], [0.10, 0.11, 0.12], 0.5); b.box([-2.42, 1.26, -1.42], [0.16, 0.08, 0.02], [0.12, 0.13, 0.14], 0.5, [1, 0, 0], norm([0, 1, -0.4]), norm([0, 0.4, 1]));
  b.tube([[-0.72, 0.965, -1.22], [-0.72, 1.075, -1.22]], [0.045, 0.048], [0.75, 0.05, 0.04], { seg: 12, sub: 1, gloss: 0.6 }); b.tube([[-0.675, 1.05, -1.22], [-0.635, 1.02, -1.22], [-0.675, 0.985, -1.22]], [0.009, 0.009, 0.009], [0.75, 0.05, 0.04], { seg: 6, sub: 3 });
  b.ball([-0.45, 0.965, -1.30], 0.065, [0.80, 0.50, 0.12], 0.9, [1, 0.8, 1], 14); b.ball([-0.45, 1.022, -1.30], 0.013, [0.8, 0.5, 0.12], 0.9);
  for (let i = 0; i < 3; i++) b.box([-2.0 + i * 0.13, 0.99, -1.14], [0.055, 0.025, 0.04], [[0.9, 0.05, 0.3], [0.05, 0.5, 0.8], [0.95, 0.7, 0.05]][i], 0.4);
  b.o = [0, 0, 0];
  // The stand the customer turns on, and the easel beside it.
  b.tube([[STAND[0], FLOOR, STAND[2]], [STAND[0], -0.035, STAND[2]]], [0.98, 0.95], (t) => mul([0.20, 0.10, 0.045], t > 0.8 ? 1.2 : 0.8), { side: [1, 0, 0], seg: 40, sub: 2, gloss: 0.4, cap: false });
  { const c = b.vert([STAND[0], -0.034, STAND[2]], UP, [0.20, 0.118, 0.066], 0.3), M = 40; for (let i = 0; i <= M; i++) b.vert([STAND[0] + Math.cos((i / M) * TAU) * 0.955, -0.034, STAND[2] + Math.sin((i / M) * TAU) * 0.955], UP, [0.17, 0.10, 0.056], 0.3); for (let i = 0; i < M; i++) b.tri(c, c + 2 + i, c + 1 + i); }
  b.special = -4; b.tube(Array.from({ length: 49 }, (_, i) => [STAND[0] + Math.cos((i / 48) * TAU) * 0.985, -0.075, STAND[2] + Math.sin((i / 48) * TAU) * 0.985]), Array(49).fill(0.012), [1, 0.58, 0.22], { seg: 5, sub: 1, cap: false }); b.special = 0;
  for (const s of [-1, 1]) b.box([HERO[0] + s * 0.24, FLOOR + 0.45, HERO[2] - 0.22], [0.025, 0.46, 0.03], TIMBER);
  b.box([HERO[0], FLOOR + 0.06, HERO[2]], [0.32, 0.06, 0.2], TIMBER); b.box([HERO[0], FLOOR + 0.82, HERO[2] - 0.2], [0.27, 0.03, 0.03], TIMBER);
  // String lights and two pendant lamps.
  for (const [z, y] of [[Z + 0.35, 3.02], [-1.6, 3.62], [0.8, 3.7]]) bulbs(a, [-X + 0.1, y, z], [X - 0.1, y, z], 0.42, 0.16, 0.045);
  for (const x of [-1.9, 3.1]) { a.tube([[x, TOP, -0.9], [x, 3.25, -0.9]], [0.012, 0.012], FRAME, { seg: 4, sub: 1 }); a.tube([[x, 3.27, -0.9], [x, 3.16, -0.9], [x, 3.02, -0.9]], [0.04, 0.12, 0.23], mul(RUST, 0.7), { seg: 18, sub: 2, gloss: 0.4, cap: false }); a.special = -8; a.ball([x, 3.06, -0.9], 0.075, [1, 0.7, 0.36], 0.1); a.special = 0; }
  const lamps = [[-1.9, 2.9, -0.9, 2.6], [3.1, 2.9, -0.9, 2.6], [0.6, 3.2, -1.8, 2.4], [-4.4, 3.0, -2.2, 1.8], [5.0, 3.0, -2.2, 1.6], [0.8, 3.3, 1.2, 1.6]];
  return { shell: bake(a, lamps, 0.34), things: bake(b, lamps, 0.52) };
}

/** Gus behind his counter. g: { wave, talk, laugh, nod, blink, look } all about 0..1. */
export function gus(b, time, g) {
  b.clear();
  const bob = Math.sin(time * 1.9) * 0.008 + g.laugh * 0.018 * Math.abs(Math.sin(time * 15)), sway = Math.sin(time * 0.8) * 0.02, P = (x, y, z) => [x + sway * (y / 1.6), y + bob, z], RED = [0.52, 0.025, 0.02], BLACK = [0.035, 0.02, 0.02];
  const plaid = (nx, ny) => (t, a) => { const u = Math.sin(a * nx) > 0.15, v = Math.sin(t * ny) > 0.15; return u && v ? BLACK : u || v ? [0.24, 0.018, 0.016] : RED; };
  // Work trousers, belly, flannel shirt and braces.
  for (const s of [-1, 1]) b.tube([P(s * 0.12, 0.92, 0), P(s * 0.13, 0.45, 0.01), P(s * 0.13, 0.05, 0)], [0.13, 0.10, 0.09], [0.05, 0.075, 0.13]);
  b.tube([P(0, 0.86, 0), P(0, 1.02, 0.03), P(0, 1.20, 0.025), P(0, 1.40, 0), P(0, 1.50, 0)], [0.205, 0.225, 0.215, 0.185, 0.085], plaid(7, 30), { side: [1, 0, 0], flat: 0.80, seg: 40, sub: 9 });
  for (const s of [-1, 1]) b.tube([P(s * 0.10, 0.93, 0.195), P(s * 0.105, 1.10, 0.212), P(s * 0.11, 1.30, 0.178), P(s * 0.10, 1.44, 0.085)], [0.020, 0.020, 0.020, 0.020], [0.72, 0.42, 0.06], { side: [1, 0, 0], flat: 0.35, seg: 6, sub: 3 });
  // Arms: one hand on the counter, the other waves.
  const up = clamp(g.wave), hands = [lerp3([-0.34, 0.985 + 0.03 - bob, 0.44], [-0.50 + 0.10 * Math.sin(time * 9), 1.72, 0.18], up), [0.30, 1.015 - bob, 0.44]];
  hands.forEach((h, i) => {
    const s = i ? 1 : -1, sh = P(s * 0.195, 1.40, 0), l = ik(sh, add(h, [0, bob, 0]), 0.31, 0.29, i || up < 0.4 ? [s * 0.8, -0.6, -0.4] : [s, -0.9, 0]), d = norm(sub(l.end, l.joint));
    b.tube([P(s * 0.15, 1.41, 0), lerp3(sh, l.joint, 0.4), l.joint, lerp3(l.joint, l.end, 0.62)], [0.088, 0.078, 0.066, 0.062], plaid(4, 26), { seg: 20, sub: 7 });
    b.tube([lerp3(l.joint, l.end, 0.60), l.end], [0.040, 0.037], SKIN, { sub: 1 });
    b.ball(mad(l.end, d, 0.035), 0.052, SKIN, 0.15, [0.95, 0.9, 0.95], 12);
    const across = norm(cross(d, [0, 0, 1])); // fingers and thumb
    for (let f = -1; f <= 2; f++) b.tube([mad(mad(l.end, d, 0.05), across, (f - 0.5) * 0.022), mad(mad(l.end, d, 0.115), across, (f - 0.5) * (0.026 + 0.014 * up))], [0.013, 0.010], SKIN, { seg: 6, sub: 1 });
    b.tube([mad(l.end, across, -s * 0.03), mad(mad(l.end, d, 0.05), across, -s * 0.075)], [0.014, 0.011], SKIN, { seg: 6, sub: 1 });
  });
  // Head: it nods, tips when he laughs, and glances at the customer.
  const nod = 0.05 * Math.sin(time * 1.3) + g.nod * 0.16 * Math.sin(time * 9) - g.laugh * 0.16, yaw = 0.16 + 0.22 * g.look + 0.05 * Math.sin(time * 0.6), cy = Math.cos(yaw), sy = Math.sin(yaw), cn = Math.cos(nod), sn = Math.sin(nod), c = P(0, 1.66, 0.02);
  const Q = (x, y, z) => { const y1 = y * cn - z * sn, z1 = y * sn + z * cn; return add(c, [x * cy + z1 * sy, y1, -x * sy + z1 * cy]); }, X = norm(sub(Q(1, 0, 0), c)), F = norm(sub(Q(0, 0, 1), c)), U = norm(sub(Q(0, 1, 0), c));
  const BEARD = [0.62, 0.58, 0.54], open = 0.010 + 0.030 * g.talk * Math.abs(Math.sin(time * 13)) + 0.030 * g.laugh;
  b.tube([P(0, 1.46, 0), Q(0, -0.06, -0.01)], [0.070, 0.068], SKIN, { sub: 1 });
  b.tube([Q(0, -0.12, 0.012), Q(0, -0.03, 0.006), Q(0, 0.06, 0), Q(0, 0.13, -0.008)], [0.082, 0.112, 0.116, 0.085], SKIN, { side: X, flat: 1.02, seg: 22, sub: 4 });
  b.tube([Q(0, -0.205, 0.045), Q(0, -0.145, 0.040), Q(0, -0.075, 0.018), Q(0, -0.03, 0.0)], [0.045, 0.092, 0.112, 0.112], (t, a) => mul(BEARD, 0.8 + 0.25 * Math.abs(Math.sin(a * 9 + t * 12))), { side: X, flat: 0.95, seg: 24, sub: 4 });
  // A very big grin.
  const grin = (r, z, h, col, g2) => b.tube([-1, -0.5, 0, 0.5, 1].map((k) => Q(k * r, -0.070 + 0.026 * k * k - open * 0.4, z - 0.020 * k * k)), [h * 0.45, h * 0.95, h, h * 0.95, h * 0.45], col, { side: U, flat: 0.45, seg: 10, sub: 3, gloss: g2 });
  grin(0.060, 0.118, 0.026 + open * 0.5, [0.16, 0.02, 0.02], 0.2); grin(0.052, 0.126, 0.017, [0.93, 0.91, 0.86], 0.6);
  for (const s of [-1, 1]) {
    b.tube([Q(0, -0.034, 0.134), Q(s * 0.045, -0.040, 0.124), Q(s * 0.088, -0.030, 0.092)], [0.020, 0.020, 0.007], mul(BEARD, 1.08), { side: U, flat: 0.8, seg: 8, sub: 3 });
    b.ball(Q(s * 0.066, -0.012, 0.094), 0.026, [0.78, 0.30, 0.20], 0.1, [1, 0.85, 0.8], 10); // cheeks
    const shut = g.blink > 0.5 || g.laugh > 0.5;
    if (shut) b.tube([Q(s * 0.022, 0.030, 0.108), Q(s * 0.042, 0.042, 0.108), Q(s * 0.062, 0.030, 0.099)], [0.005, 0.006, 0.005], [0.05, 0.025, 0.02], { seg: 6, sub: 3 });
    else { b.ball(Q(s * 0.042, 0.032, 0.093), 0.0215, [0.95, 0.95, 0.94], 0.7, [1, 1, 1], 12); b.ball(Q(s * 0.042 + 0.003, 0.031, 0.107), 0.0115, [0.03, 0.10, 0.20], 0.9, [1, 1, 1], 10); }
    b.tube([Q(s * 0.018, 0.064 + 0.012 * g.talk, 0.116), Q(s * 0.045, 0.076 + 0.012 * g.talk, 0.110), Q(s * 0.074, 0.062, 0.092)], [0.009, 0.011, 0.006], BEARD, { seg: 6, sub: 3 });
    b.ball(Q(s * 0.117, 0.004, 0.0), 0.026, SKIN, 0.1, [0.6, 1.1, 0.9], 8);
  }
  b.ball(Q(0, -0.004, 0.132), 0.024, [0.70, 0.32, 0.21], 0.2, [1, 0.95, 1.1], 12);
  // Mustard beanie.
  const KNIT = [0.86, 0.42, 0.03];
  b.tube([Q(0, 0.09, -0.004), Q(0, 0.15, -0.012), Q(0, 0.205, -0.026), Q(0, 0.232, -0.036)], [0.121, 0.112, 0.070, 0.024], (t, a) => mul(KNIT, 0.82 + 0.2 * Math.sin(a * 20)), { side: X, flat: 1.04, seg: 40, sub: 4 });
  b.tube([Q(0, 0.076, 0), Q(0, 0.126, -0.004)], [0.128, 0.127], (t, a) => mul(KNIT, 0.60 + 0.16 * Math.sin(a * 20)), { side: X, flat: 1.04, seg: 40, sub: 1, cap: false });
  b.ball(Q(0, 0.262, -0.040), 0.046, (v, a) => mul(WHITE, 0.72 + 0.22 * Math.abs(Math.sin(v * 13 + a * 4))), 0.05, [1, 1, 1], 12);
  return b;
}

/** The lettering atlas, drawn with a 2D canvas. Colours are premultiplied when it is uploaded. */
export function shopAtlas() {
  const c = document.createElement('canvas'), g = c.getContext('2d'), rect = {};
  c.width = 1024; c.height = 560;
  const FACE = '"Arial Black", "Avenir Next Heavy", "Helvetica Neue", Roboto, Arial, sans-serif', put = (key, x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore(); rect[key] = [(x + 1) / c.width, (y + 1) / c.height, (x + w - 1) / c.width, (y + h - 1) / c.height]; };
  const fit = (text, w, px, style = 'italic 900') => { do g.font = `${style} ${px--}px ${FACE}`; while (px > 12 && g.measureText(text).width > w); };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const red = (text, x, y, w, px) => {
    fit(text, w, px); const size = parseFloat(g.font.match(/([\d.]+)px/)[1]);
    g.fillStyle = g.strokeStyle = '#08080a'; g.lineWidth = size * 0.20;
    for (let i = 7; i >= 0; i--) g.strokeText(text, x + i * size * 0.011, y + i * size * 0.013);           // outline and a deep drop shadow
    g.lineWidth = size * 0.045; g.strokeStyle = '#ff8a72'; g.strokeText(text, x, y);
    const f = g.createLinearGradient(0, y - size / 2, 0, y + size / 2); f.addColorStop(0, '#ff3a30'); f.addColorStop(0.55, '#e3141c'); f.addColorStop(1, '#b80d15');
    g.fillStyle = f; g.fillText(text, x, y);
  };
  put('main', 0, 0, 1024, 200, (w, h) => red('SKI & BOW RACK', w / 2 - 6, h / 2 + 2, w - 64, 150));
  put('fishers', 0, 208, 400, 100, (w, h) => { g.fillStyle = '#0c0c0f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8d8d92'; g.lineWidth = 4; g.strokeRect(5, 5, w - 10, h - 10); fit('FISHERS', w - 50, 74); g.fillStyle = '#ffffff'; g.fillText('FISHERS', w / 2, h / 2 + 4); });
  put('open', 410, 208, 200, 100, (w, h) => { g.fillStyle = '#16060a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#38b6ff'; g.lineWidth = 6; g.strokeRect(9, 9, w - 18, h - 18); fit('OPEN', w - 50, 62, '900'); g.fillStyle = '#ff4a3a'; g.fillText('OPEN', w / 2, h / 2 + 4); });
  put('zone', 0, 316, 1024, 240, (w, h) => {
    for (let x = 0; x < w; x += 64) { g.fillStyle = ['#efe3cb', '#e6d6b8', '#f3e9d6', '#dfcfb0'][(x / 64) % 4]; g.fillRect(x, 0, 63, h); }
    g.strokeStyle = '#a8431a'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
    red('SKI & BOW RACK', w / 2 - 6, 92, w - 110, 118); fit('SHOP ZONE  ·  RIDE IN', w - 200, 54, '900'); g.fillStyle = '#1b2430'; g.fillText('SHOP ZONE  ·  RIDE IN', w / 2, 190);
  });
  return { canvas: c, rect };
}
