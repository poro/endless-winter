// Tilt controls: the phone's motion sensors, reduced to steer, tuck and brake.
//
// Everything works on the direction of "up" as seen by the screen (x right, y to the top edge, z out of the glass), not on raw angles.
// So there is no wrap-around at 180 degrees, and any way of holding the phone can be the neutral one.
import { clamp } from './math.js';

const KEY = 'endless-winter.tilt', RAD = Math.PI / 180;
const ROLL = [4, 26], PITCH = [7, 20]; // degrees from neutral: where it starts, where it is all the way
const LAG = { orientation: 0.07, motion: 0.16 }; // smoothing time in seconds; bare accelerometers are noisier
const WAIT = 2500, SETTLE = 600; // ms: to the first reading, and for the hands to finish turning the phone round

const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
/** iOS reports gravity with the opposite sign to everyone else. */
const APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const span = (deg, [from, to]) => clamp((Math.abs(deg) - from) / (to - from));

/** "Up" in device axes, from the W3C angles in degrees. */
const upFrom = (beta, gamma) => { const b = beta * RAD, g = gamma * RAD; return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)]; };
/** Device axes to screen axes. angle: how far the device is turned anticlockwise from its natural way up. */
const toScreen = ([x, y, z], angle) => { const c = Math.cos(angle * RAD), s = Math.sin(angle * RAD); return [x * c - y * s, x * s + y * c, z]; };

/** Axes to measure from, for a neutral "up": r towards the right edge, f towards the top edge. */
function axes(u) {
  const [x, y, z] = u, flat = Math.hypot(y, z);
  // Held on its side (lying in bed with rotation locked) the right edge points straight up or down: turn about the glass instead.
  const r = flat > 0.35 ? [flat, -x * y / flat, -x * z / flat] : [y / Math.hypot(x, y), -x / Math.hypot(x, y), 0];
  const f = [y * r[2] - z * r[1], z * r[0] - x * r[2], x * r[1] - y * r[0]];
  // Half way between flat and upright, rolling the phone about its long axis moves "up" less than the hands do. Give that back.
  return { u, r, f, gain: flat > 0.35 ? flat / Math.max(Math.abs(y), Math.abs(z)) : 1 };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Degrees from neutral. roll: right edge down is positive. pitch: top edge away from you is positive. */
function lean(v, n) {
  const w = dot(v, n.u), p = -dot(v, n.f);
  return { roll: Math.atan2(-dot(v, n.r) * n.gain, Math.hypot(w, p)) / RAD, pitch: Math.atan2(p, w) / RAD };
}

export class Tilt {
  /** on: change() after any change to show, note(title, detail) for the player. */
  constructor(on) {
    this.on = on; this.enabled = false; this.permission = this.asks ? 'prompt' : 'unknown'; this.busy = null;
    this.saved = false; try { this.saved = localStorage.getItem(KEY) === 'on'; } catch { /* private mode */ }
    this.clear();
    this.turned = (e) => {
      if (e.beta == null || e.gamma == null) { this.blank = true; return; }
      if (this.source === 'motion') return;
      this.source = 'orientation'; this.reading(upFrom(e.beta, e.gamma), screenAngle());
    };
    this.moved = (e) => {
      const g = e.accelerationIncludingGravity;
      if (g?.x == null || g.y == null || g.z == null || this.source === 'orientation' || !this.blank && performance.now() - this.since < 700) return; // only when there are no angles
      const len = Math.hypot(g.x, g.y, g.z) * (APPLE ? -1 : 1);
      if (Math.abs(len) < 3) return; // falling
      this.source = 'motion'; this.reading([g.x / len, g.y / len, g.z / len], screenAngle());
    };
  }
  clear() { Object.assign(this, { neutral: null, raw: null, v: null, at: 0, angle: 0, source: null, blank: false, settle: 0 }); }
  /** iOS: motion needs a yes, asked for from a tap. */
  get asks() { return [window.DeviceOrientationEvent, window.DeviceMotionEvent].some((E) => typeof E?.requestPermission === 'function'); }
  /** Wanted from last time, but waiting for a tap to ask. */
  get armed() { return this.saved && !this.enabled && this.asks; }
  save(on) { this.saved = on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } }

  /** On page load. Never asks: on iOS that has to wait for a tap. */
  restore() { if (this.saved && !this.asks) this.start(true); else this.on.change(); }
  /** Call straight from the tap. Resolves to whether tilt is on. */
  toggle() {
    if (this.busy) return this.busy;
    if (this.enabled) { this.save(false); this.stop(); return Promise.resolve(false); }
    return this.enable();
  }
  enable() {
    if (this.busy) return this.busy;
    if (this.enabled) return Promise.resolve(true);
    if (!this.asks) return Promise.resolve(this.start());
    // Both questions go out before anything is awaited, or iOS no longer counts them as part of the tap.
    const ask = (E) => { try { return typeof E?.requestPermission === 'function' ? Promise.resolve(E.requestPermission()).catch(() => 'denied') : null; } catch { return Promise.resolve('denied'); } };
    const angles = ask(window.DeviceOrientationEvent), motion = ask(window.DeviceMotionEvent);
    return (this.busy = (angles || motion).then((answer) => {
      this.busy = null;
      if (this.enabled) return true; // feed() got there first
      this.permission = answer === 'granted' ? 'granted' : 'denied';
      if (answer === 'granted') return this.start();
      this.fail('Motion permission denied', 'Allow motion to use tilt');
      return false;
    }));
  }
  start(quiet = false) {
    this.stop();
    if (!window.isSecureContext) { this.permission = 'unavailable'; this.fail('Tilt needs a secure page', 'Open the game over https', quiet); return false; }
    if (!window.DeviceOrientationEvent && !window.DeviceMotionEvent) { this.permission = 'unavailable'; this.fail('No tilt sensor on this device', '', quiet); return false; }
    this.enabled = true; this.since = performance.now(); this.save(true);
    addEventListener('deviceorientation', this.turned); addEventListener('devicemotion', this.moved);
    const check = () => {
      if (document.hidden) { this.timer = setTimeout(check, WAIT); return; } // sensors sleep in the background
      this.permission = 'unavailable'; this.fail('No tilt sensor on this device', '', quiet);
    };
    this.timer = setTimeout(check, WAIT);
    this.on.change();
    return true;
  }
  deaf() { clearTimeout(this.timer); removeEventListener('deviceorientation', this.turned); removeEventListener('devicemotion', this.moved); }
  stop() { this.deaf(); this.enabled = false; this.clear(); this.on.change(); }
  fail(title, detail, quiet) { this.save(false); this.stop(); if (!quiet) this.on.note(title, detail); }

  /** However the phone is held now becomes neutral. Without a reading yet, the first one will. */
  calibrate() { this.neutral = this.raw && axes(this.raw); this.v = this.raw; this.at = performance.now(); }
  /** up: unit vector in device axes. snap: no smoothing. */
  reading(up, angle, snap = false) {
    clearTimeout(this.timer);
    if (!snap) this.permission = 'granted';
    this.smooth();
    const now = performance.now(), turned = this.raw && angle !== this.angle;
    this.raw = toScreen(up, angle); this.angle = angle;
    // The picture has turned round: neutral follows the hands until they are done.
    if (turned && !snap) this.settle = now + SETTLE;
    if (!this.neutral || turned || now < this.settle) this.calibrate();
    if (snap) this.v = this.raw;
  }
  /** Ease towards the latest reading. By the clock, since some phones go quiet while held still. */
  smooth() {
    const now = performance.now();
    if (this.v) { const k = 1 - Math.exp(-(now - this.at) / 1000 / (LAG[this.source] || LAG.orientation)); this.v = this.v.map((a, i) => a + (this.raw[i] - a) * k); }
    this.at = now;
  }
  /** What the physics gets: steer -1 to 1, tuck and brake 0 to 1. */
  read() {
    if (!this.enabled || !this.neutral) return { steer: 0, tuck: 0, brake: 0, roll: 0, pitch: 0 };
    this.smooth();
    const { roll, pitch } = lean(this.v, this.neutral), s = span(roll, ROLL), p = span(pitch, PITCH);
    return { steer: s && Math.sign(roll) * s * (0.6 + 0.4 * s), tuck: pitch > 0 ? p : 0, brake: pitch < 0 ? p : 0, roll, pitch }; // gentle near the middle
  }

  /** Tests: a reading in degrees, instead of the sensors. Turns tilt on if need be; the first one is neutral. Not smoothed, not saved. */
  feed(beta, gamma, angle = screenAngle()) {
    if (!this.enabled || this.source !== 'feed') { this.deaf(); if (!this.enabled || this.source) this.clear(); this.enabled = true; this.source = 'feed'; this.on.change(); }
    this.reading(upFrom(beta, gamma), angle, true);
    return this.state;
  }
  get state() {
    const { steer, tuck, brake, roll, pitch } = this.read(), n = this.neutral?.u;
    return { enabled: this.enabled, armed: this.armed, calibrated: !!n, permission: this.permission, source: this.source, angle: this.angle, roll, pitch, steer, tuck, brake,
      /** Degrees. pitch: 0 flat on a table, 90 upright. roll: right edge down. */
      neutral: n ? { pitch: Math.atan2(n[1], n[2]) / RAD, roll: Math.asin(clamp(-n[0], -1, 1)) / RAD } : null };
  }
}
