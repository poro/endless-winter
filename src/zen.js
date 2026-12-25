// Quiet moments: chairlift rides to the top terminal, and rests that take in the view.
// While one is on, this file moves the rider (rider.calm) and tells the camera where to look.
import { SEG } from './world.js';
import { ropeAt, CRUISE, EXPRESS } from './lifts.js';
import { SEAT, Builder } from './models.js';
import { add, mul, mad, cross, norm, flat, lerp3, wrapPi, mix, clamp, ss, ease, rotate, quat, slerp, unquat, frameMatrix } from './math.js';

const UP = [0, 1, 0], NEAR = 45, STAND = 0.5; // metres to a chair you can glide to; height of a waiting seat
const VISTA = 9;                               // seconds at the top before the ride goes on by itself
const cubic = (a, va, b, vb, T, s) => { const q = s * s, c = q * s; return (2 * c - 3 * q + 1) * a + (c - 2 * q + s) * T * va + (3 * q - 2 * c) * b + (c - q) * T * vb; };

/** The chair around someone sitting at pos and facing A. */
export function seatAt(pos, U, A) { return { pos: mad(pos, U, SEAT), matrix: frameMatrix(cross(A, U), U, A) }; }

export class Zen {
  /** on: board(line), rest(line or null), ride(summit: dropping in from the top of a lift), clack(), land(p, k), veil(shown), moved(), drop() (hopping off or riding on, by choice), terrain() (is the snow here built?). */
  constructor(world, rider, chairs, hazards, cam, input, on) {
    Object.assign(this, { world, rider, chairs, hazards, cam, input, on });
    this.winch = new Builder(200);
    this.clear();
  }
  clear() {
    Object.assign(this, { phase: 'ride', t: 0, line: null, u: 0, drop: 0, seat: null, armed: 0, wait: false, bail: false, vista: false, cool: 0, level: 0, swing: 0, swingV: 0, look: null, idle: 0, side: 0, sit: 0 });
    this.chairs.want = CRUISE;
    this.input?.look(false);
  }
  /** 'ride', 'boarding', 'lift', 'unloading' or 'rest'. */
  get state() { return this.phase === 'whisk' ? 'boarding' : this.phase; }
  get active() { return this.phase !== 'ride'; }
  get liftName() { return this.active && this.line && !(this.phase === 'rest' && !this.vista) ? this.line.name : null; }
  /** 0 at the base terminal, 1 at the top. */
  get progress() { return this.line && this.active ? clamp((this.line.base - this.rider.d) / (this.line.base - this.line.top)) : 0; }

  // --- Starting and stopping ---
  /** The line whose ride is closest, and where to get on: { line, d }. */
  choose() {
    const d = this.rider.d, k0 = Math.floor(d / this.world.zlen);
    let best = null, cost = 1e9;
    for (let k = k0 - 9; k <= k0 + 9; k++) {
      const line = this.world.line(k);
      if (!line) continue;
      const at = clamp(d, line.top + 2.2 * SEG, line.base - 6), c = Math.abs(at - d);
      if (c < cost) { cost = c; best = { line, d: at }; }
    }
    return best;
  }
  /** Head for a chair now, or as soon as the rider is back on the snow. Returns whether a ride is on its way. */
  startLift(pad = null) {
    if (this.phase === 'rest') this.release(3);
    if (this.active) return true;
    const r = this.rider;
    if (r.state !== 'ride') return (this.wait = true);
    const go = pad || this.choose();
    this.wait = false; this.armed = 0;
    if (!go) return false;
    this.line = go.line; this.bail = this.vista = false;
    this.hazards.calm();
    this.hold();
    if (Math.abs(go.d - r.d) > NEAR) { this.phase = 'whisk'; this.goal = go.d; this.moved = false; this.on.veil(true); } else this.glide(go.d);
    this.on.board(this.line);
    return true;
  }
  /** Take the rider out of the physics. */
  hold() {
    const r = this.rider;
    Object.assign(r, { state: 'lift', grab: -1, grabK: 0, slip: 0, spinV: 0, spin: 0, flip: 0, tilt: 0, boost: 0, seatK: 0 });
    this.v0 = [...r.vel]; this.p0 = [...r.pos]; this.q0 = quat(r.F, r.U);
    this.t = 0; this.idle = 9;
    this.side = this.sit = 0;
    this.look = { az: Math.PI, el: 0.2, dist: innerWidth < innerHeight ? 7.6 : 6.4 };
    this.input.look(true); this.input.consumeJump();
  }
  /** Pick the chair that reaches the rider just as they reach the rope. */
  glide(d) {
    const r = this.rider, l = this.line, n = l.towers.length - 1, v = Math.max(-this.v0[2], 0), x = ropeAt(this.world, l, clamp((d - l.top) / SEG, 0, n))[0];
    this.T = clamp(Math.hypot(x - r.pos[0], d - r.d) / 10 + v * 0.03, 1.8, 4.6);
    const ahead = Math.max(d, Math.min(r.d + v * this.T * 0.33, l.base - 3)), rate = this.chairs.rate;
    let u = this.chairs.nearest((ahead - l.top) / SEG + rate * this.T);
    while (u - rate * this.T > n - 0.04) u -= 1 / 3;
    while (u - rate * this.T < 0.6) u += 1 / 3;
    this.u0 = u + this.chairs.phase; this.u = u; this.seat = null;
    this.phase = 'boarding'; this.t = 0;
    this.p0 = [...r.pos]; this.q0 = quat(r.F, r.U);
  }
  startRest() {
    const r = this.rider;
    if (this.active || r.state !== 'ride') return this.phase === 'rest';
    this.line = null; this.seat = null; // the empty chair from a just-finished lift ride goes with its line
    this.hazards.calm();
    this.hold();
    this.settle(false);
    this.dir = norm([r.vel[0], 0, r.vel[2]]); this.v = Math.hypot(r.vel[0], r.vel[2]);
    return true;
  }
  settle(vista) {
    this.phase = 'rest'; this.vista = vista; this.t = 0; this.v = 0; this.rider.state = 'rest'; this.rider.seatK = 0; this.q0 = quat(this.rider.F, this.rider.U); this.idle = 9;
    this.on.rest(vista ? this.line : null);
  }
  /** Hop off the chair, or end a rest. Works at any point; while still boarding it waits for the seat. */
  dropIn() {
    this.on.drop();
    if (this.phase === 'whisk' || this.phase === 'boarding') this.bail = true;
    else if (this.phase === 'lift') this.unload(false);
    else if (this.phase === 'unloading') this.vista = false;
    else if (this.phase === 'rest') this.release(5);
    this.wait = false;
    return this.phase !== 'ride';
  }
  unload(vista) {
    const r = this.rider;
    this.phase = 'unloading'; this.vista = vista; this.t = 0; this.p0 = [...r.pos]; this.q0 = quat(r.F, r.U);
    this.to = this.landing();
    this.T = 1.0 + 0.055 * Math.max(this.p0[1] - this.to[1], 0);
    this.chairs.want = CRUISE;
  }
  /** Clear snow beside the rope, on the side of the open run. */
  landing() {
    const w = this.world, x0 = this.rider.pos[0], d0 = this.rider.d, side = w.center(d0) > x0 ? 1 : -1;
    let spot = null;
    for (let k = 0; k < 24 && !spot; k++) {
      const x = x0 + side * (4.5 + (k % 8) * 1.5), d = d0 + 3 + Math.floor(k / 8) * 5;
      const hit = w.around(d, 4, 14).some((p) => Math.abs(p.x - x) < p.r + 1.5 && p.d > d - 3 && p.d < d + 12) || [0, 1].some((i) => w.features(Math.floor(d / SEG) + i).some((f) => f.type !== 'cliff' && f.type !== 'lip' && Math.abs(f.x - x) < 4 && f.d > d - 3 && f.d - (f.len || 0) < d + 6));
      if (!hit) spot = [x, w.ground(x, d), -d];
    }
    return spot || [x0 + side * 5, w.ground(x0 + side * 5, d0 + 3), -d0 - 3];
  }
  /** Hand the rider back to the physics, pointing down the hill. */
  release(speed) {
    const summit = this.phase === 'rest' && this.vista && speed > 3; // 3: straight onto another chair
    const r = this.rider, F = r.F, turn = Math.atan2(F[0], -F[2]), { pos, crouch, white } = r;
    r.reset(r.d);
    r.pos = pos; r.pos[1] = this.world.ground(pos[0], r.d);
    r.n = this.world.normal(pos[0], r.d);
    r.vel = mul(flat([0, 0, -1], r.n), speed); r.vy = r.vel[1];
    Object.assign(r, { crouch, white, stance: turn, safe: 2.5 });
    r.frame(0);
    this.phase = 'ride'; this.look = null; this.cool = 5; this.chairs.want = CRUISE;
    this.input.look(false); this.input.consumeJump();
    this.on.ride(summit);
  }

  /** L was pressed on the snow. A moment's grace: if the rider takes off, it was the start of a grab. */
  arm() { this.armed = 0.16; }

  // --- Every frame ---
  /** auto: the autopilot is riding, so loading zones leave it alone. */
  step(dt, auto) {
    const r = this.rider, was = this.level;
    this.t += dt; this.cool -= dt;
    this.level = clamp(was + (this.active ? 0.55 : -0.7) * dt);
    if (!this.active) {
      if (this.armed > 0) { if (r.state !== 'ride') this.armed = 0; else if ((this.armed -= dt) <= 0) this.startLift(); }
      if (this.wait && r.state === 'ride') this.startLift();
      if (!auto && this.cool <= 0 && r.state === 'ride' && !this.active) for (const p of this.world.pads(Math.floor(r.d / this.world.zlen))) if (Math.hypot(r.pos[0] - p.x, r.d - p.d) < p.r) this.startLift(p);
    } else {
      if (this.input.jumped) { this.input.consumeJump(); this.dropIn(); }
      const from = r.pos;
      this[this.phase](dt);
      if (r.calm && dt > 0) { const v = mul(add(r.pos, mul(from, -1)), 1 / dt); r.vel = Math.hypot(...v) < 60 ? v : [0, 0, 0]; }
      if (this.look) this.pan(dt);
    }
    if (this.seat) this.hang(dt);
  }
  pan(dt) {
    const g = this.input.scenic, l = this.look;
    if (g && (g.dx || g.dy)) { l.az += g.dx * 0.005; l.el += g.dy * 0.004; g.dx = g.dy = 0; this.idle = 0; }
    this.idle += dt;
    const k = ss(2.5, 7, this.idle);
    if (this.phase === 'rest' || this.phase === 'unloading' && this.vista) l.az += wrapPi(Math.PI + 0.6 * Math.sin(this.t * 0.13) - l.az) * ease(0.7 * k, dt); // look down the valley
    else l.az += 0.075 * dt * k;
    l.el = clamp(l.el + ((this.phase === 'rest' ? 0.24 : 0.17 + 0.09 * Math.sin(this.t * 0.11)) - l.el) * ease(0.5 * k, dt), -0.2, 1.0);
  }

  /** Too far to glide: slow down, let the snow close in and open again by the lift. */
  whisk(dt) {
    const r = this.rider, w = this.world;
    if (!this.moved) {
      this.v0 = mul(this.v0, Math.exp(-1.6 * dt));
      const x = r.pos[0] + this.v0[0] * dt, d = r.d - this.v0[2] * dt;
      r.pos = [x, w.ground(x, d), -d];
      this.stand(w.normal(x, d), r.F, 6, dt);
      if (this.t < 0.75) return;
      this.moved = true; this.t = 0;
      const nd = this.goal - 16, nx = ropeAt(w, this.line, clamp((nd - this.line.top) / SEG, 0, this.line.towers.length - 1))[0] + (w.center(nd) > this.line.towers[0].x ? 1 : -1) * 5;
      r.pos = [nx, w.ground(nx, nd), -nd]; this.v0 = [0, -2, -5];
      r.n = w.normal(nx, nd); r.up = r.n; r.F = flat([0, 0, -1], r.n); r.U = r.n;
      this.cam.off = null; this.cam.floor = undefined;
      this.on.moved();
    } else if (this.on.terrain() || this.t > 6) { this.on.veil(false); this.glide(this.goal); }
  }
  /** Keep the board on the snow while turning towards F. */
  stand(n, F, rate, dt) {
    const r = this.rider, q = slerp(quat(r.F, r.U), quat(flat(F, n), n), ease(rate, dt));
    Object.assign(r, unquat(q)); r.n = n; r.travel = r.F; r.pivot = [0, 0, 0];
    for (const k of ['lean', 'edge', 'steer', 'tuck', 'brake']) r[k] *= Math.exp(-5 * dt);
  }
  /** The frame of someone facing A: a snowboard lies across. */
  turned(A, U) { return this.rider.mode === 'ski' ? A : cross(U, A); }

  boarding(dt) {
    const r = this.rider, w = this.world, l = this.line, rate = this.chairs.rate, s = clamp(this.t / this.T);
    this.u = this.u0 - this.chairs.phase;
    const at = ropeAt(w, l, this.u - rate * (this.T - Math.min(this.t, this.T)));
    const x = cubic(this.p0[0], this.v0[0], at[0], 0, this.T, s), d = cubic(-this.p0[2], -this.v0[2], -at[2], -rate * SEG, this.T, s);
    r.pos = [x, w.ground(x, d), -d];
    this.stand(w.normal(x, d), s > 0.45 ? this.turned([0, 0, 1], UP) : [this.v0[0] * 0.5 + (at[0] - x) * 0.4, 0, -6], 5, dt);
    r.crouch = mix(r.crouch, 0.25 + 0.35 * ss(0.6, 1, s), ease(6, dt)); r.brake = s < 0.4 ? 0.5 * Math.sin(s * 7.8) : 0;
    this.seat ??= { a: 0 };
    this.low = ss(0, 0.8, s);
    if (s < 1) return;
    this.phase = 'lift'; this.t = 0; this.p0 = [...r.pos]; this.q0 = quat(r.F, r.U);
    this.swingV += 0.45; this.chairs.want = EXPRESS;
    this.on.clack();
  }
  lift(dt) {
    const r = this.rider, k = ss(0, 0.7, this.t), i = Math.ceil(this.u);
    this.u = this.u0 - this.chairs.phase;
    if (Math.ceil(this.u) < i && this.u > 0) { this.swingV += 0.12; this.on.clack(); }
    // The winch lifts the seat to the rope, and lowers it again at the top terminal.
    this.low = Math.max(1 - ss(0.3, 6.5, this.t), ss(0.34, 0.10, this.u));
    this.place();
    const { F, U, pos } = this.seat, G = this.turned(F, U), q = slerp(this.q0, quat(G, U), k), g = this.world.ground(pos[0], -pos[2]);
    Object.assign(r, unquat(q));
    r.travel = r.F; r.n = U; r.pivot = [0, 0, 0]; r.lean = r.edge = r.steer = r.tuck = r.brake = 0;
    this.sit += (this.side - this.sit) * ease(3, dt); // room for company
    r.pos = lerp3([pos[0], g, pos[2]], mad(pos, cross(F, U), this.sit), k); r.seatK = k; r.crouch = mix(r.crouch, 0.3, 0.1);
    if (this.bail && k >= 1) { this.bail = false; this.unload(false); } else if (this.u < 0.08) this.unload(true);
  }
  unloading(dt) {
    const r = this.rider, s = clamp(this.t / this.T), a = this.p0, b = this.to, k = s * (2 - s), h = a[1] - b[1];
    r.pos = [mix(a[0], b[0], k), a[1] - h * s * s + 2.6 * s * (1 - s), mix(a[2], b[2], s)];
    const n = this.world.normal(b[0], -b[2]), q = slerp(this.q0, quat(flat([0, 0, -1], n), n), ss(0.1, 0.95, s));
    Object.assign(r, unquat(q)); r.travel = r.F; r.seatK = 1 - ss(0, 0.4, s); r.crouch = mix(0.55, 0.2, ss(0.4, 1, s));
    if (s < 1) return;
    r.pos = [...b]; r.n = n; r.seatK = 0; r.squash = 0.8;
    this.on.land(b, clamp(h / 12, 0.25, 0.8));
    if (this.vista) this.settle(true); else { this.release(6); r.squash = 0.8; }
  }
  rest(dt) {
    const r = this.rider, w = this.world;
    if (this.v > 0.2) {
      // A hockey stop, cut short by anything solid.
      this.v *= Math.exp(-2.4 * dt);
      const x = r.pos[0] + this.dir[0] * this.v * dt, d = r.d - this.dir[2] * this.v * dt;
      if (w.around(d, 4, 4).some((p) => Math.hypot(p.x - x, p.d - d) < p.r + 0.7)) this.v = 0;
      else { r.pos = [x, w.ground(x, d), -d]; r.brake = clamp(this.v / 8); }
    }
    this.stand(w.normal(r.pos[0], r.d), r.mode === 'ski' ? [-0.92, 0, -0.4] : [-1, 0, -0.12], 3.2, dt);
    r.crouch = mix(r.crouch, 0.08 + 0.03 * Math.sin(this.t * 1.4), ease(2.5, dt));
    if (this.vista && this.t > VISTA) this.release(5);
  }

  // --- The chair ---
  /** Put the seat under the rope at this.u, `low` of the way down to the snow. */
  place() {
    if (!this.line || !this.seat) { this.seat = null; return; }
    const s = this.seat, w = this.world, rope = ropeAt(w, this.line, this.u), up = ropeAt(w, this.line, this.u - 0.2), dn = ropeAt(w, this.line, this.u + 0.2);
    const drop = Math.max(rope[1] - w.ground(rope[0], -rope[2]) - STAND - SEAT, 0) * this.low;
    const A = norm([up[0] - dn[0], 0, up[2] - dn[2]]), R = cross(A, UP), a = s.a + 0.022 * Math.sin(this.chairs.phase * 14), b = 0.02 * Math.sin(this.chairs.phase * 9 + 1);
    s.F = rotate(rotate(A, R, a), A, b); s.U = rotate(rotate(UP, R, a), A, b);
    s.rope = rope; s.top = [rope[0], rope[1] - drop, rope[2]]; s.drop = drop;
    s.pos = mad(s.top, s.U, -SEAT); s.matrix = frameMatrix(cross(s.F, s.U), s.U, s.F);
  }
  hang(dt) {
    if (!this.line) { this.seat = null; return; }
    // A damped pendulum, nudged by towers and by people getting on and off.
    this.swingV += (-this.seat.a * 5.5 - this.swingV * 0.55) * dt; this.seat.a += this.swingV * dt;
    if (this.phase !== 'boarding' && this.phase !== 'lift') {
      // Empty again: rise back to the rope and carry on.
      this.u = this.u0 - this.chairs.phase; this.low *= Math.exp(-1.1 * dt);
      if (this.u <= 0 || this.low < 0.004) { this.seat = null; return; }
    }
    if (this.phase !== 'lift') this.place();
  }
  /** Line from the rope down to a lowered chair, as a body for the renderer, or null. */
  rig() {
    const s = this.seat;
    if (!s?.top || s.drop < 0.05) return null;
    this.winch.clear().tube([[0, 0, 0], mul([0, 1, 0], -s.drop)], [0.022, 0.022], [0.05, 0.055, 0.06], { seg: 5, sub: 1, cap: false });
    return { key: 'winch', builder: this.winch, origin: s.rope, show: true };
  }
}
