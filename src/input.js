// Keyboard, mouse, touch and tilt, reduced to one small record the physics reads.
import { clamp } from './math.js';

const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', KeyQ: 'corkL', KeyE: 'corkR', KeyC: 'look' };
const GRAB = ['KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI', 'KeyO'], DIGIT = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'];

export class Input {
  constructor(el, on) {
    this.held = new Set(); this.btn = new Set(); this.jumpAt = -1; this.latched = false; this.drag = null; this.nextGrab = 0;
    this.tilt = null; // a Tilt, once there is one
    this.scenic = null; // while set, dragging looks around: { dx, dy } in pixels
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, [role="dialog"]')) return;
      if (KEYS[e.code] || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'Space') this.jump();
      on.key(e.code, e);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.release());

    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      on.press();
      if (this.drag && this.drag.id !== e.pointerId && this.scenic) return;
      if (this.drag && this.drag.id !== e.pointerId) { this.jump(); return; }
      el.setPointerCapture?.(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, t: e.timeStamp, far: 0, x0: e.clientX, sy: e.clientY, y0: e.clientY, ty: performance.now() };
    });
    el.addEventListener('pointermove', (e) => {
      const g = this.drag;
      if (!g || g.id !== e.pointerId) return;
      const r = clamp(Math.min(innerWidth, innerHeight) * 0.15, 46, 110), now = performance.now();
      if (this.scenic) {
        this.scenic.dx += e.clientX - g.x; this.scenic.dy += e.clientY - g.y;
        g.far = Math.max(g.far, Math.hypot(e.clientX - g.x0, e.clientY - g.sy) / r);
        g.x = e.clientX; g.y = e.clientY;
        return;
      }
      if (now - g.ty > 170) { g.ty = now; g.y0 = e.clientY; }
      if (g.y0 - e.clientY > r * 0.62) { this.jump(); g.y0 = e.clientY; g.y = e.clientY; g.ty = now; } // swipe up
      g.dx = (e.clientX - g.x) / r; g.dy = (e.clientY - g.y) / r;
      g.far = Math.max(g.far, Math.hypot(g.dx, g.dy));
      // The anchor trails the finger, so reversing direction responds at once.
      if (Math.abs(g.dx) > 1.15) { g.x = e.clientX - Math.sign(g.dx) * r * 1.15; g.dx = Math.sign(g.dx) * 1.15; }
      if (Math.abs(g.dy) > 1.3) { g.y = e.clientY - Math.sign(g.dy) * r * 1.3; g.dy = Math.sign(g.dy) * 1.3; }
    });
    const end = (e) => {
      const g = this.drag;
      if (!g || g.id !== e.pointerId) return;
      // Event times, not the clock: at a few frames a second the handler itself runs late.
      const held = e.timeStamp - g.t, up = g.sy - e.clientY;
      if (e.type === 'pointerup' && (held < 240 && g.far < 0.25 || this.scenic && held < 400 && up > 40 && up > 1.5 * Math.abs(e.clientX - g.x0))) this.jump(); // a tap, or a flick up while looking around
      this.drag = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const b of document.querySelectorAll('[data-act]')) {
      const act = b.dataset.act;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); if (act === 'jump') this.jump(); if (act === 'grab') this.nextGrab = (this.nextGrab + 1) % 6; this.btn.add(act); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => this.btn.delete(act));
    }
  }
  release() { this.held.clear(); this.btn.clear(); this.drag = null; this.latched = false; }
  jump() { this.jumpAt = performance.now(); this.latched = true; }
  consumeJump() { this.jumpAt = -1; this.latched = false; }
  /** A jump nobody has used yet, however long ago. For lifts and rests, which must not miss one at a low frame rate; riding only takes fresh ones (read). */
  get jumped() { return this.latched; }
  /** Turn look-around dragging on or off. */
  look(on) { if (!!this.scenic === on) return; this.scenic = on ? { dx: 0, dy: 0 } : null; this.drag = null; }

  /** tuck and brake: true or false, or how much (0 to 1) from tilt. */
  read(air) {
    const on = (a) => [...this.held].some((k) => KEYS[k] === a), g = this.drag;
    let steer = (on('right') ? 1 : 0) - (on('left') ? 1 : 0), up = on('up'), down = on('down');
    if (g) {
      if (Math.abs(g.dx) > 0.14) steer = clamp(steer + g.dx, -1, 1);
      if (air) { up ||= g.dy < -0.75; down ||= g.dy > 0.75; } else down ||= g.dy > 0.95;
    }
    // Tilt fills in whatever the hands are not already doing.
    const lean = this.tilt?.enabled ? this.tilt.read() : null, tuck = up && !air || this.btn.has('tuck'), brake = down && !air, free = lean && !tuck && !brake;
    if (lean && !steer) steer = lean.steer;
    let grab = [...this.held].reduce((a, k) => Math.max(a, GRAB.indexOf(k), DIGIT.indexOf(k)), -1);
    if (this.btn.has('grab')) grab = this.nextGrab;
    return {
      steer, tuck: tuck || !!free && !air && lean.tuck, brake: brake || !!free && !air && lean.brake, jump: performance.now() - this.jumpAt < 150,
      flip: air ? (up ? 1 : 0) - (down ? 1 : 0) : 0, cork: (on('corkR') ? 1 : 0) - (on('corkL') ? 1 : 0), grab, look: on('look'),
    };
  }
}
