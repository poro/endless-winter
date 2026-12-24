// A wall of tumbling snow. The front is a moving line across the slope whose wings run
// ahead down the valley sides, so you see it beside you long before it swallows you.
import { clamp, mix, ss, rand, ease, noise1, dot } from './math.js';

const N = 560;

export class Avalanche {
  constructor(world, target, gap = 105) {
    this.world = world; this.target = target;
    this.d = target.d - gap; this.v = 27; this.t = 0; this.state = 'run'; this.power = 0; this.done = false; this.saved = 0;
    this.p = [];
    for (let i = 0; i < N; i++) this.p.push(this.seed({}, rand()));
    this.n = N;
    this.order = new Uint16Array(N).map((_, i) => i);
    this.key = new Float32Array(N);
  }
  get gap() { return this.target.d - this.front(this.target.pos[0]); }
  /** 0 to 1: how much of the snow in the air has to be seen through, because it is all around the rider. The renderer turns this into its veil. */
  get close() { return ss(36, 12, this.gap); }
  /** Distance down the mountain that the front has reached at x. */
  front(x) {
    const u = Math.abs(x - this.world.center(this.d));
    return this.d + 60 * ss(18, 56, u) - 16 * ss(66, 120, u) + 6 * noise1(x / 13 + this.t * 0.4, 4);
  }
  // Each billow is born at the toe, rolls up and over the front, then sinks into the cloud behind.
  seed(q, age = 0) {
    const u = (rand(-1, 1) + rand(-1, 1) * 0.5) * 62;
    return Object.assign(q, { u, age, life: rand(1.5, 2.9), h: rand(0.55, 1.15), back: Math.pow(rand(), 1.5) * 34, s: rand(4.2, 9.5), seed: rand(0, 9), rot: rand(0, 6.28), w: rand(-0.7, 0.7) });
  }
  step(h) {
    this.t += h;
    const r = this.target, gap = this.gap;
    if (this.state === 'run') {
      this.power += (1 - this.power) * ease(1.2, h);
      // Slightly quicker than a lazy line, slower than a good tuck; it eases off just enough to stay on your heels.
      const want = clamp(mix(24.5, r.speed + 5, ss(45, 120, gap)), 22, 36) + Math.min(this.t * 0.06, 2);
      this.v += (want - this.v) * ease(1.5, h);
      if (this.t > 26) this.state = 'fade';
    } else {
      this.v *= Math.exp(-0.5 * h);
      this.power *= Math.exp(-0.42 * h);
      if (this.power < 0.02) this.done = true;
    }
    this.d += this.v * h;
    for (const q of this.p) { q.age += h / q.life; if (q.age > 1) this.seed(q); }
  }
  fill(eye, fwd, P, S) {
    const c = this.world.center(this.d), pw = this.power, tall = 15 * (0.35 + 0.65 * pw);
    this.p.forEach((q, i) => {
      const a = q.age, x = c + q.u, fr = this.front(x), roll = Math.sin(Math.min(a * 1.25, 1) * Math.PI * 0.62);
      const d = fr - 1 + 7 * Math.sin(a * 2.7) * q.h - q.back - a * a * 13, y = this.world.height(x, d) + 0.8 + tall * q.h * roll * (0.45 + 0.55 * ss(0, 16, q.back)) + q.back * 0.16;
      q.X = x; q.Y = y; q.D = d; q.S = q.s * (0.55 + 1.15 * a) * (0.6 + 0.4 * pw);
      q.A = ss(0, 0.12, a) * (1 - ss(0.62, 1, a)) * Math.min(pw * 1.3, 1);
      this.key[i] = (x - eye[0]) * fwd[0] + (y - eye[1]) * fwd[1] + (-d - eye[2]) * fwd[2];
    });
    this.order.sort((a, b) => this.key[b] - this.key[a]);
    let k = 0;
    for (const i of this.order) {
      const q = this.p[i];
      if (this.key[i] < -q.S || q.A < 0.01) continue;
      P[k * 4] = q.X - eye[0]; P[k * 4 + 1] = q.Y - eye[1]; P[k * 4 + 2] = -q.D - eye[2]; P[k * 4 + 3] = q.S;
      S[k * 4] = q.seed; S[k * 4 + 1] = q.A * 0.97; S[k * 4 + 2] = clamp((q.Y - this.world.base(q.D)) / 30, 0.1, 1); S[k * 4 + 3] = q.rot + q.w * q.age * 4;
      k++;
    }
    return k;
  }
}
