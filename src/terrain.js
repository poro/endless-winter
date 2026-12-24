// Turns the mountain functions into recycled chunks of geometry, a few rows per frame.
import { mesh, gridIndex, upload } from './gl.js';
import { SEG } from './world.js';
import { buildExtras, isTree } from './models.js';
import { clamp, mod } from './math.js';

const INST = 8; // floats per instance

export class Terrain {
  constructor(gl, world, quality) {
    this.gl = gl;
    this.world = world;
    this.ahead = quality > 0.8 ? 18 : quality > 0.5 ? 14 : 11;
    const step = quality > 0.8 ? 0.8 : 1.1;
    this.rows = Math.round(SEG / (quality > 0.8 ? 0.8 : 1.2)) + 1;
    const xs = [];
    for (let u = 0; u <= 44; u += step) xs.push(u);
    for (let s = step, u = xs.at(-1); u < 330;) { s *= 1.13; u += s; xs.push(u); }
    this.cols = [...xs.slice(1).reverse().map((u) => -u), ...xs];
    this.step = step;
    this.back = 2; // chunks kept uphill of the rider; more while looking up from a chair
    this.mid = xs.length - 1;
    this.index = gridIndex(this.rows, this.cols.length);
    this.live = new Map();
    this.pool = [];
    this.job = null;
  }

  make() {
    const gl = this.gl, n = this.rows * this.cols.length;
    const c = { mesh: mesh(gl, [[3, n * 12], [3, n * 12], [4, n * 16]], this.index, true), inst: gl.createBuffer(), extra: null };
    return c;
  }

  /** Build geometry for one segment, yielding between slices so no frame stalls. */
  *build(i) {
    const { world, rows, cols, gl } = this, C = cols.length, d0 = i * SEG, dd = SEG / (rows - 1);
    const o = [world.center(d0), world.base(d0), -d0];
    const W = C + 2, h = new Float64Array((rows + 2) * W), xs = new Float64Array((rows + 2) * W), meta = [];
    for (let r = -1; r <= rows; r++) {
      const d = d0 + r * dd, row = world.row(d);
      meta.push(row);
      for (let c = -1; c <= C; c++) {
        const u = c < 0 ? cols[0] - 30 : c === C ? cols[C - 1] + 30 : cols[c], k = (r + 1) * W + c + 1;
        xs[k] = row.c + u;
        h[k] = world.rowHeight(row, xs[k]);
      }
      if (r % 7 === 6) yield;
    }
    const n = rows * C, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n * 4);
    for (let r = 0; r < rows; r++) {
      const row = meta[r + 1];
      for (let c = 0; c < C; c++) {
        const k = (r + 1) * W + c + 1, v = r * C + c;
        pos[v * 3] = xs[k] - o[0]; pos[v * 3 + 1] = h[k] - o[1]; pos[v * 3 + 2] = -r * dd;
        const ax = xs[k + 1] - xs[k - 1], ay = h[k + 1] - h[k - 1];
        const bx = xs[k + W] - xs[k - W], by = h[k + W] - h[k - W], bz = -2 * dd;
        // a x b with az = 0
        let nx = ay * bz, ny = -ax * bz, nz = ax * by - ay * bx;
        const l = 1 / Math.hypot(nx, ny, nz);
        nor[v * 3] = nx * l; nor[v * 3 + 1] = ny * l; nor[v * 3 + 2] = nz * l;
        const u = Math.abs(cols[c]) / row.width;
        mat[v * 4] = row.ice * clamp(1.6 - u * 0.75);
        mat[v * 4 + 1] = row.groom * clamp((0.72 - u) * 9);
        mat[v * 4 + 2] = 1;
        mat[v * 4 + 3] = u;
      }
      if (r % 24 === 23) yield;
    }
    // Instances, plus soft occlusion where trunks and boulders meet the snow.
    const by = new Map(), props = world.props(i);
    for (const p of props) { if (!by.has(p.type)) by.set(p.type, []); by.get(p.type).push(p); }
    yield;
    const inst = new Float32Array(props.length * INST), groups = [];
    let k = 0;
    for (const [type, list] of by) {
      groups.push({ type, first: k, count: list.length, tree: isTree(type) });
      for (const p of list) {
        p.gy ??= world.height(p.x, p.d);
        inst.set([p.x - o[0], p.gy - o[1] - (type[0] === 'p' ? 0.15 : 0), -p.d - o[2], p.s, p.yaw, p.tint, mod(p.x * 0.37, 1), 0], k++ * INST);
        const r0 = Math.round((p.d - d0) / dd), u = p.x - world.center(p.d), c0 = this.column(u), rad = type === 'cabin' ? 6 : type === 'lodge' || type === 'shop' ? 11 : type === 'sign' ? 1.2 : isTree(type) ? 2.4 * p.s : 1.7 * p.s, R = Math.min(Math.ceil(rad / dd), 9);
        for (let r = r0 - R; r <= r0 + R; r++) for (let c = c0 - R; c <= c0 + R; c++) {
          if (r < 0 || r >= rows || c < 0 || c >= C) continue;
          const q = Math.hypot((r - r0) * dd, cols[c] - u) / rad;
          if (q < 1) mat[(r * C + c) * 4 + 2] *= 1 - 0.42 * (1 - q) * (1 - q * 0.3);
        }
      }
      yield;
    }
    const extra = buildExtras(world, i, o);
    yield;
    const s = this.pool.pop() || this.make();
    upload(gl, s.mesh.buffers[0], pos); upload(gl, s.mesh.buffers[1], nor); upload(gl, s.mesh.buffers[2], mat);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.inst);
    gl.bufferData(gl.ARRAY_BUFFER, inst, gl.DYNAMIC_DRAW);
    s.extra = extra.k ? mesh(gl, extra.attrs(), extra.index()) : null;
    Object.assign(s, { i, o, groups, signs: props.filter((p) => p.label), shops: props.filter((p) => p.shop) });
    this.live.set(i, s);
  }
  column(u) {
    const a = Math.abs(u);
    let k = a <= 44 ? Math.round(a / this.step) : 0;
    if (!k && a > 44) { k = Math.floor(44 / this.step); while (this.mid + k < this.cols.length - 1 && this.cols[this.mid + k] < a) k++; }
    return this.mid + (u < 0 ? -k : k);
  }

  free(c) {
    if (c.extra) { const gl = this.gl; gl.deleteVertexArray(c.extra.vao); c.extra.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteBuffer(c.extra.ibo); c.extra = null; }
    this.live.delete(c.i);
    this.pool.push(c);
  }

  /** Forget every chunk, for a change of mountain. */
  clear() { this.job = null; for (const c of [...this.live.values()]) this.free(c); }

  /** Keep the window around distance d filled. budget: milliseconds this frame. */
  update(d, budget = 3) {
    const a = Math.floor(d / SEG) - this.back, b = a + this.back + this.ahead, end = performance.now() + budget;
    for (const c of [...this.live.values()]) if (c.i < a || c.i > b) this.free(c);
    if (this.job && (this.job.i < a || this.job.i > b)) this.job = null;
    do {
      if (!this.job) {
        const order = [];
        for (let i = a; i <= b; i++) if (!this.live.has(i)) order.push(i);
        if (!order.length) return true;
        const at = Math.floor(d / SEG);
        order.sort((x, y) => Math.abs(x - at) - Math.abs(y - at));
        this.job = { i: order[0], it: this.build(order[0]) };
      }
      if (this.job.it.next().done) this.job = null;
    } while (performance.now() < end);
    return false;
  }
}
