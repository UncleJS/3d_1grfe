// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// Pure engine maths: no three.js, no DOM. Lengths are millimetres, angles are
// crank degrees unless a name says otherwise.
//
// World frame: +z = front of engine (chain end), +y = up, +x = the engine's
// LEFT bank side (bank 2). Seen from the front the crank turns clockwise.
// "cw" angles are measured clockwise from +y as seen from the front.
//
// Cycle angle of a cylinder: 0 = TDC firing, 0-180 power, 180-360 exhaust,
// 360-540 intake, 540-720 compression.

export const DEG = Math.PI / 180;
export const mod = (a, n) => ((a % n) + n) % n;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Items marked (est.) are not published figures; see README "Accuracy".
export const SPEC = {
  bore: 94, stroke: 95, R: 47.5, L: 160, compression: 10,
  crownHeight: 32,            // pin centre to crown (est.)
  deck: 240,                  // crank centre to head face (est.)
  bankAngle: 30,              // each side of vertical: 60 deg V
  borePitch: 105.5, pinOffset: 17,   // half the bank stagger (est.)
  mainR: 36, pinR: 28, wristR: 11,
  chainPitch: 9.525,
  teeth: { crank: 18, idler: 18, camLarge: 36, camSmall: 22 },
  camBaseR: 18,               // (est.)
  lobe: { in: 44.218, ex: 44.63 },   // mean of the service limits
  valveLen: { in: 106.95, ex: 105.8 },
  valveR: { in: 18.5, ex: 16 },      // head radius (est.)
  valveZ: { in: 19.5, ex: 18 },
  tilt: { in: 13.5, ex: 14.5 },      // (est.)
  lifterCrown: 3, lifterR: 15.48,
  springH: 33.3,
  vvtRange: 50,
  // Toyota's published timing ('09 FJ Cruiser), intake fully retarded.
  timing: { ivoBTDC: -8, ivcABDC: 60, evoBBDC: 54, evcATDC: 2 },
};

export const CYLS = [1, 2, 3, 4, 5, 6].map((n) => {
  const throwIx = Math.floor((n - 1) / 2);
  const bank = n % 2 ? 1 : 2;
  return {
    n, bank, throwIx,
    side: bank === 1 ? 1 : -1,          // local x direction of the intake (valley) side
    bankCw: bank === 1 ? -SPEC.bankAngle : SPEC.bankAngle,
    tdc: 120 * (n - 1),                 // firing order 1-2-3-4-5-6
    z: (1 - throwIx) * SPEC.borePitch + (bank === 1 ? SPEC.pinOffset : -SPEC.pinOffset),
  };
});
export const MAIN_Z = [1.5, 0.5, -0.5, -1.5].map((k) => k * SPEC.borePitch);

// ---- crank and piston --------------------------------------------------------
/** clockwise angle of a cylinder's crank pin, in the crank frame (theta = 0) */
export const pinCw = (cyl) => mod(cyl.bankCw - cyl.tdc, 360);
/** wrist pin distance from the crank centre along the bore */
export function pistonY(cycleDeg) {
  const a = cycleDeg * DEG, { R, L } = SPEC;
  return R * Math.cos(a) + Math.sqrt(L * L - (R * Math.sin(a)) ** 2);
}
export const crownY = (cycleDeg) => pistonY(cycleDeg) + SPEC.crownHeight;
export const cycleAngle = (cyl, theta) => mod(theta - cyl.tdc, 720);

const STROKES = ['Power', 'Exhaust', 'Intake', 'Compression'];
export const strokeName = (c) => STROKES[Math.floor(mod(c, 720) / 180)];
/** e.g. 705 -> "15.0° BTDC (firing)" */
export function describeAngle(c) {
  c = mod(c, 720);
  if (c < 90) return `${c.toFixed(1)}° ATDC (firing)`;
  if (c < 180) return `${(180 - c).toFixed(1)}° BBDC`;
  if (c < 270) return `${(c - 180).toFixed(1)}° ABDC`;
  if (c < 360) return `${(360 - c).toFixed(1)}° BTDC (overlap)`;
  if (c < 450) return `${(c - 360).toFixed(1)}° ATDC (overlap)`;
  if (c < 540) return `${(540 - c).toFixed(1)}° BBDC`;
  if (c < 630) return `${(c - 540).toFixed(1)}° ABDC`;
  return `${(720 - c).toFixed(1)}° BTDC (firing)`;
}

// ---- cams and valves -----------------------------------------------------------
// Flat-tappet profile: constant-acceleration flank, then a circular nose. The
// same function shapes the lobe mesh and moves the valve, so they always touch.
export function makeCam(lift, R0, halfDeg, flankDeg = 13) {
  const half = halfDeg * DEG, w = flankDeg * DEG, j = half - w;
  const d = lift / (1 - Math.cos(j) + (Math.sin(j) * w) / 2);
  const rn = R0 + lift - d, acc = (d * Math.sin(j)) / w;
  return {
    lift, R0, half, noseR: rn,
    h(x) {
      const a = Math.abs(x);
      if (a >= half) return 0;
      return a > j ? (acc / 2) * (half - a) ** 2 : rn + d * Math.cos(a) - R0;
    },
    dh(x) {
      const a = Math.abs(x);
      if (a >= half) return 0;
      return Math.sign(x) * (a > j ? -acc * (half - a) : -d * Math.sin(a));
    },
  };
}
const T = SPEC.timing;
/** valve events as cycle angles, for a given intake advance (0-50 crank deg) */
export function valveEvents(adv = 0) {
  return {
    evo: 180 - T.evoBBDC, evc: 360 + T.evcATDC,
    ivo: 360 - T.ivoBTDC - adv, ivc: 540 + T.ivcABDC - adv,
  };
}
const ev0 = valveEvents(0);
export const CAM = {
  in: makeCam(SPEC.lobe.in - 2 * SPEC.camBaseR, SPEC.camBaseR, (ev0.ivc - ev0.ivo) / 4),
  ex: makeCam(SPEC.lobe.ex - 2 * SPEC.camBaseR, SPEC.camBaseR, (ev0.evc - ev0.evo) / 4),
};
export const LOBE_CENTRE = { in: (ev0.ivo + ev0.ivc) / 2, ex: (ev0.evo + ev0.evc) / 2 };
export function valveLift(kind, cycleDeg, adv = 0) {
  const centre = LOBE_CENTRE[kind] - (kind === 'in' ? adv : 0);
  const off = mod(cycleDeg - centre + 360, 720) - 360;
  return CAM[kind].h((off / 2) * DEG);
}

// ---- cylinder-head layout, in the bank frame (x across, y along the bore) --------
const ROOF_H = 11.7;                       // pent-roof apex above the deck
export const roofY = (x) => SPEC.deck + ROOF_H * Math.max(0, 1 - Math.abs(x) / (SPEC.bore / 2));
function valveGeom(kind, a) {
  const t = SPEC.tilt[kind] * DEG, sign = kind === 'in' ? 1 : -1;
  const axis = [sign * Math.sin(t), Math.cos(t)];
  const face = [sign * a, roofY(a)];
  const reach = SPEC.valveLen[kind] + SPEC.lifterCrown + SPEC.camBaseR;
  return { kind, axis, face, tilt: SPEC.tilt[kind], z: SPEC.valveZ[kind],
    cam: [face[0] + axis[0] * reach, face[1] + axis[1] * reach] };
}
// Side = +1 frame (bank 1). Bank 2 mirrors x. The exhaust valve offset is
// solved so the two cams sit exactly 11 chain pitches apart.
export const HEAD = (() => {
  const inV = valveGeom('in', 19.4);
  const want = 11 * SPEC.chainPitch;
  let lo = 18, hi = 30;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2, e = valveGeom('ex', m);
    if (Math.hypot(e.cam[0] - inV.cam[0], e.cam[1] - inV.cam[1]) < want) lo = m; else hi = m;
  }
  return { in: inV, ex: valveGeom('ex', (lo + hi) / 2), plug: [-3.5, SPEC.deck + 7] };
})();
/** bank frame -> world x,y */
export function bankToWorld(bank, x, y) {
  const a = (bank === 1 ? SPEC.bankAngle : -SPEC.bankAngle) * DEG;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}
export const camWorld = (bank, kind) => {
  const s = bank === 1 ? 1 : -1, c = HEAD[kind].cam;
  return bankToWorld(bank, s * c[0], c[1]);
};
/** clockwise angle (bank frame, theta = 0, no advance) of a lobe's nose, in degrees */
export function lobeCw(cyl, kind) {
  const [ax, ay] = HEAD[kind].axis;
  const toLifter = Math.atan2(-cyl.side * ax, -ay) / DEG;
  return toLifter - (cyl.tdc + LOBE_CENTRE[kind]) / 2;
}

// ---- belts and chains ------------------------------------------------------------
export const pitchR = (teeth) => (teeth * SPEC.chainPitch) / (2 * Math.PI);
/**
 * Closed loop round wheels {x,y,r,s}, listed clockwise. s = +1 when the wheel
 * turns clockwise (inside the loop), -1 when the loop runs round its outside.
 */
export function loopPath(wheels) {
  const n = wheels.length, legs = [];
  for (let i = 0; i < n; i++) {
    const a = wheels[i], b = wheels[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, D = Math.hypot(dx, dy);
    const dir = Math.atan2(dy, dx) + Math.asin((b.s * b.r - a.s * a.r) / D);
    const nx = Math.sin(dir), ny = -Math.cos(dir);      // right-hand normal
    legs.push({
      from: [a.x - a.s * a.r * nx, a.y - a.s * a.r * ny],
      to: [b.x - b.s * b.r * nx, b.y - b.s * b.r * ny], dir,
    });
  }
  const segs = []; let s = 0;
  for (let i = 0; i < n; i++) {
    const w = wheels[i], inn = legs[(i + n - 1) % n], out = legs[i];
    const a0 = Math.atan2(inn.to[1] - w.y, inn.to[0] - w.x);
    const a1 = Math.atan2(out.from[1] - w.y, out.from[0] - w.x);
    const sweep = mod(w.s > 0 ? a0 - a1 : a1 - a0, 2 * Math.PI);
    segs.push({ arc: true, w, a0, s0: s, len: sweep * w.r, wheel: i }); s += sweep * w.r;
    const len = Math.hypot(out.to[0] - out.from[0], out.to[1] - out.from[1]);
    segs.push({ arc: false, p: out.from, dir: out.dir, s0: s, len }); s += len;
  }
  const total = s;
  return {
    total, segs, legs, wheels,
    /** writes x, y, heading into out */
    at(dist, out = [0, 0, 0]) {
      const d = mod(dist, total);
      let k = segs.length - 1;
      while (k > 0 && segs[k].s0 > d) k--;
      const g = segs[k], u = d - g.s0;
      if (g.arc) {
        const a = g.a0 - (g.w.s * u) / g.w.r;
        out[0] = g.w.x + g.w.r * Math.cos(a); out[1] = g.w.y + g.w.r * Math.sin(a);
        out[2] = a - (g.w.s * Math.PI) / 2;
      } else {
        out[0] = g.p[0] + Math.cos(g.dir) * u; out[1] = g.p[1] + Math.sin(g.dir) * u; out[2] = g.dir;
      }
      return out;
    },
    /** math angle of a tooth gap on wheel i when a roller sits at distance 0 */
    gapAngle(i) {
      const g = segs[i * 2];
      return g.a0 + (g.w.s * g.s0) / g.w.r;
    },
  };
}
export function primaryChain() {
  const P = SPEC.chainPitch, t = SPEC.teeth;
  const c1 = camWorld(1, 'in'), c2 = camWorld(2, 'in');
  const build = (y) => loopPath([
    { x: 0, y: 0, r: pitchR(t.crank), s: 1 }, { x: c1[0], y: c1[1], r: pitchR(t.camLarge), s: 1 },
    { x: 0, y, r: pitchR(t.idler), s: -1 }, { x: c2[0], y: c2[1], r: pitchR(t.camLarge), s: 1 },
  ]);
  // The idler height is solved so the loop is a whole, even number of links.
  const target = 2 * Math.round(build(205).total / P / 2) * P;
  let lo = 150, hi = 260;                                  // higher idler = shorter loop
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (build(m).total > target) lo = m; else hi = m; }
  return { path: build((lo + hi) / 2), links: Math.round(target / P), idlerY: (lo + hi) / 2 };
}
export function secondaryChain(bank) {
  const a = camWorld(bank, 'in'), b = camWorld(bank, 'ex'), r = pitchR(SPEC.teeth.camSmall);
  const path = loopPath([{ x: a[0], y: a[1], r, s: 1 }, { x: b[0], y: b[1], r, s: 1 }]);
  return { path, links: Math.round(path.total / SPEC.chainPitch) };
}

// ---- engine management (representative maps, not Toyota's ECU data) ----------------
/** ignition advance, crank degrees BTDC; about 10 at idle like the service spec */
export function sparkAdvance(rpm, load) {
  const run = smooth(800, 1600, rpm);
  return clamp(10 + 16 * smooth(800, 4200, rpm) + run * 12 * (1 - load), 5, 40);
}
export function vvtAdvance(rpm, load) {
  const run = smooth(900, 1500, rpm), top = 1 - 0.75 * smooth(3600, 5400, rpm);
  return SPEC.vvtRange * run * top * clamp(0.25 + 0.65 * smooth(0.1, 0.7, load));
}
export const injectionMs = (load) => 2.2 + 8.3 * load;
export const INJECTION_END = 340;          // cycle angle: 20 deg before the intake stroke
export const msToDeg = (ms, rpm) => (ms * rpm * 6) / 1000;
export const degToMs = (deg, rpm) => (deg * 1000) / (rpm * 6);
/** throttle plate angle from closed-bore, degrees */
export const throttleAngle = (load) => 6 + 78 * load;
/** repair manual ES: the flap closes at 2200-4100 rpm with the throttle at 60 deg or more */
export const acisOpen = (rpm, load) => !(rpm >= 2200 && rpm <= 4100 && throttleAngle(load) >= 60);

export const BURN_DELAY = 3;
export const burnDuration = (rpm) => 48 + 10 * smooth(1000, 5200, rpm);
/** burnt mass fraction, Wiebe function */
export function burnFraction(cycleDeg, adv, rpm) {
  const c = mod(cycleDeg + 360, 720) - 360;          // -360..360 round firing TDC
  const x = (c + adv - BURN_DELAY) / burnDuration(rpm);
  return x <= 0 ? 0 : 1 - Math.exp(-5 * Math.min(x, 1.5) ** 3);
}
/** burnt share of what is in the cylinder over the whole cycle: 0 from exhaust closing until the spark */
export const chargeBurnt = (a, adv, rpm) => (a < 200 || a > 640 ? burnFraction(a, adv, rpm) : a < 362 ? 1 : 0);
const AREA = (Math.PI / 4) * SPEC.bore ** 2;
export const SWEPT = AREA * SPEC.stroke;                    // mm^3 per cylinder
const CLEAR = SWEPT / (SPEC.compression - 1);
export const volume = (c) => CLEAR + AREA * (SPEC.R + SPEC.L - pistonY(c));

/** cylinder pressure in bar for each cycle degree: single-zone model */
export function pressureTable(rpm, load, adv, vvt) {
  const { evo, evc, ivo, ivc } = valveEvents(vvt), p = new Float64Array(720), n = 1.33;
  const map = 0.3 + 0.7 * load;                              // bar absolute
  const heat = ((map * 1e5 * volume(ivc) * 1e-9) / (287 * 330) / 14.6) * 44e6 * 0.68;
  let cur = map;
  const c0 = Math.ceil(ivc), end = 720 + Math.floor(evo);
  for (let c = c0; c <= end; c++) {
    const v0 = volume(c - 1), v1 = volume(c);
    const dq = heat * (burnFraction(c, adv, rpm) - (c - 1 < 700 - adv ? 0 : burnFraction(c - 1, adv, rpm)));
    cur = cur * (v0 / v1) ** n + (Math.max(0, dq) * 0.33) / (v1 * 1e-9) / 1e5;
    p[c % 720] = cur;
  }
  const pEvo = cur;
  for (let c = Math.floor(evo) + 1; c < c0; c++) {
    const back = 1.05 + (pEvo - 1.05) * Math.exp(-(c - evo) / 22);
    p[c] = lerp(back, map, smooth(Math.min(ivo, 360), Math.max(evc, ivo) + 20, c));
  }
  return p;
}

// ---- events ------------------------------------------------------------------------
/** the next ignition strictly after theta (an unbounded crank angle) */
export function nextSpark(theta, adv, eps = 1e-6) {
  const k = Math.floor((theta + adv + eps) / 120) + 1;
  return { theta: 120 * k - adv, cyl: mod(k, 6) + 1 };
}
export const sparkCycleAngle = (adv) => 720 - adv;
/** fraction of the charge that has entered / left, monotonic over one cycle */
export const inhaled = (c, vvt) => { const e = valveEvents(vvt); return smooth(Math.max(e.ivo, 345), e.ivc - 25, c); };
export const exhausted = (c) => { const e = valveEvents(0); return c < 1 ? 0 : smooth(e.evo, e.evc, c); };
