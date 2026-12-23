// The mountain as pure functions of position: x across the slope, d metres down it.
// Physics, mesh building and hazards all ask the same functions, so they always agree.
import { clamp, mix, ss, hash, rng, noise1, noise2, norm } from './math.js';

export const SEG = 48;      // metres of slope per chunk of features and geometry
export const ZLEN = 576;    // metres per alpine zone
const FALL = 0.38;          // mean gradient
const START_ALT = 4180;

// width: half-width of the open run. hill, bump: roll heights in metres. wall: height of the valley sides.
export const ZONES = {
  bowl:   { name: 'Powder Bowl',       width: 44, hill: 7.0, bump: 0.35, wall: 40, crag: 0.5, trees: 0.03, side: 0.25, rocks: 0.10, ice: 0,    groom: 0, jumps: 0.75, wood: 0.25, rails: 0.10 },
  glade:  { name: 'Pine Glades',       width: 40, hill: 5.0, bump: 0.50, wall: 34, crag: 0.2, trees: 0.42, side: 0.95, rocks: 0.10, ice: 0,    groom: 0, jumps: 0.70, wood: 0.45, rails: 0.45 },
  cliffs: { name: 'Broken Cliffs',     width: 42, hill: 6.0, bump: 0.45, wall: 62, crag: 1.4, trees: 0.05, side: 0.35, rocks: 0.75, ice: 0.05, groom: 0, jumps: 0.55, wood: 0.15, rails: 0.05 },
  chute:  { name: 'Ice Chute',         width: 15, hill: 2.5, bump: 0.18, wall: 80, crag: 1.2, trees: 0.00, side: 0.10, rocks: 0.05, ice: 1,    groom: 0, jumps: 0.65, wood: 0.30, rails: 0.12 },
  lifts:  { name: 'Backcountry Lifts', width: 40, hill: 4.0, bump: 0.15, wall: 30, crag: 0.2, trees: 0.07, side: 0.80, rocks: 0.05, ice: 0,    groom: 1, jumps: 0.90, wood: 0.90, rails: 0.70 },
};
const NAMES = Object.keys(ZONES);
const NUM = Object.keys(ZONES.bowl).filter((k) => k !== 'name');
const FIRST = ['bowl', 'glade', 'lifts', 'cliffs', 'chute'];

export class World {
  constructor(seed = 11) {
    this.seed = seed;
    this.feats = new Map();
    this.propc = new Map();
  }

  /** Zone types come in shuffled hands of five, never the same one twice running. */
  zoneType(k) {
    if (k < 5) return FIRST[Math.max(k, 0)];
    const hand = (b) => {
      if (b === 0) return FIRST;
      const a = [...NAMES], r = rng(b, this.seed);
      for (let i = 4; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    };
    const b = Math.floor(k / 5), a = [...hand(b)], prev = hand(b - 1)[4];
    if (a[0] === prev && k % 5 < 2) [a[0], a[1]] = [a[1], a[0]];
    return a[k % 5];
  }
  zone(d) { return this.zoneType(Math.floor(d / ZLEN)); }
  /** Distance at which a named zone first begins. */
  findZone(name) { for (let k = 0; k < 20; k++) if (this.zoneType(k) === name) return k * ZLEN; return 0; }

  center(d) { return 62 * noise1(d / 310, this.seed) * ss(0, 200, d) + 14 * noise1(d / 105, this.seed + 1) * ss(0, 100, d); }
  base(d) { return -FALL * d + 30 * noise1(d / 270, this.seed + 2) + 5 * noise1(d / 74, this.seed + 3); }
  altitude(y) { const a = START_ALT + y * 0.32; return a > 900 ? a : 900 + ((a - 900) % 3300 + 3300) % 3300; }

  /** Everything about the slope that depends on d only. */
  row(d) {
    const k = Math.floor(d / ZLEN), a = ZONES[this.zoneType(k - 1)], b = ZONES[this.zoneType(k)];
    const t = ss(0, 120, d - k * ZLEN), r = { d, c: this.center(d), y: this.base(d), f: [] };
    for (const n of NUM) r[n] = mix(a[n], b[n], t);
    r.wl = r.wall * (0.75 + 0.9 * noise1(d / 190, 31));
    r.wr = r.wall * (0.75 + 0.9 * noise1(d / 170, 32));
    const s = Math.floor(d / SEG);
    for (let i = s - 1; i <= s + 1; i++)
      for (const f of this.features(i)) if (f.shape && d > f.d - f.before && d < f.d + 14) r.f.push(f);
    return r;
  }

  /** Snow height for one point of a row. */
  rowHeight(r, x) {
    const d = r.d, u = x - r.c, a = Math.abs(u) - r.width, q = u / r.width;
    let y = r.y + r.hill * noise2(x / 58, d / 58, 5) + r.bump * noise2(x / 12, d / 12, 6) + 1.6 * Math.min(q * q, 3);
    if (a > 0) {
      const s = a / 62, w = u < 0 ? r.wl : r.wr;
      y += w * ((s * s) / (0.35 + s * s)) + Math.min(a, 40) * 0.16;
      if (a > 8) {
        const n = noise2(x / 46, d / 46, 8), m = noise2(x / 17, d / 17, 9);
        y += r.crag * ss(8, 60, a) * ((0.55 - Math.abs(n)) * 26 + (0.4 - Math.abs(m)) * 9);
      }
    }
    for (const f of r.f) y += f.shape(x, d);
    return y;
  }
  height(x, d) { return this.rowHeight(this.row(d), x); }

  /** Snow or kicker deck, whichever is on top. */
  ground(x, d) {
    let y = this.height(x, d);
    const s = Math.floor(d / SEG);
    this.onKicker = null;
    for (let i = s - 1; i <= s + 1; i++)
      for (const f of this.features(i))
        if (f.type === 'kicker' && d >= f.d - f.len && d <= f.d && Math.abs(x - f.x) < f.w / 2) {
          const k = this.deck(f, d);
          if (k > y) { y = k; this.onKicker = f; }
        }
    return y;
  }
  deck(f, d) {
    if (f.y0 === undefined) { f.y0 = this.height(f.x, f.d - f.len); f.y1 = this.height(f.x, f.d); }
    const t = clamp((d - f.d + f.len) / f.len);
    return mix(f.y0, f.y1, t) + f.h * Math.pow(t, 1.8);
  }
  normal(x, d) {
    const e = 0.3;
    const hx = (this.ground(x + e, d) - this.ground(x - e, d)) / (2 * e);
    const y = this.ground(x, d), k = this.onKicker; // on a ramp look backward only: the lip is a cliff edge
    const hd = k ? (y - this.ground(x, d - e)) / e : (this.ground(x, d + e) - this.ground(x, d - e)) / (2 * e);
    return norm([-hx, 1, hd]);
  }

  /** Terrain lips, cliffs, kickers and rails that start in segment i. */
  features(i) {
    let list = this.feats.get(i);
    if (list) return list;
    list = [];
    this.feats.set(i, list);
    if (this.feats.size > 400) for (const k of this.feats.keys()) if (k < i - 60) this.feats.delete(k);
    if (i < 1) return list;
    const r = rng(i, this.seed + 40), d0 = i * SEG, z = ZONES[this.zone(d0 + 24)], zn = this.zone(d0 + 24);
    const nearEdge = d0 % ZLEN < 60 || d0 % ZLEN > ZLEN - 60;
    const at = (d, k) => this.center(d) + (k - 0.5) * 2 * z.width * 0.62;
    if (zn === 'cliffs' && i % 2 === 0 && !nearEdge) {
      // A band of rock right across the run; the approach flattens so the drop is net zero.
      const fd = d0 + 30, h = 4.5 + 4.5 * r(), s = Math.floor(r() * 1000);
      const edge = (x) => fd + 7 * noise1(x / 19, s) + 1.2 * noise1(x / 5, s + 1);
      list.push({
        type: 'cliff', d: fd, x: this.center(fd), h, before: 56, edge,
        shape: (x, d) => {
          const t = d - edge(x), k = h * (0.62 + 0.75 * noise1(x / 27, s + 2));
          return t < -44 || t > 2.4 ? 0 : k * ss(-44, -3, t) * (1 - ss(0, 2.4, t));
        },
      });
    } else if (r() < z.jumps) {
      const fd = d0 + 16 + r() * 18, x = at(fd, r());
      if (r() < z.wood) list.push({ type: 'kicker', d: fd, x, len: 7.5 + r() * 2, w: 4.6, h: 1.7 + 0.9 * r() });
      else {
        const h = 1.7 + 1.1 * r(), w = 6 + 5 * r();
        list.push({
          type: 'lip', d: fd, x, h, w, before: 15,
          shape: (px, d) => {
            const t = d - fd + 1.5 * noise1(px / 9, i), side = 1 - ss(w * 0.55, w * 1.15, Math.abs(px - x));
            if (side <= 0 || t < -14 || t > 3.4) return 0;
            return h * side * (t < 0 ? Math.pow(1 + t / 14, 2) : 1 - ss(0, 3.4, t));
          },
        });
      }
      // Sometimes a second hit sits beside the first.
      if (z.width > 30 && r() < 0.35) {
        const x2 = x > this.center(fd) ? x - 17 : x + 17;
        list.push({ type: 'kicker', d: fd + 4, x: x2, len: 7, w: 4.2, h: 1.6 });
      }
    }
    if (r() < z.rails) {
      const kind = zn === 'glade' ? 'log' : r() < 0.55 ? 'rail' : 'box', len = kind === 'log' ? 17 : 22, fd = d0 + 4 + r() * 10;
      let x = at(fd, r());
      for (const f of list) if (Math.abs(f.x - x) < 7) x = f.x + (x > f.x ? 8 : -8);
      list.push({ type: 'rail', kind, d: fd, x, len });
    }
    return list;
  }
  /** End heights of a rail, raised where the snow would swallow it. */
  rail(f) {
    if (f.y0 === undefined) {
      f.y0 = this.height(f.x, f.d) + 0.5;
      f.y1 = this.height(f.x, f.d + f.len) + 0.65;
      let up = 0;
      for (let k = 0.1; k < 1; k += 0.1) up = Math.max(up, this.height(f.x, f.d + f.len * k) + 0.35 - mix(f.y0, f.y1, k));
      f.y0 += up; f.y1 += up;
    }
    return f;
  }
  railY(f, d) { this.rail(f); return mix(f.y0, f.y1, clamp((d - f.d) / f.len)); }

  /** Two wandering lines through every zone that stay free of trunks and rocks. */
  lane(d, k) { return this.center(d) + Math.min(this.row(d).width, 40) * 1.25 * noise1(d / 95, 60 + k); }

  /** Solid scenery in segment i: { type, x, d, r (hit radius), top, s (scale), yaw, tint }. */
  props(i) {
    let list = this.propc.get(i);
    if (list) return list;
    list = [];
    this.propc.set(i, list);
    if (this.propc.size > 60) for (const k of this.propc.keys()) if (k < i - 24 || k > i + 40) this.propc.delete(k);
    const d0 = i * SEG, r = rng(i, this.seed + 90), near = [-1, 0, 1].flatMap((k) => this.features(i + k)), zn = this.zone(d0 + 24);
    const laneA = [], laneB = [];
    for (let k = 0; k <= 8; k++) { laneA.push(this.lane(d0 + k * 6, 0)); laneB.push(this.lane(d0 + k * 6, 1)); }
    const free = (x, d, m) => {
      const q = clamp(Math.round((d - d0) / 6), 0, 8);
      if (Math.abs(x - laneA[q]) < 4 + m || Math.abs(x - laneB[q]) < 3 + m || d < 60 && Math.abs(x) < 16) return false;
      for (const f of near) {
        if (f.type === 'cliff' && Math.abs(d - f.d) < 14) return false;
        const back = f.type === 'rail' ? 14 : 24, fwd = f.type === 'rail' ? f.len + 18 : 52;
        if (f.type !== 'cliff' && d > f.d - back && d < f.d + fwd && Math.abs(x - f.x) < 4.5 + m) return false;
      }
      for (const p of list) if (Math.hypot(p.x - x, p.d - d) < p.r + m + 0.6) return false;
      return true;
    };
    if (zn === 'lifts') {
      const td = d0 + 24, side = hash(Math.floor(d0 / ZLEN), 3) < 0.5 ? -1 : 1;
      list.push({ type: 'tower', x: this.center(td) + side * 21, d: td, r: 0.75, top: 13, s: 1, yaw: 0, tint: 1 });
      if (i % 3 === 0) {
        const d = d0 + 12 + r() * 20, x = this.center(d) - side * (27 + r() * 7);
        if (free(x, d, 4)) list.push({ type: 'cabin', x, d, r: 4.3, top: 5.5, s: 1, yaw: (r() - 0.5) * 0.9 + side * 0.9, tint: 1 });
      }
    }
    const CELL = 5.4;
    for (let cd = 0; cd < SEG; cd += CELL)
      for (let cu = -118; cu < 118; cu += CELL) {
        const d = d0 + cd + r() * CELL, j = r(), k = r(), v = r(), sz = r(), z = this.zoneCache(d), u = cu + j * CELL, x = this.center(d) + u;
        const out = ss(z.width - 3, z.width + 12, Math.abs(u)) * (1 - 0.6 * ss(70, 118, Math.abs(u)));
        const clump = 0.55 + 1.3 * noise2(x / 34, d / 34, 77);
        const inside = z.width < 25 && out < 0.4 ? 0 : 1;
        if (k < mix(z.trees, z.side * 0.8, out) * clump * inside) {
          const s = (0.72 + 0.62 * sz * sz + 0.25 * out), type = v < 0.44 ? 'pineA' : v < 0.80 ? 'pineB' : v < 0.96 ? 'pineC' : 'snag';
          if (free(x, d, 0.6)) list.push({ type, x, d, r: (type === 'pineC' ? 0.30 : 0.42) * s, top: 9 * s, s, yaw: v * 40, tint: 0.75 + 0.5 * sz });
        } else if (k > 1 - mix(z.rocks * 0.09, 0.03 + z.crag * 0.05, out) && (inside || out > 0.4)) {
          const s = 0.6 + 1.7 * sz * sz + out * 1.2;
          if (free(x, d, s)) list.push({ type: v < 0.5 ? 'rockA' : 'rockB', x, d, r: 0.95 * s, top: 0.85 * s, s, yaw: v * 40, tint: 0.85 + 0.3 * j });
        }
      }
    return list;
  }
  zoneCache(d) {
    const k = Math.floor(d / 6);
    if (this.zk !== k) { this.zk = k; this.zr = this.row(d); }
    return this.zr;
  }
  /** Props whose segment is within reach of d. */
  around(d, back = 4, ahead = 4) {
    const out = [];
    for (let i = Math.floor((d - back) / SEG); i <= Math.floor((d + ahead) / SEG); i++) out.push(...this.props(i));
    return out;
  }
}
