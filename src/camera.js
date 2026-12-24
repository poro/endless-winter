// Chase camera with a title orbit, a crash orbit and a glance back uphill.
import { add, sub, mul, mad, cross, norm, dot, len, lerp3, mix, clamp, ease, wrapPi, ss } from './math.js';

export class Camera {
  constructor() { this.eye = [0, 5, 8]; this.aim = [0, 0, 0]; this.fov = 1.08; this.shake = 0; this.roll = 0; this.yaw = 0; this.back = 0; this.motion = [0, 0, 0]; this.orbit = 0; this.glide = 0; }

  want(r, world, dt, o) {
    if (o.scenic) {
      // Lift rides and rests: circle slowly at a distance and look past the rider.
      const { az, el, dist } = o.scenic, dir = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)], c = add(r.pos, [0, 0.6, 0]), right = norm(cross(mul(dir, -1), [0, 1, 0])), wide = innerWidth > innerHeight;
      this.yaw = 0; this.sl = -0.38; this.back = 0;
      return { eye: mad(c, dir, dist), aim: mad(add(c, [0, wide ? 0.75 : 0.95, 0]), right, wide ? 1.3 : 0), fov: 0.98 };
    }
    const speed = r.speed, v = r.vel, tv = Math.hypot(v[0], v[2]);
    if (tv > 2 && r.state !== 'caught') this.yaw += wrapPi(Math.atan2(v[0], -v[2]) * 0.8 - this.yaw) * ease(r.state === 'air' ? 1.5 : 3.2, dt);
    this.back += ((o.look ? 1 : 0) - this.back) * ease(o.look ? 5 : 4, dt);
    const air = r.state === 'air', crash = r.state === 'wipe' || r.state === 'caught';
    const f = [Math.sin(this.yaw), 0, -Math.cos(this.yaw)], s = cross(f, [0, 1, 0]);
    if (o.title) {
      this.orbit += dt * 0.11;
      const a = this.yaw + 2.45 + 0.55 * Math.sin(this.orbit), dir = [Math.sin(a), 0, -Math.cos(a)], c = add(r.pos, [0, 1.0, 0]);
      const right = cross(mul(dir, -1), [0, 1, 0]), portrait = innerWidth < innerHeight;
      return { eye: add(mad(c, dir, 6.4), [0, 1.15, 0]), aim: mad(add(c, [0, portrait ? -0.9 : 0.35, 0]), right, portrait ? 0 : -1.9), fov: 0.95 };
    }
    if (crash) {
      this.orbit += dt * 0.5;
      const eat = r.state === 'caught', a = this.yaw + (eat ? 2.6 : 0.5 * Math.sin(this.orbit)), dir = [Math.sin(a), 0, -Math.cos(a)];
      return { eye: add(mad(r.pos, dir, eat ? -7.2 : -6.4), [0, eat ? 1.0 : 3.0, 0]), aim: add(r.pos, [0, eat ? -0.3 : 0.4, 0]), fov: 1.0 };
    }
    const high = clamp(r.air / 7), dist = mix(5.0, 6.1, clamp(speed / 32)) + high * 1.6, h = 2.35 + high * 0.9;
    const slope = tv > 1 ? clamp(v[1] / tv, -0.9, 0.25) : -0.38, sl = (this.sl = mix(this.sl ?? slope, air ? -0.42 : slope, ease(2.2, dt)));
    const base = add(r.pos, [0, 0.95, 0]);
    let eye = add(mad(mad(base, f, -dist), s, -r.lean * 0.5), [0, h - sl * dist * 0.62, 0]);
    let aim = add(mad(base, f, 7.5), [0, sl * 7.5 * 0.80 + 0.35 - high * 0.8, 0]);
    if (this.back > 0.01) {
      // Swing round in front and look up the hill.
      const k = ss(0, 1, this.back), a = Math.PI * k, dir = [Math.sin(this.yaw + a), 0, -Math.cos(this.yaw + a)];
      const e2 = add(mad(base, dir, -dist * mix(1, 1.0, k)), [0, mix(h - sl * dist * 0.62, 1.1 + sl * dist * 0.4, k), 0]);
      eye = e2; aim = add(mad(base, dir, 6), [0, mix(sl * 6 * 0.8 + 0.35, 2.0, k), 0]);
    }
    return { eye, aim, fov: 1.05 + 0.26 * clamp((speed - 10) / 26) + 0.05 * high };
  }

  step(dt, r, world, o = {}) {
    const w = this.want(r, world, dt, o), prev = this.eye;
    const base = add(r.pos, [0, 1, 0]);
    // Smooth the offset, not the position, so the lens never lags behind a fast rider.
    const off = sub(w.eye, base), aim = sub(w.aim, base), soft = r.state === 'wipe' || r.state === 'caught' ? 3 : this.back > 0.02 ? 14 : o.scenic ? 2 : mix(6.5, 1.8, this.glide);
    this.glide = o.scenic ? 1 : Math.max(0, this.glide - dt * 0.7); // ease back into the chase view
    const far = this.off && this.glide > 0 ? [len(this.off), len(off)] : null;
    this.off = this.off ? lerp3(this.off, off, ease(soft, dt)) : off;
    if (far) this.off = mul(this.off, mix(far[0], far[1], ease(soft, dt)) / Math.max(len(this.off), 0.1)); // swing round the rider, not through
    this.to = this.to ? lerp3(this.to, aim, ease(soft * 1.2, dt)) : aim;
    this.bump = (this.bump ?? 0) + (0 - (this.bump ?? 0)) * ease(8, dt);
    this.eye = add(base, this.off);
    this.aim = add(base, this.to);
    let g = world.height(this.eye[0], -this.eye[2]) + 1.15;
    this.floor = Math.max(g, (this.floor ?? g) + (g - (this.floor ?? g)) * ease(7, dt));
    if (this.eye[1] < this.floor) this.eye[1] = this.floor;
    this.fov += (w.fov - this.fov) * ease(3, dt);
    this.roll += (-r.lean * 0.075 * (o.title ? 0 : 1) - this.roll) * ease(4, dt);
    this.shake *= Math.exp(-2.6 * dt);
    this.motion = lerp3(this.motion, mul(sub(this.eye, prev), 1 / Math.max(dt, 1e-3)), ease(10, dt));
    if (len(this.motion) > 70) this.motion = [0, 0, 0];
  }
  snap(r, world, o) { this.off = this.to = null; this.floor = undefined; this.yaw = Math.atan2(r.vel[0], -r.vel[2]); this.sl = -0.38; this.back = 0; this.glide = 0; this.step(0.001, r, world, o); this.motion = [...r.vel]; }

  basis(time) {
    const k = this.shake * this.shake * 0.05 + this.shake * 0.012, n = (a, b) => Math.sin(time * a + b) * 0.6 + Math.sin(time * a * 1.73 + b * 2.1) * 0.4;
    let fwd = norm(sub(this.aim, this.eye));
    fwd = norm(add(fwd, [n(37, 1) * k, n(41, 2) * k, n(33, 3) * k]));
    const r0 = norm(cross(fwd, [0, 1, 0])), u0 = cross(r0, fwd), a = this.roll + n(29, 4) * k, c = Math.cos(a), s = Math.sin(a);
    return { eye: this.eye, fwd, right: add(mul(r0, c), mul(u0, s)), up: add(mul(u0, c), mul(r0, -s)) };
  }
}
