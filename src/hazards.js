// Decides what the mountain throws at you next, and owns whatever is currently out there.
import { rand, clamp, ease } from './math.js';
import { Yeti } from './yeti.js';
import { spawnSled } from './sled.js';
import { Avalanche } from './avalanche.js';
import { WolfPack } from './wolves.js';

export class Hazards {
  constructor(world, rider, emit) { this.world = world; this.rider = rider; this.emit = emit; this.clear(); }
  clear() { this.yeti = null; this.pack = null; this.sleds = []; this.avalanche = null; this.next = { sled: 11, yeti: 27, avalanche: 48, wolves: 19 }; this.count = { sled: 0, yeti: 0, avalanche: 0, wolves: 0 }; this.only = null; }

  /** Someone is boarding a lift: call everything off and leave a grace period for the way back down. */
  calm() {
    this.yeti = null; this.pack = null; this.sleds = [];
    if (this.avalanche) { this.avalanche.state = 'fade'; this.avalanche.told = true; }
    if (!this.only) for (const k in this.next) this.next[k] = Math.max(this.next[k], 9);
  }

  spawn(kind, sub) {
    const r = this.rider, w = this.world;
    if (kind === 'wolves' && (!w.m.wolves || r.calm)) return null; // only where wolves live, and never around a lift ride
    this.count[kind]++;
    if (kind === 'sled') {
      const s = spawnSled(w, r, sub);
      this.sleds.push(s);
      this.emit('sled', s);
      return s;
    }
    if (kind === 'avalanche') { this.avalanche = new Avalanche(w, r, 112); this.emit('avalanche', this.avalanche); return this.avalanche; }
    if (kind === 'wolves') { this.pack = new WolfPack(w, r, this.emit); this.emit('howl', this.pack); return this.pack; }
    // Hide beside a trunk near the edge of the run if there is one.
    const d = r.d + rand(66, 88), row = w.row(d);
    let x = row.c + (Math.random() < 0.5 ? -1 : 1) * Math.min(row.width * 0.75, 22), best = 1e9;
    for (const p of w.around(d, 14, 14)) if (p.type[0] === 'p' && p.type !== 'pineC') { const q = Math.abs(Math.abs(p.x - r.pos[0]) - 15) + Math.abs(p.d - d) * 0.2; if (q < best) { best = q; x = p.x + (p.x > row.c ? -1.9 : 1.9); this.hide = p.d; } }
    this.yeti = new Yeti(w, x, best < 14 ? this.hide + 0.6 : d, r, this.emit);
    this.emit('yeti', this.yeti);
    return this.yeti;
  }

  step(h, active) {
    const r = this.rider, w = this.world, n = this.next;
    if (active && r.state !== 'wipe' && r.state !== 'caught') {
      if (!this.only || this.only === 'sled') n.sled -= h;
      if ((!this.only || this.only === 'yeti') && !this.avalanche && !this.pack) n.yeti -= h;
      if ((!this.only || this.only === 'avalanche') && !this.yeti && !this.pack) n.avalanche -= h;
      if ((!this.only || this.only === 'wolves') && w.m.wolves && !this.avalanche && !this.yeti && !this.pack) n.wolves -= h;
      if (n.sled <= 0 && this.sleds.length < 2) { this.spawn('sled'); n.sled = this.only ? 7 : rand(13, 23); }
      if (n.yeti <= 0 && !this.yeti && !this.avalanche && !this.pack) { this.spawn('yeti'); n.yeti = this.only ? 8 : rand(38, 60); }
      if (n.avalanche <= 0 && !this.avalanche && !this.yeti && !this.pack && r.state === 'ride') { this.spawn('avalanche'); n.avalanche = this.only ? 12 : rand(62, 95); }
      if (n.wolves <= 0 && !this.pack && !this.yeti && !this.avalanche) { this.spawn('wolves'); n.wolves = this.only ? 5 : rand(12, 26); } // the clock also stops for the pack itself and for other hazards
    }
    if (this.yeti) { this.yeti.step(h); if (this.yeti.done) this.yeti = null; }
    if (this.pack) {
      // An avalanche sends a pack that is still in the trees back home.
      if (this.avalanche && !this.pack.running) this.pack = null;
      else { this.pack.step(h); if (this.pack.done) this.pack = null; }
    }
    for (const s of this.sleds) {
      s.step(h);
      const dx = s.x - r.pos[0], dd = s.d - r.d, q = Math.hypot(dx, dd), hi = r.pos[1] - s.y;
      if (r.state === 'wipe' || r.state === 'caught') continue;
      // Hit test against the sled's own box.
      const f = -dx * Math.sin(s.a) - dd * Math.cos(s.a), l = -dx * Math.cos(s.a) + dd * Math.sin(s.a);
      if (Math.abs(f) < 1.95 && Math.abs(l) < 0.95 && hi > -1.4) {
        if (hi < 1.45) { if (r.safe <= 0) { r.wipe('Run over by a snowmobile'); s.passed = true; this.emit('sledHit', s); } }
        else if (!s.over) { s.over = s.passed = true; this.emit('sledOver', s); }
      }
      s.min = Math.min(s.min ?? 99, q);
      if (!s.passed && s.min < 3.4 && q > s.min + 2.5) { s.passed = true; this.emit('sledDodge', s); }
    }
    this.sleds = this.sleds.filter((s) => !s.done);
    const a = this.avalanche;
    if (a) {
      a.step(h);
      const g = a.gap;
      if (a.state === 'run') {
        if (g < 0.5 && r.state !== 'caught') {
          if (r.air > 5) { if (!a.above) { a.above = true; this.emit('avalancheOver', a); } }
          else if (r.state !== 'wipe' && r.safe <= 0) { r.wipe('Swallowed by the avalanche', [r.vel[0], 5, -Math.max(20, r.speed)]); a.caught = true; a.state = 'fade'; this.emit('buried', a); }
        }
        if (r.state === 'wipe' && !a.caught && a.t > 6 && g < 25) a.state = 'fade';
        if (g > 135 && a.t > 5) { a.state = 'fade'; }
      }
      if (a.state === 'fade' && !a.told) { a.told = true; if (!a.caught && r.state !== 'wipe') this.emit('outrun', a); }
      if (a.done) this.avalanche = null;
    }
  }
  /** A big clean air during the chase buys distance. */
  leap(airT) { const a = this.avalanche; if (a && a.state === 'run' && airT > 1.1) { a.d -= 22; a.saved++; return true; } return false; }
}
