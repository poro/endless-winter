// Every sound is synthesised: filtered noise for wind and snow, oscillators for engines, voices and chimes.
import { clamp, rand } from './math.js';

const SCALE = [0, 2, 4, 7, 9], CHORDS = [[0, 7, 16, 23], [-4, 8, 12, 19], [-7, 5, 12, 21], [-5, 7, 14, 23]];
// Slow open chords for the chairlift: Dmaj9, Bm9, Gmaj9, A6/9.
const ZEN = [[-12, 7, 11, 14, 16], [-15, 4, 12, 16, 23], [-19, 5, 9, 16, 19], [-17, 7, 11, 16, 21]];

export class Audio {
  constructor() { this.muted = false; this.ctx = null; this.bar = 0; this.barAt = 0; }

  /** Browsers only allow audio after a gesture, so this runs on first input. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(c.createDynamicsCompressor()).connect(c.destination);
    const make = (brown) => {
      const n = c.sampleRate * 4, buf = c.createBuffer(2, n, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let l = 0;
        for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = (l + 0.02 * w) / 1.02; d[i] = brown ? l * 3.5 : w; }
        for (let i = 0; i < 2000; i++) d[i] = d[i] * (i / 2000) + d[n - 2000 + i] * (1 - i / 2000); // seamless loop
      }
      return buf;
    };
    this.white = make(false);
    this.brown = make(true);
    const layer = (buf, type, freq, q) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = buf; s.loop = true; s.loopEnd = 4 - 2000 / c.sampleRate;
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      s.connect(f).connect(g).connect(this.master);
      s.start(0, rand(0, 3));
      return { f, g };
    };
    this.wind = layer(this.brown, 'bandpass', 320, 0.5);
    this.whistle = layer(this.white, 'bandpass', 1100, 3.5);
    this.glide = layer(this.white, 'lowpass', 900, 0.3);
    this.carve = layer(this.white, 'bandpass', 2600, 0.6);
    this.scrape = layer(this.white, 'highpass', 5200, 0.7);
    this.rumble = layer(this.brown, 'lowpass', 85, 0.8);
    this.roarBed = layer(this.brown, 'bandpass', 340, 0.4);
    // Two-stroke: a buzzy pair of saws gated by a fast wobble.
    const eg = (this.engine = c.createGain()), ef = (this.engineF = c.createBiquadFilter());
    eg.gain.value = 0; ef.type = 'lowpass'; ef.frequency.value = 900; ef.Q.value = 2;
    this.engineO = [1, 0.503].map((k) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 90 * k; o.connect(ef); o.start(); return [o, k]; });
    const trem = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = 31; depth.gain.value = 0.35; trem.gain.value = 0.65; lfo.connect(depth).connect(trem.gain); lfo.start();
    ef.connect(trem).connect(eg).connect(this.master);
    // A soft pad that changes chord every few seconds.
    this.music = c.createGain(); this.music.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 760; lp.connect(this.music).connect(this.master);
    this.pad = CHORDS[0].map((n, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i ? 'triangle' : 'sine'; o.detune.value = rand(-7, 7); g.gain.value = i ? 0.20 : 0.34; o.frequency.value = this.hz(n); o.connect(g).connect(lp); o.start(); return o; });
    this.startZen(layer, c);
    this.setMuted(this.muted);
  }
  /** Lift rides and rests have their own quiet mix: valley wind, rope hum and slow chords. */
  startZen(layer, c) {
    const bus = (this.zen = c.createGain()), lp = c.createBiquadFilter();
    bus.gain.value = 0; bus.connect(this.master);
    this.air = layer(this.brown, 'lowpass', 420, 0.2);
    this.hum = c.createGain(); this.hum.gain.value = 0;
    [55, 110.4, 165.2].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = 0.5 / (i + 1); o.connect(g).connect(this.hum); o.start(); });
    this.hum.connect(bus);
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(bus);
    this.zenPad = ZEN[0].map((n, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i > 2 ? 'sine' : 'triangle'; o.detune.value = rand(-6, 6); g.gain.value = 0.11 / (1 + i * 0.25); o.frequency.value = this.hz(n); o.connect(g).connect(lp); o.start(); return o; });
    this.zenAt = 0; this.zenBar = 0;
  }
  /** Four soft knocks as the chair's grip rolls over a tower. */
  clack() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) { this.note(196 - i * 9, t + i * 0.15, 0.055, 0.12, 'triangle', this.zen); this.note(880 - i * 30, t + i * 0.15, 0.012, 0.05, 'triangle', this.zen); }
  }
  hz(semi) { return 146.83 * Math.pow(2, semi / 12); }

  setMuted(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.08); }

  /** calm: 0 riding, 1 in the quiet mix. lift: 1 while on a chair. */
  update(r, hz, time, calm = 0, lift = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, 0.09), sp = clamp(r.speed / 34), air = r.state === 'air', ride = r.state === 'ride' ? 1 : 0;
    const gust = 0.85 + 0.15 * Math.sin(time * 0.9) * Math.sin(time * 0.37);
    set(this.wind.g.gain, (0.10 + 0.75 * sp * sp + (air ? 0.12 : 0)) * gust * (1 - 0.8 * calm));
    set(this.zen.gain, calm);
    set(this.air.g.gain, calm * (0.20 + 0.09 * Math.sin(time * 0.43) + 0.05 * Math.sin(time * 1.1)));
    set(this.air.f.frequency, 380 + 170 * Math.sin(time * 0.29));
    set(this.hum.gain, lift * (0.030 + 0.008 * Math.sin(time * 2.1)));
    if (calm > 0.05 && t > this.zenAt) {
      this.zenAt = t + 8.5;
      const ch = ZEN[this.zenBar++ % ZEN.length];
      this.zenPad.forEach((o, i) => o.frequency.setTargetAtTime(this.hz(ch[i]), t, 1.1));
      for (let i = 0; i < 4; i++) if (Math.random() < 0.6) this.note(this.hz(ch[2 + (i % 3)] + 12), t + 1 + i * 1.8 + rand(0, 0.5), 0.022, 3.6, 'sine', this.zen);
    }
    set(this.wind.f.frequency, 240 + 620 * sp + (air ? 160 : 0));
    set(this.whistle.g.gain, 0.05 * sp * sp * sp * gust);
    set(this.whistle.f.frequency, 800 + 900 * sp + 120 * Math.sin(time * 1.7));
    const slip = clamp(r.slip / 5 + r.brake * 0.5) * ride;
    set(this.glide.g.gain, ride * (0.012 + 0.05 * sp));
    set(this.glide.f.frequency, 500 + 1300 * sp);
    set(this.carve.g.gain, slip * (0.05 + 0.13 * sp) * (1 - r.ice * 0.5) + (r.state === 'grind' ? 0.05 : 0));
    set(this.carve.f.frequency, r.state === 'grind' ? 3600 : 1700 + 1100 * slip);
    set(this.scrape.g.gain, slip * r.ice * 0.10 + (r.state === 'grind' ? 0.06 : 0));
    const a = hz.avalanche, near = a ? clamp(1 - a.gap / 130) * a.power : 0;
    set(this.rumble.g.gain, a ? 1.5 * a.power * (0.35 + 0.65 * near) : 0);
    set(this.roarBed.g.gain, near * near * 0.8);
    let best = null, q = 1e9;
    for (const s of hz.sleds) { const k = Math.hypot(s.x - r.pos[0], s.d - r.d); if (k < q) { q = k; best = s; } }
    const eng = best ? 0.20 / (1 + (q / 11) * (q / 11)) : 0;
    set(this.engine.gain, eng);
    if (best) {
      const rel = ((best.x - r.pos[0]) * (Math.sin(best.a) * best.v - r.vel[0]) + (best.d - r.d) * (Math.cos(best.a) * best.v + r.vel[2])) / (q || 1);
      const f = (62 + best.v * 3.1 + (best.air ? 34 : 0)) * clamp(1 - rel / 170, 0.8, 1.25);
      for (const [o, k] of this.engineO) set(o.frequency, f * k);
      set(this.engineF.frequency, 500 + 1500 * clamp(1 - q / 50));
    }
    set(this.music.gain, 0.075 * (1 - near * 0.8) * (r.state === 'wipe' ? 0.3 : 1) * (1 - calm));
    if (t > this.barAt) {
      this.barAt = t + 5.2;
      const ch = CHORDS[this.bar++ % CHORDS.length];
      this.pad.forEach((o, i) => o.frequency.setTargetAtTime(this.hz(ch[i]), t, 0.35));
      if (calm < 0.5) for (let i = 0; i < 7; i++) if (Math.random() < 0.55) this.note(this.hz(24 + ch[1 + (i % 3)] % 12 + (Math.random() < 0.3 ? 12 : 0)), t + 0.2 + i * 0.65, 0.028, 1.6);
    }
  }
  note(f, t, a, len, type = 'sine', out = this.master) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0004, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.05);
  }
  puff(power = 1, freq = 900, len = 0.5, q = 0.5) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white; f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(freq * 1.6, t); f.frequency.exponentialRampToValueAtTime(freq * 0.4, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32 * power, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.master); s.start(t, rand(0, 2), len + 0.1);
  }
  thud(power = 1, from = 110) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.22 + power * 0.2);
    g.gain.setValueAtTime(0.6 * Math.min(power, 1.4), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3 + power * 0.3);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1);
  }
  land(impact) { this.thud(0.35 + impact * 0.7); this.puff(0.5 + impact * 0.6, 700, 0.4 + impact * 0.3); }
  crash() { this.thud(1.4, 140); this.puff(1.5, 650, 0.9); for (let i = 1; i < 4; i++) setTimeout(() => { this.thud(0.7 / i, 100); this.puff(0.7 / i, 800, 0.4); }, i * 260); }
  clank() { if (!this.ctx) return; const t = this.ctx.currentTime; [523, 1244, 2210, 3170].forEach((f, i) => this.note(f * rand(0.98, 1.02), t, 0.05 / (i + 1), 0.35 - i * 0.05, 'triangle')); }
  crack() { this.thud(1.4, 70); this.puff(1.3, 1800, 0.16, 0.4); setTimeout(() => this.puff(0.8, 500, 1.6), 120); }
  bite() { this.puff(0.9, 2400, 0.09, 0.8); this.thud(0.8, 190); }

  /** A throat: detuned saws and noise swept through two moving formants. */
  roar(power = 1) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, L = 1.5, out = c.createGain(), src = c.createGain(), drive = c.createWaveShaper(), curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) curve[i] = Math.tanh(((i - 128) / 128) * 4);
    drive.curve = curve;
    [58, 61.5, 87].forEach((f) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.8, t); o.frequency.linearRampToValueAtTime(f * 1.75, t + 0.28); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + L); o.connect(src); o.start(t); o.stop(t + L); });
    const n = c.createBufferSource(), ng = c.createGain(); n.buffer = this.brown; ng.gain.value = 1.8; n.connect(ng).connect(src); n.start(t, 0, L);
    src.gain.value = 0.35; src.connect(drive);
    [[420, 900, 380, 3], [1000, 1700, 850, 4]].forEach(([a, b, d, q]) => { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(a, t); f.frequency.linearRampToValueAtTime(b, t + 0.35); f.frequency.linearRampToValueAtTime(d, t + L); drive.connect(f).connect(out); });
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.85 * power, t + 0.12); out.gain.setValueAtTime(0.85 * power, t + 0.75); out.gain.exponentialRampToValueAtTime(0.001, t + L);
    out.connect(this.master);
    this.puff(0.45 * power, 3400, 1.5, 1.6); // icy breath over the top
  }
  /** Far away in the trees: one wolf rises, holds and falls, another answers, and the valley repeats them. side: -1 left, 1 right. */
  howl(side = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + 0.03, out = c.createGain(), far = c.createBiquadFilter(), pan = c.createStereoPanner?.() ?? c.createGain(), echo = c.createDelay(1), back = c.createGain(), dull = c.createBiquadFilter();
    out.gain.value = 0.8; far.type = 'lowpass'; far.frequency.value = 1500; if (pan.pan) pan.pan.value = clamp(side, -1, 1) * 0.55;
    echo.delayTime.value = 0.37; back.gain.value = 0.46; dull.type = 'lowpass'; dull.frequency.value = 950;
    far.connect(pan).connect(out).connect(this.master);
    far.connect(echo); echo.connect(dull).connect(back).connect(echo); dull.connect(out);
    const voice = (at, f, len, a) => {
      const g = c.createGain(), lfo = c.createOscillator(), wide = c.createGain();
      const glide = (p, k) => { p.setValueAtTime(f * 0.62 * k, at); p.exponentialRampToValueAtTime(f * k, at + len * 0.24); p.linearRampToValueAtTime(f * 1.04 * k, at + len * 0.55); p.exponentialRampToValueAtTime(f * 0.70 * k, at + len); };
      lfo.frequency.value = rand(4.6, 5.6); wide.gain.setValueAtTime(0, at); wide.gain.linearRampToValueAtTime(26, at + len * 0.6); lfo.connect(wide); lfo.start(at); lfo.stop(at + len); // cents
      for (const [k, type, v] of [[1, 'sine', 1], [2, 'sine', 0.20], [1.004, 'triangle', 0.25]]) { const o = c.createOscillator(), og = c.createGain(); o.type = type; glide(o.frequency, k); wide.connect(o.detune); og.gain.value = v; o.connect(og).connect(g); o.start(at); o.stop(at + len + 0.05); }
      // Breath that follows the note.
      const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain(); n.buffer = this.white; nf.type = 'bandpass'; nf.Q.value = 7; glide(nf.frequency, 1); ng.gain.value = 0.35; n.connect(nf).connect(ng).connect(g); n.start(at, 0, len);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(a, at + len * 0.28); g.gain.setValueAtTime(a, at + len * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      g.connect(far);
      return n;
    };
    voice(t, rand(500, 545), 2.7, 0.085);
    // The echo is a loop, so take it apart once it has died away.
    voice(t + 1.15, rand(610, 670), 2.5, 0.05).onended = () => setTimeout(() => { for (const n of [far, pan, echo, dull, back, out]) n.disconnect(); }, 5000);
  }
  /** A tripped wolf complains, and runs on. */
  yelp() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    [0, 0.17].forEach((at, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(820 - i * 130, t + at); o.frequency.exponentialRampToValueAtTime(430 - i * 60, t + at + 0.13); g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.13, t + at + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + at + 0.14); o.connect(g).connect(this.master); o.start(t + at); o.stop(t + at + 0.16); });
  }
  burp() { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 16; i++) this.note(78 - i * 1.6 + rand(-6, 6), t + i * 0.036, 0.16, 0.06, 'sawtooth'); }
  /** A short noise burst through a high-pass: sticks on a cymbal, or a snare. */
  hiss(at, power, freq, len) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white; f.type = 'highpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(power, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0006, at + len);
    s.connect(f).connect(g).connect(this.master); s.start(at, rand(0, 2), len + 0.1);
  }
  /** After a punchline: ba-dum-tss, and by turns a chuckle, a sad trombone or a groaning crowd. */
  joke(n = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + 0.12, drum = (at, f, a) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * 0.55, at + 0.16); g.gain.setValueAtTime(a, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.22); o.connect(g).connect(this.master); o.start(at); o.stop(at + 0.25); this.hiss(at, a * 0.35, 1800, 0.10); };
    drum(t, 210, 0.42); drum(t + 0.17, 150, 0.46);
    this.hiss(t + 0.42, 0.20, 6200, 0.95); drum(t + 0.42, 82, 0.5); [3140, 4270, 5380].forEach((f, i) => this.note(f, t + 0.42, 0.012 / (i + 1), 0.7, 'square'));
    const voice = (at, f0, f1, len, a, form) => { const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, at); o.frequency.linearRampToValueAtTime(f1, at + len); f.type = 'bandpass'; f.Q.value = 2.2; f.frequency.setValueAtTime(form, at); f.frequency.linearRampToValueAtTime(form * 0.62, at + len); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(a, at + len * 0.22); g.gain.exponentialRampToValueAtTime(0.001, at + len); o.connect(f).connect(g).connect(this.master); o.start(at); o.stop(at + len + 0.02); };
    if (n % 3 === 1) for (let i = 0; i < 5; i++) voice(t + 1.0 + i * 0.17, 178 - i * 9, 128 - i * 7, 0.14, 0.30 - i * 0.035, 720);                    // ho ho ho
    else if (n % 3 === 2) [233, 220, 207.6, 185].forEach((f, i) => voice(t + 1.0 + i * 0.30, f, i === 3 ? f * 0.93 : f, i === 3 ? 0.9 : 0.27, 0.20, 900)); // wah wah
    else for (const f of [112, 141, 168, 203]) voice(t + 0.95 + rand(0, 0.12), f * rand(1.05, 1.15), f * 0.72, 1.15, 0.13, 620);                           // everybody groans
  }
  /** New gear off the rack. */
  swap() { if (!this.ctx) return; const t = this.ctx.currentTime; this.hiss(t, 0.05, 2600, 0.12); this.note(660, t + 0.03, 0.05, 0.16, 'triangle'); this.note(990, t + 0.09, 0.05, 0.22, 'triangle'); }
  /** Cha-ching: the drawer, two bells and some coins. */
  register() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss(t, 0.14, 1900, 0.07); this.hiss(t + 0.10, 0.10, 3200, 0.09);
    [2093, 2637].forEach((f, i) => { this.note(f, t + 0.13 + i * 0.09, 0.075, 0.9); this.note(f * 2.76, t + 0.13 + i * 0.09, 0.02, 0.4); });
    for (let i = 0; i < 5; i++) this.note(rand(3200, 5200), t + 0.34 + i * 0.055, 0.014, 0.10, 'triangle');
  }
  /** A new level: a rising brass call, a held chord and a little sparkle. */
  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    [[392, 0, 0.16], [523.25, 0.13, 0.16], [659.25, 0.26, 0.2], [783.99, 0.40, 1.3], [523.25, 0.40, 1.3], [1046.5, 0.40, 1.5]].forEach(([f, at, len]) => { this.note(f, t + at, 0.055, len, 'triangle'); this.note(f * 1.003, t + at, 0.012, len * 0.7, 'sawtooth'); });
    [1568, 2093, 2637, 3136].forEach((f, i) => this.note(f, t + 0.55 + i * 0.09, 0.022, 0.7));
  }
  /** The bell over the shop door. */
  bell() { if (!this.ctx) return; const t = this.ctx.currentTime; [1568, 2093].forEach((f, i) => { this.note(f, t + i * 0.13, 0.06, 1.1); this.note(f * 2.76, t + i * 0.13, 0.018, 0.5); }); }
  /** Bell-like pentatonic pluck that climbs with the combo. */
  chime(step = 0) {
    if (!this.ctx) return;
    [0, 2, 4].forEach((off, k) => { const n = step + off, semi = Math.min(SCALE[n % 5] + 12 * Math.floor(n / 5), 28), t = this.ctx.currentTime + k * 0.07; this.note(587.33 * Math.pow(2, semi / 12), t, 0.10, 0.6); this.note(587.33 * Math.pow(2, semi / 12) * 2.76, t, 0.025, 0.25); });
  }
  alarm() { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 3; i++) { this.note(440, t + i * 0.42, 0.10, 0.2, 'square'); this.note(587, t + 0.2 + i * 0.42, 0.10, 0.2, 'square'); } }
}
