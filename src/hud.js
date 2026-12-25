// DOM heads-up display. Writes only when a value changes.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

const LONG = {
  metric: { speed: 3.6, name: 'km/h', dist: (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`), alt: (a) => `${fmt(a)} m`, near: (m) => `${Math.round(m)} m`, up: (m) => `${m.toFixed(1)} m` },
  imperial: { speed: 2.23694, name: 'mph', dist: (m) => (m < 305 ? `${fmt(m * 3.28084)} ft` : `${(m / 1609.344).toFixed(1)} mi`), alt: (a) => `${fmt(a)} ft`, near: (m) => `${Math.round(m * 3.28084)} ft`, up: (m) => `${Math.round(m * 3.28084)} ft` },
};
const BADGE = { g: ['●', 'Green'], b: ['■', 'Blue'], k: ['◆', 'Black'], kk: ['◆◆', 'Double black'] };

export class Hud {
  constructor() {
    this.cache = {}; this.visible = true; this.unit = LONG.metric;
    // Level, XP bar and points: the same strip on the title screen, on the run and in the shop.
    this.purses = [...document.querySelectorAll('.purse')].map((el) => {
      const [lv, rank, track, bar, pts] = ['b', 'span', 'div', 'i', 'b'].map((t) => document.createElement(t));
      lv.className = 'lv'; rank.className = 'rank'; track.className = 'track'; pts.className = 'pts'; track.append(bar); el.append(lv, rank, track, pts);
      return { el, lv, rank, bar, pts };
    });
  }
  progress(p) {
    const now = [`Lv ${p.level}`, p.rank, p.part.toFixed(3), `${fmt(p.points)} Pts`].join('|');
    if (this.cache.progress === now) return;
    this.cache.progress = now;
    for (const e of this.purses) {
      e.lv.textContent = `Lv ${p.level}`; e.rank.textContent = p.rank; e.pts.textContent = `${fmt(p.points)} Pts`;
      e.bar.style.transform = `scaleX(${p.part.toFixed(3)})`; e.el.title = `${fmt(p.xp)} XP. ${fmt(Math.max(0, p.at.next - p.xp))} to level ${p.level + 1}`;
    }
  }
  /** The Pts and XP multiplier: a dial that empties over the time left (0 to 1) and jumps with every link. */
  chain(mult, left, links) {
    const on = mult > 1, more = links > (this.links || 0);
    this.links = links;
    this.flag('chain', 'on', on);
    if (!on) return;
    const q = Math.round(left * 100);
    this.set('chain-x', `×${mult}`);
    if (this.cache.dial !== q) { this.cache.dial = q; $('chain').style.setProperty('--left', q + '%'); }
    if (this.cache.tier !== mult) { this.cache.tier = mult; $('chain').dataset.tier = mult; }
    this.flag('chain', 'low', left < 0.25);
    if (more && !matchMedia('(prefers-reduced-motion: reduce)').matches) $('chain-dial').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.55) rotate(-7deg)', offset: 0.25 }, { transform: 'scale(.93)', offset: 0.6 }, { transform: 'none' }], { duration: 480, easing: 'ease-out' });
  }
  /** Metres to the pack for the Catch up button, or null to put it away. */
  regroup(gap) { this.flag('catchup', 'on', gap !== null); if (gap !== null) this.set('catchup-gap', this.unit.dist(gap)); }
  /** Where the HUD is right now, as rectangles for things that must stay clear of it. Measured twice a second. */
  busy(now) {
    if (now - (this.busyAt ?? -1e9) > 500) {
      this.busyAt = now;
      this.rects = [...document.querySelectorAll('.stat, #danger.on, .callout, #live.on, #balance.on, #chain.on, #riders, #catchup.on, #tools button, #pads button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
    }
    return this.rects;
  }
  /** "+N Pts" beside the balance. Earnings close together share one. */
  earned(n) {
    this.gain = (this.gain || 0) + n;
    this.gainAt ??= setTimeout(() => {
      const el = document.createElement('span');
      el.className = 'gain'; el.textContent = `+${fmt(this.gain)} Pts`; this.gain = 0; this.gainAt = null;
      $('gains').replaceChildren(el);
      setTimeout(() => el.remove(), 1500);
    }, 350);
  }
  /** Units, lead text, selector state and the mini trail map for a mountain. */
  place(m) {
    this.unit = LONG[m.units];
    this.stops = m.stops ? m.stops.length : 0;
    document.body.dataset.mountain = m.id;
    this.set('unit', this.unit.name);
    this.set('lead', m.lead);
    for (const b of document.querySelectorAll('[data-mountain-pick]')) b.setAttribute('aria-pressed', String(b.dataset.mountainPick === m.id));
    $('resort').hidden = !this.stops;
    if (this.stops) { this.path = $('trail'); this.len = this.path.getTotalLength(); }
  }
  /** Current named run, lap and the dot on the trail map. t: 0 summit, 1 base. stop: index of the lit label. */
  resort(run, lap, t, stop, stops) {
    const [mark, word] = BADGE[run.grade];
    this.set('runmark', mark); this.set('runname', run.name); this.set('lap', `Lap ${lap}`); this.set('stop', stops[stop]);
    if (this.cache.grade !== run.grade) { this.cache.grade = run.grade; $('runmark').dataset.grade = run.grade; $('runmark').setAttribute('aria-label', word); }
    const q = Math.round(t * 200) / 200;
    if (this.cache.dot === q) return;
    this.cache.dot = q;
    const p = this.path.getPointAtLength(q * this.len), dot = $('dot');
    dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.y.toFixed(1));
    this.path.style.strokeDasharray = `${(q * this.len).toFixed(1)} 999`;
  }
  set(id, text) { if (this.cache[id] === text) return; this.cache[id] = text; $(id).textContent = text; }
  style(id, prop, v) { const k = id + prop; if (this.cache[k] === v) return; this.cache[k] = v; $(id).style[prop] = v; }
  flag(id, cls, on) { const k = id + '.' + cls; if (this.cache[k] === on) return; this.cache[k] = on; $(id).classList.toggle(cls, on); }
  toggle() { this.visible = !this.visible; document.body.classList.toggle('cinematic', !this.visible); }
  playing(on) { document.body.classList.toggle('playing', on); }
  paused(on) { document.body.classList.toggle('paused', on); }
  mode(m) {
    document.body.dataset.mode = m;
    $('mode').textContent = m === 'ski' ? 'Skis' : 'Snowboard';
    for (const b of document.querySelectorAll('[data-mode-pick]')) b.setAttribute('aria-pressed', String(b.dataset.modePick === m));
  }
  muted(m) { $('mute').textContent = m ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', String(m)); }
  /** Every Tilt button and its Zero button. */
  tilt(on, armed) {
    for (const b of document.querySelectorAll('[data-tilt]')) { b.textContent = armed ? 'Enable Tilt' : on ? 'Tilt On' : 'Tilt Off'; b.setAttribute('aria-pressed', String(on)); }
    for (const b of document.querySelectorAll('[data-zero]')) b.hidden = !on;
    this.hint(armed ? 'Tap Tilt to enable motion' : '');
  }
  /** The line under the start button. */
  hint(text, ms = 0) { clearTimeout(this.hintAt); $('tilt-note').textContent = text; if (ms) this.hintAt = setTimeout(() => this.hint(''), ms); }

  update(r, score, zone, alt) {
    this.set('speed', String(Math.round(r.speed * this.unit.speed)));
    this.set('zone', zone);
    this.set('alt', this.unit.alt(alt));
    this.set('dist', this.unit.dist(score.dist));
    this.set('score', fmt(score.total));
    this.set('best', 'Best ' + fmt(Math.max(score.best, score.total)));
    this.set('combo', '×' + String(+score.combo.toFixed(1)));
    this.flag('combo', 'hot', score.combo > 1);
    this.style('combobar', 'transform', `scaleX(${(score.combo > 1 ? score.left : 0).toFixed(2)})`);
    const g = r.state === 'grind';
    this.flag('balance', 'on', g);
    if (g) this.style('needle', 'left', `${(50 + r.bal * 46).toFixed(1)}%`);
  }
  /** The one line left on screen during lift rides and rests, or null. */
  zen(z) {
    this.bodyFlag('zen', !!z);
    if (!z) return;
    this.set('zen-verb', z.verb); this.set('zen-name', z.name); this.set('zen-alt', z.alt); this.set('zen-hint', z.hint);
    this.style('zen-bar', 'transform', `scaleX(${z.progress.toFixed(3)})`);
  }
  bodyFlag(cls, on) { const k = 'body.' + cls; if (this.cache[k] === on) return; this.cache[k] = on; document.body.classList.toggle(cls, on); }
  live(text) { if (this.cache.live === text) return; this.cache.live = text; $('live').textContent = text; $('live').classList.toggle('on', !!text); }
  /** Avalanche meter: metres between you and the front, or null. */
  danger(gap) {
    this.flag('danger', 'on', gap !== null);
    if (gap === null) return;
    this.set('gap', this.unit.near(Math.max(0, gap)));
    this.style('gapbar', 'transform', `scaleX(${Math.max(0, Math.min(1, 1 - gap / 110)).toFixed(2)})`);
    this.flag('danger', 'close', gap < 30);
  }
  /** reward: a second line for shop points. */
  callout(title, detail = '', tone = '', reward = '') {
    const box = $('callouts'), el = document.createElement('div'), a = document.createElement('b'), b = document.createElement('span');
    el.className = 'callout ' + tone;
    a.textContent = title; b.textContent = detail;
    el.append(a, b);
    if (reward) { const c = document.createElement('em'); c.textContent = reward; el.classList.add('paid'); el.append(c); }
    box.append(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.remove(), tone === 'level' || tone === 'first' ? 3400 : tone === 'bad' || tone === 'alert' ? 2600 : 1900);
  }
}
