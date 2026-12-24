// XP, levels, points and everything you own. Kept in localStorage; the game works without it.
// What things cost and when they unlock is the SHELF table below.
import { SKIS, BOARDS, OUTFITS, HEADGEAR, STARTER, find, cleanDesign, encodeDesign, decodeDesign } from './gear.js';
import { clamp } from './math.js';

const KEY = 'endless-winter.progress', KINDS = ['ski', 'board', 'outfit', 'head'], MOST = 1e12;
export const START = 250, CUSTOM_COST = 200, CUSTOM_MAX = 12, TRADE = 0.65;
export const RANKS = ['Bunny Hill', 'Green Cruiser', 'Blue Groomer', 'Powder Hound', 'Black Diamond', 'Backcountry Pro', 'Wolf Creek Local', 'Alpine Legend'];
export const rankOf = (level) => RANKS[Math.min(level, RANKS.length) - 1];

/** [points, level] for everything that is not starter gear. */
export const SHELF = {
  ski: { neon: [240, 1], wood: [450, 2], patrol: [800, 3], powder: [1800, 5] },
  board: { retro: [240, 1], pagosa: [600, 2], arrow: [1000, 4], carbon: [2200, 6] },
  outfit: { navy: [200, 1], patrol: [350, 1], sunset: [450, 2], glacier: [700, 3], golden: [900, 3], camo: [1200, 4], neon: [1500, 5], stealth: [2500, 6] },
  head: { pom: [150, 1], headband: [400, 2], aviator: [900, 4], trapper: [1300, 5] },
};
const LISTS = { ski: SKIS, board: BOARDS, outfit: OUTFITS, head: HEADGEAR };
/** { cost, level } of a catalog item, or null for starter gear and customs. */
export const shelf = (kind, id) => { const s = Object.hasOwn(SHELF, kind) && Object.hasOwn(SHELF[kind], id) ? SHELF[kind][id] : null; return s && { cost: s[0], level: s[1] }; };
export const tradeIn = (paid) => Math.round(paid * TRADE);
/** XP from level n to n + 1: 120, 140, 220, 360, 560 ... without end. Level 2 is at 120 XP in all, level 3 at 260.
 *  Every level costs less than it did before (300, 510, 780 ...), so an old save can only move up. */
export const need = (n) => 120 - 10 * (n - 1) + 30 * (n - 1) ** 2;
/** Points and XP multiplier for the 1st, 2nd, 3rd ... link of a chain of tricks and dodges, and the seconds you have to add the next one. */
export const CHAIN = [1, 1.25, 1.5, 2, 2.5, 3], CHAIN_HOLD = 12;
/** XP for one trick before the multiplier, at most, and how fast repeats wear off: every full trick just paid makes the next one worth less, and that is forgotten over REST seconds. */
export const TRICK_XP = 24, WEAR = 0.6, REST = 20;
/** Once per player: the first metres ridden, or the first two clean tricks in one chain. */
export const FIRST = { points: 150, xp: 60, metres: 200 };

const whole = (v, or, hi = MOST) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(clamp(v, 0, hi)) : or);

export class Progress {
  /** look: what is worn now. on: changed(), levelUp(level, rank), earned(points), first(FIRST). */
  constructor(look, on = {}) {
    this.on = on; this.at = { level: 1, from: 0, next: need(1) }; this.spare = { pts: 0, xp: 0 }; this.chain = 0; this.left = 0; this.worn = 0; this.ridden = 0;
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* private mode, or not ours */ }
    const known = s && typeof s === 'object';
    this.read(known ? s : {});
    // Gear picked before there was a till stays yours, at its list price.
    if (!known) { for (const kind of KINDS) { const p = shelf(kind, look[kind]); if (p) this.have[kind][look[kind]] = p.cost; } this.save(); }
    this.mend(look);
    addEventListener('storage', (e) => { if (e.key !== KEY || !e.newValue) return; try { this.read(JSON.parse(e.newValue) || {}); this.on.changed?.(); } catch { /* not ours */ } }); // another tab
  }
  read(s) {
    this.xp = whole(s.xp, 0); this.points = whole(s.points, START);
    this.first = typeof s.first === 'boolean' ? s.first : this.xp > 0; // anyone with XP from before this bonus has had their first run
    this.have = { ski: {}, board: {}, outfit: {}, head: {} };
    for (const kind of KINDS) for (const id of Object.keys(SHELF[kind])) { const paid = s.have?.[kind]?.[id]; if (typeof paid === 'number') this.have[kind][id] = whole(paid, 0, 1e5); }
    this.customs = [];
    for (const c of Array.isArray(s.customs) ? s.customs : []) {
      const d = decodeDesign(c?.id);
      if (d && (c.kind === 'ski' || c.kind === 'board') && this.customs.length < CUSTOM_MAX && !this.custom(c.kind, c.id)) this.customs.push({ ...cleanDesign({ ...d, kind: c.kind, name: c.name }), id: c.id, paid: whole(c.paid, CUSTOM_COST, 1e5) });
    }
    this.dirty = false;
    this.settle();
  }
  save() {
    this.dirty = false;
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, xp: this.xp, points: this.points, first: this.first, have: this.have, customs: this.customs.map(({ id, kind, name, paid }) => ({ id, kind, name, paid })) })); } catch { /* private mode */ }
  }

  // --- Levels ---
  settle() {
    const a = this.at;
    if (this.xp < a.from) Object.assign(a, { level: 1, from: 0, next: need(1) });
    while (this.xp >= a.next) { a.level++; a.from = a.next; a.next += need(a.level); }
  }
  get level() { return this.at.level; }
  get rank() { return rankOf(this.level); }
  /** 0 to 1 on the way to the next level. */
  get part() { return (this.xp - this.at.from) / (this.at.next - this.at.from); }
  /** Whole points and XP, straight to the balance. Returns whether that was a new level. */
  grant(points = 0, xp = 0) {
    const was = this.level, p = this.points;
    this.points = whole(p + (Number(points) || 0), p); this.xp = whole(this.xp + (Number(xp) || 0), this.xp);
    this.settle(); this.dirty = true;
    const up = this.level > was;
    if (up) this.save();
    this.on.changed?.();
    if (up) this.on.levelUp?.(this.level, this.rank);
    return up;
  }
  /** Metres down the hill. carve: 0 flat, 1 on edge. Fractions add up quietly. */
  ride(m, carve) {
    if ((this.ridden += m) >= FIRST.metres) this.debut();
    const s = this.spare;
    s.xp += m * (0.15 + 0.21 * carve); s.pts += m * (0.105 + 0.15 * carve);
    const xp = Math.floor(s.xp), pts = Math.floor(s.pts);
    if (!xp && !pts) return;
    s.xp -= xp; s.pts -= pts;
    this.grant(pts, xp);
  }
  /** score: what the trick was worth in the run, combo and repeats included. link: it adds to the chain. Returns what was paid.
   *  The caps come before the multiplier: 120 Pts and 24 XP, so 360 and 72 at x3. Trick after trick, XP wears off; Pts do not. */
  trick(score, link = true) {
    if (link) { this.chain++; this.left = CHAIN_HOLD; }
    const mult = this.combo, points = Math.round(clamp(score / 15, 1, 120) * mult), base = clamp(score / 25, 1, TRICK_XP), xp = Math.max(1, Math.round((base * mult) / (1 + WEAR * this.worn)));
    this.worn += base / TRICK_XP;
    this.grant(points, xp);
    if (link && this.chain > 1) this.debut();
    return { points, xp, mult };
  }
  /** The multiplier in force: what the last link was paid at. It never touches riding, lap or summit points. */
  get combo() { return CHAIN[clamp(this.chain - 1, 0, CHAIN.length - 1)]; }
  /** hold: in the air, on a rail or on a lift the clock waits. */
  step(dt, hold) { this.worn *= Math.exp(-dt / REST); if (this.chain && !hold && (this.left -= dt) <= 0) this.drop(); }
  /** Crashed, caught or too slow: back to x1. */
  drop() { if (!this.chain) return; this.chain = this.left = 0; this.on.changed?.(); }
  /** The First Run Bonus, if this player has not had it. */
  debut() {
    if (this.first) return false;
    this.first = true;
    this.bonus(FIRST.points, FIRST.xp); this.save();
    this.on.first?.(FIRST);
    return true;
  }
  bonus(points, xp) { this.on.earned?.(points); this.grant(points, xp); }

  // --- Gear ---
  custom(kind, id) { return this.customs.find((c) => c.id === id && c.kind === kind) || null; }
  starter(kind, id) { return Object.hasOwn(STARTER, kind) && (id ?? 'default') === (STARTER[kind] ?? 'default'); }
  owns(kind, id) { return KINDS.includes(kind) && (this.starter(kind, id) || Object.hasOwn(this.have[kind], id) || !!this.custom(kind, id)); }
  /** Everything about an item the shop needs to know. */
  offer(kind, id) {
    const p = shelf(kind, id), owned = this.owns(kind, id), starter = this.starter(kind, id), c = this.custom(kind, id);
    return { owned, starter, custom: c, cost: p?.cost ?? 0, level: p?.level ?? 1, locked: !owned && !!p && this.level < p.level, short: owned || !p ? 0 : Math.max(0, p.cost - this.points), refund: owned && !starter ? tradeIn(c ? c.paid : this.have[kind][id]) : 0 };
  }
  buy(kind, id) {
    const p = shelf(kind, id);
    if (!p) return { ok: false, reason: 'unknown' };
    const o = this.offer(kind, id);
    if (o.owned) return { ok: false, reason: 'owned' };
    if (o.locked) return { ok: false, reason: 'locked', level: o.level };
    if (o.short) return { ok: false, reason: 'points', short: o.short };
    this.points -= p.cost; this.have[kind][id] = p.cost;
    this.save(); this.on.changed?.();
    return { ok: true, id, paid: p.cost };
  }
  sell(kind, id) {
    if (!this.owns(kind, id)) return { ok: false, reason: 'not owned' };
    const o = this.offer(kind, id);
    if (o.starter) return { ok: false, reason: 'starter' };
    if (o.custom) this.customs.splice(this.customs.indexOf(o.custom), 1); else delete this.have[kind][id];
    this.points = whole(this.points + o.refund, this.points);
    this.save(); this.on.changed?.();
    return { ok: true, id, refund: o.refund };
  }
  craft(design) {
    const d = cleanDesign(design);
    if (!d) return { ok: false, reason: 'design' };
    if (this.customs.length >= CUSTOM_MAX) return { ok: false, reason: 'full' };
    if (this.points < CUSTOM_COST) return { ok: false, reason: 'points', short: CUSTOM_COST - this.points };
    let id;
    do id = encodeDesign(d, Math.random().toString(36).slice(2, 7) || '0'); while (this.customs.some((c) => c.id === id));
    this.points -= CUSTOM_COST; this.customs.push({ ...d, id, paid: CUSTOM_COST });
    this.save(); this.on.changed?.();
    return { ok: true, id, kind: d.kind, paid: CUSTOM_COST };
  }
  /** Put starter gear in any slot that holds something not owned. Returns whether anything changed. */
  mend(look) {
    let odd = false;
    for (const kind of KINDS) if (!this.owns(kind, look[kind])) { look[kind] = STARTER[kind]; odd = true; }
    return odd;
  }
  /** Ids per kind, starter gear and customs included. */
  get owned() {
    return Object.fromEntries(KINDS.map((kind) => [kind, [STARTER[kind] ?? 'default', ...LISTS[kind].map((g) => g.id).filter((id) => Object.hasOwn(this.have[kind], id)), ...this.customs.filter((c) => c.kind === kind).map((c) => c.id)]]));
  }
  name(kind, id) { return this.custom(kind, id)?.name || find(kind, id)?.name || ''; }
}
