// A visit to the Ski & Bow Rack: the camera move in and out, the fitting room, the picker and Gus.
// Your saved look only changes when you wear something you own. Anything else is a try-on that lives in here (view()).
// While shop.open is true the game loop hands its frames to shop.frame() and nothing on the mountain moves.
import { BodyMesh } from './body.js';
import { Builder } from './models.js';
import { SKIS, BOARDS, OUTFITS, HEADGEAR, STARTER, drawGear, find } from './gear.js';
import { CUSTOM_COST, CUSTOM_MAX } from './progression.js';
import { Designer, perkPills } from './designer.js';
import { gus, GUS, STAND, HERO, FLOOR } from './shopmodel.js';
import { Artwork, Framing, Glide, STILL, gearModel, heroBuilder, qaxis, qmat, qmix, qmul, qturn, sway } from './inspect.js';
import { JOKES, QUIPS, Deck } from './jokes.js';
import { add, sub, mul, norm, cross, lerp3, mix, clamp, ss, ease, rand, TAU } from './math.js';

const $ = (id) => document.getElementById(id);
// The original kit has no entry in OUTFITS: wearing it is outfit null.
const ORIGINAL = { id: 'default', name: 'Original Kit', note: 'Came with your ride', hex: ['#1f9aa8', '#fbad3f', '#ae8e59'] };
const TABS = [['ski', 'Skis', SKIS], ['board', 'Boards', BOARDS], ['outfit', 'Outfits', [ORIGINAL, ...OUTFITS]], ['head', 'Headgear', HEADGEAR]];
const real = (kind, id) => (kind === 'outfit' && id === 'default' ? null : id), pts = (n) => n.toLocaleString('en-US') + ' Pts';
const craftOf = (kind, or) => (kind === 'ski' ? 'ski' : kind === 'board' ? 'snowboard' : or);
const FADE = 0.42;                              // seconds to the door, and the same again on the other side
const CLOSE = [2.35, 1.22, 0.95], LENS = 0.36, LONG = 0.20; // where gear is held for its close-up; half the height of the picture at 1 m, in the room and close up
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const UP = [0, 1, 0], NOBODY = { sleds: [], avalanche: null };
// Lamplight: no sky in here, so its colours only show up as reflections.
const LIGHT = { sun: [0.96, 0.86, 0.71], amb: [0.38, 0.345, 0.30], zen: [0.16, 0.10, 0.06], hor: [0.62, 0.42, 0.25], glow: [0.5, 0.34, 0.18], fog: 1e6, murk: 0, stars: 0, snow: 0, exp: 1.02 };

export class Shop {
  /** game: { renderer, audio, look, prog, changed(kind), world(k), enter(), leave() }. world draws the slope, k of the way to the door. */
  constructor(game) {
    Object.assign(this, { game, open: false, phase: 'shut', t: 0, time: 0, tab: 'ski', trying: null, asking: false, yaw: 0, twirl: 0, hop: 1, drag: null, deck: new Deck(), told: 0, joke: -1, punchAt: 0, quipAt: 0, waveAt: 0, blinkAt: 2, stage: null });
    this.g = { wave: 0, talk: 0, laugh: 0, nod: 0, blink: 0, look: 0 }; this.act = { wave: 0, talk: 0, laugh: 0, nod: 0 };
    this.r = { mode: 'ski', state: 'ride', F: [0, 0, 1], U: UP, pos: STAND, pivot: [0, 0, 0], crouch: 0.1, edge: 0, tuck: 0, brake: 0, grab: -1, grabK: 0, spinV: 0, bal: 0, seatK: 0, speed: 0, show: true, white: 0, jacket: null, look: null };
    this.body = new BodyMesh(); this.gus = new Builder(9000); this.hero = heroBuilder();
    // The close-up. q: how the gear has been turned by hand, spin: what is left of a flourish, rig: the camera on its way, art: the graphic.
    Object.assign(this, { q: STILL, fling: [0, 0], spin: 0, idle: 1, homing: false, rig: null, near: 0, art: new Artwork(game.renderer.quality > 0.8 ? 2048 : 1536) });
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
      this.phase = 'room'; this.t = 0; this.rig = null; this.spin = 0; this.q = STILL; this.fling = [0, 0]; this.homing = false;
      this.game.renderer.crisp(true);
      this.fade(false); this.panel(true);
      this.act.wave = 2.4;
      this.tell();
    } else if (this.phase === 'out' && this.t >= FADE) {
      this.phase = 'back'; this.t = 0; this.drag = null;
      this.game.renderer.crisp(false);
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
    this.draw(dt);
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
    if (!this.drag) this.yaw *= Math.exp(-(this.homing ? 5 : 0.25 * clamp(this.t - (this.dragged ?? -9) - 2.5, 0, 4)) * dt);
    // The gear up close: it follows the hand, coasts to a stop and stays there until it is sent home.
    this.spin *= Math.exp(-4.2 * dt);
    if (this.homing) { this.q = qmix(this.q, STILL, ease(5.5, dt)); if (Math.abs(this.q[3]) > 0.99999 && Math.abs(this.yaw) < 0.004) { this.q = STILL; this.homing = false; } }
    else if (!this.drag) { this.roll(this.fling[0] * dt, this.fling[1] * dt); this.fling = this.fling.map((v) => v * Math.exp(-3.2 * dt)); }
    this.idle += ((this.drag || CALM.matches ? 0 : 1) - this.idle) * ease(this.drag ? 9 : 1.2, dt);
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
    const p = $('shop-panel').getBoundingClientRect(), side = p.left > innerWidth * 0.3, top = $('bubble').offsetTop + Math.max($('bubble-room').offsetHeight, $('bubble').offsetHeight + 6);
    const pill = $('shop-panel').querySelector('.purse'), floor = getComputedStyle(pill).position === 'absolute' ? pill.getBoundingClientRect().top - 4 : innerHeight; // on small landscape screens the level sits over the picture
    this.stage = side ? { x: 0, w: p.left, y: top, h: floor - top } : { x: 0, w: innerWidth, y: top, h: p.top - top };
    this.size = innerWidth + 'x' + innerHeight;
    const tools = $('inspect'); // the hint and Reset View sit in the lower right corner of the picture
    tools.style.right = `${innerWidth - this.stage.x - this.stage.w}px`; tools.style.bottom = `${side ? 0 : Math.max(0, innerHeight - this.stage.y - this.stage.h)}px`;
  }
  /** Turn the gear up close by x radians about the upright axis of the picture and y about the level one. */
  roll(x, y) { if (x || y) { const q = qmul(qmul(qaxis(0, 1, 0, x), qaxis(1, 0, 0, y)), this.q), l = Math.hypot(...q); this.q = q.map((v) => v / l); } }
  /** Send everything that was turned by hand back to where it started. */
  home() { this.homing = true; this.drag = null; this.fling = [0, 0]; this.yaw -= TAU * Math.round(this.yaw / TAU); }
  /** Where the camera wants to be for the open tab: [aim x y z, offset x y, log distance, lens shift x y, log lens, close-up 0..1]. */
  shot() {
    const S = this.stage, H = innerHeight, W = innerWidth, h = Math.max(S.h, 60), A = S.w / h, shift = [(2 * (S.x + S.w / 2)) / W - 1, 1 - (2 * (S.y + h / 2)) / H], lens = (tan) => Math.log(tan * (H / h));
    if (this.phase === 'room' && this.tab === 'design') {
      const { kind, item } = this.art, key = [kind, ...Object.values(item.shape), S.w, h].join();
      if (this.framing?.key !== key) this.framing = Object.assign(new Framing(kind, item.shape, S.w, h, LONG), { key });
      const f = this.framing, far = f.far(qmul(qmul(this.q, sway(this.time, this.idle)), f.rest));
      return [CLOSE[0] + f.mid[0], CLOSE[1] + f.mid[1], CLOSE[2], 0, 0, Math.log(far), ...shift, lens(LONG), 1];
    }
    // The fitting room: customer, stand and easel for skis and boards, and Gus and his counter as well for everything else.
    const gear = this.tab === 'ski' || this.tab === 'board', aim = gear ? [1.30, 0.90, -0.1] : [0.22, 1.06, -0.55], size = gear ? [2.72, 2.52] : [4.55, 2.72];
    return [...aim, -0.1, 0.30, Math.log(Math.min(Math.max(size[1], size[0] / A) / 2 / LENS, 8.2)), ...shift, lens(LENS), 0];
  }
  draw(dt) {
    const { renderer } = this.game, look = this.r.look, t = this.time, { art } = this, size = innerWidth + 'x' + innerHeight;
    if (!this.stage || this.size !== size) this.measure();
    // The easel shows what is picked. A new graphic shows at once and sharpens over the next few frames.
    const m = look.craft === 'ski' ? 'ski' : 'board', gear = find(m, look[m]);
    art.want(m, gear);
    art.work(this.rig ? 6 : Infinity);
    const { kind, item } = art, shape = kind + Object.values(item.shape).join();
    this.heroStill = this.heroKey === shape;
    if (!this.heroStill) { gearModel(this.hero, kind, item.shape); this.heroKey = shape; }

    const goal = this.shot();
    if (!this.rig) this.rig = new Glide(goal);
    if (this.framed !== size) { this.framed = size; for (const i of [6, 7, 8]) { this.rig.x[i] = goal[i]; this.rig.v[i] = 0; } } // a resized window is not a camera move
    const [ax, ay, az, ox, oy, far, sx, sy, lens, near] = this.rig.step(goal, dt, 4.6), k = (this.near = clamp(near)), room = 1 - k;
    // Frame the subject inside the free part of the screen by shifting the lens, not by turning the camera.
    const come = this.phase === 'out' ? ss(0, FADE, this.t) : 1 - ss(0, 1.3, this.t), aim = [ax, ay, az];
    const eye = add(aim, [ox + room * (0.22 * Math.sin(t * 0.21) - 0.5 * come), oy + room * 0.05 * Math.sin(t * 0.17), Math.exp(far) + 1.5 * come]);
    const fwd = norm(sub(aim, eye)), right = norm(cross(fwd, UP));
    // From leaning on the easel to being held up to the lens.
    const f = this.framing, lean = qmul(qaxis(0, 1, 0, this.yaw), qaxis(1, 0, 0, -0.0997)), held = f ? qmul(qmul(this.q, sway(t, this.idle)), f.rest) : lean;
    const pose = qmul(k > 0.0005 ? qmix(lean, held, k) : lean, qaxis(0, 1, 0, this.spin)), at = lerp3([HERO[0], FLOOR + 0.13 + item.shape.L, HERO[2]], CLOSE, k);
    this.pose = { q: pose, at };
    const bodies = [
      { key: 'shop-rider', builder: this.body.update(this.r, t, 1), origin: this.r.pos, show: true },
      { key: 'shop-gus', builder: gus(this.gus, t, this.g), origin: GUS, show: true },
      { key: 'shop-hero', builder: this.hero, origin: at, matrix: qmat(pose), show: true, still: this.heroStill, star: true },
    ];
    renderer.room({ eye, right, up: cross(right, fwd), fwd, tan: Math.exp(lens), shift: [sx, sy], time: t, pal: LIGHT, bodies, art, hush: k });
    const W = innerWidth, H = innerHeight;
    const a = renderer.project([GUS[0], FLOOR + 1.98, GUS[2]]), b = renderer.project([GUS[0], FLOOR + 1.0, GUS[2]]);
    if (a && b) {
      const w = Math.max(56, (b.y - a.y) * H * 0.95), x = a.x * W, el = $('gus');
      el.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(a.y * H).toFixed(1)}px)`; el.style.width = `${w.toFixed(0)}px`; el.style.height = `${((b.y - a.y) * H).toFixed(0)}px`;
      const B = $('bubble');
      B.style.setProperty('--tail', `${clamp(x - B.offsetLeft, 30, B.offsetWidth - 30).toFixed(0)}px`);
    }
  }

  /** For tests: what the camera and the gear are doing. */
  get inspect() {
    const { renderer } = this.game, v = renderer.view, pts = [];
    if (this.framing && this.pose) for (const p of this.framing.pts) { const s = v && renderer.project(add(this.pose.at, qturn(this.pose.q, p))); if (s) pts.push([s.x * innerWidth, s.y * innerHeight]); }
    const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
    return { tab: this.tab, close: this.near, stage: this.stage && { ...this.stage }, q: [...this.q], yaw: this.yaw, dragging: !!this.drag, homing: this.homing, roll: this.framing?.roll, eye: v?.eye && [...v.eye], ready: !this.art.next, version: this.art.version, pixels: renderer.w / innerWidth,
      box: pts.length ? { left: Math.min(...X), right: Math.max(...X), top: Math.min(...Y), bottom: Math.max(...Y) } : null };
  }

  // --- Gus ---
  say(setup, punch, kind) {
    $('setup').textContent = setup; $('punch').textContent = punch; $('bubble').dataset.kind = kind;
    const el = $('bubble'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    if (this.phase === 'room') this.measure(); // a long joke needs more room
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
    if (this.phase === 'room') this.measure();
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
  flourish(kind) { if (kind === 'outfit') this.twirl = -TAU; else { this.hop = 0; if (kind !== 'head') this.whirl(); } }
  /** Once round for a new pair or graphic, right from where it is. */
  whirl() { if (!CALM.matches && this.spin < 2) this.spin += TAU; }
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
    this.game.look.craft = c; this.flourish('ski');
    if (this.tab === 'ski' || this.tab === 'board') this.tab = c === 'ski' ? 'ski' : 'board';
    const kind = c === 'ski' ? 'ski' : 'board';
    this.game.changed(kind); this.game.audio.swap(); this.quip(kind); this.show();
  }
  turn(tab) {
    if (tab === this.tab) return;
    if (tab === 'design') this.designer.set('kind', this.game.look.craft === 'ski' ? 'ski' : 'board');
    const was = this.view(), now = (this.tab = tab, this.trying = null, this.asking = false, this.view());
    if (was.craft !== now.craft || tab === 'design') this.hop = 0;
    this.home();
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
    this.designer = new Designer({ tap, changed: (spun) => { if (this.tab !== 'design') return; if (spun) { this.flourish('ski'); this.game.audio.swap(); } this.deal(); } });
    const d = document.createElement('button');
    d.type = 'button'; d.textContent = 'Design'; d.dataset.tab = 'design'; tap(d, () => this.turn('design'));
    $('shop-tabs').append(d); $('shop-items').append(this.designer.el);
    tap($('deal-go'), () => this.go()); tap($('deal-yes'), () => { if (this.asking) this.sell(this.tab, this.game.look[this.tab]); });
    const stage = $('shop');
    stage.addEventListener('keydown', (e) => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (this.key(e.code)) e.preventDefault(); });
    tap($('view-reset'), () => this.home());
    // Drag anywhere on the picture: in the Design tab the gear turns any way you like, elsewhere the customer turns round and the easel with them.
    const pic = $('shop-stage');
    pic.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || this.drag || this.phase !== 'room') return;
      e.preventDefault();
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp }; this.fling = [0, 0]; this.homing = false;
      $('inspect').classList.add('used');
      pic.setPointerCapture?.(e.pointerId);
    });
    pic.addEventListener('pointermove', (e) => {
      const g = this.drag;
      if (g?.id !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y, dt = Math.max(e.timeStamp - g.at, 4) / 1000;
      if (this.tab === 'design') {
        const s = 0.0095; // radians per pixel
        this.roll(dx * s, dy * s);
        this.fling = [dx, dy].map((v, i) => clamp(mix(this.fling[i], (v * s) / dt, 0.4), -7, 7));
      } else this.yaw += dx * 0.011;
      g.x = e.clientX; g.y = e.clientY; g.at = e.timeStamp;
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pic.addEventListener(n, (e) => {
      if (this.drag?.id !== e.pointerId) return;
      if (e.timeStamp - this.drag.at > 70) this.fling = [0, 0]; // held still before letting go
      this.drag = null; this.dragged = this.t; this.yaw -= TAU * Math.round(this.yaw / TAU);
    });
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
    $('shop').classList.toggle('close-up', this.tab === 'design'); $('inspect').hidden = !['ski', 'board', 'design'].includes(this.tab);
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
