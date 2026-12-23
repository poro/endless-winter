// Tiny math kit: scalars, deterministic noise, vec3 (plain arrays) and column-major mat4.
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
/** Smoothstep that is also well defined for reversed edges (a > b). */
export const ss = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent smoothing factor. */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
export const wrapPi = (a) => a - TAU * Math.round(a / TAU);
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const mod = (a, n) => ((a % n) + n) % n;

/** Integer hash to [0, 1). Same inputs always give the same mountain. */
export function hash(x, y = 0, z = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
/** Seeded stream of random numbers. */
export function rng(a, b) {
  let i = 0;
  return () => hash(a, b, 7919 + i++);
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** 1D gradient noise, about -0.5..0.5. */
export function noise1(x, s = 0) {
  const i = Math.floor(x), f = x - i;
  return mix((hash(i, s) * 2 - 1) * f, (hash(i + 1, s) * 2 - 1) * (f - 1), fade(f)) * 1.6;
}
/** 2D gradient noise, about -0.7..0.7. */
export function noise2(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const g = (cx, cy) => {
    const h = hash(ix + cx, iy + cy, s) * TAU;
    return Math.cos(h) * (fx - cx) + Math.sin(h) * (fy - cy);
  };
  const u = fade(fx), v = fade(fy);
  return mix(mix(g(0, 0), g(1, 0), u), mix(g(0, 1), g(1, 1), u), v);
}

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const mad = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** Component of v perpendicular to unit axis n, normalised. */
export const flat = (v, n) => norm(mad(v, n, -dot(v, n)));
/** Rotate v around unit axis k (Rodrigues). */
export const rotate = (v, k, ang) => {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(k, v) * (1 - c), x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};

export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
/** Rotation-only view matrix: everything is drawn relative to the eye. */
export function viewMatrix(right, up, fwd) {
  return new Float32Array([right[0], up[0], -fwd[0], 0, right[1], up[1], -fwd[1], 0, right[2], up[2], -fwd[2], 0, 0, 0, 0, 1]);
}
/** Model matrix from an orthonormal frame whose forward is -z. */
export const frameMatrix = (R, U, F, s = 1) =>
  new Float32Array([R[0] * s, R[1] * s, R[2] * s, 0, U[0] * s, U[1] * s, U[2] * s, 0, -F[0] * s, -F[1] * s, -F[2] * s, 0, 0, 0, 0, 1]);
export const IDENT = frameMatrix([1, 0, 0], [0, 1, 0], [0, 0, -1]);
export function mulMat(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

/** Two-bone IK: returns the middle joint and the (possibly clamped) end point. */
export function ik(a, target, l1, l2, bend) {
  const d = sub(target, a);
  let L = len(d);
  const dir = mul(d, 1 / (L || 1));
  L = clamp(L, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
  const x = (L * L + l1 * l1 - l2 * l2) / (2 * L), h = Math.sqrt(Math.max(l1 * l1 - x * x, 0));
  return { joint: mad(mad(a, dir, x), flat(bend, dir), h), end: mad(a, dir, L) };
}
