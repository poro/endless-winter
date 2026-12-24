// Chairs riding the haul rope between towers. Side +1 travels down the mountain, side -1 up it.
import { cableAt } from './models.js';
import { SEG } from './world.js';
import { mod, ease } from './math.js';

const MAX = 128;
export const CRUISE = 0.045, EXPRESS = 0.11; // tower spans per second: scenery, and while someone is aboard

export class Chairs {
  constructor(world) { this.world = world; this.data = new Float32Array(MAX * 8); this.n = 0; this.o = [0, 0, 0]; this.phase = 0; this.rate = this.want = CRUISE; }
  step(dt) { this.rate += (this.want - this.rate) * ease(0.6, dt); this.phase += this.rate * dt; }
  /** The uphill chair nearest to span position u (0 is the top tower). */
  nearest(u) { const b = -this.phase; return b + Math.round((u - b) * 3) / 3; }
  /** Fill the instances around d. taken: rope points of chairs that are drawn separately, with a rider on them. */
  update(d, back = 1, taken = []) {
    const w = this.world, at = Math.floor(d / SEG);
    this.n = 0;
    this.o = [w.center(d), w.base(d), -d];
    for (let i = at - back; i < at + 7; i++) {
      const a = w.props(i).find((p) => p.type === 'tower'), c = a && w.props(i + 1).find((p) => p.type === 'tower');
      if (!c || a.line !== c.line) continue;
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        const t = mod(k / 3 + s * this.phase, 1), p = cableAt(w, a, c, s, t);
        if (s < 0 && taken.some((q) => Math.abs(q[0] - p[0]) < 3 && Math.abs(q[2] + p[2]) < 5)) continue;
        // Chairs face the way they travel.
        if (this.n < MAX) this.data.set([p[0] - this.o[0], p[1] - this.o[1], -p[2] - this.o[2], 1, s > 0 ? 0 : Math.PI, 1, k * 0.3, 0], this.n++ * 8);
      }
    }
  }
}
/** Point on the uphill rope of a line in world space, rounded a little where it runs over the towers. */
export function ropeAt(world, line, u) {
  const n = line.towers.length - 1, o = [0, 0, 0];
  for (const [e, k] of [[-0.05, 1], [-0.025, 2], [0, 2], [0.025, 2], [0.05, 1]]) {
    const v = Math.min(Math.max(u + e, 0), n), i = Math.min(Math.floor(v), n - 1), p = cableAt(world, line.towers[i], line.towers[i + 1], -1, v - i);
    o[0] += (p[0] * k) / 8; o[1] += (p[1] * k) / 8; o[2] -= (p[2] * k) / 8;
  }
  return o;
}
