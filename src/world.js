// The mountain as pure functions of position: x across the slope, d metres down it.
// Physics, mesh building and hazards all ask the same functions, so they always agree.
import { clamp, mix, ss, hash, rng, noise1, noise2, norm, mod } from './math.js';
import { mountain, runAt, liftAt } from './mountains.js';

export const SEG = 48;      // metres of slope per chunk of features and geometry
const FALL = 0.38;          // mean gradient
const START_ALT = 4180;

export class World {
  constructor(seed = 11, m = mountain()) {
    this.seed = seed;
    this.use(m);
  }
  /** Stand on a different mountain. Everything already generated is forgotten. */
  use(m) {
    this.m = m;
    this.zones = m.zones;
    this.zlen = m.zoneLength;
    this.nums = Object.keys(Object.values(m.zones)[0]).filter((k) => typeof m.zones[m.first[0]][k] === 'number' && k !== 'stop');
    this.feats = new Map();
    this.propc = new Map();
    this.linec = new Map();
    this.shopc = new Map();
    this.zk = undefined;
    // Lap mountains have their own gradient per sector: metres dropped before each sector starts.
    this.drops = null;
    if (m.order === 'lap') {
      this.drops = [0];
      for (let k = 0; k < m.first.length; k++) this.drops.push(this.drops[k] + this.sectorDrop(k, this.zlen));
    }
  }
  /** Metres dropped in the first x metres of sector k; the gradient eases in from the sector above. */
  sectorDrop(k, x) {
    const n = this.m.first.length, a = this.zones[this.m.first[mod(k - 1, n)]].fall, b = this.zones[this.m.first[k]].fall, t = Math.min(x / 120, 1);
    return a * x + (b - a) * (120 * (t * t * t - (t * t * t * t) / 2) + Math.max(x - 120, 0));
  }
  drop(d) {
    if (!this.drops) return FALL * d;
    const n = this.m.first.length, k = Math.floor(d / this.zlen), s = mod(k, n);
    return Math.floor(k / n) * this.drops[n] + this.drops[s] + this.sectorDrop(s, d - k * this.zlen);
  }
  /** Lap number from 0, and how far down the lap you are, 0..1 by height. */
  lap(d) {
    if (!this.drops) return { n: 0, t: 0 };
    const all = this.drops.at(-1), q = this.drop(Math.max(d, 0)) / all;
    return { n: Math.floor(q), t: q - Math.floor(q) };
  }

  /** Zone types come in shuffled hands of five, never the same one twice running. */
  zoneType(k) {
    const FIRST = this.m.first;
    if (this.m.order === 'lap') return FIRST[Math.max(k, 0) % FIRST.length];
    if (k < 5) return FIRST[Math.max(k, 0)];
    const hand = (b) => {
      if (b === 0) return FIRST;
      const a = Object.keys(this.zones), r = rng(b, this.seed);
      for (let i = 4; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    };
    const b = Math.floor(k / 5), a = [...hand(b)], prev = hand(b - 1)[4];
    if (a[0] === prev && k % 5 < 2) [a[0], a[1]] = [a[1], a[0]];
    return a[k % 5];
  }
  zone(d) { return this.zoneType(Math.floor(d / this.zlen)); }
  /** Distance at which a named zone first begins. */
  findZone(name) { for (let k = 0; k < 20; k++) if (this.zoneType(k) === name) return k * this.zlen; return 0; }

  center(d) { return 62 * noise1(d / 310, this.seed) * ss(0, 200, d) + 14 * noise1(d / 105, this.seed + 1) * ss(0, 100, d); }
  base(d) { return -this.drop(d) + 30 * noise1(d / 270, this.seed + 2) + 5 * noise1(d / 74, this.seed + 3); }
  /** Altitude for the HUD: metres, or feet between the real summit and base. */
  elevation(d, y) { const e = this.m.elevation; return e ? mix(e.top, e.base, this.lap(d).t) : this.altitude(y); }
  altitude(y) { const a = START_ALT + y * 0.32; return a > 900 ? a : 900 + ((a - 900) % 3300 + 3300) % 3300; }

  /** Everything about the slope that depends on d only. */
  row(d) {
    const k = Math.floor(d / this.zlen), a = this.zones[this.zoneType(k - 1)], b = this.zones[this.zoneType(k)];
    const t = ss(0, 120, d - k * this.zlen), r = { d, c: this.center(d), y: this.base(d), f: [] };
    for (const n of this.nums) r[n] = mix(a[n], b[n], t);
    r.wl = r.wall * (0.75 + 0.9 * noise1(d / 190, 31));
    r.wr = r.wall * (0.75 + 0.9 * noise1(d / 170, 32));
    const s = Math.floor(d / SEG);
    for (let i = s - 1; i <= s + 1; i++)
      for (const f of this.features(i)) if (f.shape && d > f.d - f.before && d < f.d + 14) r.f.push(f);
    r.s = this.shops(k);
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
    // Wind-carved ribs along the edges of exposed runs.
    if (r.wind) y += r.wind * ss(0.3, 0.85, Math.abs(q)) * (0.42 - Math.abs(noise2(x / 8 + d / 21, d / 30, 12))) * 1.7;
    for (const f of r.f) y += f.shape(x, d);
    // The shop stands on a terrace that blends into the hill.
    for (const s of r.s) {
      const q = Math.hypot(Math.max(Math.abs(x - s.x) - 10.5, 0), Math.max(Math.abs(d - s.d) - 10.5, 0));
      if (q < 9) y = mix(s.y, y, ss(0, 9, q));
    }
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
    const r = rng(i, this.seed + 40), d0 = i * SEG, z = this.zones[this.zone(d0 + 24)];
    const nearEdge = d0 % this.zlen < 60 || d0 % this.zlen > this.zlen - 60;
    const at = (d, k) => this.center(d) + (k - 0.5) * 2 * z.width * 0.62;
    if (z.cliff && i % z.cliff === 0 && !nearEdge) {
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
      const kind = z.log ? 'log' : r() < 0.55 ? 'rail' : 'box', len = kind === 'log' ? 17 : 22, fd = d0 + 4 + r() * 10;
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

  /** The chairlift that climbs through zone number k, or null. Towers run from the top terminal down to the base. */
  line(k) {
    let l = this.linec.get(k);
    if (l !== undefined) return l;
    l = null;
    if (k >= 0 && this.zones[this.zoneType(k)].lift) {
      const n = this.zlen / SEG, side = this.m.order === 'lap' ? 1 : hash(k, 3) < 0.5 ? -1 : 1, towers = [];
      for (let j = 0; j < n; j++) { const d = k * this.zlen + j * SEG + 24; towers.push({ x: this.center(d) + side * 21, d }); }
      l = { k, side, towers, top: towers[0].d, base: towers[n - 1].d, name: liftAt(this.m, k) ?? this.m.liftName };
    }
    this.linec.set(k, l);
    return l;
  }
  /** Lift loading zones of a line: one by the base terminal, one half way up. Each sits under the uphill rope, clear of jumps and rails. */
  pads(k) {
    const l = this.line(k);
    if (!l) return [];
    if (l.pads) return l.pads;
    l.pads = [];
    const n = l.towers.length;
    for (const from of [n - 1.3, Math.floor((n - 1) / 2) + 0.7]) for (let j = 0; j < 14; j++) {
      const u = from - j * 0.1, i = Math.floor(u), d = l.top + u * SEG, x = mix(l.towers[i].x, l.towers[i + 1].x, u - i) - 2.6, s = Math.floor(d / SEG);
      const busy = [s - 1, s, s + 1].some((q) => this.features(q).some((f) => (f.type === 'cliff' || Math.abs(f.x - x) < (f.w || 2) / 2 + 6) && d > f.d - 20 && d < f.d + 14 + (f.type === 'rail' ? f.len : 0)));
      if (!busy) { l.pads.push({ x, d, r: 3.6, line: l }); break; }
    }
    return l.pads;
  }

  /** The Ski & Bow Rack in zone number k: beside the run, clear of both lanes, jumps and the lift. pad: its shop zone on the snow. */
  shops(k) {
    let list = this.shopc.get(k);
    if (list) return list;
    this.shopc.set(k, (list = [])); // also stops the height lookups below from asking again
    const spec = this.m.shop, want = !spec || k < 0 ? null : k === 0 ? spec.first : this.zoneType(k) === spec.zone ? spec.at : null;
    if (want === null) return list;
    const line = this.line(k), home = this.zones[this.zoneType(k)];
    let best = null, top = -1e9;
    for (let j = -80; j <= 80; j += 8) {
      const d = k * this.zlen + want + j, s = Math.floor(d / SEG), into = d - s * SEG;
      if (into < 14 || into > 34 || k === 0 && d < 92) continue;
      const near = [-2, -1, 0, 1].flatMap((i) => this.features(s + i));
      for (const side of [-1, 1]) for (const u of [24, 27, 30, 33, 37, 41]) {
        if (line && side === line.side) continue;
        const x = this.center(d) + side * u, pad = { x: x - side * 14.5, d: d - 9.5, r: 3.5 };
        let room = 99, bad = 0;
        for (let t = -16; t <= 16; t += 8) for (const n of [0, 1]) room = Math.min(room, Math.abs(this.lane(d + t, n) - x) - 13, Math.abs(this.lane(pad.d + t / 2, n) - pad.x) - 5.5);
        for (const f of near) {
          if (f.type === 'cliff') { if (Math.abs(f.d - d) < 34) bad += 60; continue; }
          const len = f.type === 'rail' ? f.len : 0;
          if (Math.abs(f.x - x) < 15 && f.d + len > d - 38 && f.d < d + 14) bad += 40;
          if (Math.abs(f.x - pad.x) < 7 && f.d + len > pad.d - 34 && f.d < pad.d + 8) bad += 40;
        }
        if (home.lodge && side < 0 && Math.abs(d - k * this.zlen - 314) < 30) bad += 60;
        const score = clamp(room, -20, 5) * 4 - bad - Math.abs(j) * 0.08 - u * 0.5;
        if (score > top) { top = score; best = { x, d, side, yaw: side < 0 ? 0 : Math.PI / 2, pad, k }; }
      }
    }
    best.y = this.height(best.x, best.d - 6); // level with the snow at its front door
    list.push(best);
    return list;
  }

  /** Solid scenery in segment i: { type, x, d, r (hit radius), top, s (scale), yaw, tint }. */
  props(i) {
    let list = this.propc.get(i);
    if (list) return list;
    list = [];
    this.propc.set(i, list);
    if (this.propc.size > 60) for (const k of this.propc.keys()) if (k < i - 24 || k > i + 40) this.propc.delete(k);
    const d0 = i * SEG, r = rng(i, this.seed + 90), near = [-1, 0, 1].flatMap((k) => this.features(i + k)), home = this.zones[this.zone(d0 + 24)];
    const laneA = [], laneB = [];
    for (let k = 0; k <= 8; k++) { laneA.push(this.lane(d0 + k * 6, 0)); laneB.push(this.lane(d0 + k * 6, 1)); }
    const zi = Math.floor((d0 + 24) / this.zlen), lap = this.m.order === 'lap', line = this.line(zi), pads = this.pads(zi), shops = this.shops(zi);
    const free = (x, d, m) => {
      if (line) {
        // Nothing grows under the ropes or on a loading zone.
        const u = clamp((d - line.top) / SEG, 0, line.towers.length - 1.001), k = Math.floor(u);
        if (Math.abs(x - mix(line.towers[k].x, line.towers[k + 1].x, u - k)) < 4.6 + m) return false;
        for (const p of pads) if (Math.abs(x - p.x) < 5 + m && d > p.d - 22 && d < p.d + 8) return false;
      }
      // Keep the shop, its zone and the view of it open.
      for (const s of shops) if (Math.abs(x - s.x) < 13 + m && d > s.d - 40 && d < s.d + 13 + m || Math.abs(x - s.pad.x) < 6 + m && d > s.pad.d - 26 && d < s.pad.d + 8 + m) return false;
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
    for (const s of shops) if (Math.floor(s.d / SEG) === i) list.push({ type: 'shop', x: s.x, d: s.d, r: 9, top: 6.6, s: 1, yaw: s.yaw, tint: 1, box: 7.15, shop: s });
    if (home.lift) {
      const td = d0 + 24, side = line.side;
      list.push({ type: 'tower', x: this.center(td) + side * 21, d: td, r: 0.75, top: 13, s: 1, yaw: 0, tint: 1, line: line.name });
      for (const p of pads) if (Math.floor(p.d / SEG) === i) list.push({ type: 'sign', x: p.x - side * 6, d: p.d + 1, r: 1.5, top: 3.6, s: 1, yaw: 0, tint: 1, label: line.name, sy: 2.75, sz: 0.09, sw: 2.6 });
      if (home.cabins && i % 3 === 0) {
        const d = d0 + 12 + r() * 20, x = this.center(d) - side * (27 + r() * 7);
        if (free(x, d, 4)) list.push({ type: 'cabin', x, d, r: 4.3, top: 5.5, s: 1, yaw: (r() - 0.5) * 0.9 + side * 0.9, tint: 1 });
      }
    }
    if (lap && i >= 0) {
      const slot = this.zlen / SEG, sign = (label, d, x0) => {
        // Beside the open line, wherever no jump needs the room.
        for (const u of [9, -9, 12, -12, 15, -15, 18, -18, 22, -22]) if (free(x0 + u, d, 2)) return list.push({ type: 'sign', x: x0 + u, d, r: 1.5, top: 3.6, s: 1, yaw: 0, tint: 1, label, sy: 2.75, sz: 0.09, sw: 2.6 });
      };
      if (i % (this.m.runLength / SEG) === 0) { const d = d0 + (i ? 12 : 34); sign(runAt(this.m, d0 + 1).name, d, this.lane(d, 0)); }
      if (home.lift && i % slot === 1) sign(liftAt(this.m, zi), d0 + 20, this.center(d0 + 20) + 21 - 14);
      if (home.lodge && i % slot === 6) { const d = d0 + 26; list.push({ type: 'lodge', x: this.center(d) - home.width - 5, d, r: 8.5, top: 11, s: 1, yaw: -0.28, tint: 1, label: this.m.lodgeSign, sy: 5.15, sz: 5.35, sw: 4.6 }); }
    }
    const CELL = 5.4;
    for (let cd = 0; cd < SEG; cd += CELL)
      for (let cu = -118; cu < 118; cu += CELL) {
        const d = d0 + cd + r() * CELL, j = r(), k = r(), v = r(), sz = r(), z = this.zoneCache(d), u = cu + j * CELL, x = this.center(d) + u;
        const out = ss(z.width - 3, z.width + 12, Math.abs(u)) * (1 - 0.6 * ss(70, 118, Math.abs(u)));
        const clump = 0.55 + 1.3 * noise2(x / 34, d / 34, 77);
        const inside = z.width < 25 && out < 0.4 ? 0 : 1;
        if (k < mix(z.trees, z.side * 0.8, out) * clump * inside) {
          const s = (0.72 + 0.62 * sz * sz + 0.25 * out), frost = z.rime && hash(i * 64 + Math.round(cd / CELL), Math.round(cu / CELL), 17) < z.rime, type = frost ? (v < 0.62 ? 'pineX' : 'pineY') : v < 0.44 ? 'pineA' : v < 0.80 ? 'pineB' : v < 0.96 ? 'pineC' : 'snag';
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
  /** Whether nothing solid stands in the way of someone at (x, d) who follows the run for `ahead` metres. */
  open(x, d, ahead = 20) {
    const run = (this.center(d + ahead) - this.center(d)) / ahead;
    return !this.around(d, 12, ahead).some((p) => p.d > d - 2 - (p.box || 0) && p.d < d + ahead + (p.box || 0) && Math.abs(p.x - x - run * (p.d - d)) < p.r + 1.6);
  }
  /** Props whose segment is within reach of d. */
  around(d, back = 4, ahead = 4) {
    const out = [];
    for (let i = Math.floor((d - back) / SEG); i <= Math.floor((d + ahead) / SEG); i++) out.push(...this.props(i));
    return out;
  }
}
