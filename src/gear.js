// Everything you can pick at the Ski & Bow Rack: skis, boards, outfits and headgear, plus saving the choice.
// Only ids are stored and sent to other riders, so everything that comes in goes through cleanLook().
// The id of a custom ski or board is its whole design: custom-<uid>-<pattern>-<base>-<accent>-<edge>.
import { clamp, mix, noise2, ss } from './math.js';

const KEY = 'endless-winter.look';
/** '#rrggbb' as the linear colour the models use. */
export const linear = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
const C = (s) => s.split(' ').map((h) => linear('#' + h));
const saw = (x) => ((x % 1) + 1) % 1, tri = (x) => Math.abs(saw(x) - 0.5) * 2;

// Graphics are functions of t (-1 tail .. 1 tip), x (-1 left .. 1 right) and whether this is the top sheet.
const [SNOW, INK, RED, GOLD] = C('f4f6f7 14161a e0202b ffc21a');
const classic = (t, x, top) => (!top ? [0.05, 0.05, 0.06] : t > 0.62 || t < -0.8 ? [0.85, 0.03, 0.05] : tri(t * 5 + 0.5) > 0.76 ? [0.95, 0.75, 0.05] : [0.93, 0.94, 0.95]);
const [ICE, DEEP, NIGHT] = C('9fe3f5 1287c9 0b2f63');
const powder = (t, x, top) => {
  if (!top) return DEEP;
  const ridge = 0.12 + 0.34 * tri(x * 0.9 + 0.25) + 0.12 * tri(x * 2.3), y = t * 1.15;      // a wolf-grey ridge line under an icy sky
  return y > 0.78 ? SNOW : y > ridge + 0.1 ? [mix(DEEP[0], ICE[0], y), mix(DEEP[1], ICE[1], y), mix(DEEP[2], ICE[2], y)] : y > ridge - 0.04 ? SNOW : tri(t * 6) > 0.86 ? ICE : NIGHT;
};
const [PINK, LIME, CYAN, VIOLET] = C('ff2f9e b8ff1f 16e0ff 5a22d6');
const neon = (t, x, top) => (!top ? LIME : [PINK, LIME, VIOLET, CYAN][Math.floor(saw(t * 1.55 + Math.abs(x) * 0.16) * 4)]);
const [HONEY, WALNUT, CREAM, OXIDE] = C('c98a45 6b3d1c f0dfb8 9c2f22');
const wood = (t, x, top) => {
  if (!top) return WALNUT;
  if (Math.abs(t - 0.5) < 0.035 || Math.abs(t + 0.62) < 0.035) return OXIDE;
  if (Math.abs(x) < 0.16) return CREAM;
  const g = 0.75 + 0.35 * noise2(x * 5 + 7, t * 3, 4) + 0.12 * Math.sin(x * 22 + 3 * Math.sin(t * 5));
  return HONEY.map((c) => c * g);
};
const [BLOOD, STEEL] = C('c4121c 8f9aa3');
const patrol = (t, x, top) => (!top ? INK : Math.abs(t - 0.42) < 0.11 && Math.abs(x) < 0.26 || Math.abs(t - 0.42) < 0.035 && Math.abs(x) < 0.8 ? SNOW : t > 0.05 ? BLOOD : tri(t * 9) > 0.7 ? STEEL : INK);

const [COAL, GRAPH, HOT] = C('121418 343a42 ff5a1f');
const carbon = (t, x, top) => (!top ? HOT : Math.abs(x - t * 0.7) < 0.09 ? HOT : Math.abs(x - t * 0.7 - 0.2) < 0.03 ? SNOW : (Math.floor(t * 26) + Math.floor(x * 5 + 9)) % 2 ? COAL : GRAPH);
const sunset = (t, x, top) => {
  if (!top) return Math.abs(t) < 0.62 && Math.abs(saw(t * 3) - 0.5) < 0.22 ? [0.96, 0.93, 0.85] : [0.98, 0.30, 0.04];
  const ridge = Math.abs(saw(t * 2.6) - 0.5) * 1.6 - 0.35;
  return x < ridge ? [0.92, 0.95, 0.97] : x < ridge + 0.35 ? [0.98, 0.45, 0.08] : [0.015, 0.09, 0.14];
};
const [PINE, MOSS, DAWN, MOON] = C('0d3b2a 2c7a4b f2d9a0 fff4d2');
const pagosa = (t, x, top) => {
  if (!top) return MOSS;
  if (Math.hypot((t - 0.62) * 5, x * 1.1) < 0.62) return MOON;
  for (const [at, w, c] of [[-0.62, 0.95, PINE], [-0.2, 0.8, MOSS], [0.16, 0.62, PINE]]) {            // three stacked spruces
    const q = (t - at) / 0.42; if (q > 0 && q < 1 && Math.abs(x) < w * (1 - q) * (0.72 + 0.4 * saw(-q * 3))) return c;
  }
  return DAWN.map((c, i) => mix(c, [0.86, 0.42, 0.22][i], clamp(-t * 0.6 + 0.2)));
};
const [BROWN, ORANGE, YEL, TEAL] = C('4a2413 f06a1c ffc93c 1b8f8a');
const retro = (t, x, top) => { if (!top) return TEAL; const b = x + 0.42 * Math.sin(t * 3.2); return b < -0.5 ? BROWN : b < -0.2 ? ORANGE : b < 0.1 ? YEL : b < 0.4 ? TEAL : CREAM; };
const arrow = (t, x, top) => {                                                                       // a broadhead at the nose, fletching at the tail
  if (!top) return OXIDE;
  const k = Math.abs(x);
  if (t > 0.42 && t < 0.8 && k < (0.8 - t) * 2) return STEEL;
  if (t < -0.42 && t > -0.78 && k < 0.62 && k > 0.1 && saw((t + k * 0.16) * 9) > 0.25) return x > 0 ? RED : SNOW;
  return k < 0.1 && t > -0.8 && t < 0.5 ? CREAM : t > 0.86 || t < -0.86 ? GOLD : [0.035, 0.05, 0.09];
};

const SKI = { L: 0.86, w: 0.052, waist: 0.012, tail: 0.25, th: 0.012, rise: 0.13 }, BOARD = { L: 0.79, w: 0.145, waist: 0.022, tail: 1, th: 0.012, rise: 0.10 };
// Feel perks, as fractions on top of the starter gear: speed (top speed), carve (edge and turn), pop (jump height and spin speed), powder (glide in deep snow: off the edges, and half as much on ungroomed runs).
// Small on purpose: better gear should feel better without deciding a race.
const PERKS = [['pop', 'Pop'], ['speed', 'Speed'], ['carve', 'Carve'], ['powder', 'Powder']], perks = (p = {}) => Object.freeze({ speed: 0, carve: 0, pop: 0, powder: 0, ...p });
const BASELINE = perks(), CRAFTED = perks({ pop: 0.08, carve: 0.06 });
/** The perks of a ski or board by id. Anything unknown rides like the starter gear. */
export const perksOf = (kind, id) => find(kind, id)?.perks ?? BASELINE;
/** ['Pop +12%', 'Speed +8%'], or ['Baseline']. */
export const perkText = (p) => { const list = PERKS.filter(([k]) => p[k]).map(([k, name]) => `${name} +${Math.round(p[k] * 100)}%`); return list.length ? list : ['Baseline']; };

export const SKIS = [
  { id: 'classic', name: 'Classic Alpine', note: 'Race-day red and gold', art: classic, shape: SKI, perks: BASELINE },
  { id: 'powder', name: 'Wolf Creek Powder Fatties', note: 'Extra wide for 430 inches a year', art: powder, shape: { ...SKI, w: 0.074, waist: 0.013, rise: 0.17, tail: 0.5 }, perks: perks({ powder: 0.15, speed: 0.06 }) },
  { id: 'neon', name: 'Neon Twin-Tips', note: 'Loud in both directions', art: neon, shape: { ...SKI, L: 0.80, w: 0.057, tail: 0.95 }, perks: perks({ carve: 0.10 }) },
  { id: 'wood', name: 'Vintage Wood', note: 'Grandpa approved', art: wood, shape: { ...SKI, L: 0.96, w: 0.047, waist: 0.006, tail: 0.1, rise: 0.19 }, perks: perks({ powder: 0.12 }) },
  { id: 'patrol', name: 'Patrol Issue', note: 'First chair, last sweep', art: patrol, shape: { ...SKI, w: 0.06 }, perks: perks({ speed: 0.06, carve: 0.08 }) },
];
export const BOARDS = [
  { id: 'sunset', name: 'Sunset Camber', note: 'Peaks at golden hour', art: sunset, shape: BOARD, perks: BASELINE },
  { id: 'carbon', name: 'All-Mountain Carbon', note: 'Light, stiff, serious', art: carbon, shape: BOARD, perks: perks({ pop: 0.12, speed: 0.08, carve: 0.08 }) },
  { id: 'pagosa', name: 'Pagosa Pine', note: 'Tall timber, full moon', art: pagosa, shape: { ...BOARD, w: 0.152, L: 0.82 }, perks: perks({ powder: 0.12 }) },
  { id: 'retro', name: 'Retro Stripes', note: 'Straight from 1978', art: retro, shape: { ...BOARD, waist: 0.012, rise: 0.12 }, perks: perks({ carve: 0.10 }) },
  { id: 'arrow', name: 'Straight Arrow', note: 'For the bow side of the shop', art: arrow, shape: { ...BOARD, L: 0.81 }, perks: perks({ speed: 0.07, carve: 0.09 }) },
];

const kit = (id, name, note, hex, paint) => { const [jacket, panel, pants, helmet, glove, boot, lens] = C(hex); return { id, name, note, hex: hex.split(' ').slice(0, 3).map((h) => '#' + h), kit: { jacket, panel, pants, helmet, glove, boot, lens, paint } }; };
// paint(part, t, a, u): optional pattern over jacket ('j'), sleeves ('s') and trousers ('p'). t runs along the piece, a around it.
const blotch = C('1f3d2b 4d6b3a 8a7a4e 20261c'), camo = (part, t, a, s) => {
  if (part === 'j' && t > 0.64 && t < 0.80 || part === 's' && t > 0.88) return null; // blaze orange stays visible
  const n = noise2(Math.cos(a) * 1.7 + s * 5 + 9, t * 3.4 + Math.sin(a) * 1.7 + (part === 'p' ? 20 : 0), 5), m = noise2(Math.cos(a) * 2.6 + 3, t * 5 + Math.sin(a) * 2.6 + s * 3, 8);
  return n > 0.16 ? blotch[1] : n < -0.2 ? blotch[3] : m > 0.18 ? blotch[2] : blotch[0];
};
const NEONS = C('ff2f9e 16e0ff ffe92e 5a22d6'), eighties = (part, t, a, s) => { const k = saw(t * (part === 'j' ? 1.1 : 0.9) + 0.16 * tri(a / 1.05) + s * 0.25); return part === 'p' ? (k > 0.86 ? NEONS[0] : k > 0.78 ? NEONS[2] : NEONS[3]) : NEONS[Math.floor(k * 4)]; };
export const OUTFITS = [
  kit('patrol', 'Patrol Red', 'Red jacket, black pants', 'd3141f f5f5f2 17191d f2f3f5 17191d 22252a 27b4ff', (part, t, a) => (part === 'j' && Math.cos(a * 2) < -0.72 && t > 0.36 && t < 0.5 ? SNOW : null)),
  kit('navy', 'Alpine Navy', 'Deep blue with cream', '14295c f1e6cf 8d9199 14295c 5a3418 3a2414 ff9d2e'),
  kit('neon', 'Retro 80s Neon', 'Turn it up', 'ff2f9e 16e0ff 5a22d6 ffe92e ffe92e ff2f9e b8ff1f', eighties),
  kit('camo', 'Wolf Creek Camo', 'Pine camo, blaze orange', '2f5a3a ff6a13 1f3d2b ff6a13 20261c 3d2a18 ffb02e', camo),
  kit('sunset', 'Sunset Orange', 'Burnt orange and plum', 'f2641a ffc23a 4a1d46 4a1d46 2a1030 2a1030 ff4fa0'),
  kit('glacier', 'Glacier White', 'White and ice blue', 'eef4f8 7fd0ec b9cdda ffffff 7fd0ec dfe8ee 2f7dff'),
  kit('golden', 'Golden Hour', 'Mustard and cocoa', 'e8a417 fff0c4 5b3418 5b3418 3a2010 3a2010 ff7a2f'),
  kit('stealth', 'Midnight Stealth', 'Black on black, teal glow', '15171c 0fb5a6 0c0d10 0c0d10 0c0d10 0c0d10 12f0d8'),
];
export const HEADGEAR = [
  { id: 'mirror', name: 'Helmet + Mirror Goggles', note: 'The sensible one', icon: '<path d="M8 27c0-12 6-19 16-19s16 7 16 19l-3 3H11z"/><rect x="9" y="20" width="30" height="11" rx="5.5" fill="#ff9a3c" stroke="#16314f" stroke-width="2"/><path d="m16 28 5-6" stroke="#fff" stroke-width="2.4"/>' },
  { id: 'pom', name: 'Pom Beanie', note: 'Grandma knit it', icon: '<circle cx="24" cy="8" r="5.5"/><path d="M10 28c0-10 5-15 14-15s14 5 14 15z" fill="#e0303b"/><path d="M11 21h26" stroke="#fff" stroke-width="3"/><rect x="8" y="27" width="32" height="8" rx="4"/>' },
  { id: 'headband', name: 'Retro Headband', note: 'Hair included', icon: '<path d="M10 34C7 16 13 7 24 7s17 9 14 27l-6 2V22H16v14z" fill="#6b3d1c"/><path d="M11 17h26v6H11z" fill="#ff2f9e"/><path d="M11 20h26" stroke="#ffe92e" stroke-width="2"/><path d="M14 26h8v5h-8zM26 26h8v5h-8z" fill="#111"/>' },
  { id: 'aviator', name: 'Aviator Goggles', note: 'Leather cap, brass rims', icon: '<path d="M9 36V22C9 12 15 7 24 7s15 5 15 15v14l-5 3V26H14v13z" fill="#7a4522"/><circle cx="17.5" cy="23" r="6.5" fill="#9fe3f5" stroke="#e0a83a" stroke-width="3"/><circle cx="30.5" cy="23" r="6.5" fill="#9fe3f5" stroke="#e0a83a" stroke-width="3"/>' },
  { id: 'trapper', name: 'Bow Season Trapper', note: 'Blaze orange, ears down', icon: '<path d="M12 22c0-9 5-14 12-14s12 5 12 14z" fill="#ff6a13"/><path d="M9 17h30v8H9z" fill="#d8b98a"/><path d="M8 22h8v16H9zM32 22h8l-1 16h-7z" fill="#d8b98a"/><path d="M17 28h14v5H17z" fill="#111"/>' },
];
const LISTS = { ski: SKIS, board: BOARDS, outfit: OUTFITS, head: HEADGEAR };
/** Yours for free, for good. A null outfit is the original kit of the ride you are on, 'default' on its shop card. */
export const STARTER = { ski: 'classic', board: 'sunset', outfit: null, head: 'mirror' };
export const find = (kind, id) => LISTS[kind]?.find((g) => g.id === id) || (kind === 'ski' || kind === 'board' ? custom(kind, id) : null);

// --- Custom skis and boards ---
export const PATTERNS = [['stripes', 'Racing Stripes'], ['peaks', 'Mountain Peaks'], ['chevron', 'Chevron'], ['wave', 'Retro Wave'], ['sunburst', 'Sunburst'], ['camo', 'Camo / Pine']];
export const BASES = [['Glacier White', '#f4f6f7'], ['Ice Blue', '#8fd8ee'], ['Alpine Blue', '#1f6fd6'], ['Midnight', '#14213d'], ['Pine', '#14532d'], ['Sunset', '#f26a1c'], ['Patrol Red', '#d3141f'], ['Goldenrod', '#f2b21a'], ['Plum', '#5b2a86'], ['Charcoal', '#22262d']];
export const ACCENTS = [['Snow', '#ffffff'], ['Ink', '#101215'], ['Hot Orange', '#ff7a2f'], ['Neon Pink', '#ff2f9e'], ['Cyan', '#16e0ff'], ['Lime', '#b8ff1f'], ['Sun', '#ffd02e'], ['Red', '#e0202b'], ['Violet', '#7a3cff'], ['Teal', '#12b5a6']];
export const EDGES = [['Gold', '#d9a520'], ['Chrome', '#c9d2da'], ['Neon Pink', '#ff3fa4'], ['Neon Green', '#4dff5a'], ['Carbon', '#1b1e23'], ['Red', '#e0202b'], ['White', '#ffffff']];
const blend = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), WHITE = [0.92, 0.94, 0.96];
/** One graphic per pattern: (t, x, base, accent, lean), where lean is how far t moves across half a width at 45 degrees. */
const GRAPHICS = {
  stripes: (t, x, A, B) => { const k = Math.abs(x); return Math.abs(t - 0.5) < 0.09 ? (Math.abs(t - 0.5) > 0.06 ? B : WHITE) : k > 0.16 && k < 0.46 ? B : k > 0.54 && k < 0.64 ? blend(A, B, 0.5) : A; },
  peaks: (t, x, A, B) => {
    const near = -0.12 + 0.62 * tri(x * 0.62 + 0.12) + 0.10 * tri(x * 2.1), far = 0.22 + 0.42 * tri(x * 0.8 + 0.55);
    if (Math.hypot((t - 0.76) * 5, x + 0.15) < 0.42) return WHITE;                                    // the moon
    if (t < near) return t > near - 0.17 - 0.09 * tri(x * 3.1) ? WHITE : tri(t * 7 + x * 0.3) > 0.9 ? blend(A, B, 0.45) : B;
    return t < far ? blend(A, B, 0.42) : A;
  },
  chevron: (t, x, A, B, lean) => { const k = saw(t * 2.6 + Math.abs(x) * lean * 2.6); return k < 0.40 ? B : k > 0.50 && k < 0.60 ? blend(A, B, 0.55) : A; },
  wave: (t, x, A, B) => { const b = x + 0.48 * Math.sin(t * 4.2); return b < -0.42 ? A : b < -0.14 ? B : b < 0.10 ? blend(B, WHITE, 0.6) : b < 0.36 ? blend(A, B, 0.45) : A; },
  sunburst: (t, x, A, B) => { const y = t + 0.18, X = x * 0.42, r = Math.hypot(y, X); return r < 0.17 ? (r < 0.12 ? WHITE : B) : saw((Math.atan2(X, y) / (Math.PI * 2)) * 14 + 0.25) < 0.5 ? B : A; },
  camo: (t, x, A, B, lean) => {
    for (const [at, w] of [[-0.66, 0.72], [0.02, 0.62], [0.5, 0.5]]) { const q = (t - at) / 0.34; if (q > 0 && q < 1 && Math.abs(x) < w * (1 - q) * (0.7 + 0.5 * saw(-q * 3))) return B; }
    const n = noise2(x * 5 * lean + 4, t * 4.2, 5), m = noise2(x * 8 * lean + 9, t * 6.5 + 3, 8);
    return n > 0.14 ? blend(A, B, 0.34) : n < -0.18 ? A.map((c) => c * 0.35) : m > 0.2 ? blend(A, WHITE, 0.4) : A;
  },
};
const customArt = ({ pattern, base, accent, edge }, kind) => {
  const A = linear(base), B = linear(accent), E = linear(edge), G = GRAPHICS[pattern], lean = kind === 'ski' ? 0.22 : 0.42;
  return (t, x, top) => (Math.abs(x) > 0.86 || Math.abs(t) > 0.965 ? E : top ? G(t, x, A, B, lean) : tri(t * 2.5) > 0.86 ? A : B);
};
const HEX = /^#[0-9a-f]{6}$/, CODE = new RegExp(`^custom-([a-z0-9]{1,8})-(${PATTERNS.map(([id]) => id).join('|')})-([0-9a-f]{6})-([0-9a-f]{6})-([0-9a-f]{6})$`);
export const encodeDesign = (d, uid) => ['custom', uid, d.pattern, ...[d.base, d.accent, d.edge].map((h) => h.slice(1))].join('-');
/** { pattern, base, accent, edge } out of a custom id, or null. Strict, because ids also come from strangers. */
export function decodeDesign(id) {
  const m = typeof id === 'string' && id.length < 64 ? CODE.exec(id) : null;
  return m && { pattern: m[2], base: '#' + m[3], accent: '#' + m[4], edge: '#' + m[5] };
}
export const cleanTitle = (s) => [...String(s ?? '').replace(/[^\p{L}\p{N} _.\-'&!#]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 24).join('').trim();
/** A valid design, or null. */
export function cleanDesign(s) {
  if (!s || typeof s !== 'object') return null;
  const hex = (v) => (typeof v === 'string' && HEX.test(v.toLowerCase()) ? v.toLowerCase() : null), kind = { ski: 'ski', skis: 'ski', board: 'board', snowboard: 'board' }[s.kind ?? s.craft];
  const d = { kind, name: cleanTitle(s.name) || (kind === 'ski' ? 'Custom Skis' : 'Custom Snowboard'), base: hex(s.base), accent: hex(s.accent), pattern: PATTERNS.some(([id]) => id === s.pattern) ? s.pattern : null, edge: hex(s.edge) };
  return Object.values(d).every(Boolean) ? d : null;
}
const customs = new Map(); // the last few dozen seen, ours and other riders'
function custom(kind, id) {
  const key = kind + id, hit = customs.get(key);
  if (hit) return hit;
  const d = decodeDesign(id);
  if (!d) return null;
  const item = { id, name: kind === 'ski' ? 'Custom Skis' : 'Custom Snowboard', note: PATTERNS.find(([p]) => p === d.pattern)[1], custom: true, design: d, mesh: Object.values(d).join(), art: customArt(d, kind), shape: kind === 'ski' ? { ...SKI, w: 0.060 } : BOARD, perks: CRAFTED };
  if (customs.size >= 64) customs.delete(customs.keys().next().value);
  customs.set(key, item);
  return item;
}

/** A full, valid look out of anything. outfit null means the original kit of the ride you are on. */
export function cleanLook(s) {
  const o = s && typeof s === 'object' ? s : {}, id = (kind, or) => find(kind, o[kind])?.id ?? or;
  return { ski: id('ski', 'classic'), board: id('board', 'sunset'), outfit: id('outfit', null), head: id('head', 'mirror') };
}
export function loadLook() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* private mode, or not ours */ }
  return { ...cleanLook(s), craft: s?.craft === 'ski' || s?.craft === 'snowboard' ? s.craft : null, dye: s?.dye === true };
}
export function saveLook(look) { try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* private mode */ } }

/** A picture of a ski or board from above, tip to the right, for the shop cards. */
export function drawGear(canvas, item, kind) {
  const W = (canvas.width = 220), H = (canvas.height = 64), g = canvas.getContext('2d'), pair = kind === 'ski', s = item.shape, rows = pair ? [18, 46] : [32], half = pair ? 6.5 + (s.w - 0.05) * 230 : 21;
  for (const cy of rows) for (let px = 6; px < W - 6; px += 2) {
    const t = ((px - 6) / (W - 12)) * 2 - 1, a = Math.abs(t), end = Math.sqrt(Math.max(1 - Math.max(0, (a - 0.84) / 0.16) ** 2, 0)), h = half * (0.88 + 0.12 * ss(0.2, 0.8, a)) * end;
    for (let y = -h; y < h; y += 2) { const c = item.art(t, y / h, true); g.fillStyle = `rgb(${c.map((v) => Math.round(255 * Math.pow(clamp(v), 1 / 2.2))).join()})`; g.fillRect(px, cy + y, 2.3, 2.3); }
  }
}
