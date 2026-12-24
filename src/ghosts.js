// Other players: a short buffer of what they sent, played back slightly late so that it is always smooth.
import { BodyMesh, pose, facing } from './body.js';
import { Ragdoll } from './ragdoll.js';
import { seatAt } from './zen.js';
import { ropeAt } from './lifts.js';
import { Builder } from './models.js';
import { SEG } from './world.js';
import { cleanLook, linear } from './gear.js';
import { add, sub, mul, mad, dot, cross, lerp3, len, mix, clamp, ss, ease, quat, slerp, unquat, fromEuler } from './math.js';

const DELAY = 120, AHEAD = 0.35, REACH = 420; // ms behind live, seconds of guessing when packets are late, metres drawn
const TAGS = 150, PIPS = 4, PAD = 12; // metres at which a name tag gives way to a pip, pips at once, pixels to the edge of the screen
/** Far riders are drawn larger than life, so that they stay people and not specks: 1 up to 25 m, 1.9 from 130 m. */
const loom = (g) => 1 + 0.9 * ss(25, 130, g.dist) * (1 - g.r.seatK);
const num = (v, lo, hi, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : or);
const STATES = ['ride', 'air', 'grind', 'bail', 'lift', 'rest', 'lobby'];
export const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
export const cleanColor = (s) => (/^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null);

export class Ghost {
  constructor(id) {
    Object.assign(this, { id, name: 'Rider', color: '#e8472b', score: 0, lv: null, world: null, live: 'lobby', seen: performance.now(), buf: [], off: null, late: DELAY, pos: null, state: 'lobby', trick: '', body: null });
    // The fields pose() reads, as on a Rider.
    this.r = { mode: 'snowboard', state: 'ride', F: [0, 0, -1], U: [0, 1, 0], pos: [0, 0, 0], pivot: [0, 0, 0], crouch: 0.3, edge: 0, tuck: 0, brake: 0, grab: -1, grabK: 0, spinV: 0, bal: 0, seatK: 0, speed: 0, show: true, white: 0, rag: null, jacket: null, look: null, slip: 0 };
  }
  /** Take a message from the relay. Everything in it is untrusted. */
  push(m, now) {
    this.seen = now;
    if (m.name !== undefined) this.name = cleanName(m.name) || 'Rider';
    if (cleanColor(m.color)) this.color = cleanColor(m.color);
    this.r.jacket = this.colorOf === this.color ? this.r.jacket : linear(this.color); this.colorOf = this.color;
    // Kit from the shop. Riders on older versions do not send any, and keep the original one.
    if (m.g && typeof m.g === 'object') { const { s, b, o, h } = m.g, tag = [s, b, o, h].join(); if (tag !== this.kit && !(now - this.kitAt < 700)) { this.kit = tag; this.kitAt = now; this.r.look = cleanLook({ ski: s, board: b, outfit: o, head: h }); } }
    // Riders on older versions send no level, and get no badge.
    if (typeof m.lv === 'number' && Number.isFinite(m.lv)) this.lv = Math.round(clamp(m.lv, 1, 999));
    this.score = num(m.score, 0, 1e9, this.score);
    if (typeof m.m === 'string') this.world = m.m.slice(0, 40);
    this.r.mode = m.craft === 'ski' || m.craft === 'board' || m.craft === 'snowboard' ? (m.craft === 'ski' ? 'ski' : 'snowboard') : this.r.mode;
    this.live = STATES.includes(m.state) ? m.state : 'ride';
    if (this.live === 'lobby') { this.buf.length = 0; this.pos = null; return; }
    const z = Number.isFinite(m.z) ? m.z : Number.isFinite(m.d) ? -m.d : NaN;
    if (![m.x, m.y, z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e7)) return;
    const { F, U } = fromEuler(num(m.yaw, -7, 7), num(m.pitch, -1.58, 1.58), num(m.roll, -7, 7)), q = Array.isArray(m.q) ? m.q : [];
    const ts = Number.isFinite(m.ts) ? m.ts : now, off = now - ts, last = this.buf.at(-1);
    // Their clock against ours: the quickest packets show the true offset, slower ones only show jitter.
    if (this.off === null || Math.abs(off - this.off) > 4000) { this.off = off; this.buf.length = 0; } else {
      if (last && ts <= last.ts) return;
      this.off = Math.min(off, this.off + 0.05);
      this.late += (clamp(DELAY + (off - this.off) * 1.2, DELAY, 260) - this.late) * 0.04;
    }
    this.buf.push({ ts, p: [m.x, m.y, z], v: [num(m.vx, -90, 90), num(m.vy, -90, 90), num(m.vz, -90, 90)], q: quat(F, U), state: this.live, trick: typeof m.trick === 'string' ? m.trick.slice(0, 32) : '',
      crouch: num(q[0], 0, 1, 0.3), edge: num(q[1], -1.2, 1.2), tuck: num(q[2], 0, 1), brake: num(q[3], 0, 1), grab: Math.round(num(q[4], -1, 5, -1)), grabK: num(q[5], 0, 1), seatK: num(q[6], 0, 1, this.live === 'lift' ? 1 : 0), bal: num(q[7], -1, 1), slip: num(q[8], 0, 20) });
    if (this.buf.length > 40) this.buf.shift();
  }
  /** Work out where they are now. */
  step(now, dt, world) {
    const b = this.buf, r = this.r;
    if (!b.length) return;
    const T = now - this.off - this.late;
    while (b.length > 2 && b[1].ts <= T) b.shift();
    let a = b[0], c = b[1], p, q = a.q, k = 0;
    if (c && T >= c.ts) { a = c; c = null; q = a.q; }
    if (c && T > a.ts) {
      const h = (c.ts - a.ts) / 1000, s = (T - a.ts) / 1000 / h, far = Math.hypot(...c.p.map((v, i) => v - a.p[i]));
      if (far > 14 + 2 * h * Math.max(len(a.v), len(c.v))) p = a.p; // a jump, not a move
      else {
        const s2 = s * s, s3 = s2 * s, soft = h > 0.5 ? 0 : h;
        p = soft ? a.p.map((v, i) => (2 * s3 - 3 * s2 + 1) * v + (s3 - 2 * s2 + s) * soft * a.v[i] + (3 * s2 - 2 * s3) * c.p[i] + (s3 - s2) * soft * c.v[i]) : lerp3(a.p, c.p, s);
        q = slerp(a.q, c.q, s); k = s;
      }
    } else {
      const e = clamp((T - a.ts) / 1000, 0, AHEAD), e1 = e - (e * e) / (2 * AHEAD); // run on, easing to a stop
      p = mad(a.p, a.v, e1);
      if (a.state === 'air') p[1] -= 6 * e1 * e1;
      c = null;
    }
    if (a.state !== 'lift' && a.state !== 'bail') p = [p[0], Math.max(p[1], world.ground(p[0], -p[2])), p[2]]; // never under the snow
    const mixed = (n) => (c ? mix(a[n], c[n], k) : a[n]);
    for (const n of ['crouch', 'edge', 'tuck', 'brake', 'grabK', 'seatK', 'bal', 'slip']) r[n] = mixed(n);
    // Late corrections are eased out instead of jumping.
    if (this.pos && dt > 0) {
      const v = c ? lerp3(a.v, c.v, k) : a.v, guess = mad(this.pos, v, dt), miss = Math.hypot(...p.map((x, i) => x - guess[i]));
      if (miss > 0.02 && miss < 6) p = lerp3(guess, p, ease(18, dt));
      this.vel = v;
    }
    this.pos = p; this.vel ??= a.v;
    this.state = a.state; this.trick = a.trick;
    Object.assign(r, unquat(q), { grab: a.grab, speed: len(this.vel) });
    r.state = { air: 'air', grind: 'grind' }[a.state] || 'ride';
    r.pivot = a.state === 'air' ? add([0, 0.95, 0], mul(r.U, -0.95)) : [0, 0, 0];
    r.n = r.U; r.pos = p;
    this.tumble(dt, world, a.state === 'bail');
  }
  /** Crashes are simulated here and carried along with the position they send. */
  tumble(dt, world, on) {
    const r = this.r;
    if (!on) { r.rag = null; r.white *= Math.exp(-0.45 * dt); return; }
    r.rag ??= new Ragdoll(world, pose(r, 0), this.pos, this.vel, r.mode, clamp(r.speed / 14, 0.5, 2));
    r.rag.hits.length = 0;
    for (let i = 0; i < 2; i++) r.rag.step(clamp(dt / 2, 1 / 240, 1 / 60));
    r.state = 'wipe'; r.pos = r.rag.center(); r.white = Math.min(0.5, r.white + dt * 0.5);
  }
}

/** Everyone else in the room, drawn. */
export class Ghosts {
  constructor(max) { this.max = max; this.all = new Map(); this.tags = new Map(); this.pips = new Map(); this.box = document.getElementById('tags'); this.rim = document.getElementById('pips'); this.free = Array.from({ length: max }, (_, i) => i); }
  get(id) { let g = this.all.get(id); if (!g) this.all.set(id, (g = new Ghost(id))); return g; }
  drop(id) { const g = this.all.get(id); if (g) this.release(g); this.all.delete(id); this.tags.get(id)?.el.remove(); this.tags.delete(id); this.unpip(id); }
  clear() { for (const id of [...this.all.keys()]) this.drop(id); }
  release(g) { if (g.body) { this.free.push(g.body.slot); g.body = null; } }

  /** world: only riders on this mountain are drawn. */
  step(now, dt, world, key, me) {
    const near = [];
    for (const g of this.all.values()) {
      if (g.buf.length) g.step(now, dt, world);
      g.dist = g.pos && (g.world === null || g.world === key) ? Math.hypot(g.pos[0] - me[0], g.pos[2] - me[2]) : 1e9;
      if (g.dist < REACH) near.push(g); else this.release(g);
    }
    near.sort((a, b) => a.dist - b.dist);
    near.slice(this.max).forEach((g) => this.release(g));
    this.near = near.slice(0, this.max);
    for (const g of this.near) if (!g.body) { const slot = this.free.pop(); g.body = (this.meshes ??= [])[slot] ??= new BodyMesh(); g.body.slot = slot; }
  }
  /** Riders whose chair all but matches ours (or each other's) share one. Returns how far to the right we should sit. */
  share(seat, id) {
    let mine = 0;
    const left = (this.near || []).filter((g) => g.state === 'lift' && g.r.seatK > 0.5);
    for (const g of left) g.alone = true;
    while (left.length || seat) {
      const ours = !!seat, at = seat ? seat.pos : left[0].pos, with_ = left.filter((g) => Math.hypot(...g.pos.map((v, i) => v - at[i])) < 3);
      const all = [...with_.map((g) => g.id), ...(ours ? [id] : [])].sort(), n = all.length, gap = n > 1 ? Math.min(0.78, 1.3 / (n - 1)) : 0, slot = (k) => (all.indexOf(k) - (n - 1) / 2) * gap;
      if (ours) mine = slot(id);
      if (n > 1) {
        const lead = with_[0], A = ours ? seat.F : facing(lead.r), U = ours ? seat.U : lead.r.U, R = cross(A, U), c = [...at];
        for (const g of with_) {
          g.shift = (g.shift ?? 0) + (slot(g.id) - (g.shift ?? 0)) * 0.06; g.alone = !ours && g === lead; g.seat = c;
          g.pos = mad(c, R, g.shift); g.r.F = g.r.mode === 'ski' ? A : cross(U, A); g.r.U = U;
        }
      } else if (with_[0]) with_[0].shift = 0;
      for (const g of with_) left.splice(left.indexOf(g), 1);
      seat = null;
    }
    return mine;
  }
  bodies(time) {
    return (this.near || []).map((g) => ({ key: 'ghost' + g.body.slot, still: g.body.refresh(g.r, time + g.body.slot * 3, g.dist), builder: g.body.b, origin: g.pos, scale: loom(g), show: true, white: g.r.white, r: g.r, joints: g.body.joints, id: g.id }));
  }
  /** Chairs under the riders who are sitting, and lines up to the rope for chairs that are still being winched. */
  seats(world, bodies) {
    return (this.near || []).filter((g) => g.state === 'lift' && g.r.seatK > 0.5 && g.alone !== false).map((g) => {
      const s = seatAt(g.shift && g.seat || g.pos, g.r.U, facing(g.r)), d = -s.pos[2], line = world.line(Math.floor(d / world.zlen));
      const rope = line && ropeAt(world, line, (d - line.top) / SEG), gap = rope ? rope[1] - s.pos[1] : 0;
      if (gap > 0.2 && gap < 16 && Math.abs(rope[0] - s.pos[0]) < 2) {
        const b = (g.body.line ??= new Builder(200)).clear();
        b.tube([[0, 0, 0], [rope[0] - s.pos[0], gap, 0]], [0.022, 0.022], [0.05, 0.055, 0.06], { seg: 5, sub: 1, cap: false });
        bodies.push({ key: 'line' + g.body.slot, builder: b, origin: s.pos, show: true });
      }
      return s;
    });
  }

  /** Name tags: plain HTML over the canvas. */
  label(renderer) {
    const w = innerWidth, h = innerHeight, shown = new Set();
    for (const g of this.near || []) {
      const at = renderer.project(add(g.pos, [0, g.r.seatK > 0.5 ? 1.25 : 2.35 * loom(g), 0]));
      if (!at || at.x < -0.05 || at.x > 1.05 || at.y < 0 || at.y > 1 || at.dist > TAGS + 10) continue;
      shown.add(g.id);
      let t = this.tags.get(g.id);
      if (!t) { const el = document.createElement('div'); el.className = 'tag'; this.box.append(el); this.tags.set(g.id, (t = { el })); }
      const text = (g.lv ? `Lv ${g.lv} · ` : '') + g.name, k = clamp(1.12 - at.dist / 400, 0.92, 1.06);
      if (t.text !== text) { t.el.textContent = t.text = text; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; }
      t.box = { left: at.x * w - (t.w * k) / 2, right: at.x * w + (t.w * k) / 2, top: at.y * h - t.h * k, bottom: at.y * h }; // for the pips
      if (t.color !== g.color) t.el.style.setProperty('--jacket', (t.color = g.color));
      t.el.style.transform = `translate(${(at.x * w).toFixed(1)}px, ${(at.y * h).toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(2)})`;
      t.el.style.opacity = (ss(TAGS + 10, TAGS - 5, at.dist) * ss(1.2, 3, at.dist)).toFixed(2);
    }
    for (const [id, t] of this.tags) if (!shown.has(id) && t.el.style.opacity !== '0') { t.el.style.opacity = '0'; t.box = null; }
  }

  unpip(id) { this.pips.get(id)?.el.remove(); this.pips.delete(id); }
  /** Pips for the nearest riders you cannot see: an arrow towards them on the edge of the screen (down is behind you), or up beside them when they are far ahead in view.
   *  busy: rectangles in pixels to stay out of. */
  point(renderer, dt, unit, busy) {
    const v = renderer.view, w = innerWidth, h = innerHeight, taken = [...busy, ...[...this.tags.values()].map((t) => t.box).filter(Boolean)], shown = new Set();
    const list = [...this.all.values()].filter((g) => g.pos && g.dist < 1e9 && g.live !== 'lobby').sort((a, b) => a.dist - b.dist);
    for (const g of v ? list : []) {
      if (shown.size >= PIPS) break;
      const q = sub(add(g.pos, [0, 1.2, 0]), v.eye), z = dot(q, v.fwd), ahead = z > 0.3;
      let x = dot(q, v.right) / (v.tan * v.aspect) / Math.max(Math.abs(z), 0.3), y = ahead ? dot(q, v.up) / v.tan / z : -1.2; // behind the lens is down
      const seen = ahead && Math.abs(x) < 0.94 && Math.abs(y) < 0.92;
      if (seen && g.dist < TAGS && g.body) continue; // the name tag does it
      if (!seen) { const m = Math.max(Math.abs(x), Math.abs(y)); x /= m; y /= m; }
      const turn = seen ? 0 : Math.atan2(x * w, y * h) * 57.2958;
      let p = this.pips.get(g.id);
      if (!p) {
        const el = document.createElement('div'); el.className = 'pip'; el.append(...['i', 'b', 'span'].map((t) => document.createElement(t))); el.firstChild.textContent = '▲';
        this.rim.append(el); this.pips.set(g.id, (p = { el }));
      }
      const far = unit(g.dist), size = far.length + g.name;
      if (p.far !== far) p.el.children[1].textContent = p.far = far;
      if (p.name !== g.name) p.el.children[2].textContent = p.name = g.name;
      if (p.color !== g.color) p.el.style.setProperty('--jacket', (p.color = g.color));
      if (p.size !== size) { p.size = size; p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }
      const to = this.dodge(clamp(w / 2 + (x * w) / 2 - p.w / 2, PAD, w - PAD - p.w), clamp(h / 2 - (y * h) / 2 - p.h / 2 - (seen ? 30 : 0), PAD, h - PAD - p.h), p.w, p.h, taken), k = p.x === undefined ? 1 : ease(14, dt);
      p.x = mix(p.x ?? 0, to[0], k); p.y = mix(p.y ?? 0, to[1], k);
      taken.push({ left: to[0], top: to[1], right: to[0] + p.w, bottom: to[1] + p.h });
      p.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      p.el.firstChild.style.transform = `rotate(${turn.toFixed(0)}deg)`;
      shown.add(g.id);
    }
    for (const id of [...this.pips.keys()]) if (!shown.has(id)) this.unpip(id);
  }
  /** The free place nearest to (x, y) for a box: right there, or flush against something in the way. */
  dodge(x, y, w, h, taken) {
    const G = 6, inside = (a, b) => a >= PAD - 1 && b >= PAD - 1 && a + w <= innerWidth - PAD + 1 && b + h <= innerHeight - PAD + 1;
    const free = (a, b) => inside(a, b) && !taken.some((r) => a < r.right + G && a + w > r.left - G && b < r.bottom + G && b + h > r.top - G);
    if (free(x, y)) return [x, y];
    const X = [x], Y = [y];
    for (const r of taken) { X.push(r.left - w - G, r.right + G); Y.push(r.top - h - G, r.bottom + G); }
    let best = [x, y], cost = 1e9;
    for (const a of X) for (const b of Y) { const c = Math.hypot(a - x, b - y); if (c < cost && free(a, b)) { cost = c; best = [a, b]; } }
    return best;
  }
}
