// DOM heads-up display. Writes only when a value changes.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

export class Hud {
  constructor() { this.cache = {}; this.visible = true; }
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

  update(r, score, zone, alt) {
    this.set('speed', String(Math.round(r.speed * 3.6)));
    this.set('zone', zone);
    this.set('alt', `${fmt(alt)} m`);
    this.set('dist', score.dist < 1000 ? `${Math.round(score.dist)} m` : `${(score.dist / 1000).toFixed(1)} km`);
    this.set('score', fmt(score.total));
    this.set('best', 'Best ' + fmt(Math.max(score.best, score.total)));
    this.set('combo', '×' + String(+score.combo.toFixed(1)));
    this.flag('combo', 'hot', score.combo > 1);
    this.style('combobar', 'transform', `scaleX(${(score.combo > 1 ? score.left : 0).toFixed(2)})`);
    const g = r.state === 'grind';
    this.flag('balance', 'on', g);
    if (g) this.style('needle', 'left', `${(50 + r.bal * 46).toFixed(1)}%`);
  }
  live(text) { if (this.cache.live === text) return; this.cache.live = text; $('live').textContent = text; $('live').classList.toggle('on', !!text); }
  /** Avalanche meter: metres between you and the front, or null. */
  danger(gap) {
    this.flag('danger', 'on', gap !== null);
    if (gap === null) return;
    this.set('gap', `${Math.max(0, Math.round(gap))} m`);
    this.style('gapbar', 'transform', `scaleX(${Math.max(0, Math.min(1, 1 - gap / 110)).toFixed(2)})`);
    this.flag('danger', 'close', gap < 30);
  }
  callout(title, detail = '', tone = '') {
    const box = $('callouts'), el = document.createElement('div'), a = document.createElement('b'), b = document.createElement('span');
    el.className = 'callout ' + tone;
    a.textContent = title; b.textContent = detail;
    el.append(a, b);
    box.append(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.remove(), tone === 'bad' || tone === 'alert' ? 2600 : 1900);
  }
}
