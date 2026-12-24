// A visit to the Ski & Bow Rack: the camera move in and out, the fitting room, the picker and Gus.
// Your saved look only changes when you wear something you own. Anything else is a try-on that lives in here (view()).
// While shop.open is true the game loop hands its frames to shop.frame() and nothing on the mountain moves.
import { BodyMesh, gearMesh, addGear } from './body.js';
import { Builder } from './models.js';
import { SKIS, BOARDS, OUTFITS, HEADGEAR, STARTER, drawGear, find } from './gear.js';
import { CUSTOM_COST, CUSTOM_MAX } from './progression.js';
import { Designer, perkPills } from './designer.js';
import { gus, GUS, STAND, HERO, FLOOR } from './shopmodel.js';
import { JOKES, QUIPS, Deck } from './jokes.js';
import { add, sub, mul, norm, cross, mix, clamp, ss, ease, rand, TAU } from './math.js';

const $ = (id) => document.getElementById(id);
// The original kit has no entry in OUTFITS: wearing it is outfit null.
const ORIGINAL = { id: 'default', name: 'Original Kit', note: 'Came with your ride', hex: ['#1f9aa8', '#fbad3f', '#ae8e59'] };
const TABS = [['ski', 'Skis', SKIS], ['board', 'Boards', BOARDS], ['outfit', 'Outfits', [ORIGINAL, ...OUTFITS]], ['head', 'Headgear', HEADGEAR]];
const real = (kind, id) => (kind === 'outfit' && id === 'default' ? null : id), pts = (n) => n.toLocaleString('en-US') + ' Pts';
const craftOf = (kind, or) => (kind === 'ski' ? 'ski' : kind === 'board' ? 'snowboard' : or);
const FADE = 0.42;                              // seconds to the door, and the same again on the other side
const UP = [0, 1, 0], NOBODY = { sleds: [], avalanche: null };
// Lamplight: no sky in here, so its colours only show up as reflections.
const LIGHT = { sun: [0.96, 0.86, 0.71], amb: [0.38, 0.345, 0.30], zen: [0.16, 0.10, 0.06], hor: [0.62, 0.42, 0.25], glow: [0.5, 0.34, 0.18], fog: 1e6, murk: 0, stars: 0, snow: 0, exp: 1.02 };

export class Shop {
  /** game: { renderer, audio, look, prog, changed(kind), world(k), enter(), leave() }. world draws the slope, k of the way to the door. */
  constructor(game) {
    Object.assign(this, { game, open: false, phase: 'shut', t: 0, time: 0, tab: 'ski', trying: null, asking: false, yaw: 0, twirl: 0, hop: 1, drag: null, deck: new Deck(), told: 0, joke: -1, punchAt: 0, quipAt: 0, waveAt: 0, blinkAt: 2, stage: null });
    this.g = { wave: 0, talk: 0, laugh: 0, nod: 0, blink: 0, look: 0 }; this.act = { wave: 0, talk: 0, laugh: 0, nod: 0 };
    this.r = { mode: 'ski', state: 'ride', F: [0, 0, 1], U: UP, pos: STAND, pivot: [0, 0, 0], crouch: 0.1, edge: 0, tuck: 0, brake: 0, grab: -1, grabK: 0, spinV: 0, bal: 0, seatK: 0, speed: 0, show: true, white: 0, jacket: null, look: null };
    this.body = new BodyMesh(); this.gus = new Builder(9000); this.hero = new Builder(9000);
    this.wire();
  }

  // --- Coming and going ---
  enter() {
    if (this.open) return false;
    Object.assign(this, { open: true, phase: 'in', t: 0, yaw: 0, twirl: 0, hop: 1, quipAt: 0, trying: null, asking: false });
    this.game.enter();
    document.activeElement?.blur?.();
    document.body.classList.add('shopping');
    this.fade(true);
    this.tab = this.game.look.craft === 'ski' ? 'ski' : 'board';
    this.show();
    return true;
  }
  leave() {
    if (this.phase !== 'room') return false;
    this.phase = 'out'; this.t = 0;
    if (this.tab === 'design') this.tab = this.game.look.craft === 'ski' ? 'ski' : 'board';
    this.trying = null; this.asking = false; this.punchAt = 0; // whatever was only tried on goes back on the rack
    document.activeElement?.blur?.();
    this.show();
    this.fade(true); this.panel(false);
    return true;
  }
  fade(on) { $('shopfade').classList.toggle('on', on); }
  panel(on) { document.body.classList.toggle('in-shop', on); $('shop').inert = !on; if (on) { this.measure(); $('slopes').focus({ preventScroll: true }); } }

  /** One frame. Returns once the picture is drawn. */
  frame(dt) {
    this.t += dt; this.time += dt;
    const { game } = this;
    if (this.phase === 'in') {
      if (this.t < FADE) return game.world(ss(0, FADE * 1.3, this.t));
      this.phase = 'room'; this.t = 0;
      this.fade(false); this.panel(true);
      this.act.wave = 2.4;
      this.tell();
    } else if (this.phase === 'out' && this.t >= FADE) {
      this.phase = 'back'; this.t = 0;
      this.fade(false);
      document.body.classList.remove('shopping');
    }
    if (this.phase === 'back') {
      if (this.t < FADE) return game.world(1 - ss(-FADE * 0.3, FADE, this.t));
      this.phase = 'shut'; this.open = false;
      game.world(0);
      return game.leave();
    }
    this.live(dt);
    this.draw();
    game.audio.update({ speed: 0, state: 'rest', slip: 0, brake: 0, ice: 0, pos: [0, 0, 0], d: 0, vel: [0, 0, 0] }, NOBODY, this.time, 1, 0);
  }

  // --- The room ---
  live(dt) {
    const { g, act, r } = this, t = this.time;
    for (const k in act) act[k] = Math.max(0, act[k] - dt);
    if (t > this.waveAt) { this.waveAt = t + rand(9, 15); if (this.t > 5) act.wave = 1.6; }
    if (t > this.blinkAt) this.blinkAt = t + rand(1.8, 4.5);
    if (this.punchAt && t > this.punchAt) this.punch();
    const go = (k, on, rate) => { g[k] += ((on ? 1 : 0) - g[k]) * ease(rate, dt); };
    go('wave', act.wave > 0, 7); go('talk', act.talk > 0, 14); go('laugh', act.laugh > 0, 10); go('nod', act.nod > 0, 10); go('look', act.nod > 0 || Math.sin(t * 0.4) > 0.55, 4);
    g.blink = this.blinkAt - t < 0.13 ? 1 : 0;

    // The customer: a slow sway, a twirl for new clothes and a hop for new gear.
    this.twirl *= Math.exp(-4.2 * dt); this.hop = Math.min(1, this.hop + dt / 0.55);
    if (!this.drag) this.yaw *= Math.exp(-0.25 * dt * clamp(this.t - (this.dragged ?? -9) - 2.5, 0, 4));
    const a = this.yaw + this.twirl + 0.30 * Math.sin(t * 0.55), s = Math.sin(a), c = Math.cos(a), out = [s, 0, c], across = [c, 0, -s], ski = (r.mode = (r.look = this.view()).craft === 'ski' ? 'ski' : 'snowboard') === 'ski';
    r.F = ski ? out : across; r.gaze = norm(add(mul(out, 1), mul(across, ski ? 0 : 0.18)));
    r.crouch = 0.09 + 0.035 * Math.sin(t * 1.7) + 0.5 * Math.sin(this.hop * Math.PI) * (this.hop < 0.35 || this.hop > 0.75 ? 1 : 0.2);
    r.pos = [STAND[0], STAND[1] + 0.26 * Math.max(0, Math.sin(clamp((this.hop - 0.25) / 0.55) * Math.PI)), STAND[2]];
    r.jacket = this.trying?.kind === 'outfit' ? null : this.game.jacket();
  }
  /** The look on the stage: what you own and wear, with the try-on or the draft from the Design tab over it. */
  view() {
    const L = this.game.look, d = this.tab === 'design' ? { kind: this.designer.draft.kind, id: this.designer.id } : this.trying;
    return d ? { ...L, [d.kind]: d.id, craft: craftOf(d.kind, L.craft) } : L;
  }
  /** Where the panel and the speech bubble leave room, as a rectangle in pixels. */
  measure() {
    const p = $('shop-panel').getBoundingClientRect(), side = p.left > innerWidth * 0.3, top = $('bubble').offsetTop + $('bubble-room').offsetHeight;
    this.stage = side ? { x: 0, w: p.left, y: top, h: innerHeight - top } : { x: 0, w: innerWidth, y: top, h: p.top - top };
    this.size = innerWidth + 'x' + innerHeight;
  }
  draw() {
    const { renderer } = this.game, look = this.r.look, t = this.time;
    if (!this.stage || this.size !== innerWidth + 'x' + innerHeight) this.measure();
    // Frame the counter and the stand inside the free part of the screen by shifting the lens, not by turning the camera.
    const S = this.stage, H = innerHeight, W = innerWidth, tan = 0.36, h = Math.max(S.h, 60), far = Math.max(2.72 / 2 / tan, 4.55 / 2 / (tan * (S.w / h)));
    const come = this.phase === 'out' ? ss(0, FADE, this.t) : 1 - ss(0, 1.3, this.t), aim = [0.22, 1.06, -0.55], eye = add(aim, [0.22 * Math.sin(t * 0.21) - 0.1 - 0.5 * come, 0.30 + 0.05 * Math.sin(t * 0.17), Math.min(far, 8.2) + 1.5 * come]);
    const fwd = norm(sub(aim, eye)), right = norm(cross(fwd, UP));
    const m = look.craft === 'ski' ? 'ski' : 'board', key = m + look[m], turn = (1 - this.hop) ** 2 * TAU * 0.5;
    if (this.heroKey !== key || turn > 0.001 || this.turned) {
      // The chosen skis or board stand on an easel, so that the top sheet can be seen.
      const mesh = gearMesh(m, look[m], 2), F = norm([0, 1, -0.10]), X = [Math.cos(turn), 0, Math.sin(turn)], U = norm(cross(X, F)), item = find(m, look[m]), y = FLOOR + 0.13 + item.shape.L;
      this.hero.clear();
      for (const k of m === 'ski' ? [-1, 1] : [0]) addGear(this.hero, mesh, add(mul(X, k * (item.shape.w + 0.028)), [0, 0, 0]), X, U, F, 1, 0.6);
      this.heroAt = [HERO[0], y, HERO[2]]; this.heroStill = false; this.heroKey = key; this.turned = turn > 0.001;
    } else this.heroStill = true;
    const bodies = [
      { key: 'shop-rider', builder: this.body.update(this.r, t, 1), origin: this.r.pos, show: true },
      { key: 'shop-gus', builder: gus(this.gus, t, this.g), origin: GUS, show: true },
      { key: 'shop-hero', builder: this.hero, origin: this.heroAt, show: true, still: this.heroStill },
    ];
    renderer.room({ eye, right, up: cross(right, fwd), fwd, tan: tan * (H / h), shift: [(2 * (S.x + S.w / 2)) / W - 1, 1 - (2 * (S.y + h / 2)) / H], time: t, pal: LIGHT, bodies });
    const a = renderer.project([GUS[0], FLOOR + 1.98, GUS[2]]), b = renderer.project([GUS[0], FLOOR + 1.0, GUS[2]]);
    if (a && b) {
      const w = Math.max(56, (b.y - a.y) * H * 0.95), x = a.x * W, el = $('gus');
      el.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(a.y * H).toFixed(1)}px)`; el.style.width = `${w.toFixed(0)}px`; el.style.height = `${((b.y - a.y) * H).toFixed(0)}px`;
      const B = $('bubble');
      B.style.setProperty('--tail', `${clamp(x - B.offsetLeft, 30, B.offsetWidth - 30).toFixed(0)}px`);
    }
  }

  // --- Gus ---
  say(setup, punch, kind) {
    $('setup').textContent = setup; $('punch').textContent = punch; $('bubble').dataset.kind = kind;
    const el = $('bubble'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
  /** Every visit and every tap: the next joke in the deck. The punchline waits for its beat. */
  tell() {
    this.joke = this.deck.next(); this.told++;
    const [setup] = JOKES[this.joke];
    this.say(setup, '', 'joke');
    this.act.talk = clamp(setup.length * 0.032, 0.8, 2); this.act.laugh = 0;
    this.punchAt = this.time + clamp(0.75 + setup.length * 0.022, 1.2, 2.3);
  }
  punch() {
    this.punchAt = 0; this.saidAt = this.time;
    $('punch').textContent = JOKES[this.joke][1];
    this.act.talk = 0.9; this.act.laugh = 2.0;
    this.game.audio.joke(this.told);
  }
  /** Now and then he has an opinion about your choice. Never in the middle of a joke. */
  quip(kind) {
    if (this.punchAt || this.time - (this.saidAt ?? 0) < 2.5 || this.time < this.quipAt || Math.random() > 0.4) return;
    this.quipAt = this.time + 7;
    this.crack(kind);
  }
  /** Something to say about it right now, joke or no joke. */
  crack(kind) {
    this.punchAt = 0; this.saidAt = this.time;
    const list = QUIPS[kind].filter((q) => q !== this.lastQuip), q = (this.lastQuip = list[Math.floor(Math.random() * list.length)]);
    this.say(q, '', 'quip');
    this.act.talk = 1.2; this.act.nod = 1.4;
  }

  // --- The picker ---
  /** A tap on a card: wear it if it is yours, try it on if not. */
  choose(kind, id) {
    id = real(kind, id);
    const { look: L, prog } = this.game, craft = craftOf(kind, L.craft);
    if (id !== null && !find(kind, id)) return false;
    if (!prog.owns(kind, id)) return this.tryOn(kind, id);
    if (L[kind] === id && L.craft === craft && !(kind === 'outfit' && L.dye)) { if (!this.trying) return false; this.trying = null; this.asking = false; this.flourish(kind); this.show(); return true; }
    this.wear(kind, id);
    this.game.audio.swap(); this.quip(kind); this.show();
    return true;
  }
  /** Only a preview: the saved look stays as it is. */
  tryOn(kind, id) {
    if (!find(kind, id) || this.game.prog.owns(kind, id)) return false;
    if (this.trying?.kind === kind && this.trying.id === id) return true;
    this.trying = { kind, id }; this.asking = false;
    if (TABS.some(([k]) => k === kind)) this.tab = kind;
    this.flourish(kind);
    this.game.audio.swap(); this.quip(kind); this.show();
    return true;
  }
  wear(kind, id) {
    const L = this.game.look;
    L[kind] = id; L.craft = craftOf(kind, L.craft);
    if (kind === 'outfit') L.dye = false;
    this.trying = null; this.asking = false;
    this.flourish(kind);
    this.game.changed(kind);
  }
  flourish(kind) { if (kind === 'outfit') this.twirl = -TAU; else this.hop = 0; }
  buy(kind, id) {
    const got = this.game.prog.buy(kind, id);
    if (got.ok) { this.wear(kind, id); this.game.audio.register(); this.crack('buy'); this.act.laugh = 1.2; }
    this.show();
    return got;
  }
  sell(kind, id) {
    const { look: L, prog } = this.game, got = prog.sell(kind, id);
    this.asking = false;
    if (got.ok) {
      if (L[kind] === id) { L[kind] = STARTER[kind]; if (kind === 'outfit') L.dye = false; this.flourish(kind); this.game.changed(kind); }
      if (this.trying?.kind === kind) this.trying = null;
      this.game.audio.register(); this.crack('sell');
    }
    this.show();
    return got;
  }
  /** Build a design, put it on and show it in the quiver. */
  build(design) {
    const got = this.game.prog.craft(design);
    if (got.ok) { this.wear(got.kind, got.id); this.tab = got.kind; this.fresh = got.id; this.game.audio.register(); this.crack('craft'); this.act.laugh = 1.2; }
    this.show();
    return got;
  }
  craft(c) {
    const off = this.trying; this.trying = null; this.asking = false;
    if (this.game.look.craft === c) { if (off) this.show(); return; }
    this.game.look.craft = c; this.hop = 0;
    if (this.tab === 'ski' || this.tab === 'board') this.tab = c === 'ski' ? 'ski' : 'board';
    const kind = c === 'ski' ? 'ski' : 'board';
    this.game.changed(kind); this.game.audio.swap(); this.quip(kind); this.show();
  }
  turn(tab) {
    if (tab === this.tab) return;
    if (tab === 'design') this.designer.set('kind', this.game.look.craft === 'ski' ? 'ski' : 'board');
    const was = this.view(), now = (this.tab = tab, this.trying = null, this.asking = false, this.view());
    if (was.craft !== now.craft || tab === 'design') this.hop = 0;
    this.show();
  }
  card(kind, item) {
    const c = document.createElement('button'), t = document.createElement('b'), n = document.createElement('span'), e = document.createElement('em');
    let pic;
    if (kind === 'ski' || kind === 'board') drawGear((pic = document.createElement('canvas')), item, kind);
    else if (kind === 'head') { pic = document.createElement('i'); pic.innerHTML = `<svg viewBox="0 0 48 42" aria-hidden="true" fill="currentColor" stroke-linecap="round">${item.icon}</svg>`; }
    else { pic = document.createElement('i'); pic.className = 'swatch'; for (const h of [item.hex[0], item.hex[1], item.hex[2]]) { const q = document.createElement('u'); q.style.background = h; pic.append(q); } if (item.id === 'neon') pic.firstChild.style.background = 'linear-gradient(100deg,#ff2f9e 0 30%,#16e0ff 30% 55%,#ffe92e 55% 75%,#5a22d6 75%)'; if (item.id === 'camo') pic.firstChild.style.background = 'radial-gradient(circle at 20% 30%,#4d6b3a 0 22%,transparent 23%),radial-gradient(circle at 70% 65%,#8a7a4e 0 20%,transparent 21%),radial-gradient(circle at 85% 15%,#20261c 0 24%,transparent 25%),radial-gradient(circle at 40% 85%,#20261c 0 20%,transparent 21%),#1f3d2b'; }
    c.type = 'button'; c.dataset.item = item.id; t.textContent = this.game.prog.name(kind, item.id) || item.name; n.textContent = item.note; c.append(pic, t, n, e);
    if (item.perks) c.insertBefore(perkPills(item.perks), e);
    if (item.custom) { const tag = document.createElement('u'); tag.className = 'custom'; tag.textContent = 'Custom'; c.append(tag); c.dataset.custom = ''; }
    this.tap(c, () => this.choose(kind, item.id));
    return c;
  }
  tap(el, fn) { el.addEventListener('click', () => { this.game.audio.start(); fn(); }); }
  wire() {
    const tap = (el, fn) => this.tap(el, fn);
    tap($('slopes'), () => this.leave()); tap($('joke'), () => this.tell()); tap($('gus'), () => this.tell());
    for (const b of document.querySelectorAll('[data-craft]')) tap(b, () => this.craft(b.dataset.craft));
    for (const [kind, name, list] of TABS) {
      const b = document.createElement('button'), box = document.createElement('div');
      b.type = 'button'; b.textContent = name; b.dataset.tab = kind; tap(b, () => this.turn(kind));
      $('shop-tabs').append(b);
      box.className = 'cards'; box.dataset.cards = kind; box.setAttribute('role', 'group'); box.setAttribute('aria-label', name);
      for (const item of list) box.append(this.card(kind, item));
      $('shop-items').append(box);
    }
    this.designer = new Designer({ tap, changed: (spun) => { if (this.tab !== 'design') return; if (spun) { this.hop = 0; this.game.audio.swap(); } this.deal(); } });
    const d = document.createElement('button');
    d.type = 'button'; d.textContent = 'Design'; d.dataset.tab = 'design'; tap(d, () => this.turn('design'));
    $('shop-tabs').append(d); $('shop-items').append(this.designer.el);
    tap($('deal-go'), () => this.go()); tap($('deal-yes'), () => { if (this.asking) this.sell(this.tab, this.game.look[this.tab]); });
    const stage = $('shop');
    stage.addEventListener('keydown', (e) => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (this.key(e.code)) e.preventDefault(); });
    // Drag anywhere on the picture to turn the customer round.
    const pic = $('shop-stage');
    pic.addEventListener('pointerdown', (e) => { if (e.button > 0) return; this.drag = { id: e.pointerId, x: e.clientX }; pic.setPointerCapture?.(e.pointerId); });
    pic.addEventListener('pointermove', (e) => { if (this.drag?.id !== e.pointerId) return; this.yaw += (e.clientX - this.drag.x) * 0.011; this.drag.x = e.clientX; });
    for (const n of ['pointerup', 'pointercancel']) pic.addEventListener(n, (e) => { if (this.drag?.id === e.pointerId) { this.drag = null; this.dragged = this.t; this.yaw -= TAU * Math.round(this.yaw / TAU); } });
  }
  /** Keys while the shop is open. */
  key(code) {
    if (code === 'Escape' && this.asking) { this.asking = false; this.deal(); return true; }
    if (code === 'KeyB' || code === 'Escape') return this.leave() || true;
    if (this.phase === 'room' && code === 'KeyJ') { this.tell(); return true; }
    return false;
  }
  show() {
    const { look: L, prog } = this.game, T = this.trying;
    for (const b of document.querySelectorAll('[data-craft]')) b.setAttribute('aria-pressed', String(b.dataset.craft === (T ? craftOf(T.kind, L.craft) : L.craft)));
    for (const b of $('shop-tabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === this.tab));
    $('shop-panel').classList.toggle('designing', this.tab === 'design');
    this.designer.el.hidden = this.tab !== 'design';
    for (const box of $('shop-items').querySelectorAll('[data-cards]')) {
      const kind = box.dataset.cards, on = kind === this.tab, was = !box.hidden, mine = prog.customs.filter((c) => c.kind === kind);
      box.hidden = !on;
      // Customs come after the catalog, newest first.
      for (const c of box.querySelectorAll('[data-custom]')) if (!mine.some((m) => m.id === c.dataset.item)) c.remove();
      for (const m of mine) if (![...box.children].some((c) => c.dataset.item === m.id)) box.insertBefore(this.card(kind, find(kind, m.id)), box.querySelector('[data-custom]'));
      for (const c of box.children) {
        const id = real(kind, c.dataset.item), o = prog.offer(kind, id), worn = id === L[kind], em = c.querySelector('em');
        c.setAttribute('aria-pressed', String(worn && !(kind === 'outfit' && L.dye && id) && craftOf(kind, L.craft) === L.craft));
        c.classList.toggle('trying', T?.kind === kind && T.id === id); c.classList.toggle('locked', o.locked);
        em.textContent = o.owned ? (worn ? 'Owned · Equipped' : 'Owned') : o.locked ? `Unlocks Lv ${o.level}` : `Buy · ${pts(o.cost)}`;
        em.dataset.is = o.owned ? 'owned' : o.locked ? 'locked' : 'sale';
      }
      const see = on && (this.fresh ? [...box.children].find((c) => c.dataset.item === this.fresh) : !was && box.querySelector('[aria-pressed="true"]'));
      if (see) { see.scrollIntoView({ block: 'nearest', inline: 'nearest' }); this.fresh = null; }
    }
    this.deal();
    if (this.phase === 'room') this.measure();
  }
  /** The row under the shelves: what the picked item costs, or what Gus gives for it. */
  deal() {
    const { look: L, prog } = this.game, T = this.trying, go = $('deal-go'), yes = $('deal-yes'), kind = this.tab;
    const set = (name, note, label, act, tone = '') => { $('deal-name').textContent = name; $('deal-note').textContent = note; go.textContent = label; go.hidden = !label; go.disabled = !act; go.className = tone; this.press = act; };
    yes.hidden = !this.asking; $('deal').classList.toggle('asking', this.asking);
    if (kind === 'design') {
      const d = this.designer.design, short = CUSTOM_COST - prog.points, full = prog.customs.length >= CUSTOM_MAX;
      if (full) set('Your quiver is full', `${CUSTOM_MAX} customs is the limit. Sell one to make room.`, 'Quiver full', null);
      else set(d.name, `Custom ${d.kind === 'ski' ? 'skis' : 'snowboard'} · ${prog.customs.length} of ${CUSTOM_MAX} in your quiver`, short > 0 ? `Need ${short.toLocaleString('en-US')} more Pts` : `Craft & Save to Quiver · ${pts(CUSTOM_COST)}`, short > 0 ? null : () => this.build(this.designer.design), 'main');
    } else if (T) {
      const o = prog.offer(T.kind, T.id), name = prog.name(T.kind, T.id);
      if (o.locked) set(name, `Trying on · ${pts(o.cost)}`, `Unlocks Lv ${o.level}`, null);
      else if (o.short) set(name, `Trying on · ${pts(o.cost)}`, `Need ${o.short.toLocaleString('en-US')} more Pts`, null);
      else set(name, 'Trying on', `Buy · ${pts(o.cost)}`, () => this.buy(T.kind, T.id), 'main');
    } else {
      const id = L[kind], o = prog.offer(kind, id), name = id === null ? ORIGINAL.name : prog.name(kind, id);
      if (o.starter) set(name, 'Starter gear, yours for good', '', null);
      else if (this.asking) set(`Sell ${name}?`, `Gus pays ${pts(o.refund)}`, 'Keep it', () => { this.asking = false; this.deal(); });
      else set(name, o.custom ? 'Custom · Equipped' : 'Owned · Equipped', `Sell (+${pts(o.refund)})`, () => { this.asking = true; this.deal(); });
    }
  }
  go() { this.press?.(); }
}
