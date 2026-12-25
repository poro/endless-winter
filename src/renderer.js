// WebGL2 renderer: baked panoramas, sun shadows, pressed tracks, HDR MSAA scene, bloom, post.
import { program, use, set, mesh, upload, texture, target } from './gl.js';
import { FULL_VS, SKY_FS } from './shaders/common.js';
import { NOISE_FS, NORMAL_FS, VOLUME_FS, CLOUD_FS, PEAKS_FS, WISP_FS, SANJUAN_FS } from './shaders/bake.js';
import { SNOW_VS, SNOW_FS, TRACK_VS, TRACK_FS, TRACK_TILE } from './shaders/snow.js';
import { MODEL_VS, MODEL_FS, DEPTH_VS, DEPTH_FS } from './shaders/model.js';
import * as X from './shaders/fx.js';
import { SIGN_VS, SIGN_FS, DECAL_FS, signAtlas } from './shaders/sign.js';
import { shopExterior, shopRoom, shopAtlas, SHOP_SIGNS, ROOM_SIGNS, BANNER } from './shopmodel.js';
import { mountain, signTexts } from './mountains.js';
import { staticModels } from './models.js';
import { SEG } from './world.js';
import { perspective, viewMatrix, mulMat, dot, cross, norm, clamp, mod, IDENT } from './math.js';

export const WHITEOUT = 0.55; // the most an avalanche may cover of what is behind it
const SLICES = 64, MAX_PUFF = 700;
const LAMP = norm([-0.42, 0.58, 0.70]), NOLAMPS = new Float32Array(8); // the light over the shop's fitting stand
// Backdrops a mountain can ask for: [peaks, clouds].
const PANORAMAS = { cloudsea: [PEAKS_FS, CLOUD_FS], sanjuan: [SANJUAN_FS, WISP_FS] };

export class Renderer {
  constructor(canvas, { mobile = false, quality = null, place = mountain() } = {}) {
    const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info'), name = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
    this.gpu = name;
    // 1: gaming PC, 0.6: phones and tablets, 0.35: software rendering.
    this.quality = quality ?? (/swiftshader|llvmpipe|basic render/i.test(name) ? 0.35 : mobile ? 0.6 : 1);
    this.canvas = canvas;
    this.scale = this.quality < 0.5 ? 0.6 : 1;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.maxPt = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    this.empty = gl.createVertexArray();
    this.prog = Object.fromEntries(Object.entries({
      sky: [FULL_VS, SKY_FS], snow: [SNOW_VS, SNOW_FS], track: [TRACK_VS, TRACK_FS], model: [MODEL_VS, MODEL_FS], depth: [DEPTH_VS, DEPTH_FS],
      spray: [X.SPRAY_VS, X.SPRAY_FS], puff: [X.PUFF_VS, X.PUFF_FS], flake: [X.FLAKE_VS, X.FLAKE_FS],
      sign: [SIGN_VS, SIGN_FS], decal: [SIGN_VS, DECAL_FS],
      bright: [FULL_VS, X.BRIGHT_FS], down: [FULL_VS, X.DOWN_FS], up: [FULL_VS, X.UP_FS], post: [FULL_VS, X.POST_FS],
    }).map(([k, [v, f]]) => [k, program(gl, v, f, k)]));
    this.bakeNoise();
    this.sun = place.sun;
    this.initShadow();
    this.initTracks();
    this.models = {};
    for (const [k, [a, b]] of Object.entries(staticModels())) {
      const near = mesh(gl, a.attrs(), a.index());
      this.models[k] = [near, a === b ? near : mesh(gl, b.attrs(), b.index())];
    }
    const shop = shopExterior(), front = mesh(gl, shop.attrs(), shop.index());
    this.models.shop = [front, front];
    this.initShopSigns();
    this.dyn = new Map();
    this.puffBuf = [new Float32Array(MAX_PUFF * 4), new Float32Array(MAX_PUFF * 4)];
    this.puff = mesh(gl, [[4, MAX_PUFF * 16], [4, MAX_PUFF * 16]], null, true);
    gl.bindVertexArray(this.puff.vao);
    gl.vertexAttribDivisor(0, 1); gl.vertexAttribDivisor(1, 1);
    this.chairInst = gl.createBuffer();
    this.place(place);
    this.resize();
    gl.vertexAttrib4f(4, 0, 0, 0, 1);
    gl.vertexAttrib4f(5, 0, 1, 0, 0);
  }

  full(fbo, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  bakeNoise() {
    const gl = this.gl, N = 512, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const bake = (fs) => {
      const tex = texture(gl, N, N, { wrap: gl.REPEAT, mips: true }), p = program(gl, FULL_VS, fs, 'bake');
      use(gl, p);
      this.full(target(gl, tex, N, N).fbo, N, N);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.quality > 0.8 ? 8 : 2);
      return tex;
    };
    this.noise = bake(NOISE_FS);
    this.normal = bake(NORMAL_FS);
    const V = 64, vol = (this.volume = gl.createTexture()), p = program(gl, FULL_VS, VOLUME_FS, 'volume'), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_3D, vol);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, V, V, V);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (let z = 0; z < V; z++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, vol, 0, z);
      use(gl, p, { uSlice: (z + 0.5) / V });
      this.full(fbo, V, V);
    }
  }

  /** Light, backdrop and sign lettering for a mountain. Call bakeSlice until it returns 1 afterwards. */
  place(m) {
    const gl = this.gl;
    this.sun = m.sun;
    this.aimSun();
    for (const t of [this.peaks, this.clouds]) if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); gl.deleteProgram(t.prog.p); }
    this.initPanoramas(PANORAMAS[m.panorama]);
    if (this.signs) gl.deleteTexture(this.signs.tex);
    this.signs = null;
    const texts = signTexts(m);
    if (!texts.length) return;
    const { canvas, rect } = signAtlas(texts), tex = texture(gl, canvas.width, canvas.height, { mips: true }), aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.signs = { tex, rect };
  }

  initShopSigns() {
    const gl = this.gl, { canvas, rect } = shopAtlas(), tex = texture(gl, canvas.width, canvas.height, { mips: true }), aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.shopSigns = { tex, rect };
  }
  /** Lettering of a shop prop in world space, worked out once. */
  decalsOf(p, world) {
    if (p.decals) return p.decals;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), turn = (v) => [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c], z = p.shop.pad;
    p.decals = SHOP_SIGNS.map((q) => { const o = turn(q.c); return { ...q, c: [p.x + o[0], p.gy + o[1], -p.d + o[2]], w: turn(q.w) }; });
    p.decals.push({ c: [z.x, world.height(z.x, z.d + z.r) + BANNER.y, -(z.d + z.r + 0.5) + BANNER.back], w: [BANNER.w, 0, 0], h: BANNER.h, key: 'zone', glow: 0.22 });
    return p.decals;
  }
  /** Draw lettering that faces the lens. Blending must be on. */
  decals(list, eye, common) {
    const gl = this.gl, prog = this.prog.decal;
    use(gl, prog, common, { uTex: this.shopSigns.tex });
    gl.bindVertexArray(this.empty);
    for (const q of list) {
      const off = [q.c[0] - eye[0], q.c[1] - eye[1], q.c[2] - eye[2]];
      if (dot(off, cross(q.w, [0, 1, 0])) > 0) continue; // seen from behind
      set(gl, prog, { uC: off, uW: q.w, uH: [0, q.h, 0], uRect: this.shopSigns.rect[q.key], uLit: q.glow ?? 0.16 });
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  // Peaks and clouds are ray-marched once, a strip per frame while the title is up.
  initPanoramas([peaksFS, cloudFS]) {
    const gl = this.gl, q = this.quality;
    const make = (w, h, vs) => {
      const t = target(gl, texture(gl, w, h, { wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, mips: true }), w, h);
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D);
      return { ...t, prog: program(gl, FULL_VS, vs, 'panorama') };
    };
    const big = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), q > 0.8 ? 8192 : q > 0.5 ? 4096 : 1536);
    this.peaks = make(big, big >> 3, peaksFS);
    this.clouds = make(q > 0.8 ? 4096 : q > 0.5 ? 2048 : 768, q > 0.8 ? 1024 : q > 0.5 ? 512 : 192, cloudFS);
    this.slice = 0;
  }
  /** Returns load progress 0..1. */
  bakeSlice(n = 1) {
    const gl = this.gl;
    if (this.slice >= SLICES) return 1;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    for (const t of [this.peaks, this.clouds]) {
      use(gl, t.prog, { uVol: this.volume, uNoise: this.noise, uSunDir: this.sun });
      const w = t.w / SLICES;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(this.slice * w), 0, Math.ceil(w * n), t.h);
      this.full(t.fbo, t.w, t.h);
      gl.disable(gl.SCISSOR_TEST);
    }
    this.slice += n;
    if (this.slice >= SLICES) for (const t of [this.peaks, this.clouds]) { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); }
    return Math.min(this.slice / SLICES, 1);
  }

  initShadow() {
    const gl = this.gl, N = (this.shadowN = this.quality > 0.8 ? 3072 : this.quality > 0.5 ? 2048 : 1024);
    const tex = texture(gl, N, N, { format: gl.DEPTH_COMPONENT24, filter: gl.LINEAR });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadow = target(gl, tex, N, N, gl.DEPTH_ATTACHMENT);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }
  aimSun() { this.sR = norm(cross([0, 1, 0], this.sun)); this.sU = cross(this.sun, this.sR); }
  /** Orthographic sun view that follows the rider, snapped to whole texels to stop shimmer. */
  shadowMatrix(eye, focus, R = 78, D = 170, axes = [this.sR, this.sU, this.sun]) {
    const texel = (2 * R) / this.shadowN, m = new Float32Array(16);
    axes.forEach((ax, r) => {
      const c = dot(ax, focus), snapped = r < 2 ? Math.round(c / texel) * texel : c, k = r < 2 ? 1 / R : -1 / D;
      for (let i = 0; i < 3; i++) m[i * 4 + r] = ax[i] * k;
      m[12 + r] = (dot(ax, eye) - snapped) * k;
    });
    m[15] = 1;
    this.shadowTexel = 1 / this.shadowN;
    return m;
  }

  initTracks() {
    const gl = this.gl, N = this.quality > 0.8 ? 4096 : 2048;
    this.track = target(gl, texture(gl, N, N, { format: gl.RG8, wrap: gl.REPEAT }), N, N);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const Q = 512, idx = new Uint32Array(Q * 6);
    for (let i = 0; i < Q; i++) idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    this.trackMesh = mesh(gl, [[2, Q * 32], [4, Q * 64]], idx, true);
    this.win = null;
  }
  stampTracks(tracks, rx, rd) {
    const gl = this.gl, T = TRACK_TILE, N = this.track.w, px = N / T;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.track.fbo);
    gl.viewport(0, 0, N, N);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    const next = { x: rx - T / 2 + 1, d: rd - 28 };
    if (!this.win || Math.abs(next.x - this.win.x) > T * 0.9 || Math.abs(next.d - this.win.d) > T * 0.9 || tracks.wipe) { gl.clear(gl.COLOR_BUFFER_BIT); tracks.wipe = false; }
    else {
      // Clear only the strips that have just scrolled into the window.
      gl.enable(gl.SCISSOR_TEST);
      const strip = (from, to, vert) => {
        let a = Math.floor(from * px), b = Math.ceil(to * px);
        while (a < b) { const s = mod(a, N), n = Math.min(b - a, N - s); vert ? gl.scissor(0, s, N, n) : gl.scissor(s, 0, n, N); gl.clear(gl.COLOR_BUFFER_BIT); a += n; }
      };
      const w = this.win, L = T - 2;
      if (next.d > w.d) strip(w.d + L, next.d + L + 0.5, true); else if (next.d < w.d) strip(next.d - 0.5, w.d, true);
      if (next.x > w.x) strip(w.x + L, next.x + L + 0.5, false); else if (next.x < w.x) strip(next.x - 0.5, w.x, false);
      gl.disable(gl.SCISSOR_TEST);
    }
    this.win = next;
    if (tracks.n) {
      upload(gl, this.trackMesh.buffers[0], tracks.pos, tracks.n * 8);
      upload(gl, this.trackMesh.buffers[1], tracks.sty, tracks.n * 16);
      gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      use(gl, this.prog.track);
      gl.bindVertexArray(this.trackMesh.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, tracks.n * 6, gl.UNSIGNED_INT, 0, 9);
      gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
      tracks.n = 0;
    }
  }

  resize() {
    const gl = this.gl, c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, this.sharp ? 2.25 : this.quality > 0.8 ? 1.75 : 1.5) * this.scale;
    const w = Math.max(2, Math.round(c.clientWidth * dpr)), h = Math.max(2, Math.round(c.clientHeight * dpr));
    if (this.w === w && this.h === h) return;
    c.width = this.w = w;
    c.height = this.h = h;
    if (this.msaa) {
      gl.deleteFramebuffer(this.msaa);
      this.rbs.forEach((r) => gl.deleteRenderbuffer(r));
      [this.scene, this.clear, ...this.bloom].forEach((t) => { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); });
    }
    const format = this.hdr ? gl.RGBA16F : gl.RGBA8, max = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
    const samples = this.quality < 0.5 ? 0 : Math.min(4, (max && max[0]) || 0);
    this.msaa = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa);
    this.rbs = [[format, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([f, a]) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r);
      return r;
    });
    this.scene = target(gl, texture(gl, w, h, { format }), w, h);
    this.clear = target(gl, texture(gl, w, h, { format }), w, h); // the scene before any snow is in the air
    this.bloom = [];
    for (let i = 1; i <= 6; i++) { const bw = Math.max(1, w >> i), bh = Math.max(1, h >> i); this.bloom.push(target(gl, texture(gl, bw, bh, { format }), bw, bh)); }
  }

  /** Full resolution for looking at gear in the shop, and back to what the slope was running at. Call it behind the fade: the buffers are made anew. */
  crisp(on) {
    if (!!this.sharp === on || this.quality < 0.5) return;
    this.sharp = on;
    if (on) { this.was = this.scale; this.scale = 1; } else this.scale = this.was;
    this.avg = 14; this.cool = 200;
  }
  /** Drop or raise the internal resolution to hold a smooth frame rate. */
  adapt(ms) {
    this.avg = (this.avg || 14) * 0.97 + Math.min(ms, 80) * 0.03;
    this.cool = (this.cool || 200) - 1;
    if (this.cool > 0) return;
    if (this.sharp) { if (this.avg > 30 && this.scale > 0.7) { this.scale = Math.max(0.7, this.scale * 0.85); this.cool = 90; } return; } // the picture barely moves in here: sharp comes before smooth
    if (this.avg > 21 && this.scale > 0.45) { this.scale = Math.max(0.45, this.scale * 0.85); this.cool = 90; }
    else if (this.avg < 11 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.1); this.cool = 240; }
  }

  /** Where a world point lands on the last drawn frame: { x, y } in 0..1 and its distance, or null behind the lens. */
  project(p) {
    const v = this.view;
    if (!v) return null;
    const q = [p[0] - v.eye[0], p[1] - v.eye[1], p[2] - v.eye[2]], z = dot(q, v.fwd);
    return z < 0.3 ? null : { x: 0.5 + (dot(q, v.right) / (z * v.tan * v.aspect) + (v.shift?.[0] || 0)) / 2, y: 0.5 - (dot(q, v.up) / (z * v.tan) + (v.shift?.[1] || 0)) / 2, dist: z };
  }

  /** Upload a per-frame Builder and return its mesh. */
  dynamic(key, b) {
    const gl = this.gl;
    let m = this.dyn.get(key);
    if (!m || m.cap < b.n || m.icap < b.k) {
      const cap = Math.ceil(b.n * 1.5), icap = Math.ceil(b.k * 1.5);
      m = { ...mesh(gl, [[3, cap * 12], [3, cap * 12], [4, cap * 16], [4, cap * 16]], new Uint32Array(icap), true), cap, icap };
      this.dyn.set(key, m);
    }
    upload(gl, m.buffers[0], b.pos, b.n * 3); upload(gl, m.buffers[1], b.nor, b.n * 3);
    upload(gl, m.buffers[2], b.col, b.n * 4); upload(gl, m.buffers[3], b.ext, b.n * 4);
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ibo);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, b.idx, 0, b.k);
    gl.bindVertexArray(null);
    m.count = b.k;
    return m;
  }

  instanced(m, buf, first, count) {
    const gl = this.gl;
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(4); gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, first * 32);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, first * 32 + 16);
    gl.vertexAttribDivisor(4, 1); gl.vertexAttribDivisor(5, 1);
    gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, count);
    gl.disableVertexAttribArray(4); gl.disableVertexAttribArray(5);
  }
  single(m, prog, offset, matrix = IDENT) {
    const gl = this.gl;
    set(gl, prog, { uOff: offset, uM: matrix });
    gl.vertexAttrib4f(4, 0, 0, 0, 1); gl.vertexAttrib4f(5, 0, 1, 0, 0);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
  }

  /** Scenery, sleds and characters; used for both the shadow and the colour pass. */
  drawModels(prog, v, eye, depth) {
    const gl = this.gl, rel = (p) => [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], at = Math.floor(v.d / SEG), back = v.terrain.back - 1;
    set(gl, prog, { uM: IDENT, uClock: v.time % 1000, uSway: 0, uShells: 0, uFade: 5.5, uWhite: 0 });
    for (const c of v.terrain.live.values()) {
      if (depth && (c.i < at - Math.min(back, 2) || c.i > at + 2)) continue;
      const near = c.i <= at + (this.quality > 0.8 ? 3 : 1) && c.i >= at - (this.quality > 0.8 ? 3 : 2), off = rel(c.o);
      if (c.i < at - back) continue;
      set(gl, prog, { uOff: off });
      for (const g of c.groups) {
        if (!near && !g.tree && g.type[0] === 'r' && c.i > at + 9) continue;
        set(gl, prog, { uSway: g.tree && near ? 1 : 0 });
        this.instanced(this.models[g.type][near ? 0 : 1], c.inst, g.first, g.count);
      }
      set(gl, prog, { uSway: 0 });
      if (c.extra) this.single(c.extra, prog, off);
    }
    if (v.chairs.n) {
      set(gl, prog, { uOff: rel(v.chairs.o), uM: IDENT });
      gl.bindBuffer(gl.ARRAY_BUFFER, this.chairInst);
      gl.bufferData(gl.ARRAY_BUFFER, v.chairs.data.subarray(0, v.chairs.n * 8), gl.DYNAMIC_DRAW);
      this.instanced(this.models.chair[0], this.chairInst, 0, v.chairs.n);
    }
    set(gl, prog, { uFade: 0 });
    for (const s of v.seats) this.single(this.models.seat[0], prog, rel(s.pos), s.matrix);
    for (const s of v.sleds) this.single(this.models.sled[0], prog, rel(s.pos), s.matrix);
    for (const b of v.bodies) {
      if (!b.show) continue;
      const m = b.mesh, off = rel(b.origin);
      set(gl, prog, { uWhite: b.white || 0 });
      if (depth || !b.shells) { this.single(m, prog, off, b.scale > 1 ? [b.scale, 0, 0, 0, 0, b.scale, 0, 0, 0, 0, b.scale, 0, 0, 0, 0, 1] : IDENT); continue; }
      const n = this.quality > 0.8 ? b.shells : 8;
      set(gl, prog, { uShells: n, uOff: off, uM: IDENT });
      gl.vertexAttrib4f(4, 0, 0, 0, 1); gl.vertexAttrib4f(5, 0, 1, 0, 0);
      gl.bindVertexArray(m.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, n);
      set(gl, prog, { uShells: 0 });
    }
  }

  render(v) {
    const { gl, prog } = this, { cam, time, pal, spray, puffs, tracks } = v;
    this.resize();
    const b = cam.basis(time), eye = b.eye, aspect = this.w / this.h;
    const fov = cam.fov * (aspect < 1 ? 1.25 : 1), tan = Math.tan(fov / 2);
    const VP = mulMat(perspective(fov, aspect, 0.15, 3000), viewMatrix(b.right, b.up, b.fwd));
    this.view = { eye, right: b.right, up: b.up, fwd: b.fwd, tan, aspect };
    for (const o of v.bodies) if (o.show) o.mesh = o.still && this.dyn.get(o.key) || this.dynamic(o.key, o.builder);

    this.stampTracks(tracks, v.focus[0], v.d);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);

    // Sun shadows, centred a little ahead of the rider.
    const f = [b.fwd[0], 0, b.fwd[2]], fl = Math.hypot(f[0], f[2]) || 1, SM = this.shadowMatrix(eye, [v.focus[0] + (f[0] / fl) * 42, v.focus[1] - 13, v.focus[2] + (f[2] / fl) * 42]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
    gl.viewport(0, 0, this.shadowN, this.shadowN);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use(gl, prog.depth, { uVP: SM });
    this.drawModels(prog.depth, v, eye, true);

    const W = this.win, T = TRACK_TILE - 2, d = -eye[2];
    const common = {
      uVP: VP, uSunDir: this.sun, uTime: time % 1000, uNoise: this.noise, uNormal: this.normal, uPanoC: this.clouds.tex, uPanoM: this.peaks.tex,
      uSunCol: pal.sun, uAmb: pal.amb, uZen: pal.zen, uHor: pal.hor, uGlow: pal.glow, uFogLen: pal.fog, uMurk: pal.murk, uStars: pal.stars,
      uCloudRot: time * 0.00012, uCloudAmt: 1,
      uShadow: this.shadow.tex, uShadowM: SM, uShadowTexel: this.shadowTexel,
      uTrack: this.track.tex, uTrackWin: [W.x - eye[0], W.x + T - eye[0], W.d - d, W.d + T - d], uCamW: [mod(eye[0], 1024), mod(d, 1024)], uCamY: mod(eye[1], 1024),
      uLampP: v.lamps.p(eye), uLampD: v.lamps.d, uRight: b.right, uUp: b.up, uFwd: b.fwd, uTan: [tan * aspect, tan],
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa);
    gl.viewport(0, 0, this.w, this.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    use(gl, prog.model, common, { uArt: this.noise, uInk: 0 });
    this.drawModels(prog.model, v, eye, false);

    if (this.signs) {
      use(gl, prog.sign, common, { uTex: this.signs.tex });
      gl.bindVertexArray(this.empty);
      for (const c of v.terrain.live.values()) for (const p of c.signs) {
        if (-p.d > eye[2] || eye[2] + p.d > 420) continue;                  // behind the lens, or too far to read
        const s = Math.sin(p.yaw), k = Math.cos(p.yaw), w = p.sw, h = p.sw * 0.1875;
        set(gl, prog.sign, { uC: [p.x - s * p.sz - eye[0], p.gy + p.sy - eye[1], -p.d + k * p.sz - eye[2]], uW: [k * w, 0, s * w], uH: [0, h, 0], uRect: this.signs.rect[p.label] });
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }
    use(gl, prog.snow, common);
    for (const c of v.terrain.live.values()) {
      set(gl, prog.snow, { uOff: [c.o[0] - eye[0], c.o[1] - eye[1], c.o[2] - eye[2]] });
      gl.bindVertexArray(c.mesh.vao);
      gl.drawElements(gl.TRIANGLES, c.mesh.count, gl.UNSIGNED_INT, 0);
    }
    use(gl, prog.sky, common);
    this.full(this.msaa, this.w, this.h);

    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const c of v.terrain.live.values()) for (const p of c.shops) if (eye[2] + p.d < 420 && eye[2] + p.d > -40) this.decals(this.decalsOf(p, v.terrain.world), eye, common);
    // Inside an avalanche the airborne snow is blended over a clear copy of the scene, so it can never hide more than WHITEOUT of it.
    const veil = puffs.n ? (1 - WHITEOUT) * puffs.close : 0;
    if (veil > 0.005) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.clear.fbo);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa);
    }
    this.veil = veil;
    if (puffs.n) {
      const n = Math.min(puffs.fill(eye, b.fwd, this.puffBuf[0], this.puffBuf[1]), MAX_PUFF);
      upload(gl, this.puff.buffers[0], this.puffBuf[0], n * 4);
      upload(gl, this.puff.buffers[1], this.puffBuf[1], n * 4);
      use(gl, prog.puff, common);
      gl.bindVertexArray(this.puff.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    }
    const sn = spray.fill(eye);
    if (sn) {
      this.spray ||= mesh(gl, [[3, spray.pos], [4, spray.sty]], null, true);
      upload(gl, this.spray.buffers[0], spray.pos, sn * 3);
      upload(gl, this.spray.buffers[1], spray.sty, sn * 4);
      use(gl, prog.spray, common, { uPx: this.h / tan, uMaxPt: Math.min(this.maxPt, this.h * 0.5) });
      gl.bindVertexArray(this.spray.vao);
      gl.drawArrays(gl.POINTS, 0, sn);
    }
    if (pal.snow > 0.01) {
      use(gl, prog.flake, common, { uEyeW: [mod(eye[0], 3400), mod(eye[1], 2000), mod(eye[2], 3400)], uClock: time % 2000, uRel: cam.motion, uSize: 0.011 + 0.006 * pal.murk, uSnowfall: Math.min(pal.snow, 1) });
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 6 * Math.round(4200 * pal.snow * Math.min(this.quality, 1)));
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const sf = dot(this.sun, b.fwd), sx = dot(this.sun, b.right) / (sf * tan * aspect), sy = dot(this.sun, b.up) / (sf * tan);
    this.develop(common, {
      uFrost: v.frost * (1 - 0.4 * (puffs.n ? puffs.close : 0)), uVeil: veil, uClear: this.clear.tex, uAspect: aspect, uSpeed: v.rush, uExposure: pal.exp, uShaft: pal.sun,
      uSunUv: [sx * 0.5 + 0.5, sy * 0.5 + 0.5], uSunVis: sf > 0 ? clamp(1.7 - Math.max(Math.abs(sx), Math.abs(sy))) * (1 - pal.murk) : 0,
    });
  }
  /** Resolve, bloom and grade the finished scene onto the screen. */
  develop(common, look) {
    const { gl, prog } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fbo);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    let src = this.scene;
    this.bloom.forEach((t, i) => {
      use(gl, i ? prog.down : prog.bright, { uTex: src.tex, uTexel: [1 / src.w, 1 / src.h] });
      this.full(t.fbo, t.w, t.h);
      src = t;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const a = this.bloom[i], t = this.bloom[i - 1];
      use(gl, prog.up, { uTex: a.tex, uTexel: [0.5 / a.w, 0.5 / a.h] });
      this.full(t.fbo, t.w, t.h);
    }
    gl.disable(gl.BLEND);

    use(gl, prog.post, common, { uTex: this.scene.tex, uBloom: this.bloom[0].tex }, look);
    this.full(null, this.w, this.h);
  }

  /** The picture on a close-up ski or board: { w, h, data, version }, sRGB. */
  artwork(a) {
    const gl = this.gl, had = (this.arts ??= new Map()).get(a.w);
    if (had?.version === a.version) return had.tex;
    const tex = had?.tex ?? texture(gl, a.w, a.h, { format: gl.SRGB8_ALPHA8, wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, mips: true }), aniso = !had && gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, a.w, a.h, gl.RGBA, gl.UNSIGNED_BYTE, a.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.arts.set(a.w, { tex, version: a.version });
    return tex;
  }

  /** Inside the Ski & Bow Rack. v: hush (0 to 1: how far the lights go down around bodies with star set), eye, right, up, fwd, tan, shift (of the lens, in half screens), time, pal, bodies. */
  room(v) {
    const { gl, prog } = this, { eye, time, pal, tan } = v;
    this.resize();
    this.inside ??= (() => { const r = shopRoom(); return [mesh(gl, r.shell.attrs(), r.shell.index()), mesh(gl, r.things.attrs(), r.things.index())]; })();
    const aspect = this.w / this.h, P = perspective(2 * Math.atan(tan), aspect, 0.1, 60), off = [-eye[0], -eye[1], -eye[2]];
    P[8] = -v.shift[0]; P[9] = -v.shift[1];
    this.view = { eye, right: v.right, up: v.up, fwd: v.fwd, tan, aspect, shift: v.shift };
    for (const o of v.bodies) o.mesh = o.still && this.dyn.get(o.key) || this.dynamic(o.key, o.builder);
    const people = (p, star) => { for (const o of v.bodies) if (star === undefined || !!o.star === star) this.single(o.mesh, p, [o.origin[0] - eye[0], o.origin[1] - eye[1], o.origin[2] - eye[2]], o.matrix); }, art = this.artwork(v.art);
    const plain = { uClock: 0, uSway: 0, uShells: 0, uFade: 0, uWhite: 0 }, R = norm(cross([0, 1, 0], LAMP)), SM = this.shadowMatrix(eye, [0.3, 0.8, -0.8], 5, 9, [R, cross(LAMP, R), LAMP]);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
    gl.viewport(0, 0, this.shadowN, this.shadowN);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use(gl, prog.depth, { uVP: SM }, plain);
    this.single(this.inside[1], prog.depth, off); people(prog.depth);
    const common = {
      uVP: mulMat(P, viewMatrix(v.right, v.up, v.fwd)), uSunDir: LAMP, uTime: time % 1000, uNoise: this.noise, uPanoC: this.clouds.tex, uPanoM: this.peaks.tex,
      uSunCol: pal.sun, uAmb: pal.amb, uZen: pal.zen, uHor: pal.hor, uGlow: pal.glow, uFogLen: pal.fog, uMurk: 0, uStars: 0, uCloudRot: 0, uCloudAmt: 0,
      uShadow: this.shadow.tex, uShadowM: SM, uShadowTexel: this.shadowTexel * 3, uCamW: [eye[0], -eye[2]], uCamY: eye[1], uLampP: NOLAMPS, uLampD: NOLAMPS,
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0.05, 0.028, 0.015, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    use(gl, prog.model, common, plain, { uArt: this.noise, uInk: 0 });
    for (const m of this.inside) this.single(m, prog.model, off);
    people(prog.model, false);
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.decals(ROOM_SIGNS, eye, common);
    if (v.hush > 0.004) {
      // Turn the room down and let it go out of focus: a small copy of the picture so far goes over it.
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fbo);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      const soft = [this.scene, ...this.bloom.slice(0, this.h > 1300 ? 4 : 3)], pass = (sh, from, to) => { use(gl, sh, { uTex: from.tex, uTexel: [1 / from.w, 1 / from.h] }); this.full(to.fbo, to.w, to.h); };
      for (let i = 1; i < soft.length; i++) pass(prog.down, soft[i - 1], soft[i]);
      for (let i = soft.length - 1; i > 1; i--) pass(prog.up, soft[i], soft[i - 1]);
      gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, v.hush); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      pass(prog.up, soft[1], { fbo: this.msaa, w: this.w, h: this.h });
      const dark = 1 - 0.45 * v.hush; gl.blendColor(dark, dark, dark, 1); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
      this.full(this.msaa, this.w, this.h);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.disable(gl.BLEND); gl.depthMask(true);
    use(gl, prog.model, common, plain, { uArt: art, uInk: 1 });
    people(prog.model, true);
    set(gl, prog.model, { uInk: 0, uArt: this.noise }); gl.disable(gl.DEPTH_TEST); gl.depthMask(true);
    this.develop(common, { uFrost: 0, uVeil: 0, uClear: this.clear.tex, uAspect: aspect, uSpeed: 0, uExposure: pal.exp, uShaft: [0, 0, 0], uSunUv: [0, 0], uSunVis: 0 });
  }
}
