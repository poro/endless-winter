// Game loop: sub-stepped physics, events to score, sound, snow and camera, then render.
import { World, SEG } from './world.js';
import { MOUNTAINS, mountain, runAt, liftAt } from './mountains.js';
import { Terrain } from './terrain.js';
import { Rider, GRABS, CRASH } from './rider.js';
import { BodyMesh } from './body.js';
import { Hazards } from './hazards.js';
import { Autopilot } from './autopilot.js';
import { Tracks } from './tracks.js';
import { Spray } from './particles.js';
import { Chairs } from './lifts.js';
import { Zen } from './zen.js';
import { Pack, FAR } from './pack.js';
import { Skiers } from './skiers.js';
import { Multiplayer } from './multiplayer.js';
import { Shop } from './shop.js';
import { Progress, SHELF, FIRST, CHAIN_HOLD, TRICK_XP } from './progression.js';
import { loadLook, saveLook, find, decodeDesign, perksOf, PATTERNS } from './gear.js';
import { Camera } from './camera.js';
import { Renderer, WHITEOUT } from './renderer.js';
import { Input } from './input.js';
import { Tilt } from './tilt.js';
import { Audio } from './audio.js';
import { Score } from './score.js';
import { Hud } from './hud.js';
import { weather } from './weather.js';
import { nameTrick } from './tricks.js';
import { lantern } from './models.js';
import { clamp, mix, add, sub, mul, mad, rand, ease, cross, norm, lerp3, noise1 } from './math.js';

const STEP = 1 / 120, HZ = { avalanche: 'avalanche', snowmobile: 'sled', sled: 'sled', bigfoot: 'yeti', yeti: 'yeti', wolfpack: 'wolves', wolves: 'wolves' };
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const SAVED = 'endless-winter.mountain';
/** The URL decides. Without it the title screen opens on your last pick, and ?demo on Endless Peak. */
function choosePlace() {
  if (params.has('mountain')) return mountain(params.get('mountain'));
  if (params.has('demo')) return mountain();
  try { return mountain(localStorage.getItem(SAVED)); } catch { return mountain(); }
}

function boot() {
  const mobile = matchMedia('(pointer: coarse)').matches;
  let place = choosePlace();
  const renderer = new Renderer(canvas, { mobile, place, quality: params.has('quality') ? Number(params.get('quality')) : null });
  const quality = renderer.quality, world = new World(Number(params.get('seed')) || 11, place);
  const terrain = new Terrain(renderer.gl, world, quality), rider = new Rider(world, onEvent), hazards = new Hazards(world, rider, onEvent);
  const body = new BodyMesh(), pilot = new Autopilot(), tracks = new Tracks(), spray = new Spray(quality > 0.8 ? 7000 : 2600), chairs = new Chairs(world);
  const cam = new Camera(), audio = new Audio(), score = new Score(), hud = new Hud();
  const locked = params.has('demo'), stats = { frames: 0, wipes: 0, landed: 0, tricks: [], events: {}, wipe: { sim: 0, real: 0 } };
  let title = !locked, time = 0, frost = 0, slow = 1, slowFor = 0, lookFor = 0, paused = false, hidden = false, last = performance.now(), ready = false, saveIn = 5, lastD = 0, sector = 0, lapNo = 0, paidLap = 0, inp = null, light = params.get('light'), menu = false, move = '', down = 0;
  // What you picked at the shop. paint: the multiplayer jacket colour while that is on. stay: already seen this shop zone.
  const look = loadLook();
  const prog = new Progress(look, {
    changed: () => { hud.progress(prog); if (shop?.open) shop.show(); },
    levelUp: (level, rank) => { if (!title) hud.callout('LEVEL UP!', `Lv ${level} · ${rank}`, 'level'); audio.fanfare(); },
    earned: (n) => hud.earned(n),
    first: (b) => { hud.callout('First Run Bonus!', `+${b.points} Pts · +${b.xp} XP`, 'first'); audio.fanfare(); },
  });
  let shop = null, paint = null, stay = false, wear = null, hinted = false;

  const veil = (on) => document.getElementById('veil').classList.toggle('on', on);
  const zen = new Zen(world, rider, chairs, hazards, cam, null, {
    board: () => { slowFor = lookFor = 0; audio.puff(0.6, 700, 0.8); },
    rest: () => { slowFor = lookFor = 0; },
    ride: (summit) => { lastD = rider.d; sector = Math.floor(rider.d / world.zlen); lapNo = world.lap(rider.d).n; if (summit) tilt.calibrate(); note('Drop in', summit ? 'Summit bonus' : '', 'soft'); audio.puff(0.5, 1500, 0.25); if (summit && earning() && time > summitAt) { summitAt = time + 45; prog.bonus(60, 80); } },
    clack: () => audio.clack(),
    land: (p, k) => { spray.burst(p, [0, 1.2, -2], Math.round(60 + 240 * k), 2.6, 1, 1.4); tracks.print(p[0], -p[2], 0, 0.75, 1.3, 0.9, 1); audio.land(k * 0.6); },
    veil,
    drop: () => tilt.calibrate(),
    moved: () => { tracks.clear(); spray.clear(); lastD = rider.d; audio.puff(1, 420, 1.4); },
    terrain: () => snowReady(),
  });
  /** Is the snow around the rider built? */
  const snowReady = () => { const at = Math.floor(rider.d / SEG); for (let i = at - 2; i <= at + 4; i++) if (!terrain.live.has(i)) return false; return true; };
  const pack = new Pack(world, rider, {
    riders: () => (mp.on ? mp.riders : []),
    able: () => ready && !title && !locked && !paused && !menu && !shop.open && !zen.active && !zen.wait && zen.armed <= 0 && rider.state === 'ride',
    veil: (on) => { veil(on); if (on) { hazards.calm(); slowFor = lookFor = 0; audio.puff(0.8, 700, 1); } },
    // Skipped metres pay nothing, and neither do laps that were not ridden.
    moved: () => { tracks.clear(); spray.clear(); hazards.avalanche = null; lastD = rider.d; sector = Math.floor(rider.d / world.zlen); lapNo = world.lap(rider.d).n; paidLap = Math.max(paidLap, lapNo); cam.snap(rider, world, { title }); },
    terrain: () => snowReady(),
    landed: () => { lastD = rider.d; input.consumeJump(); cam.snap(rider, world, { title }); note('Back with the pack', '', 'soft'); audio.puff(0.5, 1500, 0.25); },
  });
  /** Points and XP are for people riding, not for the title screen or the demo. */
  const earning = () => !title && !locked;
  let summitAt = 0;
  const skiers = new Skiers(world, quality > 0.8 ? 3 : quality > 0.5 ? 2 : 1);

  let startAt = 0;
  const findStart = () => { startAt = Object.hasOwn(world.zones, params.get('zone') ?? '') ? world.findZone(params.get('zone')) + 130 : Number(params.get('d')) || 0; };
  findStart();
  hud.place(place);
  rider.mode = params.has('mode') ? (params.get('mode') === 'ski' ? 'ski' : 'snowboard') : (!locked && look.craft) || 'snowboard';
  look.craft = rider.mode; rider.look = look; rider.jacket = jacket();
  hazards.only = HZ[params.get('force')] || null;
  if (hazards.only) hazards.next[hazards.only] = 2.5;
  hud.mode(rider.mode);
  if (locked) hud.playing(true);

  /** link: 'trick' and 'dodge' add to the chain that multiplies Pts and XP; '' is paid at the going rate. */
  const say = (name, base, detail = '', tone = '', step = 0.5, link = 'trick') => {
    const pts = score.trick(name, base, step);
    stats.tricks.push(name);
    if (stats.tricks.length > 400) stats.tricks.shift();
    if (title) return;
    // Combos and dodges say what they earned in the callout itself; anything else gets the small toast by the balance.
    const paid = earning() ? prog.trick(pts, !!link) : null, loud = paid && link && (paid.mult > 1 || link === 'dodge');
    if (paid && !loud) hud.earned(paid.points);
    hud.callout(name, `${detail ? detail + '  ' : ''}+${pts.toLocaleString('en-US')}`, tone, loud ? `+${paid.points} Pts${paid.mult > 1 ? ` · ×${paid.mult} Combo!` : ''}` : '');
    audio.chime(Math.round((score.combo - 1) * 1.4));
  };
  const note = (a, b, tone) => { if (!title) hud.callout(a, b, tone); };
  const shake = (k) => { cam.shake = Math.max(cam.shake, k); };

  function onEvent(type, e) {
    stats.events[type] = (stats.events[type] || 0) + 1;
    const p = rider.pos, v = rider.vel;
    switch (type) {
      case 'launch':
        if (e.from === 'ollie') { spray.burst(p, mul(v, 0.35), 26, 1.8, 1.2); audio.puff(0.5, 1500, 0.22); } else if (e.ttl > 0.6) { spray.burst(p, mul(v, 0.45), 60, 2.2, 1); audio.puff(0.6, 1200, 0.3); }
        break;
      case 'land': {
        const k = clamp(e.impact / 13);
        if (e.airT > 0.25) { spray.burst(p, [v[0] * 0.55, 1.5, v[2] * 0.55], Math.round(30 + 330 * k * k), 1.5 + 5 * k, 1, 1 + k); audio.land(k); shake(k * k * 0.8); }
        if (k > 0.6) tracks.print(p[0], rider.d, rider.heading, 0.75, 1.3, 0.9, 1);
        const t = nameTrick(e, rider.mode);
        if (!t || e.airT < 0.5) break;
        stats.landed++;
        say(t.name, t.pts, e.height > 2.5 ? hud.unit.up(e.height) : '', t.big ? 'big' : '', 0.5, e.clean ? 'trick' : ''); // a sketchy landing pays, but does not build the chain
        if (e.clean && e.airT > 0.9) { rider.boost = 0.7 + Math.min(e.airT, 2.4) * 0.45; if (t.big) say('Stomped', 120, 'Speed boost', 'soft', 0.25, ''); }
        if (hazards.leap(e.airT)) say('Cleared the ridge', 300, 'Avalanche loses ground', 'soft', 0.5, 'dodge');
        break;
      }
      case 'grindOn': audio.clank(); spray.burst(p, mul(v, 0.3), 24, 1.6); shake(0.15); break;
      case 'grindOff': if (!e.fell && e.time > 0.18) say((e.spin ? e.spin + ' to ' : '') + (e.spin ? e.name.toLowerCase() : e.name), 160 + e.time * 420 + e.spin * 0.7, `${e.time.toFixed(1)} s`); break;
      case 'shave': say(e.type[0] === 'p' ? 'Tree shave' : 'Close shave', 60, '', 'soft', 0.1, ''); break;
      case 'wipe': {
        stats.wipes++;
        spray.burst(p, [v[0] * 0.6, 3, v[2] * 0.6], 520, 6.5, 1.1, 2.4);
        audio.crash(); shake(1.3);
        frost = Math.max(frost, 0.75);
        slowFor = 0.25; down = 0;
        score.drop(); prog.drop(); saveIn = 5;
        note('Wipeout', e.reason, 'bad');
        break;
      }
      case 'up': stats.wipe = { sim: rider.wipeT, real: down }; note('Back on your feet', '', 'soft'); pack.ask('wipe'); break;
      case 'sled': note('Snowmobile', { cross: 'Crossing the run', climb: 'Coming up at you', race: 'Rival on your shoulder' }[e.kind], 'alert'); break;
      case 'sledDodge': say('Sled dodge', 180, '', '', 0.25, 'dodge'); break;
      case 'sledOver': say('Over the snowmobile', 650, '', 'big', 0.5, 'dodge'); break;
      case 'yeti': break;
      case 'roar': audio.roar(1); shake(0.45); note('Yeti', 'Do not stop', 'alert'); break;
      case 'stomp': {
        tracks.print(e.x + Math.cos(e.a) * 0.3 * e.side, e.d - Math.sin(e.a) * 0.3 * e.side, e.a, 0.34, 0.62, 1, 1);
        // Snow flies up round the foot and is kicked out behind it.
        const k = clamp(e.v / 14, 0.4, 1), fx = e.x + Math.cos(e.a) * 0.3 * e.side, fd = e.d - Math.sin(e.a) * 0.3 * e.side, foot = [fx, world.height(fx, fd) + 0.15, -fd];
        spray.burst(foot, [Math.sin(e.a) * 3, 1.6, -Math.cos(e.a) * 3], Math.round(40 * k), 2.6, 1.3, 1.7);
        spray.burst(foot, [-Math.sin(e.a) * 4, 3.2, Math.cos(e.a) * 4], Math.round(20 * k), 1.6, 1.4, 1.2);
        const n = clamp(1 - e.gap / 45); if (n > 0) { audio.thud(n * 0.9, 75); shake(n * n * 0.45); }
        break;
      }
      case 'yetiAir': say('Yeti Dodge!', 900, 'Right over his head', 'big', 0.5, 'dodge'); break;
      case 'chomp': audio.roar(0.8); shake(0.8); slowFor = 0.3; score.drop(); prog.drop(); note('Caught', 'He is hungry', 'bad'); break;
      case 'bite': audio.bite(); shake(0.5); spray.burst(e.pos, [0, 2, 0], 14, 2); break;
      case 'spit': audio.burp(); break;
      case 'escaped': if (rider.state !== 'wipe' && rider.state !== 'caught') say('Yeti Dodge!', e.close < 7 ? 750 : 450, `${hud.unit.near(e.close)} away`, 'big', 0.5, 'dodge'); break;
      case 'howl': audio.howl(e.side); note('Wolf pack', 'A howl from the treeline', 'soft'); break;
      case 'wolves': break;
      case 'paw': {
        if (Math.abs(e.d - rider.d) > 120) break;
        spray.burst([e.x, world.height(e.x, e.d) + 0.08, -e.d], [-Math.sin(e.a) * 1.5, 1.8, Math.cos(e.a) * 1.5], quality > 0.5 ? 16 : 8, 1.5, 1.3, 1);
        tracks.print(e.x, e.d, e.a, 0.15, 0.24, 0.6, 0.4);
        break;
      }
      case 'wolfHit': audio.yelp(); break;
      case 'packClear': say('Wolf Pack Clear!', e.over ? 850 : 550, e.over ? 'Right over the pack' : `${hud.unit.near(e.close)} away`, 'big', 0.5, 'dodge'); break;
      case 'avalanche': audio.crack(); setTimeout(() => audio.alarm(), 500); shake(0.9); lookFor = 1.7; rider.safe = Math.max(rider.safe, 1.3); note('Avalanche', 'Tuck and run', 'alert'); break;
      case 'avalancheOver': say('Airborne over the avalanche', 800, '', 'big', 0.5, 'dodge'); break;
      case 'buried': frost = 0.7; audio.puff(2, 300, 2.2); break;
      case 'outrun': say('Avalanche outrun', 1500, '', 'big', 1, 'dodge'); break;
    }
  }

  function reset(d = startAt) {
    score.save(); score.reset(); prog.drop(); prog.save();
    const only = hazards.only;
    zen.clear(); pack.clear(); skiers.clear(); veil(false);
    rider.reset(d); hazards.clear(); hazards.only = only; if (only) hazards.next[only] = 2.5;
    pilot.reset(); tracks.clear(); spray.clear();
    frost = 0; slowFor = lookFor = 0; lastD = rider.d; sector = Math.floor(rider.d / world.zlen); lapNo = paidLap = world.lap(rider.d).n;
    terrain.update(rider.d, 70);
    cam.snap(rider, world, { title });
    hud.live(''); hud.danger(null);
  }
  function setMountain(id) {
    if (!title || !ready || place.id === id) return;
    place = mountain(id);
    try { localStorage.setItem(SAVED, place.id); } catch { /* private mode */ }
    // Behind the loading screen: new slopes, new sky.
    ready = false;
    document.body.classList.remove('ready');
    document.getElementById('bar').style.transform = 'scaleX(0)';
    terrain.clear();
    world.use(place); renderer.place(place); hud.place(place);
    findStart();
    reset(startAt || place.titleAt);
    mp.moved();
  }
  /** Named sectors, lifts and laps, for mountains that have them. */
  function tour() {
    const k = Math.floor(rider.d / world.zlen), { n, t } = world.lap(rider.d), z = world.zones[world.zoneType(k)];
    hud.resort(runAt(place, rider.d), n + 1, t, z.stop, place.stops);
    if (k <= sector) return;
    sector = k;
    const lift = liftAt(place, k);
    if (n > lapNo) { lapNo = n; if (n > paidLap && earning()) { paidLap = n; prog.bonus(150, 200); } note(`Lap ${n + 1}`, `Back on top at ${hud.unit.alt(place.elevation.top)}`, 'big'); }
    else note(z.name, lift ? `Under the ${/Lift|Chair|Express$/.test(lift) ? lift : lift + ' chair'}` : '', 'soft');
  }
  /** The jacket to draw: the chosen outfit, unless a multiplayer colour was picked after it. null: the original one. */
  function jacket() { return look.outfit && !look.dye ? find('outfit', look.outfit).kit.jacket : paint; }
  function setMode(m, quiet) {
    if (rider.mode === m) return;
    if (['wipe', 'caught'].includes(rider.state)) return;
    if (rider.grab >= 0) rider.grab = -1;
    rider.mode = m;
    look.craft = m; saveLook(look);
    hud.mode(m);
    if (!title && !quiet) { note(m === 'ski' ? 'Skis on' : 'Strapped in', m === 'ski' ? 'Quick edges, fast tuck' : 'Deep carves, big pop', 'soft'); audio.puff(0.6, 1800, 0.2); }
  }
  function begin(mode) {
    audio.start();
    if (mode) setMode(mode, true);
    if (!title || !ready) return;
    title = false;
    tilt.calibrate();
    hud.playing(true);
    reset();
    note('Drop in', rider.mode === 'ski' ? 'Skis' : 'Snowboard', 'soft');
    pack.ask('join');
  }
  const pause = (on) => { if (title) return; paused = on; hud.paused(on); last = performance.now(); if (audio.ctx) on ? audio.ctx.suspend() : audio.ctx.resume(); };
  const other = () => (rider.mode === 'ski' ? 'snowboard' : 'ski');
  const mute = () => { audio.start(); audio.setMuted(!audio.muted); hud.muted(audio.muted); };

  const input = new Input(canvas, {
    key(code) {
      if (code === 'KeyN') return mute();
      if (shop.open) return shop.key(code);
      if (code === 'KeyB') return visit();
      if (code === 'KeyH') return hud.toggle();
      if (title) {
        if (code === 'KeyM' || KEYS_PICK.includes(code)) { audio.start(); setMode(other()); } else if (code === 'Enter' || code === 'Space') { begin(); input.consumeJump(); }
        return;
      }
      if (code === 'KeyP' || code === 'Escape') return pause(!paused);
      if (paused) return;
      // Straight from the key, so that no frame rate is too low to notice it.
      if (code === 'Space' && zen.active) { input.consumeJump(); zen.dropIn(); return; }
      if (code === 'KeyG') pack.ask('button');
      if (code === 'KeyM') setMode(other());
      if (code === 'KeyR') { tilt.calibrate(); reset(); }
      // L is also a grab: on the snow it calls the lift, in the air it stays a grab.
      if (code === 'KeyL') { if (rider.state === 'ride') zen.arm(); else if (zen.phase === 'rest') zen.startLift(); }
      if (code === 'KeyZ') { if (zen.phase === 'rest') zen.dropIn(); else zen.startRest(); }
    },
    press: () => { audio.start(); if (paused) pause(false); },
  });
  zen.input = input;
  const tilt = input.tilt = new Tilt({
    change: () => hud.tilt(tilt.enabled, tilt.armed),
    note: (a, b) => (title ? hud.hint(b ? `${a}. ${b}` : a, 4000) : hud.callout(a, b, 'soft')),
  });
  tilt.restore();
  const click = (id, fn) => document.getElementById(id).addEventListener('click', (e) => { fn(); e.currentTarget.blur(); });
  for (const b of document.querySelectorAll('[data-mode-pick]')) b.addEventListener('click', (e) => { setMode(b.dataset.modePick); if (e.detail > 1) begin(); });
  for (const b of document.querySelectorAll('[data-mountain-pick]')) b.addEventListener('click', () => { audio.start(); setMountain(b.dataset.mountainPick); });
  click('go', () => { if (tilt.armed) tilt.enable(); begin(); }); click('mute', mute); click('hide', () => hud.toggle()); click('mode', () => setMode(other())); click('pause', () => pause(!paused)); click('resume', () => pause(false)); click('restart', () => { pause(false); tilt.calibrate(); reset(); });
  // Nothing may come between the tap and toggle(): iOS only lets a tap ask for motion.
  for (const b of document.querySelectorAll('[data-tilt]')) b.addEventListener('click', () => { tilt.toggle(); b.blur(); });
  for (const b of document.querySelectorAll('[data-zero]')) b.addEventListener('click', () => { tilt.calibrate(); note('Tilt centered', '', 'soft'); if (title) hud.hint('Tilt centered', 1500); b.blur(); });
  click('shop-open', visit); click('shop-title', visit);
  click('lift', () => zen.startLift()); click('dropin', () => zen.dropIn()); click('catchup', () => pack.ask('button'));
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = performance.now(); score.save(); if (prog.dirty) prog.save(); if (audio.ctx && (!paused || shop.open)) hidden ? audio.ctx.suspend() : audio.ctx.resume(); });
  addEventListener('pagehide', () => { if (prog.dirty) prog.save(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); location.reload(); });

  // --- The Ski & Bow Rack ---
  function visit() { audio.start(); if (ready && !menu) shop.enter(); }
  shop = new Shop({
    renderer, audio, look, prog, jacket,
    changed() { if (!shop.open) wear = look.craft; saveLook(look); rider.jacket = jacket(); mp.dressed(); },
    /** The slope as it was left, seen k of the way towards the nearest shop door. */
    world(k) {
      const b = cam.basis(time), near = world.shops(Math.floor(rider.d / world.zlen)).find((s) => Math.hypot(s.x - rider.pos[0], s.d - rider.d) < 60);
      const to = near ? [near.x - near.side * 5, near.y + 2.6, -near.d + 5] : add(rider.pos, [0, 0.9, 0]), eye = lerp3(b.eye, to, (near ? 0.45 : 0.35) * k), gap = sub(to, eye);
      eye[1] = Math.max(eye[1], world.height(eye[0], -eye[2]) + 1);
      const fwd = norm(lerp3(b.fwd, norm(gap), k * 0.9)), right = norm(cross(fwd, [0, 1, 0]));
      draw(k > 0 ? { basis: () => ({ eye, fwd, right, up: cross(right, fwd) }), fov: cam.fov * (1 - 0.14 * k), motion: [0, 0, 0] } : cam);
    },
    enter() { input.release(); input.consumeJump(); stay = true; if (audio.ctx) audio.ctx.resume(); audio.bell(); },
    leave() {
      last = performance.now(); input.release(); input.consumeJump();
      rider.safe = Math.max(rider.safe, 2);
      wear = look.craft; suit();
      if (paused && audio.ctx) audio.ctx.suspend();
      renderer.avg = 14;
    },
  });
  /** Change to the craft picked at the shop, once the rider is on their feet. */
  function suit() {
    if (!wear || ['wipe', 'caught'].includes(rider.state)) return;
    const m = wear; wear = null; setMode(m, true);
  }
  /** Riding or stopping in a shop zone opens the shop, once per visit to the zone. */
  function shopZone() {
    if (pack.active) return;
    for (const s of world.shops(Math.floor(rider.d / world.zlen))) {
      const q = Math.hypot(rider.pos[0] - s.pad.x, rider.d - s.pad.d);
      if (q > s.pad.r + 2) stay = false;
      else if (q < s.pad.r && !stay && (rider.state === 'ride' || rider.state === 'rest')) return shop.enter();
      if (!hinted && s.d - rider.d < 85 && s.d > rider.d && !zen.active) { hinted = true; note('Ski & Bow Rack', 'Ride into the glowing ring to shop', 'soft'); }
    }
  }

  const mp = new Multiplayer({
    params, seed: world.seed, max: quality > 0.8 ? 10 : quality > 0.5 ? 6 : 4,
    place: () => place,
    look: (c) => { paint = c; rider.jacket = jacket(); },
    dye: () => { look.dye = true; saveLook(look); rider.jacket = jacket(); },
    tint: () => (look.outfit && !look.dye ? find('outfit', look.outfit).hex[0] : null),
    kit: () => ({ s: look.ski, b: look.board, o: look.outfit, h: look.head }),
    level: () => prog.level,
    joined: () => pack.ask('join'),
    frozen: (on) => { menu = on; input.release(); last = performance.now(); },
    sample: () => ({ lobby: title, r: rider, pos: zen.phase === 'lift' && rider.seatK >= 1 ? zen.seat.pos : rider.pos, slow: paused || menu || hidden || shop.open ? 0 : slow, score: title ? 0 : score.total, trick: move,
      state: zen.phase === 'lift' ? 'lift' : zen.phase === 'unloading' ? 'air' : { wipe: 'bail', caught: 'bail', air: 'air', grind: 'grind', rest: 'rest' }[rider.state] || 'ride' }),
  });

  /** Tracks and spray behind other people, close enough to see. */
  function wake(b, dt) {
    const { r, joints: j, origin: p } = b, dd = -p[2] - rider.d, on = r.state === 'ride' && !(r.seatK > 0) && r.speed > 1.5;
    if (!j || Math.abs(p[0] - rider.pos[0]) > 56 || dd < -22 || dd > 88) return;
    const half = r.mode === 'ski' ? 0.13 : mix(0.27, 0.13, Math.abs(r.edge));
    j.boards.forEach((f, i) => tracks.ribbon(b.key + i, p[0] + f.o[0], -p[2] - f.o[2], half * (1 + Math.min((r.slip || 0) * 0.35, 2.2)), on ? 0.6 + 0.4 * Math.abs(r.edge) : 0, 0.4));
    if (!on || r.speed < 5) return;
    const power = clamp((r.slip || 0) / 4.5 + r.brake * 0.6 + Math.abs(r.edge) * 0.25);
    for (let k = dt * (10 + 150 * power) * quality + Math.random(); k >= 1; k--) {
      const f = j.boards[Math.floor(Math.random() * j.boards.length)], soft = Math.random() < 0.24;
      spray.add(add(p, mad(f.o, f.F, rand(-0.7, 0.3))), [rand(-1.5, 1.5) - r.F[0], rand(0.6, 3) * (0.4 + power), rand(-1.5, 1.5) - r.F[2] * r.speed * 0.3], rand(0.4, 1), soft ? 0.2 + 0.2 * power : rand(0.018, 0.05), soft ? rand(0.8, 2) * (0.4 + power) : 0, soft ? 0.1 + 0.18 * power : 1, soft ? 1 : 0);
    }
  }
  /** Loading zones breathe a little and send up sparks, so that they can be seen from up the run. */
  function beacons(dt) {
    const k = Math.floor(rider.d / world.zlen);
    for (const z of [k, k + 1]) for (const { pad: p } of world.shops(z)) {
      const dd = p.d - rider.d;
      if (dd < -30 || dd > 170) continue;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.2), top = world.height(p.x, p.d + p.r) + 4.7;
      for (const s of [-1, 1]) spray.glow([p.x + s * 3.2, top, -p.d - p.r - 0.5], 2 + 0.9 * pulse, 0.3 + 0.2 * pulse);
      if (Math.random() < dt * 30 * quality) { const a = rand(0, 6.28); spray.add([p.x + Math.cos(a) * p.r, world.height(p.x, p.d) + 0.2, -p.d + Math.sin(a) * p.r], [0, rand(0.7, 1.7), 0], rand(0.9, 1.8), 0.045, 0, 1, 3); }
    }
    for (const z of [k, k + 1]) for (const p of world.pads(z)) {
      const dd = p.d - rider.d;
      if (dd < -30 || dd > 170) continue;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6), y = world.height(p.x, p.d);
      for (const s of [-1, 1]) spray.glow([p.x + s * (p.r + 0.5), y + 3.2, -p.d], 2 + 0.8 * pulse, 0.3 + 0.2 * pulse);
      if (dd < 110) for (let i = 1; i < 4; i++) for (const s of [-1, 1]) { const x = p.x + s * lantern(p, i), d = p.d - 4 * i - 2, run = 0.5 + 0.5 * Math.sin(time * 4 + i * 1.3); spray.glow([x, world.height(x, d) + 0.4, -d], 0.7 + 0.5 * run, 0.15 + 0.4 * run); }
      if (Math.random() < dt * 26 * quality) { const a = rand(0, 6.28); spray.add([p.x + Math.cos(a) * p.r, y + 0.2, -p.d + Math.sin(a) * p.r], [0, rand(0.7, 1.6), 0], rand(0.9, 1.8), 0.04, 0, 1, 3); }
    }
  }

  // --- Snow thrown and pressed by everything that touches it ---
  function marks(dt) {
    const r = rider, p = r.pos, j = body.joints, ride = r.state === 'ride', sp = r.speed;
    if (j) j.boards.forEach((b, i) => {
      const X = cross(b.F, b.U), e = r.edge, half = r.mode === 'ski' ? 0.13 : mix(0.27, 0.13, Math.abs(e)), off = r.mode === 'ski' ? 0 : e * 0.12;
      tracks.ribbon('r' + i, p[0] + b.o[0] + X[0] * off, r.d - b.o[2] - X[2] * off, half * (1 + Math.min(r.slip * 0.35, 2.2)), ride ? clamp(0.55 + 0.45 * Math.abs(e)) * (1 - 0.6 * r.ice) : 0, clamp(0.25 + r.slip * 0.25));
    });
    if (ride && j) {
      const power = clamp((r.slip - 0.35) / 4.5) + r.brake * clamp(sp / 12) * 0.8, side = r.brake > 0.3 ? 0 : Math.sign(r.steer), rate = power * mix(260, 620, clamp(sp / 26)) * (1 - 0.65 * r.ice) * Math.max(quality, 0.5) + (sp > 9 ? 16 : 0);
      const R = cross(r.travel, r.n);
      for (let k = rate * dt + Math.random(); k >= 1; k--) {
        const b = j.boards[Math.floor(Math.random() * j.boards.length)], a = rand(-0.7, 0.55), X = cross(b.F, b.U), o = mad(add(p, mad(b.o, b.F, a)), X, -side * -0.12), up = rand(0.8, 3.6) * (0.4 + power), out = rand(0.6, 4.6) * power;
        const vel = add(add(mul(r.vel, rand(0.35, 0.8)), mul(R, side * out + rand(-0.7, 0.7))), [0, up, 0]);
        if (Math.random() < 0.24) spray.add(o, vel, rand(0.5, 1.3), 0.18 + 0.25 * power, rand(0.8, 2.2) * (0.4 + power), 0.10 + 0.22 * Math.min(power, 1), 1);
        else spray.add(o, vel, rand(0.35, 0.95), rand(0.018, 0.05), 0, rand(0.5, 1), 0);
      }
    }
    if (r.state === 'grind' && Math.random() < dt * 40) spray.add(p, [rand(-1, 1), rand(1, 3), r.vel[2] * 0.6], 0.4, 0.03, 0, 1, r.rail.kind === 'rail' ? 3 : 0);
    if (r.state === 'wipe' && r.rag) for (const [q, hit] of r.rag.hits.splice(0)) { spray.burst(q, mul(r.vel, 0.4), Math.min(Math.round(hit * 5), 70), 2.5, 1, 1.5); tracks.print(q[0], -q[2], rand(0, 3), 0.45, 0.6, 0.9, 1); if (hit > 8) shake(0.35); }

    for (const s of hazards.sleds) {
      const id = s.uid ??= rand();
      const on = !s.air ? 1 : 0, L = s.at(-0.9, -0.52, 0), R = s.at(-0.9, 0.52, 0), T = s.at(-1.3, 0, 0);
      tracks.ribbon(id + 'l', L[0], -L[2], 0.17, on * 0.8, 0.3); tracks.ribbon(id + 'r', R[0], -R[2], 0.17, on * 0.8, 0.3); tracks.ribbon(id + 't', T[0], -T[2], 0.46, on, 0.7);
      if (on) for (let k = dt * 190 * quality + Math.random(); k >= 1; k--) {
        const vel = add(mul(s.F, s.v * 0.25 - rand(2, 8)), [rand(-1.4, 1.4), rand(1.5, 6), rand(-1.4, 1.4)]);
        if (Math.random() < 0.3) spray.add(s.at(-1.4, rand(-0.2, 0.2), 0.15), vel, rand(0.7, 1.7), 0.35, rand(1.5, 3.2), 0.34, 1); else spray.add(s.at(-1.4, rand(-0.2, 0.2), 0.15), vel, rand(0.5, 1.2), rand(0.03, 0.07), 0, 1, 0);
      }
      if (s.landed > 0.3) { spray.burst(s.pos, mul(s.F, s.v * 0.5), 160, 4, 1, 2); s.landed = 0; }
      if (Math.random() < dt * 14) spray.add(s.at(-0.9, 0.35, 0.35), mul(s.F, s.v * 0.5), 0.9, 0.15, 0.7, 0.20, 2);
      const face = clamp(-(s.F[0] * (s.x - cam.eye[0]) + s.F[2] * (-s.d - cam.eye[2])) / Math.hypot(s.x - cam.eye[0], s.d + cam.eye[2]), 0, 1);
      for (const k of [-0.17, 0.17]) spray.glow(s.at(1.22, k, 0.66), 0.55 + 1.6 * face, 0.16 + 0.75 * face);
    }
    const a = hazards.avalanche;
    if (a) for (let k = dt * 260 * a.power * quality + Math.random(); k >= 1; k--) {
      // Broken blocks and powder thrown ahead of the front.
      const x = p[0] + rand(-46, 46), d = a.front(x) + rand(-3, 6), q = [x, world.height(x, d) + rand(0.2, 4), -d];
      spray.add(q, [rand(-3, 3), rand(1, 8), -a.v * rand(0.8, 1.35)], rand(0.6, 1.5), rand(0.05, 0.28), 0, 1, 0);
    }
    for (const c of world.props(Math.floor(rider.d / SEG) + 1)) if (c.type === 'cabin' && Math.random() < dt * 7) {
      const y = c.gy ?? world.height(c.x, c.d), cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      spray.add([c.x + 1.35 * cs + 1.4 * sn, y + 6, -c.d + 1.35 * sn - 1.4 * cs], [rand(0.3, 0.8), rand(1.3, 1.9), rand(-0.2, 0.2)], rand(3, 5), 0.4, 2.6, 0.32, 2);
    }
    // Spindrift blowing over the snow.
    if (Math.random() < dt * 22 * quality) { const x = p[0] + rand(-26, 26), d = r.d + rand(4, 60); spray.add([x, world.height(x, d) + 0.2, -d], [rand(2, 5), rand(0.1, 0.6), rand(-1, 1)], rand(1.4, 2.6), 0.7, rand(1.5, 3), 0.10, 1); }
  }

  const lamps = {
    p(eye) { const o = new Float32Array(8); lamps.list.forEach((s, i) => { const q = s.at(1.2, 0, 0.7); o.set([q[0] - eye[0], q[1] - eye[1], q[2] - eye[2], 1], i * 4); }); return o; },
    get d() { const o = new Float32Array(8); lamps.list.forEach((s, i) => { const f = mad(s.F, s.U, -0.10); o.set([...f, 0], i * 4); }); return o; },
    get list() { return hazards.sleds.slice(0, 2); },
  };
  const idle = { steer: 0, tuck: false, brake: false, jump: false, flip: 0, cork: 0, grab: -1, look: false };

  function tick(real) {
    slowFor -= real; lookFor -= real; down += real;
    slow += ((slowFor > 0 ? 0.35 : lookFor > 0 ? 0.55 : 1) - slow) * ease(slowFor > 0 ? 18 : 5, real);
    const dt = real * slow, auto = title || locked;
    time += dt;
    inp = auto ? pilot.control(rider, world, hazards, dt) : input.read(rider.state === 'air');
    if (lookFor > 0) inp.look = true;
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const jump = inp.jump;
      rider.step(h, inp);
      if (jump && !inp.jump) input.consumeJump();
      hazards.step(h, !title);
    }
    chairs.step(dt);
    zen.step(dt, auto);
    pack.step(dt);
    if (wear) suit();
    skiers.step(dt, zen.phase === 'lift' && zen.t > 1, rider);
    rider.animate(dt, inp || idle);
    if (rider.state === 'wipe') { score.combo = 1; prog.drop(); }
    if (zen.active || pack.active) lastD = rider.d; // the ride up earns nothing, and the way back down counts again
    if (rider.d > lastD && earning() && ['ride', 'air', 'grind'].includes(rider.state)) prog.ride(Math.min(rider.d - lastD, 3), rider.state === 'ride' ? Math.min(Math.abs(rider.edge), 1) : 0);
    score.distance(rider.d - lastD); lastD = Math.max(lastD, rider.d);
    const hold = zen.active || rider.state === 'air' || rider.state === 'grind';
    score.step(dt, hold); prog.step(dt, hold);
    hud.chain(prog.combo, prog.left / CHAIN_HOLD, prog.chain);
    if ((saveIn -= dt) < 0) { saveIn = 5; if (!title) score.save(); if (prog.dirty) prog.save(); }

    const a = hazards.avalanche;
    if (a && a.state === 'run') { const near = clamp(1 - a.gap / 70); shake(0.12 + near * 0.5); if (a.gap < 16) frost = Math.max(frost, 0.45 * (1 - a.gap / 16)); }
    frost *= Math.exp(-0.62 * dt); if (frost < 0.02) frost = 0;
    marks(dt);
    beacons(dt);
    spray.step(dt, world);
    cam.step(dt, rider, world, { title, look: inp.look, scenic: zen.look });
    // From a chair you can look up the hill, so keep more of it.
    const up = zen.level > 0.02 && zen.phase !== 'whisk';
    terrain.back = up ? 8 : 2; terrain.ahead = up && quality <= 0.8 ? Math.min(ahead, 11) : ahead;
    terrain.update(rider.d, zen.phase === 'whisk' || pack.active ? 14 : up ? 4 : 2.5);

    if (title) return;
    if (!locked) shopZone();
    move = '';
    hud.zen(zen.active ? zenText() : null);
    if (zen.active) { hud.danger(null); hud.live(''); return; }
    hud.danger(a && a.state === 'run' ? a.gap : null);
    if (rider.state === 'air' && rider.airT > 0.45) {
      const deg = Math.round(Math.abs(rider.spin) * 57.2958 / 10) * 10, f = Math.abs(rider.flip) > 0.7 ? (rider.flip > 0 ? 'Front' : 'Back') : '', g = rider.grabK > 0.5 ? GRABS[rider.mode][rider.grab] : '';
      move = [f, deg > 40 ? `${deg}°` : '', g].filter(Boolean).join(' ');
      hud.live([hud.unit.up(rider.air), f, deg > 40 ? `${deg}°` : '', g].filter(Boolean).join('   '));
    } else if (rider.state === 'grind') hud.live(move = `${rider.grindName}  ${rider.railT.toFixed(1)} s`);
    else hud.live('');
  }

  function zenText() {
    const alt = hud.unit.alt(world.elevation(rider.d, rider.pos[1])), name = zen.line ? zen.line.name : '', progress = zen.phase === 'lift' ? zen.progress : 0;
    switch (zen.phase) {
      case 'whisk': case 'boarding': return { verb: 'Boarding', name, alt, hint: '', progress };
      case 'lift': return { verb: 'Riding', name, alt, hint: 'Space / Tap to hop off', progress };
      case 'unloading': return { verb: zen.vista ? 'Top of' : 'Leaving', name, alt, hint: '', progress };
      default: return { verb: zen.vista ? 'Top of' : 'Taking in the view', name: zen.vista ? name : '', alt, hint: 'Space / Tap to ride', progress };
    }
  }

  const ahead = terrain.ahead;
  let drawn = 0;
  function draw(lens = cam) {
    const y = hazards.yeti, d = rider.d;
    const bodies = [{ key: 'rider', builder: body.update(rider, time), origin: rider.pos, show: true, white: rider.white }];
    if (y) bodies.push({ key: 'yeti', builder: y.build(), origin: y.pos, show: true, shells: 14 });
    const pack = hazards.pack;
    if (pack?.running) bodies.push({ key: 'wolves', builder: pack.build(), origin: pack.pos, show: true, shells: 10 });
    const pal = weather(d, light, place.light), now = performance.now(), dt = clamp((now - drawn) / 1000, 0, 0.1);
    drawn = now;
    pal.snow = Math.max(pal.snow, 0.34 * zen.level); // always a little falling snow in the quiet moments
    const people = [...skiers.bodies(time, rider), ...(mp.on ? mp.ghosts.bodies(time) : [])], seats = mp.on ? mp.ghosts.seats(world, bodies) : [], rig = zen.rig();
    for (const b of people) wake(b, dt);
    bodies.push(...people);
    if (zen.seat?.matrix) seats.push({ pos: zen.seat.top, matrix: zen.seat.matrix });
    if (rig) bodies.push(rig);
    chairs.update(d, terrain.back - 1, seats.map((s) => s.pos));
    renderer.render({ cam: lens, time, d, terrain, tracks, spray, chairs, seats, bodies, pal, lamps, frost, sleds: hazards.sleds, puffs: hazards.avalanche || { n: 0 }, focus: rider.pos, rush: title ? 0 : clamp((rider.speed - 21) / 15) });
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (hidden) return;
    const ms = now - last;
    last = now;
    if (!ready) {
      const k = renderer.bakeSlice(quality < 0.5 ? 4 : 2), built = terrain.update(rider.d, 12);
      document.getElementById('bar').style.transform = `scaleX(${k})`;
      if (k < 1 || !built && terrain.live.size < 8) return;
      ready = true;
      cam.snap(rider, world, { title });
      document.body.classList.add('ready');
    }
    if (shop.open) { shop.frame(clamp(ms / 1000, 0.001, 0.05)); renderer.adapt(ms); return; }
    if (paused || menu) return;
    const dt = clamp(ms / 1000, 0.001, 0.05);
    tick(dt);
    mp.step(now, Math.min(ms / 1000, 0.1), world, rider.pos);
    // Two people on one chair sit side by side.
    if (mp.on) zen.side = mp.ghosts.share(zen.phase === 'lift' && zen.seat, mp.id);
    draw();
    if (mp.on) {
      const quiet = title || zen.active || pack.active;
      if (!quiet) pack.watch(dt);
      const gap = quiet || pack.active ? null : pack.gap;
      mp.ghosts.label(renderer);
      hud.regroup(gap > FAR ? gap : null);
      if (quiet) for (const id of [...mp.ghosts.pips.keys()]) mp.ghosts.unpip(id); else mp.ghosts.point(renderer, dt, hud.unit.dist, hud.busy(now));
    } else hud.regroup(null);
    stats.frames++;
    renderer.adapt(ms);
    audio.update(rider, hazards, time, zen.level, zen.phase === 'lift' ? 1 : 0);
    if (title) return;
    hud.update(rider, score, world.zones[world.zone(rider.d)].name, world.elevation(rider.d, rider.pos[1]));
    if (place.stops && !zen.active) tour();
  }

  hud.progress(prog);

  // Console playground, also used by the automated checks.
  window.__EW = {
    world, rider, hazards, cam, renderer, terrain, score, spray, tracks, pilot, stats, audio, input, draw, tick, reset, begin, setMode, setMountain, MOUNTAINS,
    /** Tilt controls: enabled, state, toggle(), calibrate(), feed(beta, gamma, screenAngle) to play without sensors. */
    tilt,
    get place() { return place; },
    get ready() { return ready; }, get inp() { return inp; }, get time() { return time; },
    pause: (p) => { paused = p; last = performance.now(); },
    force: (kind, sub) => hazards.spawn(HZ[kind], sub),
    light: (l) => { light = l; },
    /** Launch the rider: up is vertical speed in m/s. */
    pop: (up = 11) => { rider.vel[1] = up; rider.popped = true; rider.launch('ollie'); },
    /** Crashes: the thresholds in seconds, and how long the last one took (sim: slowed game time, real: on the clock). */
    get wipe() { return { ...CRASH, last: { ...stats.wipe } }; },
    /** Avalanche: the most it may cover of the picture, and how much of the clear picture shows through right now. */
    get whiteout() { return { cap: WHITEOUT, clear: renderer.veil || 0, frost }; },
    glError: () => renderer.gl.getError(),
    /** Multiplayer: the live connection and everyone the relay has told us about. */
    mp: {
      get connected() { return mp.connected; }, get room() { return mp.room; }, get id() { return mp.id; }, get remoteCount() { return mp.ghosts.all.size; },
      get remotes() { return mp.riders.map((g) => ({ id: g.id, name: g.name, position: g.pos && [...g.pos], state: g.live, craft: g.r.mode, color: g.color, score: g.score, level: g.lv, trick: g.trick, custom: decodeDesign(g.r.look?.[g.r.mode === 'ski' ? 'ski' : 'board']), look: g.r.look && { ...g.r.look }, visible: !!g.body })); },
      /** Edge pips on screen, metres to the nearest rider, whisks so far, and the button. */
      get pips() { return mp.ghosts.pips.size; }, get gap() { return pack.gap; }, get regrouping() { return pack.active; }, get regrouped() { return pack.count; }, catchUp: () => pack.ask('button'),
      enable: () => mp.enable(), disable: () => mp.disable(), join: (code) => mp.join(code),
    },
    /** The Ski & Bow Rack: open(), close(), choose('ski' | 'board' | 'outfit' | 'head', id), craft('ski' | 'snowboard'), joke(). */
    shop: {
      get open() { return shop.open; }, get phase() { return shop.phase; }, get look() { return { ...look }; }, get jokes() { return shop.told; }, get left() { return shop.deck.left.length; },
      enter: () => { visit(); return shop.open; }, close: () => shop.leave(), choose: (kind, id) => shop.choose(kind, id), craft: (c) => shop.craft(c), joke: () => { shop.tell(); return shop.joke; }, get spots() { const k = Math.floor(rider.d / world.zlen); return [...Array(12)].flatMap((_, i) => world.shops(k + i)); },
      /** The close-up: tab, close (0 fitting room, 1 Design close-up), stage (free part of the screen in pixels), q (how the gear is turned), box (where the gear is on screen, in pixels), ready (graphic painted). */
      get inspect() { return shop.inspect; }, resetView: () => shop.home(),
    },
    /** Progress and the till. Kinds as in shop. buy, sell and craftCustom return { ok, ... } with a reason when ok is false. */
    prog: {
      get level() { return prog.level; }, get xp() { return prog.xp; }, get points() { return prog.points; }, get rank() { return prog.rank; }, get next() { return prog.at.next; },
      /** The Pts and XP multiplier in force and the seconds left on it, and what the equipped skis or board add ({ speed, carve, pop, powder }, 0.08 is +8%). */
      get combo() { return prog.combo; }, get comboLeft() { return Math.max(0, prog.left); }, get perks() { const kind = look.craft === 'ski' ? 'ski' : 'board'; return { ...perksOf(kind, look[kind]) }; },
      /** First Run Bonus: whether it has been paid, metres ridden this visit and what it is worth. XP cap per trick and how worn out tricks are (0: fresh). */
      get firstRun() { return { done: prog.first, ridden: prog.ridden, ...FIRST }; }, get trickXp() { return { cap: TRICK_XP, worn: prog.worn }; },
      get owned() { return prog.owned; }, get customs() { return prog.customs.map((c) => ({ ...c })); }, get trying() { return shop.trying && { ...shop.trying }; }, get view() { return { ...shop.view() }; },
      SHELF, PATTERNS: PATTERNS.map(([id]) => id),
      offer: (kind, id) => { const { custom, ...o } = prog.offer(kind, id === 'default' ? null : id); return { ...o, custom: !!custom }; },
      grant: (pts, xp) => prog.grant(pts, xp), buy: (kind, id) => shop.buy(kind, id), sell: (kind, id) => shop.sell(kind, id),
      craftCustom: (design) => shop.build({ ...shop.designer.draft, ...(design?.craft && !design.kind ? { kind: design.craft } : {}), ...design }),
      /** Only inside the shop. */
      tryOn: (kind, id) => shop.phase === 'room' && shop.tryOn(kind, id),
      equip: (kind, id) => prog.owns(kind, id === 'default' ? null : id) && (shop.choose(kind, id) || true),
      tab: (kind) => shop.turn(kind),
    },
    /** Lift rides and rests. startLift and startRest leave the title screen first if need be. */
    zen: {
      get state() { return zen.state; }, get liftName() { return zen.liftName; }, get progress() { return zen.progress; }, get altitude() { return world.elevation(rider.d, rider.pos[1]); },
      startLift: () => { if (title) begin(); return zen.startLift(); }, dropIn: () => zen.dropIn(), startRest: () => { if (title) begin(); return zen.startRest(); },
    },
  };
  if (!locked) { rider.reset(Number(params.get('d')) || (startAt || place.titleAt)); lastD = rider.d; }
  else { rider.reset(startAt); lastD = rider.d; }
  requestAnimationFrame((t) => { last = t; frame(t); });
}
const KEYS_PICK = ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'];

try {
  boot();
} catch (err) {
  console.error(err);
  document.body.classList.add('ready', 'broken');
  document.getElementById('lead').textContent = /WebGL2/.test(err.message)
    ? 'Endless Winter needs WebGL2. Try a current version of Chrome, Edge, Firefox or Safari.'
    : 'The graphics could not start on this device. Details are in the browser console.';
}
