// The mountains you can ride. Each entry is plain data: add one here and it answers to
// ?mountain=<id>; give it a button in index.html to put it on the title screen. World, weather, renderer and HUD read everything from it.
import { mod, norm } from './math.js';

// Zone fields. width: half-width of the open run. hill, bump: roll heights in metres. wall: height of the
// valley sides. Optional: cliff (rock band or cornice every n segments), log (rails are logs), lift (towers, chairs),
// cabins, fall (gradient), rime (share of frosted trees), wind (sculpted snow height), lodge.
const PEAK_ZONES = {
  bowl:   { name: 'Powder Bowl',       width: 44, hill: 7.0, bump: 0.35, wall: 40, crag: 0.5, trees: 0.03, side: 0.25, rocks: 0.10, ice: 0,    groom: 0, jumps: 0.75, wood: 0.25, rails: 0.10 },
  glade:  { name: 'Pine Glades',       width: 40, hill: 5.0, bump: 0.50, wall: 34, crag: 0.2, trees: 0.42, side: 0.95, rocks: 0.10, ice: 0,    groom: 0, jumps: 0.70, wood: 0.45, rails: 0.45, log: true },
  cliffs: { name: 'Broken Cliffs',     width: 42, hill: 6.0, bump: 0.45, wall: 62, crag: 1.4, trees: 0.05, side: 0.35, rocks: 0.75, ice: 0.05, groom: 0, jumps: 0.55, wood: 0.15, rails: 0.05, cliff: '2' },
  chute:  { name: 'Ice Chute',         width: 15, hill: 2.5, bump: 0.18, wall: 80, crag: 1.2, trees: 0.00, side: 0.10, rocks: 0.05, ice: 1,    groom: 0, jumps: 0.65, wood: 0.30, rails: 0.12 },
  lifts:  { name: 'Backcountry Lifts', width: 40, hill: 4.0, bump: 0.15, wall: 30, crag: 0.2, trees: 0.07, side: 0.80, rocks: 0.05, ice: 0,    groom: 1, jumps: 0.90, wood: 0.90, rails: 0.70, lift: true, cabins: true },
};

// Run difficulty: g green circle, b blue square, k black diamond, kk double black diamond.
// Names and ratings from bonvo.ski; double blacks follow the resort trail map.
const R = (list) => list.split('|').map((s) => { const [name, grade] = s.split(':'); return { name, grade }; });
const WOLF_ZONES = {
  summit:    { name: 'Alberta Peak',             stop: 0, fall: 0.42, width: 38, hill: 6.0, bump: 0.32, wall: 20, crag: 0.35, trees: 0.03, side: 0.66, rocks: 0.09, ice: 0.04, groom: 0,    jumps: 0.75, wood: 0.05, rails: 0.00, rime: 1.0,  wind: 1.0,
    runs: R('Alberta Peak:kk|Peak Chutes:kk|Boundary Bowl:k|Alberta Peak:kk|Step Bowl:k|The Notch:k') },
  ridge:     { name: 'Knife Ridge',              stop: 1, fall: 0.46, width: 30, hill: 5.0, bump: 0.36, wall: 46, crag: 0.9,  trees: 0.03, side: 0.45, rocks: 0.30, ice: 0.10, groom: 0,    jumps: 0.65, wood: 0.05, rails: 0.00, rime: 0.92, wind: 0.8, cliff: '3',
    runs: R('Knife Ridge #3:kk|Big Cornice:k|Horseshoe Bowl:kk|Knife Ridge Gully #1:kk|Knife Ridge Gully #2:kk|Horseshoe Bowl:kk') },
  waterfall: { name: 'Waterfall Area',           stop: 2, fall: 0.41, width: 38, hill: 5.5, bump: 0.45, wall: 30, crag: 0.3,  trees: 0.34, side: 0.95, rocks: 0.10, ice: 0,    groom: 0,    jumps: 0.70, wood: 0.20, rails: 0.35, rime: 0.55, wind: 0.2, log: true, lift: ['Alberta Lift', 'Elma Lift'],
    runs: R("Waterfall Gully:k|Erika's Glades:k|Keith's Glades:k|Sleeping Beauty Glades:k|Treasure Falls:k|Lower Sleeping Beauty:b") },
  face:      { name: 'Alberta Face & Treasure',  stop: 2, fall: 0.39, width: 46, hill: 6.5, bump: 0.30, wall: 32, crag: 0.3,  trees: 0.06, side: 0.90, rocks: 0.05, ice: 0,    groom: 0.35, jumps: 0.80, wood: 0.30, rails: 0.12, rime: 0.22, wind: 0.2, lift: ['Treasure Stoke', 'Alberta Lift'],
    runs: R('Alberta Face:k|Treasure:b|Silver Streak:b|Montezuma Bowl:kk|Navajo Trail:b|Tranquility:b') },
  bonanza:   { name: 'Bonanza',                  stop: 3, fall: 0.32, width: 42, hill: 4.0, bump: 0.12, wall: 24, crag: 0.1,  trees: 0.05, side: 0.95, rocks: 0.01, ice: 0,    groom: 1,    jumps: 0.80, wood: 0.60, rails: 0.35, rime: 0.05, wind: 0,   lift: ['Elma Lift', 'Bonanza Chair'],
    runs: R('Bonanza Trail:b|Bonanza Crossover:b|Kelly Boyce Trail:g|Gun Barrel:b|Turnpike:g|Kelly Boyce Trail:g') },
  base:      { name: 'Base Area',                stop: 3, fall: 0.28, width: 46, hill: 2.6, bump: 0.08, wall: 16, crag: 0,    trees: 0.02, side: 0.85, rocks: 0,    ice: 0,    groom: 1,    jumps: 1.00, wood: 0.95, rails: 0.95, rime: 0,    wind: 0,   lift: ['Charity Jane Express', 'Raven Lift'], lodge: true,
    runs: R('Schuss Boom:g|Whoopsie:g|Bunny Hop:g|Schuss Boom:g|Powder Puff:g|Easy Out:g') },
};

export const MOUNTAINS = {
  'endless-peak': {
    id: 'endless-peak', name: 'Endless Peak', subtitle: 'Five wild zones, no bottom',
    lead: 'One mountain, no bottom. Carve it, spin off it, and stay ahead of whatever is coming down behind you.',
    zones: PEAK_ZONES, first: ['bowl', 'glade', 'lifts', 'cliffs', 'chute'], order: 'shuffle', zoneLength: 576,
    liftName: 'Backcountry Lifts',
    shop: { first: 104, zone: 'lifts', at: 440 }, // Ski & Bow Rack: metres into the run, and into every zone of this type
    misplacedExtras: true, // delete this line to draw kickers and rails where they really are
    units: 'metric', sun: norm([-0.56, 0.43, -0.74]), panorama: 'cloudsea', titleAt: 330,
    light: { order: ['gold', 'noon', 'storm', 'noon', 'alpen', 'moon'], length: 1050 },
  },
  'wolf-creek': {
    id: 'wolf-creek', name: 'Wolf Creek Ski Area, CO', short: 'Wolf Creek', subtitle: '11,904 ft · Colorado · Real Slopes & Lifts',
    lead: 'Drop off Alberta Peak, ride real runs down to the base lodge, then go again. The laps never end.',
    // Six sectors make one lap from the summit to the base; zoneLength must be a multiple of three segments per run.
    zones: WOLF_ZONES, first: ['summit', 'ridge', 'waterfall', 'face', 'bonanza', 'base'], order: 'lap', zoneLength: 432, runLength: 144,
    units: 'imperial', elevation: { top: 11904, base: 10300 }, sun: norm([0.42, 0.40, -0.82]), panorama: 'sanjuan', titleAt: 150,
    stops: ['Alberta Peak', 'Knife Ridge / Horseshoe', 'Alberta Face / Treasure', 'Bonanza / Base'],
    light: { order: ['bluebird', 'bluebird', 'afternoon', 'bluebird', 'flurry', 'bluebird', 'alpen'], length: 1296 },
    wolves: true, // packs cross the runs here
    lodgeSign: 'WOLF CREEK SKI AREA', shop: { first: 104, zone: 'base', at: 248 },
  },
};
export const DEFAULT = 'endless-peak';
export const mountain = (id) => (Object.hasOwn(MOUNTAINS, id ?? '') ? MOUNTAINS[id] : MOUNTAINS[DEFAULT]);

/** Which named run you are on at distance d, or null where runs have no names. Later laps use other names. */
export function runAt(m, d) {
  if (!m.runLength) return null;
  const n = m.first.length, k = Math.max(Math.floor(d / m.zoneLength), 0), list = m.zones[m.first[k % n]].runs, per = m.zoneLength / m.runLength;
  return list[(Math.floor(k / n) * per + Math.floor(mod(Math.max(d, 0), m.zoneLength) / m.runLength)) % list.length];
}
/** The lift that climbs through zone number k. */
export function liftAt(m, k) {
  const z = m.zones[m.first[mod(k, m.first.length)]];
  return m.order === 'lap' && z.lift ? z.lift[Math.floor(Math.max(k, 0) / m.first.length) % z.lift.length] : null;
}
/** Every text that can appear on a trail sign: [text, grade]. Grade '' is a lift or a building. */
export function signTexts(m) {
  const out = new Map();
  for (const z of Object.values(m.zones)) {
    for (const r of z.runs || []) out.set(r.name, r.grade);
    if (Array.isArray(z.lift)) for (const l of z.lift) out.set(l, '');
  }
  for (const t of [m.lodgeSign, m.liftName]) if (t) out.set(t, '');
  return [...out];
}
