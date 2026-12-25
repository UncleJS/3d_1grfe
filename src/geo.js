// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// Geometry helpers. Everything returns closed (manifold) solids unless noted,
// so a cut through a part shows a filled section.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { ADDITION, SUBTRACTION, Brush, Evaluator } from 'three-bvh-csg';
import { SPEC } from './kinematics.js';

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** drop everything but position/normal and un-index, so any two solids can combine */
export function plain(g) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  out.clearGroups();
  return out;
}
export const merge = (list) => mergeGeometries(list.map(plain), false);
export const mirrorX = (g) => {
  const m = plain(g.clone()), p = m.attributes.position, n = m.attributes.normal;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); n.setX(i, -n.getX(i)); }
  for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) {
    const t = [a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)];
    a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, ...t);
  }
  return m;
};

const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal'];
evaluator.useGroups = false;
const brush = (g) => { const b = new Brush(plain(g)); b.updateMatrixWorld(true); return b; };
/** base + adds - subs. Solids inside one list entry must not overlap each other. */
export function carve(base, subs, adds = []) {
  let cur = brush(base);
  for (const g of adds) cur = evaluator.evaluate(cur, brush(g), ADDITION);
  for (const g of subs) cur = evaluator.evaluate(cur, brush(g), SUBTRACTION);
  return plain(cur.geometry);
}

export const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** cylinder along z */
export const cylZ = (r, z0, z1, x = 0, y = 0, seg = 40, r2 = r) =>
  new THREE.CylinderGeometry(r2, r, Math.abs(z1 - z0), seg).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
/** cylinder along y */
export const cylY = (r, y0, y1, x = 0, z = 0, seg = 40, rTop = r) =>
  new THREE.CylinderGeometry(rTop, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z);
/** cylinder between two points */
export function rod(a, b, r, seg = 16, r2 = r) {
  const A = V3(...a), B = V3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r2, r, len, seg).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize()));
  return g.translate(A.x, A.y, A.z);
}
/** solid of revolution from an [r,y] outline, listed in either direction */
export function lathe(pts, seg = 48) {
  const up = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) > 0;
  const list = (up ? pts : [...pts].reverse()).map((p) => new THREE.Vector2(p[0], p[1])), a = list[0], b = list[list.length - 1];
  if (a.x > 1e-6 || b.x > 1e-6) if (!a.equals(b)) list.push(a.clone());     // hollow section: close the outline
  return toCreasedNormals(plain(new THREE.LatheGeometry(list, seg)), 0.6);
}
/** extrude an [x,y] outline from z0 to z1 */
export function extrude(pts, z0, z1, holes = [], curveSegments = 24) {
  const shape = pts instanceof THREE.Shape ? pts : new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
  for (const h of holes) shape.holes.push(h instanceof THREE.Path ? h : new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
  return toCreasedNormals(plain(new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments })), 0.55).translate(0, 0, z0);
}
export const circle = (r, x = 0, y = 0) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true);
export function ringZ(rIn, rOut, z0, z1, x = 0, y = 0, seg = 32) {
  const s = new THREE.Shape().absarc(x, y, rOut, 0, Math.PI * 2, false);
  return extrude(s, z0, z1, [circle(rIn, x, y)], seg);
}
export const ringY = (rIn, rOut, y0, y1, x = 0, z = 0, seg = 40) =>
  ringZ(rIn, rOut, -y1, -y0, 0, 0, seg).rotateX(Math.PI / 2).translate(x, 0, z);
/** move every edge of a closed outline inward (positive d) */
export function inset(pts, d) {
  const n = pts.length; let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const s = Math.sign(area);
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]];
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    const n1 = [(-u[1] / lu) * s, (u[0] / lu) * s], n2 = [(-v[1] / lv) * s, (v[0] / lv) * s];
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

export const spline = (pts, tension = 0.5) =>
  new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V3(...p))), false, 'catmullrom', tension);
/** capped tube along a curve; r may be a number or t => radius */
export function tube(curve, r, seg = 24, rad = 16, squash = 1) {
  const c = Array.isArray(curve) ? spline(curve) : curve;
  const f = c.computeFrenetFrames(seg, false), P = [], pos = [], nor = [];
  const R = typeof r === 'function' ? r : () => r;
  for (let i = 0; i <= seg; i++) {
    const p = c.getPointAt(i / seg), rr = R(i / seg), row = [];
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a) * squash;
      const n = f.normals[i].clone().multiplyScalar(ca).addScaledVector(f.binormals[i], sa);
      row.push([p.clone().addScaledVector(n, rr), n.clone().normalize()]);
    }
    P.push(row);
  }
  const push = (v, n) => { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const k = (j + 1) % rad, a = P[i][j], b = P[i + 1][j], c2 = P[i + 1][k], d = P[i][k];
    for (const q of [a, d, b, b, d, c2]) push(q[0], q[1]);
  }
  const a = c.getPointAt(0), b = c.getPointAt(1), ta = f.tangents[0].clone().negate(), tb = f.tangents[seg];
  for (let j = 0; j < rad; j++) {
    const k = (j + 1) % rad;
    push(a, ta); push(P[0][k][0], ta); push(P[0][j][0], ta);
    push(b, tb); push(P[seg][j][0], tb); push(P[seg][k][0], tb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return outward(g);
}
/** flip the winding if a solid came out inside-out */
export function outward(g) {
  const p = g.attributes.position; let vol = 0;
  const a = V3(), b = V3(), c = V3();
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); vol += a.dot(b.cross(c)); }
  if (vol < 0) for (const at of [p, g.attributes.normal]) for (let i = 0; i < p.count; i += 3) {
    const t = [at.getX(i + 1), at.getY(i + 1), at.getZ(i + 1)];
    at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2)); at.setXYZ(i + 2, ...t);
  }
  return g;
}

class Helix extends THREE.Curve {
  constructor(r, h, turns) { super(); Object.assign(this, { r, h, turns }); }
  getPoint(t, o = V3()) { const a = t * this.turns * Math.PI * 2; return o.set(this.r * Math.cos(a), this.h * t, this.r * Math.sin(a)); }
}
export const spring = (r, h, turns, wire) =>
  plain(new THREE.TubeGeometry(new Helix(r, h, turns), Math.round(turns * 16), wire, 6, false));

/** chain sprocket with a tooth GAP centred on math angle 0 */
export function sprocket(teeth, z0, z1, bore, hub = []) {
  const rp = SPEC.chainPitch / (2 * Math.sin(Math.PI / teeth)), pts = [];
  const prof = [[-0.5, 2.7], [-0.4, 2.5], [-0.27, -1.6], [-0.12, -3], [0, -3.2], [0.12, -3], [0.27, -1.6], [0.4, 2.5]];
  for (let k = 0; k < teeth; k++) for (const [f, d] of prof) {
    const a = ((k + f) / teeth) * Math.PI * 2; pts.push([(rp + d) * Math.cos(a), (rp + d) * Math.sin(a)]);
  }
  return merge([extrude(pts, z0, z1, [circle(bore)]), ...hub]);
}
/** plain toothed wheel (ring gear, sensor rotor); missing = teeth left out */
export function toothed(n, rRoot, rTip, z0, z1, bore, missing = 0) {
  const pts = [];
  for (let k = 0; k < n; k++) for (const [f, r] of [[0, rRoot], [0.22, rRoot], [0.3, k >= n - missing ? rRoot : rTip], [0.7, k >= n - missing ? rRoot : rTip], [0.78, rRoot]]) {
    const a = ((k + f) / n) * Math.PI * 2; pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return extrude(pts, z0, z1, [circle(bore)]);
}
/** cam lobe, nose pointing at +y */
export function lobe(cam, z0, z1) {
  const pts = [], N = 120;
  for (let i = 0; i < N; i++) {
    const a = -Math.PI + (i / N) * Math.PI * 2, r = cam.R0 + cam.h(a), d = cam.dh(a);
    pts.push([r * Math.sin(a) + d * Math.cos(a), r * Math.cos(a) - d * Math.sin(a)]);
  }
  return extrude(pts.reverse(), z0, z1);
}
/** ribbon running round a loopPath */
export function belt(path, z0, z1, thick) {
  const out = [], inn = [], q = [0, 0, 0], N = 260;
  for (let i = 0; i < N; i++) {
    path.at((i / N) * path.total, q);
    const nx = Math.sin(q[2]), ny = -Math.cos(q[2]);
    inn.push([q[0] + (nx * thick) / 2, q[1] + (ny * thick) / 2]); out.push([q[0] - (nx * thick) / 2, q[1] - (ny * thick) / 2]);
  }
  return extrude(out, z0, z1, [inn]);
}
export const hexZ = (r, z0, z1, x = 0, y = 0) => cylZ(r, z0, z1, x, y, 6);
