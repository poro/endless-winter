// Light and weather drift with distance: first gold, clear noon, storm, alpenglow, moonlight.
import { clamp, mix, ss } from './math.js';

const LOOK = {
  gold:  { sun: [1.24, 0.84, 0.52], amb: [0.27, 0.37, 0.62], zen: [0.07, 0.19, 0.50], hor: [0.84, 0.70, 0.60], glow: [1.0, 0.56, 0.24], fog: 560, snow: 0.35, murk: 0,    stars: 0, exp: 0.86 },
  noon:  { sun: [1.10, 0.98, 0.84], amb: [0.24, 0.40, 0.68], zen: [0.035, 0.155, 0.50], hor: [0.44, 0.66, 0.90], glow: [0.8, 0.66, 0.46], fog: 640, snow: 0.18, murk: 0,  stars: 0, exp: 0.84 },
  storm: { sun: [0.34, 0.37, 0.42], amb: [0.44, 0.52, 0.64], zen: [0.32, 0.40, 0.50], hor: [0.56, 0.63, 0.72], glow: [0.18, 0.18, 0.18], fog: 175, snow: 1.0, murk: 0.80, stars: 0, exp: 0.92 },
  alpen: { sun: [1.30, 0.62, 0.38], amb: [0.25, 0.27, 0.56], zen: [0.055, 0.10, 0.29], hor: [0.86, 0.47, 0.40], glow: [1.1, 0.36, 0.20], fog: 520, snow: 0.3, murk: 0,   stars: 0.05, exp: 0.90 },
  moon:  { sun: [0.27, 0.38, 0.60], amb: [0.062, 0.105, 0.23], zen: [0.006, 0.014, 0.045], hor: [0.045, 0.085, 0.17], glow: [0.10, 0.15, 0.26], fog: 480, snow: 0.4, murk: 0, stars: 1, exp: 1.18 },
};
const ORDER = ['gold', 'noon', 'storm', 'noon', 'alpen', 'moon'], LEN = 1050;

export function weather(d, force) {
  if (force && LOOK[force]) return { ...LOOK[force], name: force };
  const q = Math.max(d, 0) / LEN, k = Math.floor(q), a = LOOK[ORDER[k % 6]], b = LOOK[ORDER[(k + 1) % 6]], t = ss(0.72, 1, q - k), o = {};
  for (const n in a) o[n] = Array.isArray(a[n]) ? a[n].map((x, i) => mix(x, b[n][i], t)) : mix(a[n], b[n], t);
  o.name = ORDER[(k + (t > 0.5 ? 1 : 0)) % 6];
  return o;
}
