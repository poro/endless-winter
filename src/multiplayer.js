// Riding with other people: the connection to the relay, the room panel and the riders badge.
// Solo play never depends on this. If the relay is away it retries quietly in the background.
import { Ghosts, cleanName, cleanColor } from './ghosts.js';
import { linear } from './gear.js';
import { MOUNTAINS } from './mountains.js';
import { toEuler } from './math.js';

export const RELAY = 'wss://endless-winter-mp.mark-ollila.workers.dev';
const EVERY = 1000 / 15, ALONE = 400, IDLE = 1500, PING = 10000, GONE = 75000; // ms
const KEY = 'endless-winter.rider';
const COLORS = ['#ff7a2f', '#e8322b', '#ffc21a', '#3fae49', '#19b5c9', '#2f6bff', '#8d4de8', '#ff5fa8'];
const HANDLES = ['Powder', 'Cornice', 'Yeti', 'Marmot', 'Glacier', 'Spruce', 'Summit', 'Gondola', 'Corduroy', 'Snowcat', 'Chinook', 'Larch'];
const $ = (id) => document.getElementById(id), r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/** Public rooms are named after mountains, in lower case. Every other code is upper case. */
export function cleanRoom(s) {
  const c = String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32), low = c.toLowerCase();
  return Object.keys(MOUNTAINS).some((id) => low === id || low.startsWith(id + '-')) ? low : c.toUpperCase();
}
const relayUrl = (s) => { try { const u = new URL(s); return /^wss?:$/.test(u.protocol) ? u.href.replace(/[?#].*$/, '').replace(/\/+$/, '') : RELAY; } catch { return RELAY; } };

export class Multiplayer {
  /** game: { params, place(), seed, sample(), look(color or null), dye(), tint(), kit(), level(), frozen(bool), joined(), max } */
  constructor(game) {
    this.game = game;
    this.url = relayUrl(game.params.get('mp') || RELAY);
    this.ghosts = new Ghosts(game.max);
    this.on = this.connected = false;
    this.id = null; this.ws = null; this.tries = 0; this.spill = 0; this.sentAt = this.pingAt = this.boardAt = 0;
    this.code = cleanRoom(game.params.get('room')) || null; // null: the public room of the mountain
    if (this.code && this.isPublic(this.code)) this.code = null;
    this.load();
    this.wire();
    this.show();
    if (game.params.has('room')) this.enable();
  }
  get place() { return this.game.place(); }
  /** Other seeds are other mountains, so they get their own public room. */
  get home() { return this.place.id + (this.game.seed === 11 ? '' : `-s${this.game.seed}`); }
  isPublic(code) { return Object.keys(MOUNTAINS).some((id) => code === id || code.startsWith(id + '-')); }
  get room() { return this.code || this.home + (this.spill ? `-${this.spill + 1}` : ''); }
  get riders() { return [...this.ghosts.all.values()]; }

  load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode, or not ours */ }
    this.name = cleanName(s.name) || `${pick(HANDLES)}-${10 + Math.floor(Math.random() * 90)}`;
    this.color = cleanColor(s.color) || pick(COLORS);
    this.save();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ name: this.name, color: this.color })); } catch { /* private mode */ } }

  // --- Connection ---
  enable() {
    if (this.on) return;
    this.on = true; this.tries = 0;
    this.game.look(linear(this.color));
    this.connect(); this.show();
  }
  disable() {
    this.on = false; this.greeted = null;
    this.hangUp();
    this.game.look(null);
    this.address(null); this.show();
  }
  /** Move to a private room, or to the public one with no code. */
  join(code) {
    const c = cleanRoom(code);
    this.code = c && !this.isPublic(c) ? c : null;
    this.spill = 0; this.tries = 0; this.greeted = null;
    this.address(this.code);
    if (!this.on) return this.enable();
    this.hangUp(); this.connect(); this.show();
  }
  /** The title screen moved to another mountain. A private room comes along; a public one is left. */
  moved() { if (this.on && !this.code) { this.spill = 0; this.hangUp(); this.connect(); } this.show(); }
  address(room) {
    const u = new URL(location.href);
    if (room) u.searchParams.set('room', room); else u.searchParams.delete('room');
    try { history.replaceState(null, '', u); } catch { /* file: or sandboxed */ }
  }
  hangUp() {
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null; this.connected = false; this.id = null;
    this.ghosts.clear();
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(1000); } catch { /* never opened */ } }
  }
  connect() {
    clearTimeout(this.timer);
    if (!this.on) return;
    let ws;
    try { ws = new WebSocket(`${this.url}/room/${encodeURIComponent(this.room)}`); } catch { return this.retry(); }
    this.ws = ws; this.heard = performance.now();
    ws.onmessage = (e) => { if (ws === this.ws) this.hear(e.data); };
    ws.onclose = () => { if (ws !== this.ws) return; this.hangUp(); this.retry(); this.show(); };
    ws.onerror = () => {}; // a close always follows
  }
  retry() {
    if (!this.on) return;
    clearTimeout(this.timer);
    const wait = Math.min(30000, 1000 * 2 ** this.tries++) * (0.75 + Math.random() * 0.5);
    this.timer = setTimeout(() => this.connect(), wait);
  }
  hear(data) {
    let m;
    if (typeof data !== 'string') return;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const now = (this.heard = performance.now()), other = typeof m.id === 'string' && m.id !== this.id;
    if (m.t === 'welcome') {
      this.id = String(m.id); this.connected = true; this.tries = 0; this.sentAt = 0;
      this.ghosts.clear();
      for (const p of Array.isArray(m.peers) ? m.peers : []) if (typeof p?.id === 'string' && p.id !== this.id) { const g = this.ghosts.get(p.id); if (p.state) g.push(p, now); }
      if (this.greeted !== this.room) { this.greeted = this.room; this.game.joined(); } // not after a dropped connection
      this.show();
    } else if (m.t === 'state' && other) this.ghosts.get(m.id).push(m, now);
    else if (m.t === 'join' && other) { this.ghosts.get(m.id); this.sentAt = 0; } else if (m.t === 'leave' && other) this.ghosts.drop(m.id);
    else if (m.t === 'full') { if (!this.code && this.spill < 8) { this.spill++; this.hangUp(); this.connect(); } else this.full = now; this.show(); }
  }
  send(m) { if (this.connected && this.ws?.readyState === 1 && this.ws.bufferedAmount < 8192) this.ws.send(JSON.stringify(m)); }
  /** Our own state, as compact as it can be while still readable. */
  state(now, still) {
    const s = this.game.sample(), base = { t: 'state', name: this.name, color: this.tint, g: this.game.kit(), lv: Math.min(this.game.level(), 999), score: Math.round(s.score), m: this.home };
    if (s.lobby) return { ...base, state: 'lobby' };
    const { r } = s, [yaw, pitch, roll] = toEuler(r.F, r.U), k = still ? 0 : s.slow, sit = r.seatK > 0;
    return {
      ...base, ts: Math.round(now), x: r2(s.pos[0]), y: r2(s.pos[1]), z: r2(s.pos[2]), vx: r2(r.vel[0] * k), vy: r2(r.vel[1] * k), vz: r2(r.vel[2] * k), yaw: r3(yaw), pitch: r3(pitch), roll: r3(roll),
      craft: r.mode === 'ski' ? 'ski' : 'board', state: s.state, trick: s.trick,
      q: [r2(r.crouch), r2(r.edge), r2(r.tuck), r2(r.brake), r.grab, r2(r.grabK), sit ? r2(r.seatK) : 0, r.state === 'grind' ? r2(r.bal) : 0, r2(Math.min(r.slip, 20))],
    };
  }

  /** The jacket others see: the outfit from the shop, or the colour picked here. */
  get tint() { return this.game.tint() || this.color; }
  /** Something about our looks changed: tell the room at the next chance. */
  dressed() { this.sentAt = 0; this.show(); }

  // --- Every frame ---
  step(now, dt, world, me) {
    if (!this.on) return;
    const crowd = this.ghosts.all.size, lobby = this.game.sample().lobby;
    if (this.connected && now - this.sentAt >= (lobby ? IDLE : crowd ? EVERY - 4 : ALONE)) { this.sentAt = now; this.send(this.state(now)); }
    this.ghosts.step(now, dt, world, this.home, me);
  }
  /** Runs on a timer too, so that a paused or hidden game keeps its place in the room. */
  beat() {
    if (!this.on || !this.ws) return;
    const now = performance.now();
    if (this.connected && now - this.sentAt > IDLE) { this.sentAt = now; this.send(this.state(now, true)); }
    if (now - this.pingAt > PING) { this.pingAt = now; this.send({ t: 'ping' }); }
    if (now - this.heard > PING * 3.5) { this.hangUp(); this.retry(); this.show(); }
    for (const g of this.riders) if (now - g.seen > GONE) this.ghosts.drop(g.id);
    this.badge();
  }

  // --- Panel and badge ---
  wire() {
    const tap = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); }), name = $('mp-name'), code = $('mp-code');
    for (const id of ['mp-title', 'mp-open', 'riders']) tap(id, () => this.panel(true));
    tap('mp-close', () => this.panel(false));
    tap('mp-toggle', () => (this.on ? this.disable() : this.enable()));
    tap('mp-copy', () => this.copy());
    tap('mp-public', () => this.join(''));
    tap('mp-new', () => this.join(Array.from({ length: 5 }, () => pick([...'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'])).join('')));
    $('mp-join').addEventListener('submit', (e) => { e.preventDefault(); if (cleanRoom(code.value)) this.join(code.value); code.value = ''; code.blur(); });
    name.addEventListener('change', () => { this.name = cleanName(name.value) || this.name; name.value = this.name; this.save(); this.sentAt = 0; this.badge(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    $('mp').addEventListener('keydown', (e) => { if (e.key === 'Escape') this.panel(false); });
    $('mp').addEventListener('pointerdown', (e) => { if (e.target.id === 'mp') this.panel(false); });
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.type = 'button'; b.style.background = c; b.dataset.color = c; b.setAttribute('aria-label', `Jacket colour ${COLORS.indexOf(c) + 1}`);
      b.addEventListener('click', () => { this.color = c; this.save(); this.sentAt = 0; this.game.dye(); if (this.on) this.game.look(linear(c)); this.show(); });
      $('mp-colors').append(b);
    }
    addEventListener('online', () => { if (this.on && !this.connected) { this.tries = 0; this.hangUp(); this.connect(); } });
    addEventListener('pagehide', () => { if (this.ws) this.hangUp(); });
    addEventListener('pageshow', (e) => { if (e.persisted && this.on) this.connect(); });
    setInterval(() => this.beat(), 500);
  }
  get open() { return document.body.classList.contains('mp-open'); }
  panel(on) {
    if (this.open === on) return;
    document.body.classList.toggle('mp-open', on);
    $('mp').inert = !on;
    this.game.frozen(on);
    this.show();
    if (on) $('mp-close').focus({ preventScroll: true }); else document.activeElement?.blur?.();
  }
  get link() {
    const u = new URL(location.origin + location.pathname);
    u.searchParams.set('room', this.room); u.searchParams.set('mountain', this.place.id);
    if (this.game.seed !== 11) u.searchParams.set('seed', this.game.seed);
    if (this.url !== RELAY) u.searchParams.set('mp', this.url);
    return u.href;
  }
  async copy() {
    const b = $('mp-copy'), url = this.link;
    if (!this.on) this.enable();
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch {
      const t = document.createElement('textarea');
      t.value = url; $('mp').append(t); t.select();
      try { ok = document.execCommand('copy'); } catch { /* shown below instead */ }
      t.remove();
    }
    b.textContent = ok ? 'Link copied' : 'Copy this link:'; $('mp-link').textContent = ok ? '' : url;
    clearTimeout(this.said); this.said = setTimeout(() => { b.textContent = 'Copy invite link'; }, 2200);
  }
  get status() { return !this.on ? 'Off. You are riding solo.' : this.connected ? (this.ghosts.all.size ? `${this.ghosts.all.size + 1} riders in this room` : 'Connected. Nobody else here yet.') : this.full ? 'That room is full. Trying again.' : 'Connecting. You can keep riding.'; }
  show() {
    if (this.connected) this.full = 0;
    const set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
    document.body.classList.toggle('mp-on', this.on);
    $('mp-toggle').setAttribute('aria-checked', String(this.on));
    set('mp-title-state', this.on ? (this.code ? `On · room ${this.code}` : 'On · public room') : 'Off · ride solo');
    $('mp-title').setAttribute('aria-pressed', String(this.on));
    set('mp-room', this.room);
    set('mp-kind', this.code ? 'Private room' : `Public room for ${this.place.short || this.place.name}`);
    $('mp-public').hidden = !this.code;
    if (document.activeElement !== $('mp-name')) $('mp-name').value = this.name;
    for (const b of $('mp-colors').children) b.setAttribute('aria-pressed', String(b.dataset.color === this.color && !this.game.tint()));
    this.badge();
  }
  badge() {
    const set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    set($('mp-status'), this.status);
    if (!this.on) return;
    $('riders').dataset.live = String(this.connected);
    set($('riders-n'), this.connected ? `${this.ghosts.all.size + 1} on mountain` : 'Reconnecting');
    const mine = this.game.sample().score, all = [{ name: this.name, color: this.tint, score: mine, lv: this.game.level(), me: true }, ...this.riders.filter((g) => g.live !== 'lobby')].sort((a, b) => b.score - a.score).slice(0, 3), list = $('riders-top');
    if (!this.ghosts.all.size) { list.replaceChildren(); return; }
    while (list.children.length > all.length) list.lastChild.remove();
    all.forEach((g, i) => {
      const li = list.children[i] || list.appendChild(document.createElement('li'));
      if (!li.firstChild) li.append(...['i', 'em', 'span', 'b'].map((t) => document.createElement(t)));
      li.children[0].style.background = g.color; set(li.children[1], g.lv ? `Lv ${g.lv}` : ''); set(li.children[2], g.name); set(li.children[3], Math.round(g.score).toLocaleString('en-US'));
      li.classList.toggle('me', !!g.me);
    });
  }
}
