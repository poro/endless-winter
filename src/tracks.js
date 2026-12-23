// Queue of marks to press into the snow this frame: ribbons for edges and skids, ellipses for feet.
import { TRACK_TILE as T } from './shaders/snow.js';
import { mod } from './math.js';

const MAX = 512;

export class Tracks {
  constructor() { this.pos = new Float32Array(MAX * 8); this.sty = new Float32Array(MAX * 16); this.n = 0; this.wipe = true; this.last = new Map(); }
  clear() { this.wipe = true; this.n = 0; this.last.clear(); }
  quad(c, sty) {
    if (this.n >= MAX) return;
    const ox = c[0][0] - mod(c[0][0], T), od = c[0][1] - mod(c[0][1], T);
    c.forEach((p, i) => { this.pos[this.n * 8 + i * 2] = p[0] - ox; this.pos[this.n * 8 + i * 2 + 1] = p[1] - od; this.sty.set(sty[i], this.n * 16 + i * 4); });
    this.n++;
  }
  /** Continue the ribbon called id to (x, d). half: half width; depth and berm 0..1. Pass depth 0 to lift off. */
  ribbon(id, x, d, half, depth, berm = 0.5) {
    const a = this.last.get(id);
    if (depth <= 0) { this.last.delete(id); return; }
    if (a) {
      const dx = x - a.x, dd = d - a.d, L = Math.hypot(dx, dd);
      if (L < 0.12) return;
      if (L < 4) {
        const ux = dx / L, ud = dd / L, px = a.px ?? -ud, pd = a.pd ?? ux, nx = -ud, nd = ux, w = half;
        this.quad([[a.x - px * a.w - ux * 0.04, a.d - pd * a.w - ud * 0.04], [a.x + px * a.w - ux * 0.04, a.d + pd * a.w - ud * 0.04], [x - nx * w, d - nd * w], [x + nx * w, d + nd * w]],
          [[-1, 0, a.depth, a.berm], [1, 0, a.depth, a.berm], [-1, 0, depth, berm], [1, 0, depth, berm]]);
        this.last.set(id, { x, d, w, depth, berm, px: nx, pd: nd });
        return;
      }
    }
    this.last.set(id, { x, d, w: half, depth, berm });
  }
  /** One elliptical print, length along angle a. */
  print(x, d, a, w, l, depth = 1, berm = 0.8) {
    const fx = Math.sin(a) * l, fd = Math.cos(a) * l, sx = Math.cos(a) * w, sd = -Math.sin(a) * w;
    this.quad([[x - fx - sx, d - fd - sd], [x - fx + sx, d - fd + sd], [x + fx - sx, d + fd - sd], [x + fx + sx, d + fd + sd]], [[-1, -1, depth, berm], [1, -1, depth, berm], [-1, 1, depth, berm], [1, 1, depth, berm]]);
  }
}
