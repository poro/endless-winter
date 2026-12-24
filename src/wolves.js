// Wolf packs of Wolf Creek: a howl from the treeline, then three to five timber wolves bound across the run.
import { add, sub, mul, mad, cross, norm, lerp3, clamp, ss, ease, wrapPi, rand, ik } from './math.js';
import { Builder } from './models.js';

const S = 1.3, STRIDE = 2.9;
// Coat over the back, then the paler belly, face and legs.
const COATS = [
  { back: [0.20, 0.22, 0.26], pale: [0.66, 0.68, 0.72] }, // timber grey
  { back: [0.33, 0.35, 0.39], pale: [0.80, 0.83, 0.88] }, // silver
  { back: [0.095, 0.10, 0.125], pale: [0.38, 0.40, 0.45] }, // charcoal
  { back: [0.27, 0.23, 0.20], pale: [0.70, 0.67, 0.62] }, // winter brown
];
const NOSE = [0.02, 0.02, 0.025], UP = [0, 1, 0];
/** Places in the pack: metres behind the leader and to its right. */
const SLOTS = [[0, 0], [-3.0, 1.9], [-3.9, -2.1], [-6.8, 0.6], [-8.2, -2.7]];

export class WolfPack {
  constructor(world, target, emit) {
    this.world = world; this.target = target; this.emit = emit;
    this.state = 'howl'; this.t = 0; this.wait = rand(1.8, 2.7); this.done = false;
    this.nearest = 99; this.over = false; this.settled = false; this.overT = 0;
    const u = target.pos[0] - world.center(target.d);
    /** Which treeline they wait in: -1 left, 1 right. The far one, unless you ride down the middle. */
    this.side = Math.abs(u) > 9 ? -Math.sign(u) : Math.random() < 0.5 ? -1 : 1;
    this.size = 3 + Math.floor(Math.random() * 3);
    this.wolves = [];
    this.b = new Builder(12000);
  }
  get running() { return this.state === 'run'; }

  /** Pick the spot so that the pack and the rider reach the same stretch of snow, with room to react. */
  emerge() {
    const w = this.world, r = this.target, s = this.side, v = rand(11, 12.5), slant = rand(0.95, 1.25);
    const edge = (d) => { const row = w.row(d); return row.c + s * (row.width + 5); };
    let ahead = 65;
    for (let i = 0; i < 2; i++) {
      const T = Math.abs(edge(r.d + ahead) - r.pos[0]) / (v * Math.sin(slant));
      ahead = clamp(T * (Math.max(-r.vel[2], 0) - v * Math.cos(slant)), 48, 105);
    }
    this.v = v; this.a = -s * slant; this.d = r.d + ahead; this.x = edge(this.d);
    const F = [Math.sin(this.a), Math.cos(this.a)], first = Math.floor(rand(0, COATS.length));
    for (let i = 0; i < this.size; i++) {
      const [f, q] = [SLOTS[i][0] + rand(-0.6, 0.6), SLOTS[i][1] + rand(-0.5, 0.5)], x = this.x + F[0] * f + F[1] * q, d = this.d + F[1] * f - F[0] * q;
      this.wolves.push({ x, d, y: w.ground(x, d), a: this.a, v, f, q, phase: rand(0, 6.28), beat: 0, size: i ? rand(0.86, 1) : 1.08, coat: COATS[(first + i) % COATS.length], fall: 0 });
    }
    this.state = 'run'; this.t = 0;
    this.emit('wolves', this);
  }

  step(h) {
    const r = this.target, down = r.state === 'wipe' || r.state === 'caught';
    this.t += h;
    if (this.state === 'howl') { if (this.t > this.wait && !down) this.emerge(); return; }
    const w = this.world, F = [Math.sin(this.a), Math.cos(this.a)];
    // The leader's line, which bends a little with the run.
    this.x += F[0] * this.v * h; this.d += F[1] * this.v * h;
    let past = true, away = true, touch = null;
    for (const o of this.wolves) {
      // Hold a loose place behind the leader.
      const ex = this.x + F[0] * o.f + F[1] * o.q - o.x, ed = this.d + F[1] * o.f - F[0] * o.q - o.d, along = ex * F[0] + ed * F[1], wide = ex * F[1] - ed * F[0];
      let face = this.a + clamp(wide * 0.22, -0.6, 0.6);
      const want = this.v + clamp(along * 0.9, -4, 5);
      for (const p of w.around(o.d, 8, 8)) {
        const px = p.x - o.x, pd = p.d - o.d, q = Math.hypot(px, pd) || 1, room = p.r + 0.5;
        if (q < p.r + 5 && px * Math.sin(o.a) + pd * Math.cos(o.a) > 0) face += (px * Math.cos(o.a) - pd * Math.sin(o.a) > 0 ? -1 : 1) * 0.9 * (1 - (q - p.r) / 5);
        if (q < room) { o.x -= (px / q) * (room - q); o.d -= (pd / q) * (room - q); }
      }
      o.v += clamp(want - o.v, -14 * h, 14 * h);
      o.a += clamp(wrapPi(face - o.a), -3.6 * h, 3.6 * h);
      o.x += Math.sin(o.a) * o.v * h; o.d += Math.cos(o.a) * o.v * h;
      o.y += (w.ground(o.x, o.d) - o.y) * ease(24, h);
      o.fall *= Math.exp(-2.6 * h);
      o.phase += (o.v / STRIDE) * Math.PI * 2 * h;
      // Hind feet, then front feet: two puffs to a bound.
      const beat = Math.floor(o.phase / Math.PI);
      if (beat !== o.beat) { o.beat = beat; const at = (beat % 2 ? 0.45 : -0.45) * S; this.emit('paw', { x: o.x + Math.sin(o.a) * at, d: o.d + Math.cos(o.a) * at, a: o.a, v: o.v }); }

      const dx = r.pos[0] - o.x, dd = r.d - o.d, gap = Math.hypot(dx, dd), hi = r.pos[1] - o.y;
      this.nearest = Math.min(this.nearest, gap);
      if (dd < 3) past = false;
      if (Math.abs(o.x - w.center(o.d)) < w.row(o.d).width + 45 && dd < 14) away = false;
      const f = dx * Math.sin(o.a) + dd * Math.cos(o.a), l = dx * Math.cos(o.a) - dd * Math.sin(o.a);
      if (Math.abs(f) < 1.25 && Math.abs(l) < 0.62 && hi > -1.2) { if (hi < 0.95) touch = o; else if (r.state === 'air') this.over = true; }
    }
    if (away || this.t > 22) this.done = true;
    if (this.settled) return;
    // One verdict per pack. A crash of any kind, or slipping through while you cannot be hurt, forfeits the bonus.
    if (down) { this.settled = true; return; }
    if (touch) {
      this.settled = true;
      if (r.safe <= 0) { touch.fall = 1; touch.v *= 0.35; r.wipe('Tripped over a wolf'); this.emit('wolfHit', this); }
      return;
    }
    if (this.over) this.overT += h;
    const crossed = (this.x - w.center(this.d)) * -this.side > w.row(this.d).width;
    if ((past || crossed || this.overT > 1.4) && r.state !== 'grind') {
      if (this.over || this.nearest < 13 && r.speed > 5) { this.settled = true; this.emit('packClear', { over: this.over, close: this.nearest }); }
      else if (past) this.settled = true;
    }
  }

  /** The whole pack as one mesh around the leader's line. */
  get pos() { return [this.x, this.wolves[0]?.y ?? 0, -this.d]; }
  build() {
    const b = this.b.clear(), o = this.pos;
    for (const w of this.wolves) this.wolf(b, w, sub([w.x, w.y, -w.d], o));
    return b;
  }

  wolf(b, o, at) {
    const w = this.world, k = S * o.size, sn = Math.sin(o.a), cs = Math.cos(o.a), ph = o.phase, H = (f) => w.ground(o.x + sn * f, o.d + cs * f);
    // Lie along the slope; rock and flex through each bound.
    const F0 = norm([sn * 1.4, H(0.7) - H(-0.7), -cs * 1.4]), R = norm(cross(F0, UP)), U0 = cross(R, F0);
    const rock = 0.17 * Math.sin(ph + 0.5) - 0.7 * o.fall, F = norm(mad(F0, U0, rock)), U = cross(R, F), hop = 0.13 * (0.5 + 0.5 * Math.cos(2 * ph)), flex = Math.sin(ph + 1.2);
    const P = (f, s, u) => add(at, add(add(mul(F, f * k), mul(R, s * k)), mul(U, (u + hop) * k)));
    const ground = (f, s, u) => add(at, add(add(mul(F0, f * k), mul(R, s * k)), mul(U0, u * k)));
    const { back, pale } = o.coat, dark = mul(back, 0.55);
    // An angle of a quarter turn on these tubes points at the belly.
    const coat = (t, an) => lerp3(back, pale, ss(-0.15, 0.7, Math.sin(an)));
    b.snow = 0.12; b.special = 0.055;
    b.tube([P(-0.56, 0, 0.71), P(-0.40, 0, 0.73), P(-0.04, 0, 0.72 + 0.05 * flex), P(0.30, 0, 0.70), P(0.46, 0, 0.78)], [0.09, 0.155, 0.145, 0.195, 0.15].map((x) => x * k), coat, { side: R, flat: 1.22, sub: 4, seg: 14, gloss: 0 });
    // A thick ruff carries the head low and forward.
    const nod = -0.05 * Math.sin(ph + 0.5);
    b.special = 0.085;
    b.tube([P(0.34, 0, 0.76), P(0.54, 0, 0.87 + nod * 0.5), P(0.72, 0, 0.98 + nod)], [0.17, 0.165, 0.115].map((x) => x * k), coat, { side: R, flat: 1.08, sub: 3, seg: 14, gloss: 0 });
    const T = (f, s, u) => P(0.80 + f, s, 1.02 + nod + u);
    b.special = 0.03;
    b.tube([T(-0.10, 0, 0), T(0, 0, 0.012), T(0.09, 0, -0.012)], [0.095, 0.118, 0.085].map((x) => x * k), coat, { side: R, flat: 0.9, sub: 3, seg: 14, gloss: 0 });
    b.special = 0; b.snow = 0;
    const muzzle = (t, an) => lerp3(lerp3(back, pale, 0.35), pale, ss(-0.5, 0.3, Math.sin(an)));
    b.tube([T(0.06, 0, -0.025), T(0.17, 0, -0.045), T(0.275, 0, -0.055)], [0.076, 0.056, 0.040].map((x) => x * k), muzzle, { side: R, flat: 0.88, sub: 2, seg: 10, gloss: 0.05 });
    b.tube([T(0.08, 0, -0.085), T(0.23, 0, -0.112)], [0.040 * k, 0.022 * k], pale, { side: R, flat: 0.6, sub: 1, seg: 8, gloss: 0.05 }); // jaw, a little open
    b.ball(T(0.305, 0, -0.043), 0.026 * k, NOSE, 0.6, [1, 0.85, 1], 8);
    for (const s of [-1, 1]) {
      b.ball(T(0.088, s * 0.056, 0.035), 0.019 * k, [0.95, 0.60, 0.08], 0.8, [1, 1, 1], 8);
      b.ball(T(0.104, s * 0.059, 0.035), 0.010 * k, NOSE, 0.9, [1, 1, 1], 6);
      // Tall pointed ears: dark behind, pale inside.
      b.tube([T(-0.035, s * 0.066, 0.075), T(-0.045, s * 0.082, 0.135), T(-0.055, s * 0.092, 0.200)], [0.062, 0.046, 0.005].map((x) => x * k), back, { side: R, flat: 0.5, sub: 2, seg: 8, gloss: 0 });
      b.tube([T(-0.012, s * 0.067, 0.085), T(-0.024, s * 0.082, 0.130), T(-0.040, s * 0.091, 0.175)], [0.040, 0.028, 0.004].map((x) => x * k), pale, { side: R, flat: 0.45, sub: 1, seg: 6, gloss: 0 });
    }
    // Bushy tail streaming behind, dark at the tip.
    const wag = 0.07 * Math.sin(ph * 0.5 + o.f), lift = 0.09 * Math.sin(ph - 0.6);
    b.special = 0.095; b.snow = 0.12;
    b.tube([P(-0.54, 0, 0.75), P(-0.70, wag * 0.4, 0.74 + lift * 0.4), P(-0.93, wag, 0.70 + lift), P(-1.16, wag * 1.8, 0.66 + lift * 1.6)], [0.045, 0.075, 0.095, 0.022].map((x) => x * k), (t, an) => lerp3(coat(t, an), dark, ss(0.68, 0.9, t)), { side: R, sub: 3, seg: 10, gloss: 0 });
    // Four legs. The hind pair drives and the front pair reaches, each pair slightly split.
    for (const s of [-1, 1]) for (const hind of [0, 1]) {
      const q = ph + (hind ? 0 : Math.PI) + s * 0.32, reach = Math.sin(q) * 0.44, up = Math.max(0, Math.cos(q)) * 0.24 + 0.04;
      const root = hind ? P(-0.40, s * 0.095, 0.66) : P(0.33, s * 0.10, 0.60), foot = lerp3(ground((hind ? -0.44 : 0.36) + reach, s * 0.105, up), P(hind ? -0.9 : 0.85, s * 0.2, 0.35), o.fall);
      b.special = 0.028; b.snow = 0;
      const leg = (t) => lerp3(lerp3(back, pale, 0.3), pale, ss(0.15, 0.6, t));
      if (hind) {
        const hock = add(foot, add(mul(F0, -0.13 * k), mul(U0, 0.22 * k))), l = ik(root, hock, 0.30 * k, 0.30 * k, norm(add(F, mul(U, 0.15))));
        b.tube([root, l.joint, l.end, foot], [0.115, 0.080, 0.043, 0.036].map((x) => x * k), leg, { sub: 3, seg: 9, gloss: 0 });
      } else {
        const l = ik(root, foot, 0.32 * k, 0.31 * k, norm(add(mul(F, -1), mul(U, 0.1))));
        b.tube([root, l.joint, l.end], [0.088, 0.054, 0.036].map((x) => x * k), leg, { sub: 3, seg: 9, gloss: 0 });
      }
      b.special = 0;
      b.tube([mad(foot, F0, -0.02 * k), mad(mad(foot, F0, 0.075 * k), U0, -0.012 * k)], [0.040 * k, 0.036 * k], mul(pale, 0.85), { side: R, flat: 0.65, sub: 1, seg: 8, gloss: 0 });
    }
  }
}
