// Riding, air, grinding and crashing for both snowboard and skis.
// Heading 0 points straight down the mountain (-z); positive turns right (+x).
import { clamp, mix, ss, ease, wrapPi, rand, add, mul, mad, dot, cross, norm, len, rotate, flat, lerp3 } from './math.js';
import { SEG } from './world.js';
import { pose } from './body.js';
import { Ragdoll } from './ragdoll.js';
import { perksOf } from './gear.js';

/** Getting up again, in seconds: the earliest, when you have to, the speed that counts as settled, how long nothing can hurt you, and how long the push back up to speed lasts. */
export const CRASH = { min: 0.85, max: 1.05, slow: 6, safe: 1.2, push: 1.2 };
const G = 14, GAIR = 12.5, PI = Math.PI, UP = [0, 1, 0];

export const GRABS = {
  snowboard: ['Indy', 'Melon', 'Mute', 'Method', 'Stalefish', 'Tail grab'],
  ski: ['Mute grab', 'Safety grab', 'Japan air', 'Daffy', 'Spread eagle', 'Tail grab'],
};
// Snowboard: slower edge changes, deep arcs. Skis: snappy, faster in a tuck, less forgiving sideways.
const FEEL = {
  snowboard: { edge: 5.0, turn: 1.62, grip: 4.6, drag: 0.0083, tuck: 0.0042, lean: 0.95, pop: 5.9 },
  ski: { edge: 10.5, turn: 1.92, grip: 8.5, drag: 0.0079, tuck: 0.0036, lean: 0.72, pop: 5.3 },
};

export class Rider {
  constructor(world, emit) {
    this.world = world;
    this.emit = emit;
    this.mode = 'snowboard';
    this.reset(0);
  }

  reset(d = 0) {
    const x = this.world.lane(d, 0);
    this.pos = [x, this.world.ground(x, d), -d];
    this.vel = [0, -2, -7];
    this.vy = -2;
    this.heading = 0;
    Object.assign(this, {
      state: 'ride', t: 0, steer: 0, lean: 0, crouch: 0.2, squash: 0, tuck: 0, brake: 0, slip: 0, ice: 0,
      spin: 0, spinV: 0, flip: 0, flipV: 0, tilt: 0, corked: false, airT: 0, ttl: 0, apex: 0, launchY: 0, flipHeld: 0, steerHeld: 0, trickable: false, popped: false,
      grab: -1, grabK: 0, grabs: {}, stance: 0, fakie: false, fakieT: 0, boost: 0, push: 0, safe: 2.5, bal: 0, balV: 0, rail: null, railT: 0, grindYaw: 0, rag: null, gear: null, white: 0, show: true, seatK: 0,
    });
    this.n = this.world.normal(x, d);
    this.frame(0);
  }
  /** On a chair or resting: zen.js moves the rider, and nothing can hurt them. */
  get calm() { return this.state === 'lift' || this.state === 'rest'; }
  get d() { return -this.pos[2]; }
  get speed() { return len(this.vel); }
  /** What the skis or board under these feet add. Read from the look every time, so a change of gear counts at once. */
  get perks() { const kind = this.mode === 'ski' ? 'ski' : 'board'; return perksOf(kind, this.look?.[kind]); }
  get air() { return this.state === 'air' ? Math.max(0, this.pos[1] - this.world.height(this.pos[0], this.d)) : 0; }

  step(h, inp) {
    this.t += h;
    if (this.calm) { this.safe = 2.5; return; }
    this.safe = Math.max(0, this.safe - h);
    this.boost = Math.max(0, this.boost - h);
    this.push = Math.max(0, this.push - h);
    if (this.state === 'ride') this.ride(h, inp);
    else if (this.state === 'air') this.fly(h, inp);
    else if (this.state === 'grind') this.grind(h, inp);
    else if (this.state === 'wipe') this.tumble(h);
    if (this.state !== 'wipe' && this.state !== 'caught') this.collide();
  }

  ride(h, inp) {
    const w = this.world, k = FEEL[this.mode], p = this.perks, x = this.pos[0], d = this.d, row = w.row(d);
    const n = (this.n = w.normal(x, d));
    this.ice = row.ice;
    this.steer += (inp.steer - this.steer) * ease(k.edge * (1 + p.carve), h);
    const v0 = this.speed;

    // The board wants to run down the fall line; the banks of the valley steer you home.
    const down = Math.atan2(n[0], -n[2]), run = Math.atan2(w.center(d + 4) - w.center(d - 4), 8), home = mix(run, down, clamp(Math.hypot(n[0], n[2]) * 2));
    const off = Math.abs(x - row.c) - row.width;
    this.heading += (this.steer * k.turn * (1 + p.carve) * (inp.brake ? 1.35 : 1) / (1 + v0 * 0.011) + clamp(wrapPi(home - this.heading), -1, 1) * (Math.abs(inp.steer) > 0.1 ? 0.35 : 1.25)) * h;
    if (off > 4) this.heading += wrapPi((x > row.c ? -0.75 : 0.75) + run - this.heading) * clamp(off / 26) * 2.4 * h;
    this.heading = run + clamp(wrapPi(this.heading - run), -1.25, 1.25);

    const f = flat([Math.sin(this.heading), 0, -Math.cos(this.heading)], n), s = cross(f, n);
    let vf = dot(this.vel, f), vs = dot(this.vel, s);
    // Edges turn sideways motion into forward motion and throw the rest away as spray.
    const grip = k.grip * (1 + p.carve) * mix(1, 0.38, row.ice) * (inp.brake ? 0.55 : 1), before = Math.hypot(vf, vs);
    vs *= Math.exp(-grip * h);
    vf += (before - Math.hypot(vf, vs)) * 0.82 * (vf < 0 ? -1 : 1);
    this.slip = Math.abs(vs);
    this.tuck += ((inp.tuck ? 1 : 0) - this.tuck) * ease(6, h);
    this.brake += ((inp.brake ? 1 : 0) - this.brake) * ease(7, h);
    // Top speed goes with one over the root of the drag, so +8% speed takes a square. Snow is deep off the edges of the run, half as deep
    // in the middle where nobody grooms, and never on ice.
    const deep = Math.max(ss(-0.45 * row.width, 0, off), 0.5 * (1 - row.groom)) * (1 - row.ice), glide = (1 + p.speed) * (1 + p.powder * deep);
    const drag = mix(k.drag, k.tuck, this.tuck) * (this.boost > 0 ? 0.55 : 1) / (glide * glide);
    vf += (-G * f[1] - G * mix(0.05, 0.015, row.ice) - drag * vf * vf - this.slip * 0.25) * h;
    vs += -G * s[1] * 0.3 * h;
    if (this.boost > 0) vf += 6.5 * h;
    if (this.push > 0 && vf < 16) vf += 6 * Math.min(this.push / CRASH.push, 1) * h; // back up to speed after a crash, fading out
    if (inp.brake) vf -= Math.min(12 * h, Math.max(vf - 5, 0));
    if (vf < 5) vf += 6 * h;
    this.vel = add(mul(f, vf), mul(s, vs));

    // Stay on the snow unless it falls away faster than legs can follow.
    const nx = x + this.vel[0] * h, nd = d - this.vel[2] * h, gy = w.ground(nx, nd), kick = w.onKicker, need = (gy - this.pos[1]) / h;
    if (gy - this.pos[1] > 0.45 && kick && this.safe <= 0) return this.wipe('Clipped the kicker');
    if (inp.jump) {
      inp.jump = false;
      this.vel[1] = Math.max(this.vy, this.vel[1]) + k.pop * Math.sqrt(1 + p.pop) + this.tuck * 0.5; // height goes with the square of this
      this.popped = true;
      return this.launch('ollie');
    }
    if (need < this.vy - (GAIR + 9) * h) {
      this.vel[1] = this.vy;
      this.popped = false;
      return this.launch(this.wasKick ? 'kicker' : 'natural');
    }
    this.wasKick = !!kick;
    const rise = need - this.vy;
    if (rise > 0.35) this.squash = Math.min(1, this.squash + rise * 0.05);
    this.vy = clamp(need, this.vy - 3, this.vy + 1.8);
    this.pos = [nx, gy, -nd];
    this.fakieT += h;
    if (this.fakie && this.fakieT > 2.6) this.fakie = false; // swing back to the natural stance
    this.tryRail();
  }

  launch(from) {
    this.state = 'air';
    this.from = from;
    Object.assign(this, { airT: 0, launchY: this.pos[1], apex: 0, spin: 0, spinV: this.steer * 1.2, flip: 0, flipV: 0, tilt: 0, corked: false, grab: -1, grabK: 0, grabs: {}, flipHeld: 1, steerHeld: 1, tookFakie: this.fakie });
    this.ttl = this.predict();
    this.trickable = this.ttl > 0.62;
    this.emit('launch', { from, ttl: this.ttl });
  }

  /** Seconds until this ballistic arc meets the snow. */
  predict() {
    const p = [...this.pos], v = [...this.vel], h = 0.05;
    for (let t = 0; t < 6; t += h) {
      v[1] -= GAIR * h;
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
      if (p[1] <= this.world.ground(p[0], -p[2])) return t;
    }
    return 6;
  }

  fly(h, inp) {
    this.airT += h;
    this.vel[1] -= GAIR * h;
    this.vel[0] += inp.steer * (this.trickable ? 1.2 : 5) * h;
    this.pos = mad(this.pos, this.vel, h);
    this.steer *= Math.exp(-4 * h);
    this.slip = 0;
    this.tuck *= Math.exp(-5 * h);
    this.brake *= Math.exp(-5 * h);

    // Held keys from the run-in do not start a trick by themselves.
    if (!inp.flip) this.flipHeld = 0;
    if (!inp.steer || this.airT > 0.22) this.steerHeld = 0;
    const flipIn = this.trickable && !this.flipHeld ? inp.flip : 0, cork = this.trickable ? inp.cork : 0;
    const spinIn = this.trickable && !this.steerHeld ? clamp(inp.steer + cork, -1, 1) : 0;
    if (spinIn) this.spinV += (spinIn * 8.2 * (1 + this.perks.pop) - this.spinV) * ease(9, h);
    else { // let go: drift to the nearest clean half turn
      const to = Math.round((this.spin + this.spinV * 0.10) / PI) * PI;
      this.spinV += (clamp((to - this.spin) * 9, -7, 7) - this.spinV) * ease(14, h);
    }
    if (flipIn) this.flipV += (flipIn * 6.4 - this.flipV) * ease(9, h);
    else {
      const to = Math.round((this.flip + this.flipV * 0.22) / (2 * PI)) * 2 * PI;
      this.flipV += (clamp((to - this.flip) * 8, -5.6, 5.6) - this.flipV) * ease(14, h);
    }
    if (cork && this.ttl > 0.35) this.tilt += (cork * 1.9 - this.tilt) * ease(5, h);
    else this.tilt *= Math.exp(-6.5 * h);
    if (Math.abs(this.tilt) > 1.15) this.corked = true;
    this.spin += this.spinV * h;
    this.flip += this.flipV * h;
    if (inp.grab >= 0 && this.airT > 0.12) { if (this.grabK < 0.15) this.grab = inp.grab; this.grabK += (1 - this.grabK) * ease(11, h); } else this.grabK *= Math.exp(-10 * h);
    if (this.grabK > 0.6) this.grabs[this.grab] = (this.grabs[this.grab] || 0) + h;

    const x = this.pos[0], d = this.d, gy = this.world.ground(x, d);
    this.apex = Math.max(this.apex, this.pos[1] - gy);
    this.ttl = Math.max(0, this.ttl - h);
    if (this.tryRail()) return;
    if (this.pos[1] <= gy) { this.pos[1] = gy; this.land(); }
  }

  land() {
    const n = (this.n = this.world.normal(this.pos[0], this.d)), vn = -dot(this.vel, n);
    const travel = Math.atan2(this.vel[0], -this.vel[2]), yaw = wrapPi(this.heading + this.spin - travel);
    const eSpin = Math.abs(yaw - Math.round(yaw / PI) * PI), eFlip = Math.abs(wrapPi(this.flip)), eTilt = Math.abs(this.tilt);
    const info = {
      airT: this.airT, height: this.apex, from: this.from, impact: vn, spin: Math.round(Math.abs(this.spin) / PI) * 180, dir: Math.sign(this.spin),
      flips: Math.round(this.flip / (2 * PI)), corked: this.corked, fakie: this.tookFakie, grabs: { ...this.grabs }, drop: this.launchY - this.pos[1],
      clean: eSpin < 0.42 && eFlip < 0.42 && eTilt < 0.35 && this.grabK < 0.5,
    };
    if (this.airT > 0.5 && (eSpin > 1.0 || eFlip > 0.95 || eTilt > 0.85))
      return this.wipe(eFlip > 0.95 ? (this.flip > 0 ? 'Under-rotated: nose first' : 'Landed on your back') : eTilt > 0.85 ? 'Still inverted' : 'Landed sideways');
    if (vn > 21) return this.wipe('Landed too flat');
    this.vel = mad(this.vel, n, vn);
    this.vy = this.vel[1];
    this.settle();
    this.fakieT = 0;
    this.heading = travel;
    this.state = 'ride';
    this.wasKick = false;
    this.squash = Math.min(1, 0.15 + vn / 14);
    this.spin = this.flip = this.tilt = this.grabK = 0;
    this.emit('land', info);
  }

  /** Fold the finished spin into the stance; an odd number of half turns means riding switch. */
  settle() {
    if (Math.round(this.spin / PI) % 2) this.fakie = !this.fakie;
    this.stance = wrapPi(this.stance + this.spin);
    this.spin = this.spinV = 0;
  }

  tryRail() {
    const x = this.pos[0], d = this.d, i = Math.floor(d / SEG);
    for (let s = i - 1; s <= i; s++)
      for (const f of this.world.features(s)) {
        if (f.type !== 'rail' || d < f.d || d > f.d + f.len - 1 || Math.abs(x - f.x) > 1.0) continue;
        const y = this.world.railY(f, d), up = this.pos[1] - y;
        if (this.state === 'air' ? up > 0.25 || up < -0.75 || this.vel[1] > 2 : d > f.d + 1.6) continue;
        if (this.state === 'air' && Math.abs(wrapPi(this.flip)) > 0.9) continue;
        const half = Math.round(this.spin / (PI / 2)), side = this.mode === 'ski' || half % 2 !== 0 || Math.abs(this.steer) > 0.5;
        Object.assign(this, { state: 'grind', rail: f, railT: 0, bal: rand(-0.12, 0.12), balV: 0, grabK: 0, tilt: 0, flip: 0, flipV: 0 });
        this.railV = Math.max(Math.hypot(this.vel[0], this.vel[2]), 9);
        this.railSpin = this.spin;
        this.settle();
        this.grindYaw = side ? (this.steer < 0 || this.spin < 0 ? -PI / 2 : PI / 2) : 0;
        this.grindName = side ? (this.mode === 'ski' ? 'Rail slide' : 'Boardslide') : '50-50';
        this.emit('grindOn', { rail: f });
        return true;
      }
    return false;
  }

  grind(h, inp) {
    const f = this.rail, d = this.d + this.railV * h, slope = (f.y1 - f.y0) / f.len;
    this.railT += h;
    this.railV += (-slope * G * 0.7 - 1.2) * h;
    this.steer += (inp.steer - this.steer) * ease(9, h);
    // An upside-down pendulum: lean against the fall.
    this.balV += (this.bal * 7.5 + Math.sin(this.t * 2.3) * 0.9 + inp.steer * 10 - this.balV * 1.6) * h;
    this.bal += this.balV * h;
    this.pos = [this.pos[0] + (f.x - this.pos[0]) * ease(16, h), this.world.railY(f, d), -d];
    this.vel = [0, slope * this.railV, -this.railV];
    this.vy = this.vel[1];
    this.heading = 0;
    if (Math.abs(this.bal) > 1) { this.emit('grindOff', { time: this.railT, name: this.grindName, fell: true }); return this.wipe('Lost the rail'); }
    const end = d >= f.d + f.len;
    if (end || inp.jump) {
      const e = { time: this.railT, name: this.grindName, spin: Math.round(Math.abs(this.railSpin) / PI) * 180 };
      this.vel[1] += inp.jump ? FEEL[this.mode].pop * Math.sqrt(1 + this.perks.pop) : 1.6;
      inp.jump = false;
      this.popped = true;
      const yaw = this.grindYaw;
      this.launch('rail');
      this.spin = yaw * 0.9;
      this.rail = null;
      this.emit('grindOff', e);
    }
  }

  collide() {
    if (this.safe > 0) return;
    const x = this.pos[0], d = this.d, y = this.pos[1], v = this.speed;
    for (const p of this.world.around(d, 5, 5)) {
      const dx = x - p.x, dd = d - p.d, q = p.box ? p.r + Math.hypot(Math.max(Math.abs(dx) - p.box, 0), Math.max(Math.abs(dd) - p.box, 0)) : Math.hypot(dx, dd); // round, or a square building
      if (q > p.r + 1.6) continue;
      p.gy ??= this.world.height(p.x, p.d);
      if (y > p.gy + p.top * 0.92) continue;
      if (q < p.r + 0.34) {
        if (v > 8) return this.wipe({ sign: 'Read the trail sign up close', lodge: 'Straight into the lodge', shop: 'Shoplifted a whole wall' }[p.type] ?? { p: 'Hugged a pine', s: 'Met a dead tree', r: 'Kissed a boulder', c: 'Nobody home', t: 'Lift tower, padded' }[p.type[0]]);
        this.pos[0] += (dx / (q || 1)) * 0.2; this.vel = mul(this.vel, 0.8);
      } else if (v > 15 && !p.shaved && dd > 0) { p.shaved = true; this.emit('shave', { type: p.type }); }
    }
  }

  // --- Crashing ---
  wipe(reason, vel = this.vel) {
    if (this.state === 'wipe') return;
    const j = pose(this, this.t), back = -dot(vel, this.n) > 0 ? mad(vel, this.n, -1.35 * dot(vel, this.n)) : vel;
    this.rag = new Ragdoll(this.world, j, this.pos, back, this.mode, clamp(this.speed / 14, 0.5, 2));
    this.vel = [...vel];
    this.state = 'wipe';
    this.wipeT = 0;
    this.white = 0;
    this.emit('wipe', { reason, speed: len(vel) });
  }
  tumble(h) {
    this.wipeT += h;
    this.rag.step(h);
    this.pos = this.rag.center();
    this.vel = this.rag.velocity();
    this.white = Math.min(0.5, this.white + h * 0.5);
    if (this.wipeT > CRASH.min && (this.speed < CRASH.slow || this.wipeT > CRASH.max)) this.recover();
  }
  recover() {
    const w = this.world, d = Math.max(this.d, 0), c = w.row(d), x0 = clamp(this.pos[0], c.c - c.width, c.c + c.width), side = w.lane(d, 0) > x0 ? 1 : -1;
    // The nearest spot with an open run in front of it, towards the lane first. The lane itself is always free of trunks and rocks.
    let x = w.lane(d, 0);
    for (let k = 0; k < 30; k++) {
      const q = x0 + side * Math.ceil(k / 2) * (k % 2 ? 1.5 : -1.5);
      if (Math.abs(q - c.c) <= c.width && w.open(q, d, 22)) { x = q; break; }
    }
    const { white } = this;
    this.place(x, d, clamp(this.speed, 8, 11));
    Object.assign(this, { white, safe: CRASH.safe, push: CRASH.push, crouch: 0.8, squash: 0.7 });
    this.emit('up', {});
  }
  /** Stand at (x, d), riding down the run at this speed. */
  place(x, d, speed) {
    const w = this.world;
    this.reset(d);
    this.pos = [x, w.ground(x, d), -d];
    this.n = w.normal(x, d);
    this.heading = Math.atan2(w.center(d + 4) - w.center(d - 4), 8);
    this.vel = mul(flat([Math.sin(this.heading), 0, -Math.cos(this.heading)], this.n), speed);
    this.vy = this.vel[1];
    this.frame(0);
  }

  /** Smooth the pose and rebuild the orientation frame once per rendered frame. */
  animate(dt, inp) {
    const k = FEEL[this.mode], air = this.state === 'air';
    if (air) this.ttl = this.predict();
    this.squash *= Math.exp(-4.5 * dt);
    this.white *= Math.exp(-0.45 * dt);
    if (this.calm) return;
    const reach = air ? ss(0.30, 0.02, this.ttl) : 0; // legs extend for the landing
    let c = 0.30 + 0.55 * this.tuck + 0.35 * this.brake + 0.30 * Math.abs(this.steer);
    if (air) c = mix(0.42 + 0.30 * clamp(Math.abs(this.spinV) / 8 + Math.abs(this.flipV) / 6) + 0.45 * this.grabK, 0.15, reach * (1 - this.grabK));
    if (this.state === 'grind') c = 0.5 + 0.12 * Math.sin(this.t * 7);
    this.crouch += (clamp(c + this.squash) - this.crouch) * ease(this.squash > 0.3 ? 22 : 9, dt);
    const lean = this.state === 'ride' ? this.steer * k.lean * clamp(this.speed / 13, 0.25, 1) : this.state === 'grind' ? this.bal * 0.5 : 0;
    this.lean += (lean - this.lean) * ease(9, dt);
    const st = this.fakie ? Math.sign(this.stance || 1) * PI : 0;
    if (!air) this.stance += (st - this.stance) * ease(7, dt);
    this.gyaw = (this.gyaw || 0) + ((this.state === 'grind' ? this.grindYaw : 0) - (this.gyaw || 0)) * ease(air ? 100 : 13, dt);
    this.frame(dt);
  }
  frame(dt) {
    // Travel frame, then lean, then (in the air) flip about the side axis, cork about travel, spin about the body.
    const nT = this.state === 'air' ? norm(lerp3(UP, this.n, 0.35)) : this.state === 'grind' ? UP : this.n;
    this.up = dt && this.up ? norm(lerp3(this.up, nT, ease(this.state === 'ride' ? 22 : 5, dt))) : nT;
    const F0 = flat([Math.sin(this.heading), 0, -Math.cos(this.heading)], this.up), U0 = rotate(this.up, F0, this.lean), R0 = cross(F0, U0);
    const skid = this.state === 'ride' ? this.brake * (this.mode === 'ski' ? 0.95 : 1.25) * (this.steer < -0.05 ? -1 : 1) : 0;
    const yaw = this.spin + this.stance + skid + (this.gyaw || 0) + (this.state === 'ride' ? this.steer * 0.16 : 0);
    let F = add(mul(F0, Math.cos(yaw)), mul(R0, Math.sin(yaw))), U = U0;
    F = rotate(F, F0, this.tilt); U = rotate(U, F0, this.tilt);
    F = rotate(F, R0, -this.flip); U = rotate(U, R0, -this.flip);
    this.F = F; this.U = U; this.travel = F0;
    this.edge = (this.lean / 0.9) * Math.cos(this.stance); // which edge the body is over
    this.pivot = this.state === 'air' ? add(mul(U0, 0.95), mul(U, -0.95)) : [0, 0, 0]; // rotate about the hips, not the board
  }
}
