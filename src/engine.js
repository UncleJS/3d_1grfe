// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// Builds every solid part of the engine (in mm) and moves them from the crank
// angle. See kinematics.js for the frame conventions.
import * as THREE from 'three';
import { INTERSECTION, Brush, Evaluator } from 'three-bvh-csg';
import {
  SPEC, DEG, CYLS, MAIN_Z, HEAD, CAM, pinCw, pistonY, cycleAngle, valveLift, bankToWorld, camWorld,
  lobeCw, primaryChain, secondaryChain, loopPath, lerp, throttleAngle,
} from './kinematics.js';
import {
  V3, plain, merge, mirrorX, carve, box, cylZ, cylY, rod, lathe, extrude, circle, ringZ, ringY, inset,
  tube, spring, sprocket, toothed, lobe, belt, hexZ,
} from './geo.js';

const { R, L, deck } = SPEC;

// ---- materials --------------------------------------------------------------------
// Back faces are painted in a flat "cut" colour. All solids are closed, so when
// a clipping plane slices one, the slice looks filled, as on a showroom cutaway.
export function solid(color, metalness = 0.6, roughness = 0.45, cut = null, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide, ...extra });
  const c = new THREE.Color(cut ?? color); if (cut === null) c.multiplyScalar(0.55);
  m.userData.cut = c;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.cutColor = { value: c };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 cutColor;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n if (!gl_FrontFacing) gl_FragColor = vec4(cutColor + totalEmissiveRadiance * 0.6, opacity);');
  };
  m.customProgramCacheKey = () => 'cut';
  return m;
}
const glass = (color, opacity) => new THREE.MeshStandardMaterial({
  color, metalness: 0.1, roughness: 0.25, transparent: true, opacity, depthWrite: false });

const CUT = 0x7a2f28;
export const MAT = {
  alu: solid(0x9198a0, 0.5, 0.55, CUT), aluDark: solid(0x747b83, 0.55, 0.55, CUT),
  cover: solid(0x3a3f45, 0.3, 0.6, CUT), iron: solid(0x6d7075, 0.6, 0.5, 0x9c6a2c),
  steel: solid(0xb9bfc6, 0.95, 0.28), forged: solid(0x9299a1, 0.85, 0.38), dark: solid(0x4a4f56, 0.8, 0.42),
  black: solid(0x202327, 0.2, 0.7), rubber: solid(0x17191b, 0, 0.9), piston: solid(0xd5d9dd, 0.75, 0.32),
  ringSteel: solid(0x5d656e, 0.95, 0.25), bronze: solid(0xb98a4a, 0.85, 0.35), chain: solid(0x9aa1a9, 0.95, 0.28),
  guide: solid(0x5c4a34, 0.05, 0.6), ceramic: solid(0xf2efe8, 0, 0.35), exValve: solid(0xa78f7c, 0.85, 0.35),
  filter: solid(0xe8e6df, 0.1, 0.45), yellow: solid(0xe0b52c, 0.1, 0.5), pan: solid(0x34383d, 0.6, 0.5, CUT),
  rail: solid(0xaab29f, 0.35, 0.42),
  oilGlass: glass(0xe39a14, 0.2), fuelGlass: glass(0x7be04b, 0.22), jacket: glass(0xff6fae, 0.13),
  intakeGlass: glass(0xa9c9e6, 0.2), exhaustGlass: glass(0xd9a37e, 0.13), ghost: glass(0x9fb0c0, 0.09),
  sump: glass(0xd98a10, 0.42),
};
MAT.sump.roughness = 0.08;

const evaluator = new Evaluator(); evaluator.attributes = ['position', 'normal']; evaluator.useGroups = false;
const intersect = (a, b) => {
  const x = new Brush(plain(a)), y = new Brush(plain(b)); x.updateMatrixWorld(true); y.updateMatrixWorld(true);
  return plain(evaluator.evaluate(x, y, INTERSECTION).geometry);
};
const flip = (geo, side) => (side > 0 ? geo : mirrorX(geo));
const along = (g, d) => [g.face[0] + g.axis[0] * d, g.face[1] + g.axis[1] * d];
/** cylinder on a valve axis, side +1 frame */
const onAxis = (g, r, d0, d1, z, seg = 28, r2 = r) => rod([...along(g, d0), z], [...along(g, d1), z], r, seg, r2);

/** port centreline for one valve, side +1 bank frame; ends outside the head face */
export function portPath(kind, zSign, extra = 0) {
  const g = HEAD[kind], z = g.z * zSign;
  return kind === 'in'
    ? [[...along(g, 4), z], [...along(g, 27), z * 0.95], [50, 291, z * 0.75], [86 + extra, 311 + extra * 0.72, z * 0.5]]
    : [[...along(g, 4), z], [...along(g, 23), z * 0.95], [-53, 281, z * 0.75], [-90 - extra, 278, z * 0.5]];
}
/** intake runner centreline, world frame, from head face up to the surge tank */
export function runnerPath(cyl) {
  const s = cyl.side, p = [[84, 309.5], [97, 319], [106, 334]].map(([x, y]) => [...bankToWorld(cyl.bank, s * x, y), cyl.z]);
  return [...p, [-s * 52 - 6, 398, cyl.z], [-s * 42 - 10, 442, cyl.z]];
}
export function exhaustPath(cyl) {
  const s = cyl.side, a = bankToWorld(cyl.bank, -s * 88, 278), b = bankToWorld(cyl.bank, -s * 122, 272);
  return [[...a, cyl.z], [...b, cyl.z], [-s * 262, 168, cyl.z - 22], [-s * 258, 128, cyl.z - 70]];
}
export const collectorPath = (side) =>
  [[-side * 258, 130, 80], [-side * 258, 126, -60], [-side * 252, 110, -165], [-side * 225, 40, -235], [-side * 205, -60, -270]];
export const RAIL = { x: 101, y: 377, z0: -165, z1: 158 };
export const INJ = { tip: [66, 306], top: [100, 373] };
export const FILTER = { x: 96, y: 462, z: 222 };
export const PUMP = { z0: 226, z1: 240, ecc: 3.2, n: 9, a: 31 };
export const WP = { x: 0, y: 157, r: 62 };

export function buildEngine() {
  const root = new THREE.Group(); root.name = 'engine';
  const meshes = [], ups = [];
  const bankG = { 1: new THREE.Group(), 2: new THREE.Group() };
  bankG[1].rotation.z = SPEC.bankAngle * DEG; bankG[2].rotation.z = -SPEC.bankAngle * DEG;
  root.add(bankG[1], bankG[2]);

  /** clip: which cutaway plane set applies; alt: 'ghost' castings / 'glass' ducts */
  function add(part, geo, mat, parent = root, data = {}) {
    const m = geo.isObject3D ? geo : new THREE.Mesh(geo, mat);
    m.userData = { part, ...data, mat: m.material };
    parent.add(m); meshes.push(m);
    return m;
  }

  // ==== block ======================================================================
  const slab = (b) => extrude([[-68, 58], [68, 58], [68, deck - 1], [-68, deck - 1]], -180, 180).rotateZ((b === 1 ? 1 : -1) * SPEC.bankAngle * DEG);
  const caseG = extrude([[112, -70], [112, 32], [60, 118], [0, 135], [-60, 118], [-112, 32], [-112, -70]], -180, 180);
  const bayShape = new THREE.Shape(); bayShape.moveTo(96, -80); bayShape.lineTo(96, 0); bayShape.absarc(0, 0, 96, 0, Math.PI, false); bayShape.lineTo(-96, -80); bayShape.closePath();
  const bays = merge([[-147, -64], [-41.5, 41.5], [64, 147]].map(([a, b]) => extrude(bayShape, a, b, [], 32)));
  const inBank = (b, g) => g.rotateZ((b === 1 ? 1 : -1) * SPEC.bankAngle * DEG);
  const cylsOf = (b) => CYLS.filter((c) => c.bank === b);
  const slot = (z, dir, r0 = 54, r1 = 61, y0 = 140, y1 = 246, h = 57) => {
    const s = new THREE.Shape(), a = h * DEG, m = dir > 0 ? 0 : Math.PI;
    s.absarc(0, 0, r1, m - a, m + a, false); s.absarc(0, 0, r0, m + a, m - a, true); s.closePath();
    return extrude(s, -y1, -y0, [], 20).rotateX(Math.PI / 2).translate(0, 0, z);
  };
  const blockGeo = carve(caseG, [
    bays, box(116, 81, 364, 0, -40.5), cylZ(38.2, -190, 190),
    ...[1, 2].map((b) => inBank(b, merge(cylsOf(b).map((c) => cylY(50.5, 84, 250, 0, c.z, 56))))),
    ...[1, 2].map((b) => inBank(b, merge(cylsOf(b).flatMap((c) => [slot(c.z, 1), slot(c.z, -1)])))),
    cylZ(7, -172, 190, 0, 112, 20), merge(MAIN_Z.map((z) => cylY(4, 30, 111, 0, z, 12))),
  ], [slab(1), slab(2)]);
  add('block', blockGeo, MAT.alu, root, { clip: 'block', alt: 'ghost' });
  for (const c of CYLS) {
    add('liner', ringY(47, 50.4, 96, deck - 1.1, 0, c.z, 56), MAT.iron, bankG[c.bank], { clip: `b${c.bank}`, alt: 'ghost', cyl: c.n });
    for (const d of [1, -1]) add('jacket', slot(c.z, d, 54.3, 60.7, 140.5, deck - 1.2, 56.6), MAT.jacket, bankG[c.bank], { clip: `b${c.bank}`, cyl: c.n });
  }
  for (const b of [1, 2]) {
    const s = new THREE.Shape([[-68, -180], [68, -180], [68, 180], [-68, 180]].map((p) => new THREE.Vector2(...p)));
    add('gasket', extrude(s, -deck + 0.15, -deck + 0.85, cylsOf(b).map((c) => circle(47.6, 0, c.z)), 32).rotateX(Math.PI / 2), MAT.ringSteel, bankG[b], { clip: `b${b}`, alt: 'ghost' });
  }
  for (const z of MAIN_Z) {
    const w = 21, outline = new THREE.Shape(); outline.moveTo(-56, 0); outline.lineTo(-56, -30); outline.lineTo(-40, -62); outline.lineTo(40, -62); outline.lineTo(56, -30); outline.lineTo(56, 0); outline.lineTo(38.2, 0); outline.absarc(0, 0, 38.2, 0, Math.PI, true); outline.closePath();
    add('mainCap', merge([extrude(outline, z - w / 2, z + w / 2), ...[-47, 47].flatMap((x) => [cylY(7.5, -44, -36, x, z, 6)])]), MAT.iron, root, { clip: 'cap' });
    add('mainBearing', ringZ(36.05, 37.95, z - 10, z + 10, 0, 0, 40), MAT.bronze, root);
  }

  // ==== heads ======================================================================
  const outline = [[80, deck], [86, 280], [86, 330], [72, 348], [-76, 348], [-90, 330], [-90, 262], [-80, deck]];
  const chamber = () => intersect(extrude([[-48, deck - 4], [48, deck - 4], [48, deck], [0, deck + 11.95], [-48, deck]], -48, 48), cylY(47, deck - 6, deck + 20, 0, 0, 56));
  // One casting is carved for bank 1. Bank 2's cylinders are its exact half-turn
  // image, so the same casting turned round fits it, as cylinder spacing shows.
  const z1s = cylsOf(1).map((c) => c.z);
  const each = (f) => merge(z1s.map((z) => f().translate(0, 0, z)));
  const pair = (k, f) => each(() => merge([f(HEAD[k], 1), f(HEAD[k], -1)]));
  const headGeo = carve(extrude(outline, -180, 180), [
    each(chamber),
    ...['in', 'ex'].flatMap((k) => [
      pair(k, (g, q) => onAxis(g, SPEC.valveR[k] + 1.5, -6, 6, q * g.z)),
      ...[1, -1].map((q) => each(() => tube(portPath(k, q, 8), k === 'in' ? 14 : 12.2, 20, 20))),
      pair(k, (g, q) => onAxis(g, 5.2, 20, 80, q * g.z, 14)),
      pair(k, (g, q) => onAxis(g, 15.8, 66, 150, q * g.z)),
      cylZ(28, -185, 185, ...HEAD[k].cam, 40),
    ]),
    each(() => cylY(7, deck + 2, 290, HEAD.plug[0], 0, 24)), each(() => cylY(11.5, 276, 360, HEAD.plug[0], 0, 28)),
    merge([cylZ(7.5, -172, 185, 64, 256, 20), cylZ(7.5, -172, 185, -66, 256, 20)]),
  ]);
  for (const b of [1, 2]) {
    const s = b === 1 ? 1 : -1, zs = cylsOf(b).map((c) => c.z);
    add('head', b === 1 ? headGeo : headGeo.clone().rotateY(Math.PI), MAT.alu, bankG[b], { clip: `b${b}`, alt: 'ghost' });
    // cover
    const oc = [[80, 340], [80, 388], [64, 414], [-68, 414], [-92, 388], [-92, 340]], ic = inset(oc, 4);
    ic[0][1] = ic[5][1] = 330;
    const cov = carve(extrude(oc, -180, 180), [extrude(ic, -176, 184), merge(zs.map((z) => cylY(12, 380, 430, HEAD.plug[0], z, 28)))]);
    const wells = zs.map((z) => ringY(12, 13.8, 350, 411, HEAD.plug[0], z, 28));
    const bolts = [-165, -60, 50, 165].flatMap((z) => [76, -88].map((x) => cylY(4.5, 388, 394, x, z, 6)));
    add('headCover', flip(merge([cov, ...wells, ...bolts, ...(b === 2 ? [cylY(20, 412, 428, -34, -135, 24)] : [])]), s), MAT.cover, bankG[b], { clip: `b${b}`, alt: 'ghost' });
  }

  // ==== oil pans ======================================================================
  const p1 = [[112, -70], [112, -118], [-112, -118], [-112, -70]];
  add('pan1', carve(extrude(p1, -180, 180), [box(212, 60, 346, 0, -90)]), MAT.alu, root, { clip: 'pan', alt: 'ghost' });
  const p2 = [[92, -118], [80, -186], [-80, -186], [-92, -118]], i2 = inset(p2, 3); i2[0][1] = i2[3][1] = -110;
  add('pan2', merge([carve(extrude(p2, -160, 95), [extrude(i2, -157, 92)]), cylY(9, -191, -185, 0, -120, 6)]), MAT.pan, root, { clip: 'pan', alt: 'ghost' });
  const oilTop = -138, oilPoly = [[87.2, oilTop], [79, -182.8], [-79, -182.8], [-87.2, oilTop]];
  add('sumpOil', extrude(oilPoly, -156.5, 91.5), MAT.sump, root);

  // ==== crank ======================================================================
  const crank = new THREE.Group(); root.add(crank);
  const xy = (cw, r) => [r * Math.sin(cw * DEG), r * Math.cos(cw * DEG)];
  const journals = MAIN_Z.map((z) => cylZ(36, z - 12, z + 12, 0, 0, 48));
  const pins = CYLS.map((c) => cylZ(28, c.z - 10.75, c.z + 10.75, ...xy(pinCw(c), R), 40));
  add('crank', merge([...journals, ...pins, cylZ(17, 170, 306, 0, 0, 36), cylZ(46, -196, -170, 0, 0, 44)]), MAT.steel, crank);
  /** web outline round one or two pins, with the counterweight opposite them */
  const web = (cws, cwR) => {
    const mid = cws.length > 1 ? Math.atan2(cws.reduce((a, c) => a + Math.sin(c * DEG), 0), cws.reduce((a, c) => a + Math.cos(c * DEG), 0)) / DEG : cws[0];
    const pts = [];
    for (let i = 0; i < 144; i++) {
      const cw = -i * 2.5; let r = 43;
      for (const p of cws) {
        const b = (cw - p) * DEG, q = 36 ** 2 - (R * Math.sin(b)) ** 2;
        if (q > 0 && Math.cos(b) > 0) r = Math.max(r, R * Math.cos(b) + Math.sqrt(q));
      }
      const off = Math.abs((((cw - mid) % 360) + 540) % 360 - 180);
      const k = Math.min(1, Math.max(0, (off - 112) / 12)); r = Math.max(r, lerp(43, cwR, k * k * (3 - 2 * k)));
      pts.push(xy(cw, r));
    }
    return pts;
  };
  const webs = [];
  for (let k = 0; k < 3; k++) {
    const a = CYLS[2 * k], b = CYLS[2 * k + 1], zc = (a.z + b.z) / 2;   // a sits ahead of b
    webs.push(extrude(web([pinCw(a)], 78), zc + 27.75, zc + 40.75), extrude(web([pinCw(a), pinCw(b)], 74), zc - 6.25, zc + 6.25), extrude(web([pinCw(b)], 78), zc - 40.75, zc - 27.75));
  }
  add('counterweight', merge(webs), MAT.forged, crank);
  const plate = new THREE.Shape().absarc(0, 0, 136, 0, Math.PI * 2, false);
  add('flexplate', merge([extrude(plate, -202, -198, [circle(20), ...[0, 1, 2, 3, 4, 5].map((i) => circle(22, 88 * Math.cos(i * 60 * DEG), 88 * Math.sin(i * 60 * DEG)))], 48),
    toothed(120, 137, 143, -206, -194, 133), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => hexZ(8, -208, -202, 34 * Math.cos(i * 45 * DEG), 34 * Math.sin(i * 45 * DEG)))]), MAT.dark, crank);
  add('crankRotor', merge([toothed(36, 60, 65, 184, 187, 30, 2), ringZ(17, 34, 183, 187)]), MAT.dark, crank);
  add('pulley', merge([ringZ(17, 30, 256, 296), ringZ(62, 74, 262, 292), ringZ(28, 63, 270, 280), hexZ(16, 296, 308),
    ...[0, 1, 2, 3, 4].map((i) => ringZ(73, 77, 264 + i * 5.6, 266.4 + i * 5.6, 0, 0, 48))]), MAT.dark, crank);
  add('pulley', ringZ(58, 62.4, 264, 290), MAT.rubber, crank);
  ups.push((s) => { crank.rotation.z = -s.theta * DEG; });

  // ==== pistons and rods ==============================================================
  const H = SPEC.crownHeight, pr = 46.95;
  let pistonGeo = lathe([[0, H], [pr, H], [pr, H - 6], [43.5, H - 6], [43.5, H - 7.4], [pr, H - 7.4], [pr, H - 11.5], [43.2, H - 11.5], [43.2, H - 12.9], [pr, H - 12.9],
    [pr, H - 16.5], [43.2, H - 16.5], [43.2, H - 19.3], [pr, H - 19.3], [pr, -24], [43, -24], [41.5, H - 20], [36, H - 8], [0, H - 8]], 56);
  const pockets = [1, -1].map((side) => {
    const p = [];
    for (const k of ['in', 'ex']) for (const q of [1, -1]) {
      const g = HEAD[k], sx = k === 'in' ? 1 : -1, r = SPEC.valveR[k] + 1.6, t = g.tilt * DEG;
      p.push(new THREE.CylinderGeometry(r, r, 30, 28).translate(0, 15, 0).rotateZ(-sx * t).translate(g.face[0] - g.axis[0] * 5.4, H - 1.6, q * g.z));
    }
    return p.map((g) => flip(plain(g), side));
  });
  const bossed = carve(pistonGeo, [box(110, 60, 40, 0, -20, 58), box(110, 60, 40, 0, -20, -58)].map((g) => plain(g)), [merge([cylZ(17, 19, 38, 0, 0, 28), cylZ(17, -38, -19, 0, 0, 28)])]);
  const pinBored = carve(bossed, [cylZ(11, -60, 60, 0, 0, 28)]);
  const pistonBySide = { 1: carve(pinBored, pockets[0]), [-1]: carve(pinBored, pockets[1]) };
  const ring = (y0, y1) => ringY(43.6, 47, y0, y1, 0, 0, 56);
  const ringGeo = [ring(H - 7.3, H - 6.1), ring(H - 12.8, H - 11.6), ring(H - 19.1, H - 16.7)];
  const pinGeo = ringZ(6.5, SPEC.wristR, -31, 31, 0, 0, 28);
  const beam = [[-14, 30], [14, 30], [10, L - 12], [-10, L - 12]], bi = inset(beam, 4);
  const rodGeo = merge([(() => { const s = new THREE.Shape(); s.moveTo(39, 0); s.absarc(0, 0, 39, 0, Math.PI, false); s.lineTo(-29.5, 0); s.absarc(0, 0, 29.5, Math.PI, 0, true); s.closePath(); return extrude(s, -10.2, 10.2, [], 28); })(),
    extrude(beam, -7.5, 7.5, [bi]), extrude(bi, -2.2, 2.2), ringZ(11.1, 16.5, -10.5, 10.5, 0, L, 32)]);
  const capGeo = merge([(() => { const s = new THREE.Shape(); s.moveTo(-39, 0); s.absarc(0, 0, 39, Math.PI, Math.PI * 2, false); s.lineTo(29.5, 0); s.absarc(0, 0, 29.5, 0, Math.PI, true); s.closePath(); return extrude(s, -10.2, 10.2, [], 28); })(),
    ...[-35.5, 35.5].flatMap((x) => [cylY(5.6, -14, 14, x, 0, 16), cylY(6.5, -20, -14, x, 0, 6)])]);
  const shellGeo = ringZ(28.05, 29.4, -9.5, 9.5, 0, 0, 40);
  for (const c of CYLS) {
    const P = new THREE.Group(), Q = new THREE.Group(); bankG[c.bank].add(P, Q); P.position.z = Q.position.z = c.z;
    const d = { cyl: c.n };
    add('piston', pistonBySide[c.side], MAT.piston, P, d); add('pistonPin', pinGeo, MAT.steel, P, d);
    ringGeo.forEach((g, i) => add(`ring${i + 1}`, g, i === 2 ? MAT.bronze : MAT.ringSteel, P, d));
    add('rod', rodGeo, MAT.forged, Q, d); add('rodCap', capGeo, MAT.forged, Q, d); add('rodBearing', shellGeo, MAT.bronze, Q, d);
    ups.push((s) => {
      const a = cycleAngle(c, s.theta), y = pistonY(a), px = R * Math.sin(a * DEG), py = R * Math.cos(a * DEG);
      P.position.y = y; Q.position.x = px; Q.position.y = py; Q.rotation.z = Math.atan2(px, y - py);
    });
  }

  // ==== valvetrain ======================================================================
  const valveGeo = {}, seatGeo = {};
  for (const k of ['in', 'ex']) {
    const r = SPEC.valveR[k], len = SPEC.valveLen[k];
    valveGeo[k] = lathe([[0, 0], [r - 0.6, 0], [r, 0.6], [r, 1.2], [r - 2.4, 3.6], [r * 0.5, 7], [r * 0.25, 13], [2.74, 24], [2.74, len], [0, len]], 32);
    seatGeo[k] = ringY(r - 2.2, r + 1.2, 1.6, 5.8, 0, 0, 36);
  }
  const guideGeo = ringY(2.77, 4.95, 32, 74, 0, 0, 20), bucketGeo = lathe([[0, 3], [SPEC.lifterR - 0.6, 3], [SPEC.lifterR, 2.2], [SPEC.lifterR, -22], [13.9, -22], [13.9, 0], [0, 0]], 32);
  const retGeo = lathe([[2.8, 0], [13, 0], [13, -2.4], [9, -3.4], [7, -6], [2.8, -6]], 28);
  const springGeo = spring(11.6, SPEC.springH - 3, 5.5, 1.75);
  for (const c of CYLS) for (const k of ['in', 'ex']) for (const q of [1, -1]) {
    const g = HEAD[k], sx = c.side * (k === 'in' ? 1 : -1), len = SPEC.valveLen[k];
    const F = new THREE.Group(); F.position.set(c.side * g.face[0], g.face[1], c.z + q * g.z); F.rotation.z = -sx * g.tilt * DEG; bankG[c.bank].add(F);
    const d = { cyl: c.n, kind: k }, mv = new THREE.Group(); F.add(mv);
    add(k === 'in' ? 'valveIn' : 'valveEx', valveGeo[k], k === 'in' ? MAT.steel : MAT.exValve, mv, d);
    add('lifter', bucketGeo, MAT.steel, mv, d).position.y = len;
    add('retainer', retGeo, MAT.dark, mv, d).position.y = len - 3;
    add('valveSeat', seatGeo[k], MAT.bronze, F, { ...d, clip: `b${c.bank}` }); add('valveGuide', guideGeo, MAT.bronze, F, d);
    const seatY = len - 6.4 - SPEC.springH, sp = add('valveSpring', springGeo, MAT.ringSteel, F, d); sp.position.y = seatY + 1.5;
    ups.push((s) => { const h = valveLift(k, cycleAngle(c, s.theta), s.vvt); mv.position.y = -h; sp.scale.y = (SPEC.springH - h) / SPEC.springH; });
  }
  for (const b of [1, 2]) for (const k of ['in', 'ex']) {
    const s = b === 1 ? 1 : -1, cs = cylsOf(b), [cx, cy] = HEAD[k].cam, G = new THREE.Group(); G.position.set(s * cx, cy, 0); bankG[b].add(G);
    const parts = [cylZ(9.5, -165, 176, 0, 0, 24), cylZ(17.98, 160, 176, 0, 0, 36), cylZ(14, 176, k === 'in' ? 218 : 206, 0, 0, 24), cylZ(20, 156, 159, 0, 0, 28)];
    for (const c of cs) {
      parts.push(cylZ(11.48, c.z - 9, c.z + 9, 0, 0, 28));
      for (const q of [1, -1]) parts.push(lobe(CAM[k], c.z + q * HEAD[k].z - 6.5, c.z + q * HEAD[k].z + 6.5).rotateZ(-lobeCw(c, k) * DEG));
    }
    add(k === 'in' ? 'camIn' : 'camEx', merge(parts), MAT.steel, G, { bank: b, kind: k });
    ups.push((st) => { G.rotation.z = (-(st.theta + (k === 'in' ? st.vvt : 0)) / 2) * DEG; });
    const cap = (z, r, w) => extrude([[-20, -24], [20, -24], [20, 6], [13, r + 6], [-13, r + 6], [-20, 6]], z - w, z + w, [circle(r + 0.05)]);
    add('camCap', merge([...cs.map((c) => cap(c.z, 11.5, 7)), cap(168, 18, 6.5)]).translate(s * cx, cy, 0), MAT.aluDark, bankG[b], { clip: `b${b}`, alt: 'ghost' });
  }

  // ==== timing drive ======================================================================
  const Z1 = [207, 217], Z2 = [191, 200];
  const prim = primaryChain(), pp = prim.path, rc = pp.wheels[0].r;
  add('crankGear', sprocket(18, ...[Z1[0] + 1.6, Z1[1] - 1.6], 17, [ringZ(17, 21, 187, 226)]), MAT.dark, crank).rotation.z = pp.gapAngle(0);
  const idl = add('idler', sprocket(18, Z1[0] + 1.6, Z1[1] - 1.6, 11.5, [ringZ(11.5, 18, 203, 222)]), MAT.dark, root); idl.position.set(0, prim.idlerY, 0);
  add('idler', merge([cylZ(11.4, 178, 224, 0, 0, 24), hexZ(13, 224, 230)]).translate(0, prim.idlerY, 0), MAT.steel, root);
  ups.push((s) => { idl.rotation.z = pp.gapAngle(2) + s.theta * DEG; });

  const P = SPEC.chainPitch;
  const linkGeo = (hz) => {
    const plate = (z) => { const s = new THREE.Shape(); s.absarc(0, 0, 3.7, Math.PI / 2, Math.PI * 1.5, false); s.quadraticCurveTo(P / 2, -2.2, P, -3.7); s.absarc(P, 0, 3.7, -Math.PI / 2, Math.PI / 2, false); s.quadraticCurveTo(P / 2, 2.2, 0, 3.7); return extrude(s, z - 0.6, z + 0.6, [], 6); };
    return merge([plate(hz - 0.8), plate(-hz + 0.8), cylZ(3.1, -hz + 1.5, hz - 1.5, 0, 0, 12)]);
  };
  function chain(part, path, links, z, bank) {
    const inst = new THREE.InstancedMesh(linkGeo((z[1] - z[0]) / 2), MAT.chain, links); inst.frustumCulled = false;
    add(part, inst, null, root, { bank });
    const zc = (z[0] + z[1]) / 2, a = [0, 0, 0], b = [0, 0, 0], m = new THREE.Matrix4(), rad = path.wheels[0].r, speed = part === 'chain1' ? 1 : 0.5;
    ups.push((s) => {
      const off = s.theta * DEG * speed * rad;
      for (let i = 0; i < links; i++) {
        path.at(i * P + off, a); path.at((i + 1) * P + off, b);
        const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
        m.makeRotationZ(an); m.setPosition(a[0], a[1], zc); if (i % 2) m.scale(V3(1, 1, 0.8)); inst.setMatrixAt(i, m);
      }
      inst.instanceMatrix.needsUpdate = true; inst.boundingSphere = null;
    });
  }
  chain('chain1', pp, prim.links, Z1);
  for (const b of [1, 2]) {
    const sec = secondaryChain(b), wi = b === 1 ? 1 : 3, [cx, cy] = camWorld(b, 'in'), [ex, ey] = camWorld(b, 'ex');
    chain('chain2', sec.path, sec.links, Z2, b);
    const H0 = new THREE.Group(), R0 = new THREE.Group(), E0 = new THREE.Group(); H0.position.set(cx, cy, 0); R0.position.copy(H0.position); E0.position.set(ex, ey, 0); root.add(H0, R0, E0);
    add('vvt', sprocket(36, Z1[0] + 1.6, Z1[1] - 1.6, 15), MAT.dark, H0, { bank: b }).rotation.z = pp.gapAngle(wi);
    add('vvt', sprocket(22, Z2[0] + 1.4, Z2[1] - 1.4, 15, [ringZ(15, 26, 199, 209)]), MAT.dark, H0, { bank: b }).rotation.z = sec.path.gapAngle(0);
    const shape = new THREE.Shape(); shape.absarc(0, 0, 49, 0, Math.PI * 2, false);
    const inner = new THREE.Path();
    for (let i = 0; i < 4; i++) { const a = i * 90; inner.absarc(0, 0, 20.5, (a - 17) * DEG, (a + 17) * DEG, false); inner.absarc(0, 0, 40, (a + 18) * DEG, (a + 72) * DEG, false); } inner.closePath();
    add('vvt', extrude(shape, 217, 238, [inner], 20), MAT.alu, H0, { bank: b });
    add('vvt', merge([0, 1, 2, 3].map((i) => hexZ(5, 238, 243, 34 * Math.cos(i * 90 * DEG), 34 * Math.sin(i * 90 * DEG)))), MAT.steel, H0, { bank: b });
    const rot = new THREE.Shape(); for (let i = 0; i < 4; i++) { const a = i * 90 + 58; rot.absarc(0, 0, 39.5, (a - 9) * DEG, (a + 9) * DEG, false); rot.absarc(0, 0, 20, (a + 13) * DEG, (a + 77) * DEG, false); } rot.closePath();
    add('vvt', merge([extrude(rot, 218, 236, [], 10), hexZ(11, 236, 246)]), MAT.bronze, R0, { bank: b });
    add('camGearEx', sprocket(22, Z2[0] + 1.4, Z2[1] - 1.4, 12, [cylZ(12, 190, 208, 0, 0, 24), hexZ(11, 208, 216)]), MAT.dark, E0, { bank: b }).rotation.z = sec.path.gapAngle(1);
    ups.push((s) => { H0.rotation.z = E0.rotation.z = (-s.theta / 2) * DEG; R0.rotation.z = (-(s.theta + s.vvt) / 2) * DEG; });
    // short-chain tensioner sits between the two cam sprockets
    const mx = (cx + ex) / 2, my = (cy + ey) / 2, an = Math.atan2(cy - ey, cx - ex) + (b === 2 ? Math.PI : 0);
    add('tensioner2', merge([box(20, 34, 8, 0, 2, 195.5), extrude([[-27, 27.5], [27, 27.5], [20, 21], [-20, 21]], 191, 200)]).rotateZ(an).translate(mx, my, 0), MAT.guide, root, { bank: b });
    // oil control valve and cam sensor
    const oc = bankToWorld(b, (b === 1 ? 1 : -1) * 20, 402);
    add('ocv', merge([cylZ(9, 176, 232, 0, 0, 20), cylZ(13, 232, 262, 0, 0, 24), box(16, 12, 14, 0, 14, 250)]).translate(oc[0], oc[1] + 22, 0), MAT.black, root, { bank: b });
    const cs = bankToWorld(b, (b === 1 ? 1 : -1) * HEAD.in.cam[0], 421);
    add('camSensor', merge([rod([...bankToWorld(b, (b === 1 ? 1 : -1) * HEAD.in.cam[0], 396), -150], [...cs, -150], 7), box(18, 14, 18, cs[0], cs[1], -150)]), MAT.black, root, { bank: b });
  }
  // guides follow the straight runs of the chain
  const guide = (leg, t0, t1, side, thick, bulge, z0, z1) => {
    const g = pp.legs[leg], u = [Math.cos(g.dir), Math.sin(g.dir)], n = [u[1] * side, -u[0] * side], len = Math.hypot(g.to[0] - g.from[0], g.to[1] - g.from[1]);
    const at = (t, o) => [g.from[0] + u[0] * len * t + n[0] * o, g.from[1] + u[1] * len * t + n[1] * o], pts = [];
    for (let i = 0; i <= 16; i++) pts.push(at(lerp(t0, t1, i / 16), 4.2));
    for (let i = 16; i >= 0; i--) pts.push(at(lerp(t0, t1, i / 16), 4.2 + thick + bulge * Math.sin((i / 16) * Math.PI)));
    return { geo: extrude(pts, z0, z1), at };
  };
  const slip = guide(0, 0.14, 0.86, -1, 7, 14, 204, 220), dmp = guide(3, 0.18, 0.84, -1, 8, 2, 204, 220);
  add('slipper', slip.geo, MAT.guide, root); add('damper1', dmp.geo, MAT.guide, root);
  add('damper2', guide(1, 0.42, 0.86, 1, 7, 3, 204, 220).geo, MAT.guide, root); add('damper2', guide(2, 0.14, 0.58, 1, 7, 3, 204, 220).geo, MAT.guide, root);
  const t0 = slip.at(0.68, 22), t1 = slip.at(0.68, 44), t2 = slip.at(0.68, 72);
  add('tensioner1', merge([rod([...t0, 212], [...t1, 212], 7), rod([...t1, 212], [...t2, 212], 13)]), MAT.alu, root);
  add('tensioner1', rod([...slip.at(0.6, 40), 203], [...slip.at(0.76, 40), 203], 5), MAT.steel, root);

  // ==== timing cover, oil pump ====================================================================
  const hc = [[84, -76], [106, 20], [168, 168], [216, 244], [278, 268], [292, 316], [262, 352], [186, 414], [96, 410], [58, 350]];
  const co = [...hc, ...hc.slice().reverse().map(([x, y]) => [-x, y])], ci = inset(co, 6);
  add('cover', carve(extrude(co, 180.5, 256), [extrude(ci, 170, 251), cylZ(24, 240, 270)]), MAT.aluDark, root, { clip: 'cover', alt: 'ghost' });
  add('pumpBody', carve(extrude(new THREE.Shape().absarc(0, 0, 56, 0, Math.PI * 2, false), 222, 241, [], 40), [cylZ(PUMP.a + 2 * PUMP.ecc + 7.6, 225, 250, 0, PUMP.ecc), cylZ(21.6, 200, 230)]), MAT.aluDark, root);
  add('pumpBody', merge([rod([44, -36, 231], [74, -52, 231], 11), rod([74, -52, 231], [80, -55, 231], 13, 6)]), MAT.steel, root);
  const lobed = (a, e, n, N = 180) => Array.from({ length: N }, (_, i) => { const t = (i / N) * Math.PI * 2, r = a + e * Math.cos(n * t); return [r * Math.cos(t), r * Math.sin(t)]; });
  const inner = add('pumpInner', extrude(lobed(PUMP.a, PUMP.ecc, PUMP.n), PUMP.z0 + 0.5, PUMP.z1, [circle(20.6)]), MAT.steel, root);
  const outerS = new THREE.Shape().absarc(0, 0, PUMP.a + 2 * PUMP.ecc + 7.3, 0, Math.PI * 2, false);
  const outer = add('pumpOuter', extrude(outerS, PUMP.z0 + 0.5, PUMP.z1, [lobed(PUMP.a + PUMP.ecc, PUMP.ecc, PUMP.n + 1, 200)], 40), MAT.bronze, root); outer.position.y = PUMP.ecc;
  ups.push((s) => {
    // The rotors mesh at the bottom. Turning clockwise, the pockets grow on the
    // -x side (suction) and shrink on the +x side (delivery).
    inner.rotation.z = -Math.PI / 2 - s.theta * DEG; outer.rotation.z = -Math.PI / 2 - (s.theta * DEG * PUMP.n) / (PUMP.n + 1);
  });

  // ==== oil hardware ================================================================================
  add('strainer', merge([tube([[0, -168, -40], [0, -150, -36], [0, -124, 20], [-14, -104, 120], [-34, -72, 200], [-38, -30, 222]], 8, 40, 14), cylY(34, -177, -167, 0, -40, 32, 20)]), MAT.steel, root);
  const F = FILTER;
  add('filterBracket', merge([cylY(40, F.y - 52, F.y - 40, F.x, F.z, 36), rod([F.x - 6, F.y - 46, F.z], [62, 372, 206], 13, 20), box(46, 14, 20, 66, 372, 206)]), MAT.aluDark, root);
  add('filter', merge([cylY(34, F.y - 40, F.y + 44, F.x, F.z, 40), cylY(34, F.y + 44, F.y + 50, F.x, F.z, 14, 26)]), MAT.filter, root, { alt: 'glassy' });
  add('dipstick', merge([tube([[118, -60, -120], [150, 80, -128], [230, 250, -140], [262, 430, -150]], 2.4, 30, 10), ringZ(8, 11, -152, -148, 266, 444)]), MAT.yellow, root);
  // Three nozzles bolted in between the banks, each with a pipe to both cylinders
  // of its throw (repair manual EM-168). The tips sit beside the rod and the
  // skirt, below the liner, clear of the crank.
  const jets = [];
  for (let k = 0; k < 3; k++) {
    const pair = [CYLS[2 * k], CYLS[2 * k + 1]], zc = (pair[0].z + pair[1].z) / 2, parts = [cylY(8, 92, 99, 0, zc, 20), hexZ(4.5, 0, 4).rotateX(Math.PI / 2).translate(0, 92, zc)];
    for (const c of pair) { const p = [...bankToWorld(c.bank, c.side * 16, 90), c.z + 42 * Math.sign(zc - c.z)]; jets.push(p); parts.push(rod([0, 95, zc], p, 2.6, 10)); }
    add('oilJet', merge(parts), MAT.bronze, root);
  }

  // ==== intake ======================================================================================
  const plen = [[62, 432], [84, 452], [84, 492], [60, 514], [-72, 514], [-100, 492], [-100, 452], [-78, 432]], pi = inset(plen, 4);
  add('plenum', merge([carve(extrude(plen, -165, 150), [extrude(pi, -161, 146)]), extrude([[-10, 436], [-6, 436], [-6, 460], [-10, 460]], -160, 145), extrude([[-10, 488], [-6, 488], [-6, 510], [-10, 510]], -160, 145)]), MAT.intakeGlass, root, { alt: 'glass', solidMat: MAT.black });
  const flap = add('acis', box(3, 27, 90, 0, 0, 0), MAT.yellow, root); flap.position.set(-8, 474, 0);
  for (const c of CYLS) add('runner', tube(runnerPath(c), (t) => lerp(18.5, 20, t), 30, 22), MAT.intakeGlass, root, { alt: 'glass', solidMat: MAT.aluDark, cyl: c.n });
  add('throttle', merge([ringZ(32.8, 39, 150, 208, -8, 472, 44), box(30, 46, 34, 47, 472, 182), ringZ(39, 47, 150, 156, -8, 472)]), MAT.alu, root, { alt: 'ghostish' });
  const tp = add('throttlePlate', merge([cylZ(32.4, -1, 1, 0, 0, 44), new THREE.CylinderGeometry(3, 3, 76, 14).rotateZ(Math.PI / 2)]), MAT.bronze, root); tp.position.set(-8, 472, 182);
  add('hose', tube([[-8, 472, 207], [-8, 474, 250], [-30, 486, 300], [-80, 500, 340]], 38, 30, 28), MAT.intakeGlass, root, { alt: 'glass', solidMat: MAT.rubber });
  ups.push((s) => { tp.rotation.x = -throttleAngle(s.load) * DEG; flap.rotation.z = (s.acis * 85) * DEG; });

  // ==== exhaust =====================================================================================
  for (const b of [1, 2]) {
    const s = b === 1 ? 1 : -1;
    for (const c of cylsOf(b)) add('exManifold', tube(exhaustPath(c), 17, 26, 20), MAT.exhaustGlass, root, { alt: 'glass', solidMat: MAT.dark, cyl: c.n });
    add('exManifold', tube(collectorPath(s), 26, 34, 24), MAT.exhaustGlass, root, { alt: 'glass', solidMat: MAT.dark, bank: b });
    add('afSensor', merge([rod([-s * 250, 104, -168], [-s * 292, 136, -168], 8), rod([-s * 292, 136, -168], [-s * 318, 156, -168], 5)]), MAT.steel, root, { bank: b });
  }

  // ==== fuel ========================================================================================
  for (const b of [1, 2]) {
    const s = b === 1 ? 1 : -1, [rx, ry] = bankToWorld(b, s * RAIL.x, RAIL.y);
    add('rail', merge([ringZ(6, 9.5, RAIL.z0, RAIL.z1, rx, ry, 20), cylZ(9.5, RAIL.z0 - 4, RAIL.z0, rx, ry, 20), cylZ(9.5, RAIL.z1, RAIL.z1 + 4, rx, ry, 20)]), MAT.rail, root, { alt: 'rail', bank: b });
    for (const c of cylsOf(b)) {
      const at = (t) => [s * lerp(INJ.tip[0], INJ.top[0], t), lerp(INJ.tip[1], INJ.top[1], t), c.z];
      add('injector', merge([rod(at(0), at(0.3), 4, 16), rod(at(0.3), at(0.72), 7.5, 20), rod(at(0.72), at(0.95), 5.5, 16)]), MAT.black, bankG[b], { cyl: c.n });
      add('injector', box(12, 9, 14, ...[0, 0, 0]).rotateZ(-s * 27 * DEG).translate(s * 97, 336, c.z), MAT.yellow, bankG[b], { cyl: c.n });
    }
  }
  const rl = (b) => bankToWorld(b, (b === 1 ? 1 : -1) * RAIL.x, RAIL.y), r1 = rl(1), r2 = rl(2);
  add('fuelPipe', merge([tube([[-150, 210, -330], [-140, 300, -262], [r1[0], r1[1] + 4, -215], [...r1, RAIL.z0 - 2]], 4.5, 34, 12),
    tube([[...r1, RAIL.z1], [r1[0] + 14, r1[1] + 4, 172], [0, r1[1] + 8, 176], [r2[0] - 14, r2[1] + 4, 172], [...r2, RAIL.z1]], 4.5, 34, 12),
    tube([[r2[0], r2[1], -200], [150, 300, -262], [160, 210, -330]], 4, 28, 12)]), MAT.rail, root);
  add('regulator', merge([cylZ(17, -196, -176, ...r2, 28), cylZ(12, -204, -196, ...r2, 24), rod([r2[0], r2[1] + 10, -186], [r2[0], r2[1] + 30, -186], 3.5, 10)]), MAT.dark, root);

  { const [rx, ry] = r1; add('pulsation', merge([cylY(16, ry + 8, ry + 16, rx, 142, 28), cylY(11, ry + 15, ry + 22, rx, 142, 28)]), MAT.dark, root); }

  // ==== ignition ======================================================================================
  const plugGeo = merge([lathe([[0, 5], [1.2, 5], [1.2, 9], [3.2, 12], [4.6, 20], [4.6, 34], [0, 34]], 20)]);
  const plugShell = lathe([[4.8, 8], [6.9, 8], [6.9, 34], [9.6, 35], [9.6, 46], [6.5, 48], [4.7, 48]], 24);
  const strap = merge([box(2.2, 6.4, 2.2, 6, 5.4), box(7, 1.4, 2.4, 2.9, 2.9)]);
  const cer = lathe([[0, 48], [4.6, 48], [4.6, 72], [2, 73], [2, 78], [0, 78]], 20);
  for (const c of CYLS) {
    const G = new THREE.Group(); G.position.set(c.side * HEAD.plug[0], deck - 1, c.z); bankG[c.bank].add(G);
    const d = { cyl: c.n };
    add('plug', plugGeo, MAT.ceramic, G, d); add('plug', merge([plugShell, strap]), MAT.steel, G, d); add('plug', cer, MAT.ceramic, G, d);
    add('coil', merge([cylY(8.6, 76, 166, 0, 0, 24), cylY(10.8, 150, 176, 0, 0, 24), box(30, 24, 46, 0, 188, 4), box(20, 14, 18, 0, 188, 34)]), MAT.black, G, d);
  }
  for (const z of [55, -50]) add('knock', merge([cylY(13, 134, 150, 0, z, 24), hexZ(7, 0, 8).rotateX(-Math.PI / 2).translate(0, 150, z), box(26, 9, 10, 18, 143, z)]), MAT.black, root);
  add('crankSensor', merge([rod([67.5, 0, 185.5], [96, 0, 185.5], 7), box(20, 18, 16, 104, 0, 186)]), MAT.black, root);

  // ==== cooling, belt and accessories =====================================================================
  const wp = new THREE.Group(); wp.position.set(WP.x, WP.y, 0); root.add(wp);
  const vane = (i) => extrude([[12, -1.5], [41, 6], [40, 9], [12, 1.5]], 262, 274).rotateZ(i * 60 * DEG);
  add('waterPump', merge([ringZ(8, 13, 256, 300), cylZ(42, 274, 276, 0, 0, 40), ...[0, 1, 2, 3, 4, 5].map(vane)]), MAT.steel, wp);
  add('waterPump', extrude(new THREE.Shape().absarc(WP.x, WP.y, 50, 0, Math.PI * 2, false), 256, 261, [], 36), MAT.aluDark, root);
  add('waterPump', merge([ringZ(48, 52, 260, 278, WP.x, WP.y, 40)]), MAT.aluDark, root);
  add('waterInlet', merge([tube([[-48, WP.y + 6, 269], [-90, WP.y + 14, 276], [-128, WP.y + 4, 306], [-150, WP.y - 10, 350]], 19, 26, 22), cylZ(26, 272, 286, -110, WP.y + 10, 30)]), MAT.aluDark, root);
  add('waterOutlet', merge([tube([[...bankToWorld(1, 62, 262), 178], [-52, 292, 188], [0, 300, 190], [52, 292, 188], [...bankToWorld(2, -62, 262), 178]], 11, 36, 18)]), MAT.alu, root);
  add('waterOutlet', tube([[0, 300, 190], [0, 330, 204], [4, 362, 250], [30, 372, 300], [70, 372, 350]], 17, 30, 20), MAT.alu, root);

  // Routing from the FJ Cruiser repair manual, EM-7. The belt meets the water
  // pump twice: over the top, and again underneath after the tensioner.
  const wheels = [
    { x: -222, y: 157, r: 60, s: 1, id: 'steering' }, { x: WP.x, y: WP.y, r: WP.r, s: 1, id: 'waterPump' }, { x: 154, y: 212, r: 32, s: -1, id: 'idlerBelt' },
    { x: 284, y: 184, r: 32, s: 1, id: 'alternator' }, { x: 244, y: -8, r: 56, s: 1, id: 'aircon' }, { x: 133, y: -34, r: 32, s: -1, id: 'idlerBelt' },
    { x: 0, y: 0, r: 75, s: 1, id: 'pulley' }, { x: 122, y: 108, r: 36, s: -1, id: 'tensionerBelt' }, { x: WP.x, y: WP.y, r: WP.r, s: 1, id: null },
    { x: -100, y: 80, r: 32, s: -1, id: 'idlerBelt' },
  ];
  const bp = loopPath(wheels);
  add('belt', belt(bp, 266, 288, 5), MAT.rubber, root);
  const marks = new THREE.InstancedMesh(box(7, 5.6, 22.4), MAT.yellow, 9); marks.frustumCulled = false; add('belt', marks, null, root);
  const bm = new THREE.Matrix4(), q = [0, 0, 0];
  ups.push((s) => {
    const off = s.theta * DEG * 75;
    for (let i = 0; i < 9; i++) { bp.at(off + (i / 9) * bp.total, q); bm.makeRotationZ(q[2]); bm.setPosition(q[0], q[1], 277); marks.setMatrixAt(i, bm); }
    marks.instanceMatrix.needsUpdate = true; marks.boundingSphere = null;
  });
  const pulleyGeo = (r) => merge([ringZ(r - 9, r - 2.6, 263, 291, 0, 0, 40), ringZ(10, r - 8, 274, 280, 0, 0, 40), cylZ(10, 258, 296, 0, 0, 20), hexZ(8, 296, 302),
    ...[0, 1, 2].map((i) => rod([12 * Math.cos(i * 120 * DEG), 12 * Math.sin(i * 120 * DEG), 282], [(r - 9) * Math.cos(i * 120 * DEG), (r - 9) * Math.sin(i * 120 * DEG), 282], 4, 8))]);
  for (const w of wheels) {
    if (!w.id || w.id === 'pulley') continue;
    const g = new THREE.Group(); g.position.set(w.x, w.y, 0); root.add(g); add(w.id, pulleyGeo(w.r), MAT.dark, g);
    ups.push((s) => { g.rotation.z = -w.s * s.theta * DEG * (75 / w.r); });
  }
  add('alternator', merge([cylZ(58, 152, 248, 284, 184, 40), cylZ(50, 144, 155, 284, 184, 40), cylZ(20, 246, 260, 284, 184, 24)]), MAT.alu, root);
  add('aircon', merge([cylZ(56, 110, 240, 244, -8, 40), cylZ(48, 237, 260, 244, -8, 36), box(50, 26, 60, 244, 50, 170)]), MAT.aluDark, root);
  add('steering', merge([cylZ(38, 170, 246, -222, 157, 36), cylZ(18, 243, 262, -222, 157, 24), cylY(24, 188, 246, -230, 200, 28)]), MAT.dark, root);
  add('tensionerBelt', merge([rod([122, 108, 257], [96, 142, 257], 12, 20), cylZ(24, 246, 262, 96, 142, 30)]), MAT.alu, root);
  const fan = new THREE.Group(); fan.position.set(WP.x, WP.y, 0); root.add(fan);
  const blade = (i) => { const g = box(150, 3, 46, 128, 0, 0); g.rotateX(0.55); return g.rotateZ(i * (360 / 9) * DEG).translate(0, 0, 352); };
  add('fan', merge([cylZ(56, 312, 338, 0, 0, 36), cylZ(18, 300, 312, 0, 0, 20), ringZ(50, 60, 334, 370), ...Array.from({ length: 9 }, (_, i) => blade(i))]), MAT.black, fan);
  ups.push((s) => { wp.rotation.z = -s.theta * DEG * (75 / WP.r); fan.rotation.z = -s.theta * DEG * (75 / WP.r) * 0.6; });

  return { root, meshes, bankG, crank, jets, chain: prim, belt: bp, update: (s) => { for (const u of ups) u(s); } };
}
