// Rider geometry. pose() turns the rider state into joints; dress() sweeps clothes over them.
// Everything is relative to rider.pos.
import { add, sub, mul, mad, dot, cross, norm, lerp3, mix, clamp, rotate, flat, ik, TAU } from './math.js';
import { Builder } from './models.js';
import { SKIS, BOARDS, find } from './gear.js';

const S = 1.08, THIGH = 0.45 * S, SHIN = 0.45 * S, ARM = 0.30 * S, FORE = 0.27 * S;
const KIT = {
  snowboard: { jacket: [0.02, 0.33, 0.40], panel: [0.98, 0.42, 0.05], pants: [0.42, 0.27, 0.10], helmet: [0.035, 0.04, 0.05], glove: [0.03, 0.035, 0.04], boot: [0.10, 0.10, 0.12], lens: [1.0, 0.35, 0.05] },
  ski: { jacket: [0.78, 0.03, 0.05], panel: [0.93, 0.93, 0.92], pants: [0.025, 0.045, 0.13], helmet: [0.92, 0.93, 0.95], glove: [0.05, 0.05, 0.06], boot: [0.92, 0.75, 0.05], lens: [0.05, 0.45, 0.9] },
};
export const SKIN = [0.62, 0.34, 0.22];

/** Joints and board frames for the current rider state. */
export function pose(r, time) {
  if (r.state === 'wipe' && r.rag) return limp(r);
  if (r.seatK >= 1) return seated(r, time);
  const j = upright(r, time);
  return r.seatK > 0 ? blend(j, seated(r, time), r.seatK) : j;
}
/** The way someone on a chair faces: along their skis, but across a snowboard. */
export const facing = (r) => (r.mode === 'ski' ? r.F : cross(r.F, r.U));

const isVec = (a) => typeof a[0] === 'number';
/** Halfway between two poses, joint by joint. */
function blend(a, b, t) {
  const o = {};
  for (const k in a) {
    if (!a[k] || !b[k]) o[k] = t > 0.5 ? b[k] : a[k];
    else if (k === 'boards') o[k] = a[k].map((f, i) => { const F = norm(lerp3(f.F, b[k][i].F, t)); return { o: lerp3(f.o, b[k][i].o, t), F, U: flat(lerp3(f.U, b[k][i].U, t), F) }; });
    else o[k] = isVec(a[k]) ? lerp3(a[k], b[k], t) : a[k].map((v, i) => lerp3(v, b[k][i], t));
  }
  for (const k of ['spine', 'front', 'side', 'look', 'headUp']) o[k] = norm(o[k]);
  return o;
}

/** Sitting on a chair with hands on the bar and the board or skis hanging. The origin is the cushion. */
function seated(r, time) {
  const { U } = r, A = facing(r), R = cross(A, U), ski = r.mode === 'ski', kick = Math.sin(time * 1.5) * 0.05, kick2 = Math.sin(time * 1.9 + 1) * 0.05;
  const P = (f, s, u) => mad(mad(mul(A, f), R, s), U, u), pelvis = P(-0.03, 0, 0.13), turn = 0.35 * Math.sin(time * 0.31);
  const spine = norm(mad(U, A, -0.06)), front = flat(A, spine), side = cross(front, spine), neck = mad(pelvis, spine, 0.52 * S), chest = mad(pelvis, spine, 0.30 * S);
  const sh = [-1, 1].map((k) => mad(mad(neck, spine, -0.075 * S), side, k * 0.185 * S)), w = ski ? 0.13 : 0.25;
  const foot = [-1, 1].map((k, i) => P(0.50 + (ski ? (i ? kick2 : kick) : kick), k * w, -0.34 + (ski ? 0 : k * kick2 * 0.5)));
  let boards, toe;
  if (ski) {
    boards = foot.map((f, i) => { const a = -0.16 + (i ? kick2 : kick), F = rotate(A, R, a), u = rotate(U, R, a); return { o: mad(mad(f, u, -0.10 * S), F, 0.05), F, U: u }; });
    toe = boards.map((b) => b.F);
  } else {
    const F = norm(sub(foot[0], foot[1])), u = flat(mad(U, A, -0.18), F); // toes a little up
    boards = [{ o: mad(lerp3(foot[0], foot[1], 0.5), u, -0.105 * S), F, U: u }];
    toe = [cross(F, u), cross(F, u)];
  }
  const hip = [-1, 1].map((k) => mad(mad(pelvis, side, k * 0.095 * S), spine, -0.02)), ha = [P(0.38, -0.27, 0.42), P(0.38, 0.27, 0.42)];
  const look = norm(add(mul(front, Math.cos(turn)), mul(side, Math.sin(turn)))), headUp = spine, head = mad(mad(neck, headUp, 0.175 * S), look, 0.045);
  const kn = [], ft = [], el = [], hd = [];
  for (let i = 0; i < 2; i++) {
    const l = ik(hip[i], foot[i], THIGH, SHIN, norm(mad(A, U, 0.9))); kn.push(l.joint); ft.push(l.end);
    const a = ik(sh[i], ha[i], ARM, FORE, norm(mad(mul(spine, -0.8), side, (i ? 1 : -1) * 0.6))); el.push(a.joint); hd.push(a.end);
  }
  return { pelvis, chest, neck, head, headUp, look, spine, front, side, sh, el, ha: hd, hip, kn, ft, toe, boards, pole: ski ? [-1, 1].map((k) => norm(mad(mad(mul(U, -1), A, 0.42), R, k * 0.10))) : null };
}

function upright(r, time) {
  const { F, U } = r, R = cross(F, U), c = r.crouch, g = r.grabK, ski = r.mode === 'ski', o = r.pivot;
  const P = (f, s, u) => mad(mad(mad(o, F, f * S), R, s * S), U, u * S);
  const air = r.state === 'air' ? 1 : 0, wob = Math.sin(time * 2.7), wob2 = Math.sin(time * 3.4 + 1), e = clamp(r.edge, -1, 1), up = [0, 1, 0];
  const upright = air ? 0 : 0.30, lead = clamp(r.spinV * 0.05, -0.45, 0.45) * air, scared = r.state === 'caught' ? 1 : 0;
  const G = (i) => (r.grab === i ? g : 0);
  let foot, boards, toe, pelvis, spine, front, ha, look, knees;
  if (!ski) {
    const tweak = G(3) * 0.55 - G(2) * 0.25;                                     // method pulls the board up behind
    const bU = norm(mad(U, R, tweak)), bR = cross(F, bU);
    const B = (f, s, u) => mad(mad(mad(mad(o, U, 0.16 * g * S), F, f * S), bR, s * S), bU, u * S);
    foot = [B(0.27, 0, 0.13), B(-0.27, 0, 0.13)];
    boards = [{ o: B(0, 0, 0.025), F, U: bU }];
    toe = [norm(mad(bR, F, 0.28)), norm(mad(bR, F, -0.12))];
    pelvis = P(-0.03 - 0.10 * r.tuck, -0.13 * c + 0.05 * Math.max(e, 0) - 0.10 * Math.max(-e, 0) + 0.18 * G(3), mix(0.93, 0.55, c));
    const fold = 0.20 + 0.66 * c + 0.22 * Math.max(-e, 0) - 0.55 * G(3);
    spine = norm(mad(mad(mad(mul(U, Math.cos(fold)), R, Math.sin(fold)), F, 0.10 + 0.18 * r.tuck), up, upright));
    const tw = 0.55 + 0.35 * r.tuck + lead - 0.25 * e * (1 - air);
    front = flat(add(mul(R, Math.cos(tw)), mul(F, Math.sin(tw))), spine);
    look = norm(mad(mad(mul(F, 0.95), R, 0.25 + lead), up, -0.12));
    knees = [mad(mad(R, F, 0.55), U, 0.2), mad(mad(R, F, -0.40), U, 0.2)];
  } else {
    const daffy = G(3), eagle = G(4), w = 0.125 + 0.05 * c + 0.10 * r.brake + 0.52 * eagle, lag = 0.10 * e * (1 - air) + 0.60 * daffy;
    foot = [P(lag, -w, 0.12 + 0.30 * daffy), P(-lag, w, 0.12 + 0.10 * daffy)];
    const tilt = [1.15 * daffy + 0.35 * G(2), -0.95 * daffy + 0.35 * G(2)], turn = [-0.40 * eagle + 0.42 * G(0), 0.40 * eagle - 0.42 * G(0)];
    boards = [0, 1].map((i) => {
      const f = rotate(add(mul(F, Math.cos(turn[i])), mul(R, Math.sin(turn[i]))), R, tilt[i]), u = rotate(U, R, tilt[i]);
      return { o: mad(mad(foot[i], u, -0.10 * S), f, 0.05), F: f, U: u };
    });
    toe = boards.map((b) => b.F);
    pelvis = P(-0.15 * c - 0.02 + 0.16 * G(2), 0.05 * e * (1 - air), mix(0.96, 0.54, c) + 0.12 * daffy);
    const fold = 0.18 + 0.86 * c - 0.35 * (daffy + eagle);
    spine = norm(mad(mad(mul(U, Math.cos(fold)), F, Math.sin(fold)), up, upright * (1 - r.tuck)));
    front = flat(mad(F, R, lead), spine);
    look = norm(mad(mad(mul(F, 1), R, lead), up, -0.05));
    knees = [mad(mad(F, U, 0.35), R, -0.10), mad(mad(F, U, 0.35), R, 0.10)];
  }
  if (r.gaze) look = r.gaze; // the shop mirror
  const side = cross(front, spine), chest = mad(pelvis, spine, 0.30 * S), neck = mad(pelvis, spine, 0.52 * S);
  const sh = [-1, 1].map((k) => mad(mad(neck, spine, -0.075 * S), side, k * 0.185 * S));
  const A = (base, f, s, u) => mad(mad(mad(base, front, f * S), side, s * S), spine, u * S);
  if (!ski) {
    ha = [
      A(sh[0], 0.20 + 0.04 * wob, -0.36 + 0.1 * c, -0.20 + 0.10 * wob2 + 0.22 * air - 0.18 * Math.max(e, 0)),
      A(sh[1], 0.10 - 0.05 * wob2, 0.36 - 0.12 * r.tuck, -0.22 + 0.08 * wob + 0.30 * air + 0.20 * Math.max(-e, 0) - 0.12 * Math.max(e, 0)),
    ];
    if (r.state === 'grind') ha = [A(sh[0], 0.05, -0.46, 0.10 - 0.3 * r.bal), A(sh[1], 0.05, 0.46, 0.10 + 0.3 * r.bal)];
    // Frontside edge is the toe side (+R of the board).
    const b0 = boards[0], bR = cross(b0.F, b0.U), at = (f, s) => mad(mad(mad(b0.o, b0.F, f), bR, s), b0.U, 0.03), high = A(sh[0], 0.0, -0.30, 0.48), high2 = A(sh[1], -0.12, 0.38, 0.34);
    const T = [[high, at(-0.05, 0.15)], [at(0.10, -0.15), high2], [at(0.24, 0.15), high2], [at(0.22, -0.15), high2], [high, at(-0.10, -0.15)], [high, at(-0.62, 0.0)]][r.grab];
    if (T && g > 0.01) ha = [lerp3(ha[0], T[0], g), lerp3(ha[1], T[1], g)];
  } else {
    ha = [-1, 1].map((k) => A(sh[k < 0 ? 0 : 1], 0.36 + 0.04 * wob * k, k * (0.13 + 0.20 * air), -0.24 + 0.16 * air + 0.05 * wob2 * k));
    const tk = [-1, 1].map((k) => A(sh[k < 0 ? 0 : 1], 0.44, k * -0.09, -0.05));
    ha = ha.map((h, i) => lerp3(h, tk[i], r.tuck));
    if (r.state === 'grind') ha = [A(sh[0], 0.12, -0.46, 0.05 - 0.3 * r.bal), A(sh[1], 0.12, 0.46, 0.05 + 0.3 * r.bal)];
    const at = (i, f, s) => mad(mad(mad(boards[i].o, boards[i].F, f), cross(boards[i].F, boards[i].U), s), boards[i].U, 0.03), wideL = A(sh[0], 0.0, -0.50, 0.24), wideR = A(sh[1], 0.0, 0.50, 0.24);
    const T = [[wideL, at(0, 0.34, 0.05)], [wideL, at(1, 0.02, 0.05)], [wideL, at(0, 0.05, -0.05)], [A(sh[0], -0.2, -0.45, 0.1), A(sh[1], 0.42, 0.30, 0.2)], [A(sh[0], 0, -0.5, 0.35), A(sh[1], 0, 0.5, 0.35)], [wideL, at(1, -0.62, 0.04)]][r.grab];
    if (T && g > 0.01) ha = [lerp3(ha[0], T[0], g), lerp3(ha[1], T[1], g)];
  }
  if (scared) ha = [-1, 1].map((k, i) => A(sh[i], 0.1 + 0.15 * Math.sin(time * 21 + i * 2), k * 0.34, 0.40 + 0.12 * Math.sin(time * 17 + i)));
  const headUp = norm(lerp3(spine, air ? U : up, 0.5)), head = mad(mad(neck, headUp, 0.175 * S), look, 0.045);
  const hip = [-1, 1].map((k) => mad(mad(pelvis, side, k * 0.095 * S), spine, -0.02));
  const kn = [], ft = [], el = [], hd = [];
  for (let i = 0; i < 2; i++) {
    const l = ik(hip[i], foot[i], THIGH, SHIN, norm(knees[i])); kn.push(l.joint); ft.push(l.end);
    const a = ik(sh[i], ha[i], ARM, FORE, norm(mad(mad(mul(spine, -0.8), side, (i ? 1 : -1) * 0.5), front, -0.35))); el.push(a.joint); hd.push(a.end);
  }
  return { pelvis, chest, neck, head, headUp, look, spine, front, side, sh, el, ha: hd, hip, kn, ft, toe, boards, pole: ski ? poles(r, F, U, side, air) : null };
}
const poles = (r, F, U, side, air) => [-1, 1].map((k) => norm(mad(mad(mad(mul(U, -1 + 0.85 * r.tuck + 0.3 * air), F, -0.62 - 0.6 * r.tuck), side, k * (0.12 + 0.3 * air)), [0, 1, 0], 0.05 * r.tuck)));

/** Joints straight from the ragdoll. */
function limp(r) {
  const q = r.rag.p.map((p) => sub(p, r.pos)), [pelvis, neck, head, s0, s1, e0, e1, h0, h1, p0, p1, k0, k1, f0, f1] = q;
  const spine = norm(sub(neck, pelvis)), side = flat(sub(s1, s0), spine), front = cross(spine, side), headUp = norm(sub(head, neck));
  const toe = [[k0, f0], [k1, f1]].map(([k, f]) => flat(front, norm(sub(k, f))));
  let boards;
  if (r.mode === 'snowboard') { const F = norm(sub(f0, f1)), U = flat(norm(add(sub(k0, f0), sub(k1, f1))), F); boards = [{ o: mad(lerp3(f0, f1, 0.5), U, -0.10), F, U }]; }
  else boards = r.rag.gear.map((g) => ({ o: sub(g.p, r.pos), F: g.F, U: g.U }));
  return { pelvis, chest: lerp3(pelvis, neck, 0.6), neck, head, headUp, look: flat(front, headUp), spine, front, side, sh: [s0, s1], el: [e0, e1], ha: [h0, h1], hip: [p0, p1], kn: [k0, k1], ft: [f0, f1], toe, boards, pole: null };
}

export class BodyMesh {
  constructor() {
    this.b = new Builder(9000);
  }
  /** For other people: far away, the pose is refreshed less often than the position. Returns whether the last mesh still stands. */
  refresh(r, time, dist) {
    this.age = (this.age ?? 9) + 1;
    if (this.of === r && this.age < (dist > 90 ? 4 : dist > 35 ? 2 : 1)) return true;
    this.age = 0; this.of = r;
    this.update(r, time);
    return false;
  }
  /** Fill the builder for this frame. r.look: what they chose at the shop, if anything. fine: sharper graphics for close-ups. */
  update(r, time, fine = 0) {
    const b = this.b.clear(), j = pose(r, time), look = r.look, base = (look?.outfit && find('outfit', look.outfit)?.kit) || KIT[r.mode], k = { ...base, jacket: r.jacket || base.jacket, head: look?.head };
    this.joints = j;
    if (r.show) dress(b, j, k, r, time);
    const t = gearMesh(r.mode === 'ski' ? 'ski' : 'board', r.mode === 'ski' ? look?.ski : look?.board, fine);
    for (const f of j.boards) {
      const X = cross(f.F, f.U);
      addGear(b, t, f.o, X, f.U, f.F);
      // Bindings.
      const at = (x, y, z) => mad(mad(mad(f.o, X, x), f.U, y), f.F, z);
      if (r.mode === 'ski') { b.box(at(0, 0.045, 0.17), [0.035, 0.03, 0.05], [0.05, 0.05, 0.06], 0.5, X, f.U, mul(f.F, -1)); b.box(at(0, 0.05, -0.20), [0.035, 0.035, 0.06], [0.05, 0.05, 0.06], 0.5, X, f.U, mul(f.F, -1)); }
      else for (const z of [0.29, -0.29]) { b.box(at(0, 0.035, z), [0.12, 0.018, 0.055], [0.04, 0.04, 0.05], 0.4, X, f.U, mul(f.F, -1)); b.box(at(-0.105, 0.11, z), [0.016, 0.085, 0.05], [0.04, 0.04, 0.05], 0.4, X, f.U, mul(f.F, -1)); }
    }
    return b;
  }
}

function dress(b, j, k, r, time) {
  const { spine, side, front, pelvis, neck, head, headUp, look } = j, fl = Math.sin(time * 19) * 0.012 * clamp(r.speed / 20);
  b.snow = 0;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, shin = norm(sub(j.kn[i], j.ft[i])), t = j.toe[i], ank = j.ft[i];
    // Trousers break over the boot.
    b.tube([mad(j.hip[i], spine, 0.05), lerp3(j.hip[i], j.kn[i], 0.45), j.kn[i], lerp3(j.kn[i], ank, 0.45), mad(ank, shin, 0.10)], [0.118, 0.112, 0.086, 0.092, 0.098].map((x) => x * S), k.paint ? (t, a) => k.paint('p', t, a, s) ?? k.pants : k.pants, { gloss: 0.08 });
    b.tube([mad(ank, shin, 0.24), mad(ank, shin, 0.08), mad(mad(ank, shin, -0.045), t, 0.02)], [0.076, 0.080, 0.072], k.boot, { gloss: 0.45, sub: 2 });
    b.tube([mad(mad(ank, t, -0.085), shin, -0.055), mad(mad(ank, t, 0.05), shin, -0.055), mad(mad(ank, t, 0.185), shin, -0.065)], [0.062, 0.068, 0.050], k.boot, { side: cross(t, shin), flat: 0.78, gloss: 0.45, sub: 3 });
    // Sleeves with a coloured forearm, then a glove.
    const cuff = lerp3(j.el[i], j.ha[i], 0.86), hd = norm(sub(j.ha[i], j.el[i]));
    b.tube([mad(j.sh[i], side, -s * 0.03), lerp3(j.sh[i], j.el[i], 0.45), j.el[i], lerp3(j.el[i], j.ha[i], 0.5), cuff], [0.086, 0.076, 0.062, 0.060, 0.050].map((x) => x * S), (t, a) => k.paint?.('s', t, a, s) ?? (t > 0.56 ? k.panel : k.jacket), { gloss: 0.1 });
    b.tube([mad(j.ha[i], hd, -0.05), mad(j.ha[i], hd, 0.03), mad(j.ha[i], hd, 0.09)], [0.046, 0.055, 0.036], k.glove, { flat: 0.7, sub: 2 });
    if (j.pole) {
      const a = mad(j.ha[i], j.pole[i], -0.10), e = mad(j.ha[i], j.pole[i], 1.02);
      b.tube([a, e], [0.012, 0.007], [0.75, 0.78, 0.82], { seg: 6, sub: 1, gloss: 0.9 });
      b.tube([a, mad(a, j.pole[i], 0.13)], [0.019, 0.017], k.glove, { seg: 6, sub: 1 });
      b.ball(mad(e, j.pole[i], -0.07), 0.045, k.glove, 0.2, [1, 0.35, 1], 8);
    }
  }
  // Jacket: hem, waist, chest, collar; a contrast yoke across the shoulders.
  b.tube([mad(mad(pelvis, spine, -0.085), front, 0.02), mad(pelvis, spine, 0.03)], [0.150 * S + fl, 0.146 * S], k.jacket, { side, flat: 0.80, sub: 2, gloss: 0.1 });
  b.tube([mad(pelvis, spine, -0.02), mad(pelvis, spine, 0.16 * S), mad(mad(pelvis, spine, 0.34 * S), front, 0.012), mad(neck, spine, -0.06), mad(neck, spine, 0.02)], [0.150, 0.146, 0.176, 0.140, 0.078].map((x) => x * S),
    (t, a) => k.paint?.('j', t, a, 0) ?? (t > 0.52 && t < 0.80 ? k.panel : t > 0.3 && t < 0.35 ? mul(k.panel, 0.9) : k.jacket), { side, flat: 0.72, sub: 6, seg: 16, gloss: 0.1 });
  b.tube([mad(mad(neck, front, -0.115), spine, -0.07), mad(mad(neck, front, -0.13), spine, 0.02), mad(mad(neck, front, -0.09), spine, 0.075)], [0.075, 0.095, 0.05], mul(k.jacket, 0.8), { side, flat: 0.55, sub: 2 }); // folded hood
  b.tube([mad(neck, headUp, -0.03), mad(neck, headUp, 0.09)], [0.074, 0.068], mul(k.panel, 0.5), { sub: 1 }); // neck warmer
  // Head.
  const hs = cross(look, headUp), H = (f, s, u) => mad(mad(mad(head, look, f), hs, s), headUp, u);
  b.tube([H(0.012, 0, -0.105), H(0.022, 0, -0.03), H(0.01, 0, 0.05)], [0.062, 0.086, 0.088], SKIN, { side: hs, flat: 1.08, sub: 3 });
  b.tube([H(0.03, 0, -0.115), H(0.03, 0, -0.065)], [0.064, 0.080], mul(k.panel, 0.5), { side: hs, sub: 2 });
  (HATS[k.head] || HATS.mirror)(b, k, H, { look, headUp, hs });
}

/** Goggles on a strap, shared by most headgear. */
function goggles(b, k, H, headUp, out = 0) {
  b.tube([-1, -0.5, 0, 0.5, 1].map((a) => H(Math.cos(a * 1.15) * 0.142 - 0.018 + out, Math.sin(a * 1.15) * 0.124, 0.006)), [0.034, 0.054, 0.056, 0.054, 0.034], k.lens, { side: headUp, flat: 0.45, sub: 3, gloss: 1 });
  b.tube([-1, -0.4, 0.4, 1].map((a) => H(-0.02 - Math.cos(a * 1.3) * (0.13 + out), Math.sin(a * 1.3) * (0.128 + out), 0.02)), [0.018, 0.018, 0.018, 0.018], k.glove, { side: headUp, flat: 0.4, sub: 3, seg: 6 });
}
/** Dark glasses with squared lenses. */
function shades(b, H, { look, headUp, hs }) {
  for (const s of [-1, 1]) {
    b.box(H(0.105, s * 0.042, 0.012), [0.036, 0.026, 0.010], [0.012, 0.012, 0.016], 0.95, hs, headUp, look);
    b.tube([H(0.105, s * 0.078, 0.022), H(0.0, s * 0.104, 0.022)], [0.006, 0.006], [0.02, 0.02, 0.025], { seg: 5, sub: 1 });
  }
  b.box(H(0.107, 0, 0.022), [0.014, 0.006, 0.008], [0.02, 0.02, 0.025], 0.5, hs, headUp, look);
}
const HAIR = [0.16, 0.065, 0.025], BRASS = [0.72, 0.42, 0.10], HIDE = [0.105, 0.045, 0.020], FLEECE = [0.66, 0.50, 0.30];
/** One entry per headgear id. H(forward, right, up) is a point around the middle of the head. */
const HATS = {
  mirror(b, k, H, { headUp, hs }) {
    b.tube([H(-0.022, 0, -0.055), H(-0.018, 0, 0.03), H(-0.010, 0, 0.085)], [0.110, 0.130, 0.102], (t, a) => (Math.abs(Math.sin(a)) < 0.22 && t > 0.3 ? k.panel : k.helmet), { side: hs, flat: 1.12, sub: 4, seg: 18, gloss: 0.75 });
    goggles(b, k, H, headUp);
  },
  pom(b, k, H, { headUp, hs }) {
    const knit = (t, a) => mul(t > 0.30 && t < 0.62 ? (Math.sin(a * 9) * 0.10 > t - 0.46 ? k.panel : k.jacket) : k.jacket, 0.88 + 0.12 * Math.sin(a * 18));
    b.tube([H(-0.016, 0, 0.045), H(-0.018, 0, 0.10), H(-0.024, 0, 0.155), H(-0.030, 0, 0.185)], [0.112, 0.110, 0.074, 0.026], knit, { side: hs, flat: 1.12, sub: 5, seg: 20 });
    b.tube([H(-0.014, 0, 0.028), H(-0.014, 0, 0.078)], [0.119, 0.119], (t, a) => mul(k.panel, 0.85 + 0.15 * Math.sin(a * 18)), { side: hs, flat: 1.12, sub: 2, seg: 20, cap: false });
    b.ball(H(-0.034, 0, 0.225), 0.056, (v, a) => mul(k.panel, 0.80 + 0.25 * Math.abs(Math.sin(v * 15 + a * 4))), 0.05, [1, 1, 1], 12);
    b.tube([H(-0.06, 0, -0.07), H(-0.05, 0, 0.04)], [0.076, 0.094], HAIR, { side: hs, flat: 0.9, sub: 1 });
    goggles(b, k, H, headUp, -0.012);
  },
  headband(b, k, H, f) {
    const { hs } = f;
    b.tube([H(-0.030, 0, -0.02), H(-0.022, 0, 0.05), H(-0.014, 0, 0.115)], [0.100, 0.114, 0.082], (t, a) => mul(HAIR, 0.8 + 0.4 * Math.abs(Math.sin(a * 7 + t * 4))), { side: hs, flat: 1.08, sub: 4, seg: 20, gloss: 0.3 });
    b.tube([H(-0.075, 0, 0.03), H(-0.115, 0, -0.07), H(-0.135, 0, -0.17)], [0.080, 0.078, 0.040], (t, a) => mul(HAIR, 0.8 + 0.4 * Math.abs(Math.sin(a * 6 + t * 3))), { side: hs, flat: 0.55, sub: 4, gloss: 0.3 }); // business in front
    b.tube([H(-0.008, 0, 0.042), H(-0.008, 0, 0.082)], [0.119, 0.117], (t) => (t > 0.33 && t < 0.67 ? [1.0, 0.82, 0.03] : [1.0, 0.03, 0.34]), { side: hs, flat: 1.08, sub: 6, seg: 20, cap: false });
    shades(b, H, f);
  },
  aviator(b, k, H, { look, headUp, hs }) {
    b.tube([H(-0.024, 0, -0.06), H(-0.018, 0, 0.03), H(-0.012, 0, 0.088)], [0.102, 0.119, 0.090], (t, a) => (Math.abs(Math.cos(a)) < 0.06 ? mul(HIDE, 0.5) : HIDE), { side: hs, flat: 1.08, sub: 4, seg: 18, gloss: 0.4 });
    for (const s of [-1, 1]) {
      b.tube([H(0.005, s * 0.105, 0.03), H(0.012, s * 0.106, -0.06), H(0.03, s * 0.088, -0.125)], [0.050, 0.046, 0.022], (t) => (t > 0.85 ? FLEECE : HIDE), { side: look, flat: 0.35, sub: 3, gloss: 0.3 });
      b.tube([H(0.080, s * 0.050, 0.012), H(0.122, s * 0.052, 0.012)], [0.046, 0.044], BRASS, { side: hs, sub: 1, seg: 18, gloss: 0.85 });
      b.tube([H(0.128, s * 0.052, 0.012), H(0.146, s * 0.053, 0.012)], [0.037, 0.036], [0.04, 0.24, 0.30], { side: hs, sub: 1, seg: 18, gloss: 1 });
    }
    b.tube([-1, -0.4, 0.4, 1].map((a) => H(-0.02 - Math.cos(a * 1.3) * 0.125, Math.sin(a * 1.3) * 0.124, 0.022)), [0.018, 0.018, 0.018, 0.018], mul(HIDE, 0.45), { side: headUp, flat: 0.4, sub: 3, seg: 6 });
  },
  trapper(b, k, H, f) {
    const { look, hs } = f, BLAZE = [1.0, 0.14, 0.008], fur = (t, a) => mul(FLEECE, 0.72 + 0.4 * Math.abs(Math.sin(a * 11 + t * 9)));
    b.tube([H(-0.020, 0, 0.03), H(-0.018, 0, 0.10), H(-0.016, 0, 0.150)], [0.116, 0.114, 0.080], (t, a) => (Math.abs(Math.sin(a * 2)) < 0.05 ? mul(BLAZE, 0.6) : BLAZE), { side: hs, flat: 1.08, sub: 4, seg: 20 });
    b.tube([H(-0.012, 0, 0.035), H(-0.012, 0, 0.088)], [0.129, 0.127], fur, { side: hs, flat: 1.10, sub: 2, seg: 22, cap: false });
    b.box(H(0.128, 0, 0.088), [0.080, 0.036, 0.012], mul(FLEECE, 0.95), 0.05, hs, f.headUp, look);
    for (const s of [-1, 1]) b.tube([H(-0.01, s * 0.118, 0.04), H(-0.004, s * 0.122, -0.06), H(0.01, s * 0.104, -0.15)], [0.058, 0.056, 0.030], fur, { side: look, flat: 0.42, sub: 3 });
    shades(b, H, f);
  },
};

/** Skis and boards as local meshes, built once per design. */
const gearCache = new Map(), customCache = new Map();
export function gearMesh(kind, id, fine = 0) { // fine: 0 on the slope, 1 in the shop, 2 for the piece on the easel
  const item = find(kind, id) || (kind === 'ski' ? SKIS : BOARDS)[0], key = kind + (item.mesh || item.id) + fine, cache = item.custom ? customCache : gearCache;
  let mesh = cache.get(key);
  if (mesh && !item.custom) return mesh;
  mesh ??= plank({ ...item.shape, color: item.art, N: [44, 96, 190][fine], M: [14, 24, 60][fine] });
  // Customs come and go, so only the ones used lately are kept.
  cache.delete(key); cache.set(key, mesh);
  if (item.custom && cache.size > 40) cache.delete(cache.keys().next().value);
  return mesh;
}
/** Only the shape of a ski or board, fine enough for a close-up. s runs once round it, top sheet first, and t from tail to tip: where the Artwork goes. */
const shapeCache = new Map();
export function gearShape(shape) {
  const key = Object.values(shape).join();
  if (!shapeCache.has(key)) shapeCache.set(key, plank({ ...shape, color: null, N: 200, M: 64 }));
  return shapeCache.get(key);
}
/** Add one ski or board to a builder. X, U and F are its right, top and tip directions. */
export function addGear(b, mesh, o, X, U, F, scale = 1, gloss = 0.72) {
  const base = b.n;
  for (let i = 0; i < mesh.p.length; i++) {
    const p = mesh.p[i], n = mesh.n[i];
    b.vert(mad(mad(mad(o, X, p[0] * scale), U, p[1] * scale), F, p[2] * scale), add(add(mul(X, n[0]), mul(U, n[1])), mul(F, n[2])), mesh.c[i], gloss, p[0] * 4, p[2]);
  }
  for (let i = 0; i < mesh.i.length; i += 3) b.tri(base + mesh.i[i], base + mesh.i[i + 1], base + mesh.i[i + 2]);
}

/** Flat board outline with sidecut and upturned ends. Local axes: x right, y up, z forward. */
function plank({ L, w, waist, tail, th, rise, color, N = 44, M = 14 }) {
  const p = [], n = [], c = [], idx = [], along = [], round = [];
  const half = (t) => { const a = Math.abs(t), k = t > 0 ? 0.80 : 0.88; return (w - waist * (1 - Math.min(1, (a / 0.8) ** 2))) * Math.sqrt(Math.max(1 - Math.pow(Math.max(0, (a - k) / (1 - k)), 2), 0.0004)); };
  const y = (t) => { const a = Math.max(0, Math.abs(t) - 0.72) / 0.28; return rise * a * a * (t > 0 ? 1 : tail); };
  for (let i = 0; i <= N; i++) {
    const u = (i / N) * 2 - 1, t = color ? u : Math.sin(u * Math.PI / 2), slope = (y(Math.min(t + 0.01, 1)) - y(Math.max(t - 0.01, -1))) / (0.02 * L);
    for (let j = 0; j <= M; j++) {
      const a = (j / M) * TAU, cs = Math.cos(a), sn = Math.sin(a), top = sn > 0;
      p.push([cs * half(t), y(t) + Math.sign(sn) * Math.pow(Math.abs(sn), 0.4) * th, t * L]);
      n.push(norm(Math.abs(cs) > 0.95 ? [cs, 0, 0] : [cs * 0.15, Math.sign(sn), -slope * Math.sign(sn)]));
      if (!color) { along.push(t); round.push(j <= M / 2 ? (1 - cs) / 4 : 0.75 + cs / 4); continue; } // smaller steps towards the round ends
      // Average a few samples, so that slanted edges in the artwork stay smooth.
      const q = [0, 0, 0], dt = 0.36 / N * 2, dx = 0.36 * Math.PI * 2 / M * Math.max(Math.abs(sn), 0.25);
      for (const a2 of [-1, 0, 1]) for (const b2 of [-1, 0, 1]) { const k = color(t + a2 * dt, Math.max(-1, Math.min(1, cs + b2 * dx)), top); q[0] += k[0] / 9; q[1] += k[1] / 9; q[2] += k[2] / 9; }
      c.push(q);
    }
  }
  const W = M + 1;
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * W + j, q = a + W; idx.push(a, q, a + 1, a + 1, q, q + 1); }
  return { p, n, c, i: idx, t: along, s: round };
}
