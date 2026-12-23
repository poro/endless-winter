// Points, combo and the best run.
import { clamp } from './math.js';

const KEY = 'endless-winter.best', HOLD = 9;
const load = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

export class Score {
  constructor() { this.best = load(); this.reset(); }
  reset() { this.total = 0; this.combo = 1; this.left = 0; this.seen = []; this.tricks = 0; this.top = 0; this.dist = 0; }
  distance(m) { if (m > 0) { this.dist += m; this.total += m; } }
  /** Bank a trick. Repeats are worth less; each new one lifts the multiplier. */
  trick(name, base, step = 0.5) {
    const repeats = this.seen.filter((s) => s === name).length, pts = Math.round((base * this.combo * Math.pow(0.7, repeats)) / 10) * 10;
    this.seen.push(name);
    if (this.seen.length > 8) this.seen.shift();
    this.total += pts;
    this.tricks++;
    this.top = Math.max(this.top, pts);
    this.combo = Math.min(this.combo + step, 10);
    this.left = 1;
    return pts;
  }
  step(dt, hold) {
    if (this.combo > 1 && !hold) { this.left -= dt / HOLD; if (this.left <= 0) { this.combo = 1; this.left = 0; } }
    this.left = clamp(this.left);
  }
  drop() { this.combo = 1; this.left = 0; this.seen.length = 0; return this.save(); }
  save() {
    const t = Math.round(this.total), record = t > this.best;
    if (record) { this.best = t; try { localStorage.setItem(KEY, String(t)); } catch { /* private mode */ } }
    return record;
  }
}
