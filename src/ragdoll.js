// Verlet ragdoll: fifteen points, stiff bones, snow underneath.
import { add, sub, mul, mad, len, norm, rand, lerp3, mix, ss } from './math.js';

const BONES = [[0, 1], [1, 2], [1, 3], [1, 4], [3, 4], [0, 3], [0, 4], [3, 5], [5, 7], [4, 6], [6, 8], [0, 9], [0, 10], [9, 10], [9, 3], [10, 4], [9, 4], [10, 3], [9, 11], [11, 13], [10, 12], [12, 14]];

export class Ragdoll {
  constructor(world, j, origin, vel, mode, energy) {
    this.world = world;
    const P = [j.pelvis, j.neck, j.head, ...j.sh, ...j.el, ...j.ha, ...j.hip, ...j.kn, ...j.ft];
    this.p = P.map((p) => add(p, origin));
    const c = this.center(), axis = norm([rand(-1, 1), rand(-0.5, 0.5), rand(-0.6, 0.6)]), H = 1 / 120;
    // Everyone keeps their momentum and gains some spin around the middle.
    this.q = this.p.map((p) => {
      const r = sub(p, c), s = [axis[1] * r[2] - axis[2] * r[1], axis[2] * r[0] - axis[0] * r[2], axis[0] * r[1] - axis[1] * r[0]];
      return mad(p, add(add(mul(vel, 0.82), mul(s, 6.5 * energy)), [rand(-1, 1), 1.6 * energy + rand(0, 1), rand(-1, 1)]), -H);
    });
    this.bones = [...BONES, ...(mode === 'snowboard' ? [[13, 14]] : [])].map(([a, b]) => [a, b, len(sub(this.p[a], this.p[b]))]);
    this.hits = [];
    this.t = 0;
    this.hp = H; // length of the previous step, so frame-rate changes do not change the speed
    // Skis part company with their owner.
    this.gear = mode === 'ski' ? j.boards.map((b, i) => ({ p: add(b.o, origin), v: add(mul(vel, 0.75), [i ? 3 : -3, rand(3, 6), rand(-2, 2)]), F: b.F, U: b.U, ax: norm([rand(-1, 1), rand(-1, 1), rand(-1, 1)]), w: rand(6, 14) })) : null;
  }
  center() { return lerp3(this.p[0], this.p[1], 0.4); }
  velocity() { return mul(sub(this.p[0], this.q[0]), 1 / this.hp); }

  step(h) {
    const { p, q } = this, ratio = h / this.hp;
    this.hp = h;
    this.t += h;
    const slide = mix(0.968, 0.93, ss(0.35, 0.9, this.t)); // tumble first, then dig in and stop
    for (let i = 0; i < p.length; i++) {
      const v = mul(sub(p[i], q[i]), 0.9985 * ratio), n = add(p[i], v);
      n[1] -= 13 * h * h;
      q[i] = p[i];
      p[i] = n;
    }
    for (let k = 0; k < 5; k++) {
      for (const [a, b, L] of this.bones) {
        const d = sub(p[b], p[a]), l = len(d) || 1e-3, s = (0.5 * (l - L)) / l;
        p[a] = mad(p[a], d, s); p[b] = mad(p[b], d, -s);
      }
      // Keep knees and head from folding through the body.
      for (const [a, b, m] of [[2, 0, 0.62], [11, 1, 0.42], [12, 1, 0.42], [13, 0, 0.42], [14, 0, 0.42]]) {
        const d = sub(p[b], p[a]), l = len(d) || 1e-3;
        if (l < m) { const s = (0.5 * (l - m)) / l; p[a] = mad(p[a], d, s); p[b] = mad(p[b], d, -s); }
      }
    }
    for (let i = 0; i < p.length; i++) {
      const g = this.world.height(p[i][0], -p[i][2]) + (i === 0 || i === 1 ? 0.13 : i === 2 ? 0.15 : 0.06);
      if (p[i][1] < g) {
        const v = sub(p[i], q[i]), hit = -v[1] / h;
        p[i][1] = g;
        q[i] = [p[i][0] - v[0] * slide, g + Math.min(v[1] * 0.28, 0), p[i][2] - v[2] * slide];
        if (hit > 5 && this.hits.length < 6) this.hits.push([[...p[i]], hit]);
      }
    }
    for (const g of this.gear || []) {
      g.v[1] -= 13 * h;
      g.p = mad(g.p, g.v, h);
      const y = this.world.height(g.p[0], -g.p[2]) + 0.05;
      if (g.p[1] < y) { g.p[1] = y; g.v = [g.v[0] * 0.93, Math.abs(g.v[1]) * 0.35, g.v[2] * 0.95]; g.w *= 0.8; }
      const c = Math.cos(g.w * h), s = Math.sin(g.w * h), k = g.ax;
      for (const n of ['F', 'U']) { const v = g[n], d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c); g[n] = [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d, v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d, v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d]; }
    }
  }
}
