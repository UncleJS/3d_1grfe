// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// Moving markers for oil, fuel, air, exhaust and coolant, plus the translucent
// passages they run in. Marker positions depend only on the crank angle. Their
// speed is exaggerated so the movement shows in slow motion.
import * as THREE from 'three';
import {
  SPEC, DEG, CYLS, MAIN_Z, HEAD, pinCw, bankToWorld, camWorld, cycleAngle, pistonY, inhaled, exhausted, mod, lerp,
  injectionMs, msToDeg, INJECTION_END, clamp,
} from './kinematics.js';
import { spline, tube } from './geo.js';
import { MAT, RAIL, INJ, FILTER, PUMP, WP, portPath, runnerPath, exhaustPath, collectorPath } from './engine.js';
import { FLUID_COLOR } from './combustion.js';

const N = 96, rand = (() => { let s = 777; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

export function buildFlows(engine) {
  const { root, crank, jets, meshes } = engine, sets = new Map(), tubes = [];
  const wb = (c, x, y, z) => { const b = c.bank ?? c, s = b === 1 ? 1 : -1; return [...bankToWorld(b, s * x, y), z]; };

  function add(fluid, pts, { n = 30, v = 0.6, r = 2.2, jitter = 0, parent = root, u = null, frac = null } = {}) {
    const curve = spline(pts, 0.3), tab = new Float32Array((N + 1) * 3), len = curve.getLength();
    for (let i = 0; i <= N; i++) { const p = curve.getPointAt(i / N); tab.set([p.x, p.y, p.z], i * 3); }
    const key = `${fluid}|${parent.uuid}|${r}`;
    if (!sets.has(key)) sets.set(key, { fluid, parent, r, paths: [], count: 0 });
    const set = sets.get(key), off = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = rand() * 6.283, q = jitter * Math.sqrt(rand()); off.set([q * Math.cos(a), (rand() - 0.5) * jitter, q * Math.sin(a)], i * 3); }
    set.paths.push({ tab, len, n, v, off, u, frac, start: set.count }); set.count += n;
  }
  const pipe = (part, pts, r, mat = MAT.oilGlass, parent = root, data = {}) => {
    const m = new THREE.Mesh(tube(spline(pts, 0.3), r, 36, 12), mat); m.renderOrder = 2;
    m.userData = { part, mat, ...data }; parent.add(m); meshes.push(m); tubes.push(m);
  };

  // ==== oil: sump > strainer > pump > filter > gallery > everything ================
  const zp = (PUMP.z0 + PUMP.z1) / 2, F = FILTER;
  for (const x of [-60, -25, 25, 60]) for (const z of [70, -40, -145]) add('oil', [[x, -146, z], [x * 0.7, -168, z * 0.6 - 20], [x * 0.25, -176, -40], [0, -172, -40]], { n: 5, v: 0.22 });
  const suck = [[0, -172, -40], [0, -150, -36], [0, -124, 20], [-14, -104, 120], [-34, -72, 200], [-38, -30, 222], [-34, 6, zp]];
  add('oil', suck, { n: 34, v: 0.7, r: 2.6, jitter: 4 });
  add('oil', Array.from({ length: 9 }, (_, i) => { const a = (185 - i * 23.75) * DEG; return [35.5 * Math.cos(a), 35.5 * Math.sin(a) + 1, zp + 5]; }), { n: 16, v: 0.75, r: 2.6 });
  const press = [[34, 4, zp + 4], [62, 40, 246], [72, 130, 247], [74, 250, 247], [70, 340, 236], [64, 372, 212], [82, 404, 218], [F.x + 26, F.y - 40, F.z]];
  add('oil', press, { n: 46, v: 0.8, r: 2.6, jitter: 3 }); pipe('oilWay', press, 7);
  for (const a of [0, 60, 120, 180, 240, 300]) { const c = Math.cos(a * DEG), s = Math.sin(a * DEG); add('oil', [[F.x + 29 * c, F.y - 36, F.z + 29 * s], [F.x + 29 * c, F.y + 10, F.z + 29 * s], [F.x + 14 * c, F.y + 20, F.z + 14 * s], [F.x, F.y - 30, F.z]], { n: 7, v: 0.5 }); }
  const down = [[F.x - 6, F.y - 46, F.z], [70, 392, 208], [40, 330, 184], [14, 220, 182], [0, 140, 181], [0, 112, 172]];
  add('oil', down, { n: 36, v: 0.8, r: 2.6, jitter: 2.5 }); pipe('oilWay', down, 6);
  const gal = [[0, 112, 174], [0, 112, 60], [0, 112, -60], [0, 112, -170]];
  add('oil', gal, { n: 44, v: 0.75, r: 2.6, jitter: 3 }); pipe('gallery', gal, 6.6);
  for (const z of MAIN_Z) {
    add('oil', [[0, 112, z], [0, 74, z], [0, 40, z]], { n: 9, v: 0.6 }); pipe('oilWay', [[0, 112, z], [0, 74, z], [0, 39, z]], 3.6);
    for (const s of [1, -1]) add('oil', [[0, 38, z], [s * 27, 27, z + 3], [s * 38, 0, z + 6], [s * 27, -27, z + 9], [s * 20, -60, z + 12], [s * 24, -136, z + 14]], { n: 12, v: 0.5, r: 1.8 });
  }
  // inside the crank: main bearing > drilling > rod bearing, turning with it
  const mainFor = [0, 1, 1, 2, 2, 3];
  CYLS.forEach((c, i) => {
    const a = pinCw(c) * DEG, px = SPEC.R * Math.sin(a), py = SPEC.R * Math.cos(a), z = MAIN_Z[mainFor[i]], e = c.z > z ? 1 : -1;
    const p = [[-px * 0.6, -py * 0.6, z], [px * 0.2, py * 0.2, z], [px * 0.85, py * 0.85, c.z + e * 2], [px * 1.58, py * 1.58, c.z]];
    add('oil', p, { n: 12, v: 0.5, r: 1.8, parent: crank }); pipe('crankOil', p, 3, MAT.oilGlass, crank);
    for (const s of [1, -1]) add('oil', Array.from({ length: 7 }, (_, k) => { const q = a + s * k * 28 * DEG; return [px + 28.6 * Math.sin(q), py + 28.6 * Math.cos(q), c.z + (k - 3) * 1.6]; }), { n: 8, v: 0.4, r: 1.8, parent: crank });
  });
  // heads: riser, cam bearings, VVT-i, returns
  for (const b of [1, 2]) {
    const s = b === 1 ? 1 : -1, ci = HEAD.in.cam, ce = HEAD.ex.cam;
    const rise = [[0, 112, 168], wb(b, 40, 170, 171), wb(b, 50, 250, 171), wb(b, 60, 330, 171), wb(b, ci[0], ci[1], 168)];
    add('oil', rise, { n: 26, v: 0.65 }); pipe('oilWay', rise, 3.6);
    const cross = [wb(b, 60, 332, 171), wb(b, 0, 344, 172), wb(b, -50, 346, 171), wb(b, ce[0], ce[1], 168)];
    add('oil', cross, { n: 14, v: 0.6 }); pipe('oilWay', cross, 3.2);
    for (const k of [ci, ce]) { const g = [wb(b, ...k, 168), wb(b, ...k, 20), wb(b, ...k, -160)]; add('oil', g, { n: 34, v: 0.6 }); pipe('oilWay', g, 3.4); }
    { const [ix, iy] = camWorld(b, 'in'), [ex, ey] = camWorld(b, 'ex'), t = [wb(b, 0, 344, 172), wb(b, 0, 352, 184), [(ix + ex) / 2, (iy + ey) / 2, 195]]; add('oil', t, { n: 6, v: 0.45 }); pipe('oilWay', t, 2.6); }
    const [vx, vy] = camWorld(b, 'in'), oc = bankToWorld(b, s * 20, 402);
    const v = [wb(b, 60, 330, 171), wb(b, 66, 392, 176), [oc[0], oc[1] + 22, 190], [oc[0], oc[1] + 10, 226], [vx, vy + 8, 244], [vx, vy, 228]];
    add('oil', v, { n: 18, v: 0.55 }); pipe('oilWay', v, 3);
    for (const q of [0, 90, 180, 270]) add('oil', [[vx, vy, 230], [vx + 20 * Math.cos(q * DEG), vy + 20 * Math.sin(q * DEG), 230], [vx + 34 * Math.cos((q + 24) * DEG), vy + 34 * Math.sin((q + 24) * DEG), 230]], { n: 4, v: 0.25, r: 1.8 });
    for (const c of CYLS.filter((x) => x.bank === b)) {
      for (const [kx, g] of [[1, HEAD.in], [-1, HEAD.ex]]) for (const q of [1, -1]) add('oil', [wb(b, g.cam[0] + kx * 18, g.cam[1], c.z + q * g.z), wb(b, g.cam[0] + kx * 21, g.cam[1] - 24, c.z + q * g.z), wb(b, g.cam[0] + kx * 20, 351, c.z + q * g.z)], { n: 4, v: 0.18, r: 1.6 });
      const ret = [wb(b, -40, 352, c.z + 48), wb(b, -78, 342, c.z + 48), wb(b, -74, 250, c.z + 50), wb(b, -66, 120, c.z + 50), [-s * 100, 0, c.z + 50], [-s * 92, -100, c.z + 46], [-s * 66, -137, c.z + 40]];
      add('oil', ret, { n: 20, v: 0.42 }); pipe('oilWay', ret.slice(0, 5), 4.6);
    }
  }
  // chain tensioner and chain jet
  const ten = [[0, 112, 176], [-60, 150, 184], [-116, 216, 194], [-152, 238, 206]];
  add('oil', ten, { n: 16, v: 0.55 }); pipe('oilWay', ten, 3);
  add('oil', [[0, 112, 178], [14, 80, 196], [26, 34, 212], [20, -40, 214], [10, -100, 190], [0, -137, 120]], { n: 18, v: 0.55, r: 1.8, jitter: 2 });
  add('oil', [[-150, 330, 212], [-130, 230, 215], [-90, 120, 212], [-60, 0, 205], [-40, -100, 170], [-30, -137, 120]], { n: 16, v: 0.45, r: 1.8, jitter: 5 });
  add('oil', [[150, 330, 212], [120, 230, 215], [80, 120, 212], [50, 0, 205], [40, -100, 170], [30, -137, 120]], { n: 16, v: 0.45, r: 1.8, jitter: 5 });

  // ==== coolant: pump > jackets (front to back) > heads (back to front) > outlet =====
  const bead = (b, side, y) => { const cs = CYLS.filter((c) => c.bank === b), p = []; for (const c of cs) for (const d of [44, 24, 0, -24, -44]) p.push(wb(b, side * Math.sqrt(57.5 ** 2 - d * d), y, c.z + d)); return p; };
  for (const b of [1, 2]) for (const side of [1, -1]) {
    const y = side > 0 ? 205 : 185, j = bead(b, side, y), back = j[j.length - 1][2], hx = side > 0 ? 64 : -66;
    add('coolant', [[WP.x, WP.y, 266], [(b === 1 ? -1 : 1) * 44, WP.y - 14, 258], wb(b, side * 40, y - 10, 186), ...j, wb(b, side * 50, 240, back - 4), wb(b, hx, 256, back + 2), wb(b, hx, 256, 0), wb(b, hx, 256, 172),
      ...(side > 0 ? [[(b === 1 ? -1 : 1) * 50, 292, 188]] : [wb(b, -20, 262, 184), wb(b, 62, 262, 184)]), [0, 300, 190], [0, 330, 204], [4, 362, 250], [30, 372, 300], [70, 372, 350]], { n: 90, v: 0.55, r: 2.4, jitter: 2.5 });
  }
  add('coolant', [[-150, WP.y - 10, 350], [-128, WP.y + 4, 306], [-90, WP.y + 14, 276], [-48, WP.y + 6, 269], [0, WP.y, 268]], { n: 34, v: 0.8, r: 2.4, jitter: 9 });

  // ==== fuel ==========================================================================
  const rp = (b) => bankToWorld(b, (b === 1 ? 1 : -1) * RAIL.x, RAIL.y), r1 = rp(1), r2 = rp(2);
  add('fuel', [[-150, 210, -330], [-140, 300, -262], [r1[0], r1[1] + 4, -215], [...r1, RAIL.z0], [...r1, 0], [...r1, RAIL.z1], [r1[0] + 14, r1[1] + 4, 172], [0, r1[1] + 8, 176], [r2[0] - 14, r2[1] + 4, 172], [...r2, RAIL.z1], [...r2, 0], [...r2, -190], [150, 300, -262], [160, 210, -330]], { n: 120, v: 0.4, r: 2.6, jitter: 1.5 });
  const injected = (c, s) => { const dur = msToDeg(injectionMs(s.load), s.rpm), t = s.theta - c.tdc - (INJECTION_END - dur); return Math.floor(t / 720) + clamp(mod(t, 720) / dur); };
  for (const c of CYLS) add('fuel', [wb(c, RAIL.x, RAIL.y, c.z), wb(c, ...INJ.top, c.z), wb(c, ...INJ.tip, c.z)], { n: 9, r: 1.9, u: (s) => injected(c, s) * 0.8 });

  // ==== air and exhaust =================================================================
  const drawn = (c, s) => Math.floor((s.theta - c.tdc) / 720) + inhaled(cycleAngle(c, s.theta), s.vvt);
  const blown = (c, s) => Math.floor((s.theta - c.tdc) / 720) + exhausted(cycleAngle(c, s.theta));
  const some = (s) => 0.35 + 0.65 * s.load;
  add('air', [[-80, 500, 340], [-30, 486, 300], [-8, 474, 250], [-8, 472, 200], [-8, 472, 150], [-20, 472, 60], [10, 472, -50], [-16, 472, -150]], { n: 170, v: 0.8, r: 2.4, jitter: 27, frac: some });
  for (const c of CYLS) {
    const run = runnerPath(c).reverse();
    for (const q of [1, -1]) {
      const port = portPath('in', q).reverse().map(([x, y, z]) => wb(c, x, y, c.z + z));
      add('air', [[run[0][0], 470, c.z + 14 * q], ...run.map(([x, y, z]) => [x, y, z + 6 * q]), ...port], { n: 34, r: 2.1, jitter: 6, u: (s) => drawn(c, s) * 0.55, frac: some });
      const ex = exhaustPath(c);
      add('burnt', [...portPath('ex', q).map(([x, y, z]) => wb(c, x, y, c.z + z)), ...ex.map(([x, y, z]) => [x, y, z + 4 * q])], { n: 30, r: 2.1, jitter: 6, u: (s) => blown(c, s) * 0.6, frac: some });
    }
  }
  for (const s of [1, -1]) add('burnt', collectorPath(s), { n: 90, v: 1.1, r: 2.4, jitter: 17, frac: some });

  // ==== instanced markers ================================================================
  const solids = {}, ghosts = {};
  for (const [k, col] of Object.entries(FLUID_COLOR)) {
    solids[k] = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, roughness: 0.35 });
    ghosts[k] = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false });
  }
  const all = [...sets.values()];
  for (const s of all) {
    const g = new THREE.IcosahedronGeometry(s.r, 1);
    s.mesh = new THREE.InstancedMesh(g, solids[s.fluid], s.count); s.ghost = new THREE.InstancedMesh(g, ghosts[s.fluid], s.count);
    s.ghost.instanceMatrix = s.mesh.instanceMatrix; s.mesh.instanceMatrix.array.fill(0);
    s.mesh.frustumCulled = s.ghost.frustumCulled = false; s.ghost.renderOrder = 9; s.parent.add(s.mesh, s.ghost);
  }
  // piston oil jets have a moving target, so they get their own set
  const JN = 16, jm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.5, 1), solids.oil, 6 * JN), jg = new THREE.InstancedMesh(jm.geometry, ghosts.oil, 6 * JN);
  jg.instanceMatrix = jm.instanceMatrix; jm.frustumCulled = jg.frustumCulled = false; jg.renderOrder = 9; jm.instanceMatrix.array.fill(0); root.add(jm, jg);
  CYLS.forEach((c, i) => pipe('oilWay', [[0, 112, (c.z + CYLS[i ^ 1].z) / 2], [0, 97, (c.z + CYLS[i ^ 1].z) / 2]], 3, MAT.oilGlass, root, { cyl: c.n }));

  function update(s, show) {
    for (const f of all) {
      f.mesh.visible = !!show[f.fluid]; f.ghost.visible = f.mesh.visible && show.through;
      if (!f.mesh.visible) continue;
      const e = f.mesh.instanceMatrix.array;
      for (const p of f.paths) {
        const base = p.u ? p.u(s) : (s.theta * p.v) / p.len, live = p.frac ? p.frac(s) * p.n : p.n;
        for (let i = 0; i < p.n; i++) {
          const o = (p.start + i) * 16;
          if (((i * 7) % p.n) >= live) { e[o] = e[o + 5] = e[o + 10] = 0; continue; }
          const t = mod(i / p.n + base, 1), g = t * N, k = Math.min(N - 1, g | 0), q = g - k, a = k * 3, tb = p.tab;
          const edge = Math.min(1, t * 25, (1 - t) * 25);
          e[o] = e[o + 5] = e[o + 10] = edge; e[o + 15] = 1;
          e[o + 12] = lerp(tb[a], tb[a + 3], q) + p.off[i * 3]; e[o + 13] = lerp(tb[a + 1], tb[a + 4], q) + p.off[i * 3 + 1]; e[o + 14] = lerp(tb[a + 2], tb[a + 5], q) + p.off[i * 3 + 2];
        }
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    }
    jm.visible = !!show.oil; jg.visible = jm.visible && show.through;
    const e = jm.instanceMatrix.array;
    CYLS.forEach((c, k) => {
      const [x0, y0, z0] = jets[k], z1 = lerp(c.z, z0, 0.6), y = pistonY(cycleAngle(c, s.theta)) + 18, [x1, y1] = bankToWorld(c.bank, c.side * 22, y);
      for (let i = 0; i < JN; i++) {
        const o = (k * JN + i) * 16, t = mod(i / JN + s.theta * 0.0045, 1), up = Math.min(1, t / 0.7), fan = up * 5 * Math.sin(i * 2.4), fall = Math.max(0, t - 0.7) / 0.3;
        e[o] = e[o + 5] = e[o + 10] = 1 - fall * 0.8; e[o + 15] = 1;
        e[o + 12] = lerp(x0, x1, up) + fall * 14 * Math.sin(i * 2.4); e[o + 13] = lerp(y0, y1, up) - fall * fall * 34; e[o + 14] = lerp(z0, z1, up) + fan + fall * 10 * Math.cos(i * 1.7);
      }
    });
    jm.instanceMatrix.needsUpdate = true;
  }
  return { update, tubes };
}
