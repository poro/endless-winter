// The Design tab: a form for one custom pair of skis or snowboard. The shop shows the draft and rings it up.
import { PATTERNS, BASES, ACCENTS, EDGES, cleanDesign, cleanTitle, encodeDesign, drawGear, find, perksOf, perkText } from './gear.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const PLACES = ['Wolf Creek', 'Pagosa', 'Alberta Peak', 'Knife Ridge', 'Midnight', 'Treasure Falls', 'San Juan', 'First Chair', 'Backcountry', 'Blue Moon'];
const THINGS = { ski: ['Ripper', 'Powder', 'Carve', 'Rockets', 'Planks', 'Sticks', 'Express'], board: ['Ripper', 'Powder', 'Carve', 'Surfer', 'Slasher', 'Plank', 'Cruiser'] };
/** "Wolf Creek Ripper", "Pagosa Powder 118" and friends, 24 letters at most. */
export function randomName(kind) {
  const s = `${pick(PLACES)} ${pick(THINGS[kind])}`;
  return Math.random() < 0.4 && s.length < 21 ? `${s} ${90 + Math.floor(Math.random() * 40)}` : s;
}
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
/** A row of small pills with what a ski or board is good at. */
export const perkPills = (perks) => { const el = make('small', { className: 'perks' }); for (const t of perkText(perks)) el.append(make('u', { textContent: t }), ' '); return el; };

export class Designer {
  /** on: { tap(el, fn), changed(spun) }. spun: the piece itself changed, not only its colours. */
  constructor(on) {
    this.on = on;
    this.draft = { kind: 'board', name: randomName('board'), base: BASES[3][1], accent: ACCENTS[2][1], pattern: 'peaks', edge: EDGES[0][1] };
    const row = (label, ...kids) => make('div', { className: 'field' }, make('h4', { textContent: label.split(' ')[0] }, make('span', { textContent: label.slice(label.split(' ')[0].length) })), ...kids);
    const group = (label, cls, kids) => { const g = make('div', { className: cls }, ...kids); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); return g; };
    const button = (key, value, props, ...kids) => { const b = make('button', { type: 'button', ...props }, ...kids); b.dataset.set = key; b.dataset.value = value; on.tap(b, () => this.set(key, value)); return b; };
    const swatches = (key, label, list) => row(label, group(label, 'swatches', list.map(([name, hex]) => { const b = button(key, hex, { title: name }, make('i')); b.setAttribute('aria-label', name); b.firstChild.style.background = hex; return b; })));
    this.input = make('input', { id: 'design-name', maxLength: 24, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
    this.input.setAttribute('aria-label', 'Name of your design');
    this.input.addEventListener('input', () => { this.draft.name = cleanTitle(this.input.value); on.changed(false); });
    this.input.addEventListener('change', () => { this.input.value = this.draft.name; });
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.input.blur(); });
    const dice = make('button', { type: 'button', id: 'design-dice', textContent: 'Random name' });
    on.tap(dice, () => { this.draft.name = randomName(this.draft.kind); this.show(); on.changed(false); });
    this.el = make('div', { id: 'design' },
      row('Craft', group('Craft', 'ride', [button('kind', 'ski', { textContent: 'Skis' }), button('kind', 'board', { textContent: 'Snowboard' })]), perkPills(perksOf(this.draft.kind, this.id))),
      row('Name', make('div', { className: 'naming' }, this.input, dice)),
      row('Graphic', group('Graphic', 'patterns', PATTERNS.map(([id, name]) => button('pattern', id, {}, make('canvas'), make('span', { textContent: name }))))),
      swatches('base', 'Base color', BASES), swatches('accent', 'Accent color', ACCENTS), swatches('edge', 'Edge trim', EDGES));
    this.show();
  }
  set(key, value) {
    if (this.draft[key] === value) return;
    this.draft[key] = value;
    this.show(); this.on.changed(key === 'kind' || key === 'pattern');
  }
  /** The draft as a valid design. */
  get design() { return cleanDesign(this.draft); }
  /** An id that draws the draft. It is never saved. */
  get id() { return encodeDesign(this.draft, 'draft'); }
  show() {
    const d = this.draft;
    if (document.activeElement !== this.input) this.input.value = d.name;
    for (const b of this.el.querySelectorAll('[data-set]')) {
      b.setAttribute('aria-pressed', String(d[b.dataset.set] === b.dataset.value));
      if (b.dataset.set === 'pattern') drawGear(b.firstChild, find(d.kind, encodeDesign({ ...d, pattern: b.dataset.value }, 'draft')), d.kind);
    }
  }
}
