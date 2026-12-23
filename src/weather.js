// Light and weather drift with distance: first gold, clear noon, storm, alpenglow, moonlight.
import { clamp, mix, ss } from './math.js';

const LOOK = {
  gold:  { sun: [1.24, 0.84, 0.52], amb: [0.27, 0.37, 0.62], zen: [0.07, 0.19, 0.50], hor: [0.84, 0.70, 0.60], glow: [1.0, 0.56, 0.24], fog: 560, snow: 0.35, murk: 0,    stars: 0, exp: 0.86 },
  noon:  { sun: [1.10, 0.98, 0.84], amb: [0.24, 0.40, 0.68], zen: [0.035, 0.155, 0.50], hor: [0.44, 0.66, 0.90], glow: [0.8, 0.66, 0.46], fog: 640, snow: 0.18, murk: 0,  stars: 0, exp: 0.84 },
  storm: { sun: [0.34, 0.37, 0.42], amb: [0.44, 0.52, 0.64], zen: [0.32, 0.40, 0.50], hor: [0.56, 0.63, 0.72], glow: [0.18, 0.18, 0.18], fog: 175, snow: 1.0, murk: 0.80, stars: 0, exp: 0.92 },
  alpen: { sun: [1.30, 0.62, 0.38], amb: [0.25, 0.27, 0.56], zen: [0.055, 0.10, 0.29], hor: [0.86, 0.47, 0.40], glow: [1.1, 0.36, 0.20], fog: 520, snow: 0.3, murk: 0,   stars: 0.05, exp: 0.90 },
  moon:  { sun: [0.27, 0.38, 0.60], amb: [0.062, 0.105, 0.23], zen: [0.006, 0.014, 0.045], hor: [0.045, 0.085, 0.17], glow: [0.10, 0.15, 0.26], fog: 480, snow: 0.4, murk: 0, stars: 1, exp: 1.18 },
  // High San Juan days: cobalt overhead, pale haze and a warm band on the horizon.
  bluebird:  { sun: [1.22, 1.03, 0.80], amb: [0.21, 0.35, 0.62], zen: [0.008, 0.066, 0.300], hor: [0.36, 0.54, 0.77], glow: [0.86, 0.64, 0.38], fog: 780, snow: 0.05, murk: 0, stars: 0, exp: 0.84 },
  afternoon: { sun: [1.28, 0.90, 0.58], amb: [0.23, 0.34, 0.60], zen: [0.028, 0.105, 0.340], hor: [0.62, 0.62, 0.68], glow: [1.1, 0.66, 0.32], fog: 720, snow: 0.08, murk: 0, stars: 0, exp: 0.85 },
  flurry:    { sun: [0.72, 0.68, 0.64], amb: [0.36, 0.45, 0.60], zen: [0.16, 0.26, 0.42], hor: [0.56, 0.64, 0.74], glow: [0.6, 0.5, 0.38], fog: 380, snow: 0.8, murk: 0.30, stars: 0, exp: 0.88 },
};

/** plan: { order: names from LOOK, length: metres each one lasts }. */
export function weather(d, force, { order: ORDER, length: LEN }) {
  const N = ORDER.length;
  if (force && LOOK[force]) return { ...LOOK[force], name: force };
  const q = Math.max(d, 0) / LEN, k = Math.floor(q), a = LOOK[ORDER[k % N]], b = LOOK[ORDER[(k + 1) % N]], t = ss(0.72, 1, q - k), o = {};
  for (const n in a) o[n] = Array.isArray(a[n]) ? a[n].map((x, i) => mix(x, b[n][i], t)) : mix(a[n], b[n], t);
  o.name = ORDER[(k + (t > 0.5 ? 1 : 0)) % N];
  return o;
}
