// A few other people on the mountain, to watch from the chair. They ride with the game's own physics and autopilot.
import { Rider } from './rider.js';
import { Autopilot } from './autopilot.js';
import { BodyMesh } from './body.js';
import { rand } from './math.js';

const QUIET = { sleds: [], yeti: null, pack: null, avalanche: null };
const JACKETS = [[0.85, 0.42, 0.02], [0.10, 0.45, 0.12], [0.30, 0.10, 0.55], [0.04, 0.22, 0.62]];

export class Skiers {
  constructor(world, count) { this.world = world; this.count = count; this.list = []; }
  clear() { for (const s of this.list) s.on = false; }
  step(dt, active, me) {
    if (active) while (this.list.length < this.count) {
      const i = this.list.length, r = new Rider(this.world, () => {});
      r.mode = i % 2 ? 'snowboard' : 'ski'; r.jacket = JACKETS[i % JACKETS.length];
      this.list.push({ r, pilot: new Autopilot(), body: new BodyMesh(), on: false, wait: i * 2.5, key: 'skier' + i });
    }
    for (const s of this.list) {
      if (!s.on) {
        if (!active || (s.wait -= dt) > 0) continue;
        // Drop in out of sight above the chair, and carve past below it.
        s.r.reset(Math.max(me.d - rand(85, 150), 5)); s.pilot.reset(); s.on = true;
      }
      const inp = s.pilot.control(s.r, this.world, QUIET, dt);
      if (s.r.speed > 13) { inp.tuck = false; inp.brake = s.r.state === 'ride' && s.r.speed > 16; }
      for (let k = 0; k < 2; k++) s.r.step(dt / 2, inp);
      s.r.rag?.hits.splice(0);
      s.r.animate(dt, inp);
      const gap = s.r.d - me.d;
      if (gap > 170 || gap < -190) { s.on = false; s.wait = rand(1, 5); }
    }
  }
  bodies(time, me) { return this.list.filter((s) => s.on).map((s) => ({ key: s.key, still: s.body.refresh(s.r, time, Math.abs(s.r.d - me.d)), builder: s.body.b, origin: s.r.pos, show: true, white: s.r.white, r: s.r, joints: s.body.joints })); }
}
