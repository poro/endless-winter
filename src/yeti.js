// The White Yeti: waits in the pines, charges, chases on foot and, given the chance, has a snack.
import { add, sub, mul, mad, dot, cross, norm, lerp3, mix, clamp, ss, ease, wrapPi, rand, flat, ik, rotate } from './math.js';
import { Builder } from './models.js';

// White on white needs shadow to read: ice-blue shade gathers under the trunk and down the limbs.
const FUR = [0.88, 0.96, 1.07], SHADE = [0.33, 0.43, 0.57], FACE = [0.56, 0.71, 0.84], DARK = [0.07, 0.11, 0.18], S = 1.42;
const EYE = [0.10, 0.62, 1.0], GLOW = -6;
const LIMB = (t) => lerp3(FUR, SHADE, 0.15 + 0.7 * ss(0.1, 0.9, t));
/** Darker towards the hips, and down both flanks to outline him from the front and from behind. */
const TRUNK = (t, an) => lerp3(FUR, SHADE, clamp(0.75 * ss(0.7, 0.05, t) + 0.55 * Math.abs(Math.cos(an)) ** 3));

export class Yeti {
  constructor(world, x, d, target, emit) {
    this.world = world; this.emit = emit; this.target = target;
    this.x = x; this.d = d; this.y = world.height(x, d);
    this.a = Math.atan2(target.pos[0] - x, target.d - d);  // facing: 0 is downhill
    this.v = 0; this.phase = 0; this.t = 0; this.state = 'lurk'; this.stateT = 0;
    this.roar = 0; this.mouth = 0; this.reach = 0; this.nearest = 99; this.done = false; this.foot = 0; this.hop = 0;
    this.b = new Builder(9000);
  }
  get pos() { return [this.x, this.y, -this.d]; }
  go(s) { this.state = s; this.stateT = 0; }

  step(h) {
    const r = this.target, w = this.world;
    this.t += h; this.stateT += h;
    const dx = r.pos[0] - this.x, dd = r.d - this.d, gap = Math.hypot(dx, dd), busy = r.state === 'wipe' || r.state === 'caught';
    let want = 0, face = Math.atan2(dx, dd), reach = 0;
    switch (this.state) {
      case 'lurk':
        if (gap < 62 || dd > -40) { this.go('roar'); this.emit('roar', { yeti: this }); }
        break;
      case 'roar':
        this.roar = 1;
        if (this.stateT > 0.95) this.go('charge');
        break;
      case 'charge': {
        // Aim for where the rider is about to be.
        const lead = clamp(gap / 26, 0, 1.6), tx = r.pos[0] + r.vel[0] * lead, td = r.d - r.vel[2] * lead;
        face = Math.atan2(tx - this.x, td - this.d);
        want = clamp(r.speed * 0.86, 12.5, 24) * (this.stateT > 7 ? 0.72 : 1);
        reach = ss(9, 3, gap);
        this.nearest = Math.min(this.nearest, gap);
        if (r.state === 'air' && gap < 5 && r.pos[1] - this.y > 2.2 && !this.aired) { this.aired = true; this.emit('yetiAir', {}); }
        const hi = r.pos[1] - this.y;
        if (gap < 2.0 && hi < 2.9 && hi > -2 && !busy && r.safe <= 0) { this.go('chomp'); this.bites = 0; this.emit('chomp', { yeti: this }); r.state = 'caught'; r.stance = 0; r.lean = 0; break; }
        if (this.stateT > 1.5 && (gap > 46 && dd > 0 || this.stateT > 13 || busy)) { this.emit('escaped', { close: this.nearest }); this.go('sulk'); }
        break;
      }
      case 'chomp': {
        this.v *= Math.exp(-6 * h);
        face = this.a; reach = 1;
        const T = this.stateT, m = this.mouthPos(), hold = this.handPos();
        const k = ss(0.55, 0.9, T), bite = T > 0.9 && T < 2.3;
        r.pos = lerp3(hold, add(m, [0, 1.05, 0]), k); // head first, skis last
        r.vel = [0, 0, 0]; r.up = [0, 1, 0]; r.n = [0, 1, 0];
        r.heading = -this.a; r.flip = Math.PI * ss(0.3, 0.9, T); r.tilt = 0.25 * Math.sin(this.t * 17); r.crouch = 0.35 + 0.3 * Math.sin(this.t * 19);
        this.mouth = bite ? 0.5 + 0.5 * Math.cos((T - 0.9) * Math.PI * 2 * 2.15) : T < 0.9 ? k : 0.3;
        if (bite) { const n = Math.floor((T - 0.9) * 2.15 + 0.5); if (n > this.bites) { this.bites = n; this.emit('bite', { pos: m }); } }
        if (T > 2.35) {
          r.flip = 0; r.tilt = 0;
          r.safe = 0; r.pos = m; r.state = 'air';
          r.wipe('The Yeti spat you out', [Math.sin(this.a) * 3, 6.5, -Math.max(Math.cos(this.a) * 9, 7)]);
          this.emit('spit', { pos: m });
          this.go('burp');
        }
        break;
      }
      case 'burp': this.mouth = this.stateT < 0.5 ? 0.8 : 0; face = this.a; if (this.stateT > 2.4) this.go('sulk'); break;
      case 'sulk':
        // Beats his chest at the one that got away, then lopes back to the trees.
        if (this.stateT > 2.6) { face = (this.x > w.center(this.d) ? 1 : -1) * 1.5; want = 6; }
        if (this.stateT > 9 || dd > 130) this.done = true;
        break;
    }
    if (dd > 170 || dd < -260) this.done = true;
    this.roar *= this.state === 'roar' ? 1 : Math.exp(-2.5 * h);
    if (this.state !== 'chomp' && this.state !== 'burp') this.mouth += ((this.roar > 0.4 || this.state === 'charge' && gap < 14 ? 0.9 : 0.1) - this.mouth) * ease(9, h);
    // Shoulder past trunks.
    if (want > 0) for (const p of w.around(this.d, 6, 8)) {
      const px = p.x - this.x, pd = p.d - this.d, q = Math.hypot(px, pd);
      if (q < p.r + 5 && px * Math.sin(this.a) + pd * Math.cos(this.a) > 0) face += (px * Math.cos(this.a) - pd * Math.sin(this.a) > 0 ? -1 : 1) * 0.75 * (1 - (q - p.r) / 5);
      if (q < p.r + 0.8) { this.x -= (px / q) * 0.08; this.d -= (pd / q) * 0.08; }
    }
    this.v += clamp(want - this.v, -30 * h, 17 * h);
    this.a += clamp(wrapPi(face - this.a), -3.4 * h, 3.4 * h);
    this.x += Math.sin(this.a) * this.v * h; this.d += Math.cos(this.a) * this.v * h;
    this.reach += (reach - this.reach) * ease(8, h);
    const g = w.height(this.x, this.d);
    this.y += (g - this.y) * ease(30, h);
    this.phase += (this.v / 2.7) * Math.PI * h;
    const f = Math.floor(this.phase / Math.PI);
    if (f !== this.foot && this.v > 1) { this.foot = f; this.emit('stomp', { x: this.x, d: this.d, a: this.a, side: f % 2 ? 1 : -1, gap, v: this.v }); }
  }
  frame() { const F = [Math.sin(this.a), 0, -Math.cos(this.a)]; return { F, R: cross(F, [0, 1, 0]) }; }
  mouthPos() { const { F } = this.frame(); return add(this.pos, [F[0] * 0.75 * S, 2.02 * S, F[2] * 0.75 * S]); }
  handPos() { const { F } = this.frame(); return add(this.pos, [F[0] * 1.05 * S, 1.15 * S, F[2] * 1.05 * S]); }

  build() {
    const b = this.b.clear(), { F, R } = this.frame(), U = [0, 1, 0], run = clamp(this.v / 9), ph = this.phase, t = this.t;
    const P = (f, s, u) => [F[0] * f * S + R[0] * s * S, u * S, F[2] * f * S + R[2] * s * S];
    const beat = this.state === 'sulk' && this.stateT < 2.6 ? 1 : 0, eat = this.state === 'chomp' ? 1 : 0;
    const bob = Math.abs(Math.sin(ph)) * 0.10 * run, breathe = Math.sin(t * 2.2) * 0.015, lean = mix(0.16, 0.48, run) * (1 - eat) - 0.18 * this.roar * (1 - run);
    const pelvis = P(-0.05, 0, 0.98 + bob - 0.06 * run), spine = norm(add(mul(U, Math.cos(lean)), mul(F, Math.sin(lean))));
    const chest = mad(pelvis, spine, 0.55 * S), neck = mad(pelvis, spine, 0.86 * S), swing = Math.sin(ph) * 0.35 * run, side = norm(add(R, mul(F, swing * 0.6))), front = flat(F, spine);
    b.special = 0.115; b.snow = 0.16;
    // Trunk: a barrel chest sliding into a neckless hump.
    b.tube([mad(pelvis, spine, -0.18 * S), pelvis, mad(mad(pelvis, spine, 0.30 * S), front, 0.05), mad(chest, spine, 0.08), mad(neck, front, -0.03), mad(mad(neck, spine, 0.12 * S), front, 0.05)],
      [0.24, 0.31, 0.35 + breathe, 0.42 + breathe, 0.32, 0.17].map((x) => x * S), TRUNK, { side, flat: 0.80, sub: 5, seg: 22, gloss: 0 });
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, q = ph + (i ? Math.PI : 0), sw = Math.sin(q), lift = Math.max(0, Math.cos(q));
      // Legs: planted foot slides back, free foot swings through high.
      const hip = mad(mad(pelvis, side, s * 0.17 * S), spine, -0.06), foot = P(0.02 + sw * 0.52 * run, s * 0.20, 0.09 + lift * 0.42 * run);
      const l = ik(hip, foot, 0.50 * S, 0.50 * S, norm(add(F, mul(R, s * 0.25))));
      b.special = 0.095;
      b.tube([hip, lerp3(hip, l.joint, 0.5), l.joint, lerp3(l.joint, l.end, 0.5), l.end], [0.23, 0.215, 0.165, 0.150, 0.125].map((x) => x * S), LIMB, { sub: 3, seg: 16, gloss: 0 });
      const toe = norm(add(F, [0, -lift * run * 0.9 + 0.02, 0]));
      b.special = 0.04; b.tube([mad(l.end, toe, -0.13 * S), mad(mad(l.end, toe, 0.05 * S), U, -0.03), mad(mad(l.end, toe, 0.27 * S), U, -0.04)], [0.11, 0.135, 0.105].map((x) => x * S), FACE, { side: cross(toe, U), flat: 0.62, sub: 3, gloss: 0.1 });
      // Arms: long, swinging; reaching when close, high in a roar, drumming when he loses.
      const sh = mad(mad(neck, side, s * 0.35 * S), spine, -0.13 * S), aw = -sw * 0.62 * run;
      let hand = add(sh, add(add(mul(F, (0.22 + aw) * S), mul(R, s * 0.24 * S)), [0, (-0.80 + 0.22 * Math.abs(aw)) * S, 0]));
      hand = lerp3(hand, add(sh, add(add(mul(F, 0.55 * S), mul(R, s * 0.40 * S)), [0, (0.62 + 0.05 * Math.sin(t * 24 + i)) * S, 0])), this.roar);
      if (beat) hand = lerp3(hand, mad(mad(chest, front, (0.46 + 0.22 * Math.max(0, Math.sin(t * 15 + i * Math.PI))) * S), side, s * 0.12 * S), ss(0, 0.3, this.stateT));
      const rel = sub(this.target.pos, this.pos), grabAt = eat ? mad(sub(this.target.pos, this.pos), R, s * 0.2) : mad(mad(mad(sh, norm(rel), 0.9 * S), R, s * 0.10), U, -0.1);
      hand = lerp3(hand, grabAt, this.reach);
      const a = ik(sh, hand, 0.48 * S, 0.50 * S, norm(add(add(mul(R, s * 0.9), mul(F, -0.7)), [0, -0.5, 0])));
      b.special = 0.11;
      b.tube([mad(sh, side, -s * 0.08), lerp3(sh, a.joint, 0.45), a.joint, lerp3(a.joint, a.end, 0.55), a.end], [0.205, 0.165, 0.135, 0.130, 0.090].map((x) => x * S), LIMB, { sub: 3, seg: 16, gloss: 0 });
      b.special = 0; b.snow = 0;
      const hd = norm(sub(a.end, a.joint));
      b.tube([mad(a.end, hd, -0.03), mad(a.end, hd, 0.07 * S), mad(a.end, hd, 0.13 * S)], [0.085, 0.10, 0.075].map((x) => x * S), FACE, { flat: 0.62, side: R, sub: 2, gloss: 0.15 });
      for (let k = -1.5; k <= 1.5; k++) { const p = mad(mad(a.end, hd, 0.13 * S), R, k * 0.05 * S); b.tube([p, mad(mad(p, hd, 0.09 * S), F, 0.02), mad(mad(p, hd, 0.15 * S), F, -0.01)], [0.028, 0.026, 0.012].map((x) => x * S), FACE, { seg: 6, sub: 1, gloss: 0.15 }); }
      b.snow = 0.16;
    }
    // Head, thrust forward from the hump.
    const to = clamp(wrapPi(Math.atan2(this.target.pos[0] - this.x, this.target.d - this.d) - this.a), -0.9, 0.9) * (1 - eat), nod = -0.35 * this.roar + (eat ? -0.25 + 0.2 * this.mouth : 0);
    let hf = add(mul(F, Math.cos(to)), mul(R, Math.sin(to))); const hs = cross(hf, U); hf = rotate(hf, hs, -nod); const hu = cross(hs, hf);
    const c = add(add(neck, mul(hf, 0.23 * S)), mul(hu, 0.22 * S)), H = (f, s, u) => mad(mad(mad(c, hf, f * S), hs, s * S), hu, u * S), m = this.mouth;
    b.special = 0.075;
    b.tube([H(-0.09, 0, -0.19), H(-0.05, 0, 0), H(-0.05, 0, 0.17), H(-0.07, 0, 0.29)], [0.17, 0.215, 0.175, 0.07].map((x) => x * S), FUR, { side: hs, flat: 0.95, sub: 4, seg: 18, gloss: 0 });
    b.special = 0.05; b.tube([H(-0.02, 0, -0.17 - 0.13 * m), H(0.09, 0, -0.20 - 0.15 * m), H(0.15, 0, -0.17 - 0.15 * m)], [0.13, 0.115, 0.07].map((x) => x * S), lerp3(FUR, SHADE, 0.45), { side: hs, flat: 0.6, sub: 3, gloss: 0 }); // jaw
    b.special = 0; b.snow = 0;
    b.tube([H(0.09, 0, 0.15), H(0.135, 0, 0.05), H(0.17, 0, -0.045)], [0.115, 0.135, 0.105].map((x) => x * S), FACE, { side: hs, flat: 0.52, sub: 3, gloss: 0.2 });
    b.tube([H(0.155, -0.14, 0.095), H(0.215, 0, 0.12), H(0.155, 0.14, 0.095)], [0.032, 0.046, 0.032].map((x) => x * S), lerp3(FACE, DARK, 0.5), { gloss: 0.1 }); // brow
    b.ball(H(0.245, 0, 0.0), 0.047 * S, DARK, 0.4, [1.2, 0.8, 1]);
    b.tube([H(0.12, 0, -0.06), H(0.13, 0, -0.10 - 0.12 * m)], [0.105 * S, 0.10 * S], [0.10, 0.02, 0.06], { side: hs, flat: 0.75, sub: 1, gloss: 0.5 }); // gullet
    for (const s of [-1, 1]) {
      b.ball(H(0.184, s * 0.068, 0.060), 0.044 * S, DARK, 0.2); // dark sockets make the glow read by day
      b.special = GLOW; b.ball(H(0.204, s * 0.067, 0.063), 0.033 * S, EYE); b.special = 0;
      b.ball(H(0.230, s * 0.065, 0.063), 0.011 * S, [0.01, 0.02, 0.05], 1);
      b.ball(H(-0.05, s * 0.215, 0.05), 0.055 * S, FACE, 0.1, [0.6, 1.1, 0.9]);
    }
    for (let k = -2; k <= 2; k++) {
      const s = k * 0.036, big = Math.abs(k) === 2 ? 1.8 : 1, W = [0.93, 0.90, 0.78], f = 0.215 - Math.abs(k) * 0.017;
      b.tube([H(f, s, -0.070), H(f, s, -0.070 - 0.035 * big)], [0.017 * S, 0.007 * S], W, { seg: 6, sub: 1, gloss: 0.6 });
      b.tube([H(f - 0.02, s, -0.125 - 0.16 * m), H(f - 0.02, s, -0.125 - 0.16 * m + 0.032 * big)], [0.017 * S, 0.007 * S], W, { seg: 6, sub: 1, gloss: 0.6 });
    }
    return b;
  }
}
