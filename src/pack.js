// Keeping friends together: finds where the pack is riding and whisks you to a clear spot just behind it.
// While a whisk is on, this file moves the rider (rider.calm), the way zen.js does on a lift.
import { mul, clamp, flat } from './math.js';

export const FAR = 60;                          // metres to the nearest rider before anything here offers to help
const BEHIND = [18, 20, 16, 22, 15, 24], ASIDE = [0, 3, -3, 6, -6, 9, -9]; // where to look for a clear spot, best first
const FADE = 0.75, PATIENCE = 5;                // seconds for the veil to close; most seconds to wait for snow, or for a pack to show up

export class Pack {
  /** on: riders() (the other people in the room), able() (may we move them now?), veil(shown), moved(), terrain() (is the snow here built?), landed(). */
  constructor(world, rider, on) { Object.assign(this, { world, rider, on, count: 0 }); this.clear(); }
  clear() { Object.assign(this, { phase: 'off', t: 0, due: null, left: 0 }); }
  get active() { return this.phase !== 'off'; }

  /** Everyone out riding on this mountain. People on a lift are on their way somewhere else. */
  get mates() { return this.on.riders().filter((g) => g.pos && g.dist < 1e9 && g.live !== 'lobby' && g.live !== 'lift'); }
  /** Metres to the nearest of them, or null. */
  get gap() { const m = this.mates; return m.length ? Math.min(...m.map((g) => g.dist)) : null; }
  /** The rider with the most company; the nearest one if that is a tie. */
  get lead() {
    const m = this.mates, near = (g) => m.filter((o) => Math.abs(o.pos[2] - g.pos[2]) < FAR).length;
    return m.sort((a, b) => near(b) - near(a) || a.dist - b.dist)[0] || null;
  }

  /** why: 'join', 'wipe' (only if they are ahead) or 'button'. It happens once the rider is on the snow, and only if the pack is far off. */
  ask(why) { if (this.active) return; this.due = why; this.left = PATIENCE; }
  watch(dt) {
    if (!this.due || this.active || !this.on.able()) return;
    const lead = this.lead, why = this.due;
    if (!lead) { if (why !== 'join' || (this.left -= dt) <= 0) this.due = null; return; }
    this.due = null;
    if (this.gap <= FAR || why === 'wipe' && -lead.pos[2] - this.rider.d <= FAR) return;
    this.phase = 'fade'; this.t = 0; this.v = [...this.rider.vel];
    Object.assign(this.rider, { state: 'rest', grab: -1, grabK: 0, slip: 0, boost: 0 });
    this.on.veil(true);
  }

  /** A spot 15 to 25 m up the slope from them (or below, right at the top) with an open run in front of it. */
  spot(lead) {
    const w = this.world, at = -lead.pos[2], x0 = lead.pos[0];
    for (const b of BEHIND) {
      const d = at - b < 2 ? at + b : at - b, row = w.row(d);
      for (const x of [...ASIDE.map((a) => clamp(x0 + a, row.c - row.width * 0.8, row.c + row.width * 0.8)), w.lane(d, 0), w.lane(d, 1)]) if (this.isClear(x, d)) return { x, d };
    }
    const d = at < 20 ? at + 18 : at - 18;
    return { x: w.lane(d, 0), d };
  }
  isClear(x, d) {
    const w = this.world, k = Math.floor(d / w.zlen), s = Math.floor(d / 48);
    if (!w.open(x, d, 26)) return false;
    if (this.mates.some((g) => Math.hypot(g.pos[0] - x, -g.pos[2] - d) < 4)) return false;
    // Not into a loading zone or a shop zone, and not on top of a jump or a rail.
    for (const p of [...w.pads(k), ...w.shops(k).map((q) => q.pad)]) if (Math.abs(p.x - x) < p.r + 3 && p.d > d - 6 && p.d < d + 26) return false;
    return ![s - 1, s, s + 1].some((i) => w.features(i).some((f) => f.d + (f.type === 'rail' ? f.len : 0) > d - 4 && f.d - (f.type === 'rail' ? 0 : 16) < d + 6 && (f.type === 'cliff' || Math.abs(f.x - x) < (f.w || 2) / 2 + 3)));
  }

  step(dt) {
    if (!this.active) return;
    const r = this.rider, w = this.world;
    this.t += dt;
    if (this.phase === 'fade') {
      // Glide to a stop while the snow closes in.
      this.v = mul(this.v, Math.exp(-1.6 * dt));
      const x = r.pos[0] + this.v[0] * dt, d = Math.max(r.d - this.v[2] * dt, 0);
      r.pos = [x, w.ground(x, d), -d]; r.vel = [...this.v];
      if (this.t < FADE) return;
      if (!this.lead) return this.land({ x, d }, 6); // they left in the meantime
      this.phase = 'away'; this.t = 0; this.move(this.spot(this.lead));
      return;
    }
    if (!this.on.terrain() && this.t < PATIENCE) return;
    // They kept riding while the snow was being built: catch up again, unless that takes too long.
    const lead = this.lead, to = lead && this.spot(lead);
    if (to && Math.abs(to.d - r.d) > 6) { this.move(to); if (!this.on.terrain() && this.t < PATIENCE) return; }
    this.land({ x: r.pos[0], d: r.d }, lead ? clamp(Math.hypot(...(lead.vel || [0, 0, 0])), 7, 20) : 7);
  }
  move({ x, d }) {
    const r = this.rider;
    r.pos = [x, this.world.ground(x, d), -d]; r.vel = [0, 0, 0]; r.n = this.world.normal(x, d); r.up = r.n; r.F = flat([0, 0, -1], r.n); r.U = r.n;
    this.on.moved();
  }
  land({ x, d }, speed) {
    this.phase = 'off'; this.count++;
    this.rider.place(x, d, speed);
    this.on.veil(false); this.on.landed();
  }
}
