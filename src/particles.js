// CPU particles: ice crystals, powder puffs, smoke and glows. World positions stay in doubles.
import { rand, clamp } from './math.js';

export class Spray {
  constructor(max) {
    this.max = max; this.n = 0;
    this.w = new Float64Array(max * 3); this.v = new Float32Array(max * 3);
    this.l = new Float32Array(max * 6); // age, life, size, grow, alpha, seed
    this.k = new Uint8Array(max);
    this.pos = new Float32Array((max + 32) * 3); this.sty = new Float32Array((max + 32) * 4);
    this.glows = [];
  }
  add(p, v, life, size, grow, alpha, kind = 0) {
    let i = this.n;
    if (i >= this.max) i = Math.floor(Math.random() * this.max); else this.n++;
    this.w[i * 3] = p[0]; this.w[i * 3 + 1] = p[1]; this.w[i * 3 + 2] = p[2];
    this.v[i * 3] = v[0]; this.v[i * 3 + 1] = v[1]; this.v[i * 3 + 2] = v[2];
    this.l.set([0, life, size, grow, alpha, Math.random()], i * 6);
    this.k[i] = kind;
  }
  /** Cone of powder: mostly crystals with a few soft puffs carrying the volume. */
  burst(p, v, n, spread, up = 1, size = 1) {
    for (let i = 0; i < n; i++) {
      const puff = i % 5 === 0, a = rand(0, 6.283), s = spread * Math.sqrt(Math.random()), k = puff ? 0.55 : 1;
      const vel = [v[0] * rand(0.4, 1) * k + Math.cos(a) * s * k, v[1] * rand(0.4, 1) * k + rand(0, up) * spread * k, v[2] * rand(0.4, 1) * k + Math.sin(a) * s * k];
      const q = [p[0] + rand(-0.15, 0.15) * size, p[1] + rand(0, 0.15), p[2] + rand(-0.15, 0.15) * size];
      if (puff) this.add(q, vel, rand(0.7, 1.6), rand(0.35, 0.8) * size, rand(1.2, 2.6) * size, rand(0.20, 0.42), 1);
      else this.add(q, vel, rand(0.45, 1.25), rand(0.02, 0.055), 0, rand(0.6, 1), 0);
    }
  }
  glow(p, size, a) { this.glows.push([p, size, a]); }
  step(h, world) {
    const { w, v, l, k } = this;
    for (let i = 0; i < this.n; i++) {
      const a = (l[i * 6] += h);
      if (a >= l[i * 6 + 1]) {
        const j = --this.n;
        w.copyWithin(i * 3, j * 3, j * 3 + 3); v.copyWithin(i * 3, j * 3, j * 3 + 3); l.copyWithin(i * 6, j * 6, j * 6 + 6); k[i] = k[j]; i--;
        continue;
      }
      const drag = k[i] ? 2.4 : 0.7, q = Math.exp(-drag * h);
      v[i * 3] *= q; v[i * 3 + 1] = v[i * 3 + 1] * q - (k[i] === 0 ? 9.5 : k[i] === 1 ? 1.1 : -0.9) * h; v[i * 3 + 2] *= q;
      w[i * 3] += v[i * 3] * h; w[i * 3 + 1] += v[i * 3 + 1] * h; w[i * 3 + 2] += v[i * 3 + 2] * h;
    }
  }
  /** Eye-relative copies for the GPU. Returns the count. */
  fill(eye) {
    const { w, l, k, pos, sty } = this;
    let n = this.n;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = w[i * 3] - eye[0]; pos[i * 3 + 1] = w[i * 3 + 1] - eye[1]; pos[i * 3 + 2] = w[i * 3 + 2] - eye[2];
      const t = l[i * 6] / l[i * 6 + 1];
      sty[i * 4] = l[i * 6 + 2] + l[i * 6 + 3] * Math.sqrt(t); sty[i * 4 + 1] = l[i * 6 + 4] * (k[i] ? Math.min(t * 9, 1) : 1) * (1 - t) * (k[i] ? 1 - t * 0.4 : 1);
      sty[i * 4 + 2] = k[i]; sty[i * 4 + 3] = l[i * 6 + 5];
    }
    for (const [p, s, a] of this.glows.splice(0, 32)) {
      pos[n * 3] = p[0] - eye[0]; pos[n * 3 + 1] = p[1] - eye[1]; pos[n * 3 + 2] = p[2] - eye[2];
      sty.set([s, clamp(a), 3, 0], n++ * 4);
    }
    this.glows.length = 0;
    return n;
  }
  clear() { this.n = 0; }
}
