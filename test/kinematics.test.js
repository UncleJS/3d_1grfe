// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/kinematics.js';

const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} != ${b}`);

test('displacement is 3956 cc and compression 10:1', () => {
  near((K.SWEPT * 6) / 1000, 3956, 1);
  near(K.volume(180) / K.volume(0), 10, 1e-9);
});
test('stroke is 95 mm, TDC at 0 and 360, BDC at 180 and 540', () => {
  near(K.pistonY(0) - K.pistonY(180), 95, 1e-9);
  near(K.pistonY(360), K.pistonY(0), 1e-9);
});
test('even firing: 120 deg apart in order 1-2-3-4-5-6', () => {
  const adv = 12; let t = -adv - 1; const seen = [];
  for (let i = 0; i < 12; i++) { const s = K.nextSpark(t, adv); seen.push(s.cyl); if (i) near(s.theta - t, 120, 1e-9); t = s.theta; }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6]);
});
test('a spark happens exactly at the advance angle of its own cylinder', () => {
  for (let t = -800; t < 1600; t += 37.3) {
    const s = K.nextSpark(t, 17.5);
    assert.ok(s.theta > t);
    near(K.cycleAngle(K.CYLS[s.cyl - 1], s.theta), 702.5, 1e-6);
  }
});
test('each crank pin points up its own bore at TDC; pairs are split by 60 deg', () => {
  for (const c of K.CYLS) near(K.mod(K.pinCw(c) + c.tdc - c.bankCw, 360), 0, 1e-9);
  for (const k of [0, 2, 4]) near(K.mod(K.pinCw(K.CYLS[k]) - K.pinCw(K.CYLS[k + 1]), 360), 60, 1e-9);
});
test('valves open and close at the published angles', () => {
  for (const adv of [0, 25, 50]) {
    const e = K.valveEvents(adv);
    for (const [k, o, c] of [['in', e.ivo, e.ivc], ['ex', e.evo, e.evc]]) {
      near(K.valveLift(k, o - 0.5, adv), 0, 1e-9); near(K.valveLift(k, c + 0.5, adv), 0, 1e-9);
      assert.ok(K.valveLift(k, o + 4, adv) > 0); assert.ok(K.valveLift(k, c - 4, adv) > 0);
    }
  }
  assert.deepEqual([K.valveEvents(0).ivo, K.valveEvents(50).ivo], [368, 318]);
  near(K.valveLift('in', K.LOBE_CENTRE.in), 8.218, 1e-6);
});
test('cam lobes are convex, continuous and as tall as the service spec', () => {
  for (const k of ['in', 'ex']) {
    const c = K.CAM[k]; assert.ok(c.noseR > 2, `nose ${c.noseR}`);
    let prev = 0;
    for (let x = -c.half; x <= c.half; x += 0.001) { const h = c.h(x); assert.ok(Math.abs(h - prev) < 0.05); prev = h; }
    near(2 * c.R0 + c.lift, K.SPEC.lobe[k], 1e-9);
  }
});
test('all four valves seal during compression and combustion', () => {
  for (let c = 605; c < 720 + 120; c++) for (const k of ['in', 'ex']) assert.equal(K.valveLift(k, c, 0), 0);
});
test('valves clear the piston (crown pockets are 4 mm deep)', () => {
  for (const adv of [0, 25, 50]) for (let c = 250; c < 480; c++) for (const k of ['in', 'ex']) {
    const g = K.HEAD[k], t = g.tilt * K.DEG;
    const edge = g.face[1] - K.valveLift(k, c, adv) * Math.cos(t) - K.SPEC.valveR[k] * Math.sin(t);
    assert.ok(edge > K.crownY(c) - 4, `${k} adv ${adv} at ${c}: ${edge - K.crownY(c)}`);
  }
});
test('chains are whole numbers of links and cams turn at half crank speed', () => {
  const p = K.primaryChain();
  near(p.path.total / K.SPEC.chainPitch, p.links, 1e-6); assert.equal(p.links % 2, 0);
  assert.ok(p.idlerY > 150.1 && p.idlerY < 259.9, `idler ${p.idlerY}`);
  for (const b of [1, 2]) { const s = K.secondaryChain(b); near(s.path.total / K.SPEC.chainPitch, 44, 1e-6); }
  assert.equal(K.SPEC.teeth.camLarge / K.SPEC.teeth.crank, 2);
});
test('chain path is continuous and rollers sit in tooth gaps on every sprocket', () => {
  const { path } = K.primaryChain(); let prev = path.at(0).slice();
  for (let s = 0.5; s <= path.total; s += 0.5) { const q = path.at(s).slice(); assert.ok(Math.hypot(q[0] - prev[0], q[1] - prev[1]) < 0.51); prev = q; }
  path.wheels.forEach((w, i) => {
    const N = Math.round((2 * Math.PI * w.r) / K.SPEC.chainPitch), g = path.segs[i * 2];
    const k = Math.ceil(g.s0 / K.SPEC.chainPitch), q = path.at(k * K.SPEC.chainPitch);
    const a = Math.atan2(q[1] - w.y, q[0] - w.x), step = (2 * Math.PI) / N;
    const off = K.mod(a - path.gapAngle(i) + step / 2, step) - step / 2;
    near(off, 0, 1e-6, `wheel ${i}`);
  });
});
test('spark advance and VVT stay in range; idle matches the 8-12 deg check', () => {
  for (let r = 650; r <= 5600; r += 50) for (let l = 0; l <= 1; l += 0.1) {
    const a = K.sparkAdvance(r, l), v = K.vvtAdvance(r, l);
    assert.ok(a >= 5 && a <= 40); assert.ok(v >= 0 && v <= 50);
  }
  const idle = K.sparkAdvance(700, 0.05); assert.ok(idle >= 8 && idle <= 12, `idle ${idle}`);
});
test('pressure peaks just after TDC and is plausible at full load', () => {
  const p = K.pressureTable(4000, 1, K.sparkAdvance(4000, 1), K.vvtAdvance(4000, 1));
  let hi = 0; p.forEach((v, i) => { assert.ok(Number.isFinite(v) && v > 0.1, `p[${i}]=${v}`); if (v > p[hi]) hi = i; });
  assert.ok(hi > 5 && hi < 30, `peak at ${hi}`); assert.ok(p[hi] > 40 && p[hi] < 100, `peak ${p[hi]}`);
});
test('ACIS flap closes only at 2200-4100 rpm with the throttle at 60 deg or more', () => {
  assert.equal(K.acisOpen(3000, 1), false); assert.equal(K.acisOpen(3000, 0.6), true);
  assert.equal(K.acisOpen(2100, 1), true); assert.equal(K.acisOpen(4200, 1), true);
});
test('valve open durations are 232 and 236 deg', () => {
  const e = K.valveEvents(17); near(e.ivc - e.ivo, 232, 1e-9); near(e.evc - e.evo, 236, 1e-9);
});
test('nothing is alight between exhaust closing and the spark', () => {
  for (const rpm of [650, 2000, 6000]) for (const load of [0, 0.45, 1]) {
    const adv = K.sparkAdvance(rpm, load);
    for (let a = 362; a <= 720 - adv; a += 0.5) assert.equal(K.chargeBurnt(a, adv, rpm), 0, `${rpm} rpm, ${a} deg`);
    assert.ok(K.chargeBurnt(40, adv, rpm) > 0.5); assert.equal(K.chargeBurnt(300, adv, rpm), 1);
  }
});
