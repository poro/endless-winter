// Chairs riding the haul rope between towers.
import { cableAt } from './models.js';
import { SEG } from './world.js';
import { mod } from './math.js';

export class Chairs {
  constructor(world) { this.world = world; this.data = new Float32Array(64 * 8); this.n = 0; this.o = [0, 0, 0]; }
  update(d, time) {
    const w = this.world, at = Math.floor(d / SEG);
    this.n = 0;
    this.o = [w.center(d), w.base(d), -d];
    for (let i = at - 1; i < at + 7; i++) {
      const a = w.props(i).find((p) => p.type === 'tower'), c = a && w.props(i + 1).find((p) => p.type === 'tower');
      if (!c || a.line !== c.line) continue;
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        const t = mod(k / 3 + s * time * 0.045, 1), p = cableAt(w, a, c, s, t);
        if (this.n < 64) this.data.set([p[0] - this.o[0], p[1] - this.o[1], -p[2] - this.o[2], 1, s > 0 ? Math.PI : 0, 1, k * 0.3, 0], this.n++ * 8);
      }
    }
  }
}
