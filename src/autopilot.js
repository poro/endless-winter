// Rider AI for the title screen and ?demo: fans out candidate lines, scores them, rides the best.
import { clamp, rand, ss } from './math.js';
import { SEG } from './world.js';

export class Autopilot {
  constructor() { this.reset(); }
  reset() { this.plan = null; this.theta = 0; this.think = 0; this.sway = rand(0, 6); }

  control(r, world, hz, dt) {
    const o = { steer: 0, tuck: false, brake: false, jump: false, flip: 0, cork: 0, grab: -1, look: false };
    if (r.state === 'grind') { this.plan = null; o.steer = -clamp(r.bal * 2.6 + r.balV * 0.7, -1, 1); return o; }
    if (r.state === 'air') return this.tricks(r, o);
    this.plan = null;
    if (r.state !== 'ride') return o;
    if ((this.think -= dt) <= 0) { this.think = 0.05; this.choose(r, world, hz); }
    this.sway += dt;
    o.steer = clamp((this.theta - r.heading) * 2.6, -1, 1);
    if (Math.abs(o.steer) < 0.08) o.steer = 0;
    const chased = hz.avalanche && hz.avalanche.gap < 75;
    o.tuck = Math.abs(this.theta - r.heading) < 0.3 && (chased || r.speed < 24);
    o.brake = this.cost > 260 && r.speed > 15 && !chased || r.speed > 33;
    // Pop off every lip, and over anything that gets in the way.
    const t = 0.10 * r.speed;
    for (const f of this.targets) if (f.type !== 'rail' && Math.abs(r.pos[0] - f.x) < f.w / 2 && f.d - r.d > 0 && f.d - r.d < t) o.jump = true;
    for (const f of this.targets) if (f.type === 'rail' && Math.abs(r.pos[0] - f.x) < 1.4 && f.d - r.d > 1 && f.d - r.d < r.speed * 0.32) o.jump = true;
    for (const s of hz.sleds) { const dd = s.d - r.d, close = dd / Math.max(r.speed - s.v * Math.cos(s.a), 4); if (close > 0 && close < 0.34 && Math.abs(s.x + Math.sin(s.a) * s.v * close - r.pos[0]) < 3) o.jump = true; }
    if (hz.pack) for (const s of hz.pack.wolves) { const dd = s.d - r.d, close = dd / Math.max(r.speed - s.v * Math.cos(s.a), 4); if (close > 0 && close < 0.30 && Math.abs(s.x + Math.sin(s.a) * s.v * close - r.pos[0]) < 1.8) o.jump = true; }
    if (hz.yeti && hz.yeti.state === 'charge' && Math.hypot(hz.yeti.x - r.pos[0], hz.yeti.d - r.d) < 6.5) o.jump = true;
    return o;
  }

  choose(r, world, hz) {
    const x0 = r.pos[0], d0 = r.d, v = Math.max(r.speed, 8), th0 = Math.tan(r.heading), look = clamp(v * 2.1, 26, 62);
    const props = [];
    for (let i = Math.floor(d0 / SEG); i <= Math.floor((d0 + look) / SEG); i++) for (const p of world.props(i)) if (p.d > d0 - 1 && p.d < d0 + look && Math.abs(p.x - x0) < 52) props.push(p);
    this.targets = [];
    for (let i = Math.floor(d0 / SEG); i <= Math.floor((d0 + 70) / SEG); i++) for (const f of world.features(i)) if (f.type !== 'cliff' && f.d > d0) this.targets.push(f);
    let best = 1e9;
    for (let k = -8; k <= 8; k++) {
      const th = k * 0.125, tn = Math.tan(th), at = (dd) => x0 + th0 * Math.min(dd, 5) * 0.6 + tn * Math.max(dd - 2.5, 0);
      let c = Math.abs(th) * 5 + Math.abs(th - this.theta) * 7;
      for (const p of props) {
        const dd = p.d - d0, q = Math.abs(at(dd) - p.x) - p.r;
        if (q < 1.0) c += 9000 / (dd + 6); else if (q < 2.4) c += (2.4 - q) * 900 / (dd + 9);
      }
      for (const dd of [12, 24, 38, look]) {
        const row = world.row(d0 + dd), u = Math.abs(at(dd) - row.c) - row.width * 0.72;
        if (u > 0) c += Math.min(u, 30) * 1.7;
      }
      for (const s of hz.sleds) for (const t of [0.4, 0.8, 1.2, 1.7]) {
        const dd = v * t, sx = s.x + Math.sin(s.a) * s.v * t, sd = s.d + Math.cos(s.a) * s.v * t - d0, q = Math.hypot(at(dd) - sx, (dd - sd) * 0.6);
        if (q < 3.6) c += (3.6 - q) * 90 / t;
      }
      if (hz.pack) for (const s of hz.pack.wolves) for (const t of [0.4, 0.8, 1.2, 1.7]) {
        const dd = v * t, q = Math.hypot(at(dd) - s.x - Math.sin(s.a) * s.v * t, (dd - s.d - Math.cos(s.a) * s.v * t + d0) * 0.6);
        if (q < 2.8) c += (2.8 - q) * 60 / t;
      }
      const y = hz.yeti;
      if (y && y.state !== 'sulk') { const dd = Math.max(y.d - d0, 0), q = Math.abs(at(dd + 6) - y.x); if (dd < 60 && q < 11) c += (11 - q) * 14; }
      for (const f of this.targets) {
        const a = f.type === 'kicker' ? f.d - f.len - d0 : f.type === 'lip' ? f.d - 8 - d0 : f.d - d0, b = f.d - d0, w = f.type === 'rail' ? 0.9 : f.w / 2 - 0.7;
        if (a < 1 && f.type !== 'kicker') continue;
        const inA = Math.abs(at(Math.max(a, 1)) - f.x) < w, inB = Math.abs(at(b) - f.x) < w;
        if (inA && inB) c -= f.type === 'rail' ? 34 : 46;
        else if (f.type === 'kicker' && b < 34 && Math.abs(at(b) - f.x) < f.w / 2 + 0.9) c += 420;
      }
      if (c < best) { best = c; this.pick = th; }
    }
    this.cost = best;
    // Idle wiggle keeps the turns linked and the tracks pretty.
    this.theta = this.pick + (best < 14 ? 0.30 * Math.sin(this.sway * 1.9) : 0);
  }

  tricks(r, o) {
    if (!this.plan || r.airT < 0.03) {
      const T = r.ttl, s = Math.random(), p = (this.plan = { dir: Math.random() < 0.5 ? -1 : 1, spin: 0, flip: 0, cork: false, grab: -1 });
      if (r.trickable && T > 0.8) {
        const turns = Math.floor((T - 0.45) * 1.16 * 2) / 2;
        if (T > 1.55 && s < 0.34) { p.cork = true; p.spin = Math.max(1, Math.floor(turns)); }
        else if (T > 1.35 && s < 0.62) { p.flip = Math.random() < 0.6 ? -1 : 1; p.spin = 0; }
        else if (turns >= 0.5) p.spin = Math.max(0.5, turns - (Math.random() < 0.4 ? 0.5 : 0));
        if (Math.random() < 0.75) p.grab = Math.floor(rand(0, 6));
      }
    }
    const p = this.plan, PI = Math.PI;
    if (p.spin && Math.abs(r.spin) + Math.abs(r.spinV) * 0.10 < p.spin * 2 * PI - 0.6 && r.ttl > 0.30) { if (p.cork && r.ttl > 0.55) o.cork = p.dir; else o.steer = p.dir; }
    if (p.flip && Math.abs(r.flip) < 4.0 && r.ttl > 0.2) o.flip = p.flip;
    if (p.grab >= 0 && r.airT > 0.25 && r.ttl > 0.36) o.grab = p.grab;
    return o;
  }
}
