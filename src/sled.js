// Snowmobiles: cross the run, climb it, or race it, and fly off anything steep enough.
import { clamp, ease, wrapPi, norm, cross, add, mul, mad, rotate, lerp3, flat, rand, frameMatrix } from './math.js';

const G = 13;

export class Sled {
  /** kind: 'cross' traverses, 'climb' comes up at you, 'race' passes and hunts for kickers. */
  constructor(world, kind, x, d, dir, speed, target) {
    Object.assign(this, { world, kind, x, d, dir, target, a: kind === 'cross' ? dir * 1.25 : kind === 'climb' ? Math.PI : 0, v: speed, cruise: speed, vy: 0, air: 0, t: 0, roll: 0, done: false, passed: false, throttle: 1, hitCd: 0 });
    this.y = world.ground(x, d);
    this.up = world.normal(x, d);
    this.pose();
  }
  get pos() { return [this.x, this.y, -this.d]; }

  step(h) {
    const w = this.world, r = this.target, row = w.row(this.d);
    this.t += h; this.hitCd -= h;
    let face, want = this.cruise;
    if (this.kind === 'cross') face = this.dir * (1.22 + 0.2 * Math.sin(this.t * 1.3));
    else if (this.kind === 'climb') { const lane = w.lane(this.d - 14, 1) + 3 * Math.sin(this.t * 0.8); face = Math.PI - clamp((lane - this.x) / 14, -0.6, 0.6); }
    else {
      let tx = w.lane(this.d + 22, 1) + this.dir * 4;
      for (let i = 0; i < 2; i++) for (const f of w.features(Math.floor(this.d / 48) + i)) if ((f.type === 'kicker' || f.type === 'lip') && f.d - this.d > 6 && f.d - this.d < 62 && Math.abs(f.x - this.x) < 22) tx = f.x;
      face = clamp((tx - this.x) / 16, -0.7, 0.7);
      want = this.t < 3.5 ? r.speed + 8 : this.t < 11 ? r.speed + clamp((r.d + 26 - this.d) * 0.35, -5, 6) : r.speed + 11;
      want = clamp(want, 12, 36);
    }
    if (!this.air) {
      for (const p of w.around(this.d, 12, 14)) {
        if (Math.abs(p.x - this.x) > 13) continue;
        const px = p.x - this.x, pd = p.d - this.d, q = Math.hypot(px, pd), fwd = px * Math.sin(this.a) + pd * Math.cos(this.a), lat = px * Math.cos(this.a) - pd * Math.sin(this.a);
        if (fwd > 0 && fwd < 13 && Math.abs(lat) < p.r + 1.6) face += (lat > 0 ? -1 : 1) * 1.1 * (1 - fwd / 14);
        if (q < p.r + 0.9) { this.x -= (px / q) * 0.12; this.d -= (pd / q) * 0.12; }
      }
      const turn = clamp(wrapPi(face - this.a), -1, 1);
      this.a += turn * 2.1 * h;
      this.roll += (turn * 0.35 - this.roll) * ease(6, h);
      this.v += clamp(want - this.v, -14 * h, 11 * h);
    }
    const nx = this.x + Math.sin(this.a) * this.v * h, nd = this.d + Math.cos(this.a) * this.v * h, g = w.ground(nx, nd), need = (g - this.y) / h;
    this.vy -= G * h;
    if (this.air || need < this.vy - 6 * h) {
      this.air += h;
      this.y += this.vy * h;
      if (this.y <= g) { this.landed = this.air; this.y = g; this.air = 0; this.vy = clamp(need, -14, 2); }
    } else { this.y = g; this.vy = clamp(need, this.vy - 1, this.vy + G * h + 1.4); }
    this.x = nx; this.d = nd;
    const n = this.air ? norm(lerp3(this.up, [0, 1, 0], ease(0.8, h))) : w.normal(this.x, this.d);
    this.up = norm(lerp3(this.up, n, ease(this.air ? 20 : 11, h)));
    this.pose();
    const u = this.x - row.c, gap = this.d - r.d;
    if (this.kind === 'cross' && this.t > 3 && u * this.dir > row.width + 26 || gap < -90 || gap > 210 || this.t > 40) this.done = true;
  }
  pose() {
    const F = flat([Math.sin(this.a), 0, -Math.cos(this.a)], this.up), U = rotate(this.up, F, this.roll);
    this.F = F; this.U = U; this.R = cross(F, U);
    this.matrix = frameMatrix(this.R, U, F, 1.12);
  }
  at(f, s, u) { return mad(mad(mad(this.pos, this.F, f * 1.12), this.R, s * 1.12), this.U, u * 1.12); }
}
export const spawnSled = (world, target, kind = ['cross', 'race', 'climb'][Math.floor(rand(0, 3))]) => {
  const v = Math.max(target.speed, 14), dir = rand() < 0.5 ? -1 : 1;
  if (kind === 'cross') {
    // Timed so that its line and yours meet, more or less.
    const T = rand(2.9, 3.7), d = target.d + v * T, speed = rand(12, 15), x = target.pos[0] - dir * speed * 0.95 * T + rand(-5, 5);
    return new Sled(world, kind, x, d - speed * 0.33 * T, dir, speed, target);
  }
  if (kind === 'climb') return new Sled(world, kind, world.lane(target.d + 150, 1), target.d + 150, dir, 11, target);
  return new Sled(world, 'race', target.pos[0] + dir * 8, target.d - 22, dir, v + 8, target);
};
