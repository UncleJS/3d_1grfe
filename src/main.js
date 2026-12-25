// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import {
  SPEC, DEG, CYLS, bankToWorld, cycleAngle, strokeName, describeAngle, pistonY, valveLift, sparkAdvance, vvtAdvance, acisOpen,
  pressureTable, nextSpark, msToDeg, degToMs, injectionMs, INJECTION_END, burnFraction, mod, lerp, clamp, throttleAngle,
} from './kinematics.js';
import { buildEngine, MAT } from './engine.js';
import { buildCombustion, FLUID_COLOR } from './combustion.js';
import { buildFlows } from './flows.js';
import { createChart, LEGEND } from './timingChart.js';
import { PARTS, LAYERS, FLUIDS } from './parts.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = { theta: 250, rpm: 2000, load: 0.45, scale: 0.01, adv: 0, vvt: 0, acis: 1, playing: !calm, hold: false };
const show = { oil: true, fuel: true, air: true, burnt: true, coolant: true, through: true, gas: true, spark: true };
const NOTHING = {}, SPARK_ONLY = { spark: true };   // what fluids show while one part is isolated
const view = { housing: 'cutaway', cut: 'both', slice: 142, off: new Set(['fan']), isolate: null };

// ---- scene ----------------------------------------------------------------------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.localClippingEnabled = true;
const scene = new THREE.Scene();
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.5;
const key = new THREE.DirectionalLight(0xfff4e6, 1.25); key.position.set(5, 9, 7);
const fill = new THREE.DirectionalLight(0xcfe2ff, 0.5); fill.position.set(-7, 3, 4);
const back = new THREE.DirectionalLight(0xffffff, 0.5); back.position.set(0, 4, -9); scene.add(key, fill, back);
const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, zoomToCursor: true, minDistance: 0.25, maxDistance: 26, screenSpacePanning: true });

let engine, comb, flows, chart, pressure = new Float64Array(720), pKey = '';
const S = 0.01, OY = -1.55;                       // mm to scene units; vertical offset
const world = (x, y, z) => new THREE.Vector3(x * S, y * S + OY, z * S);

// ---- cutaway planes ---------------------------------------------------------------------
const plane = (nx, ny, nz, px = 0, py = 0, pz = 0) => new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(nx, ny, nz).normalize(), world(px, py, pz));
const cos = Math.cos(30 * DEG), sin = Math.sin(30 * DEG);
const PL = { b1: plane(cos, sin, 0), b2: plane(-cos, sin, 0), cover: plane(0, 0, -1, 0, 0, 200), pan: plane(-1, 0, 0), slice: plane(0, 0, -1, 0, 0, 142) };
const mats = new Map();
function variant(mat, tag, tweak) {
  const k = `${mat.uuid}|${tag}`;
  if (!mats.has(k)) { const c = mat.clone(); c.onBeforeCompile = mat.onBeforeCompile; c.customProgramCacheKey = mat.customProgramCacheKey; c.userData = { base: mat }; tweak(c); mats.set(k, c); }
  return mats.get(k);
}
function clipFor(tag) {
  if (view.housing !== 'cutaway' || view.cut === 'slice') return [];
  const one = view.cut !== 'bank2', two = view.cut !== 'bank1';
  switch (tag) {
    case 'b1': return one ? [PL.b1] : [];
    case 'b2': return two ? [PL.b2] : [];
    case 'block': return [...(one ? [PL.b1] : []), ...(two ? [PL.b2] : [])];
    case 'cover': return [PL.cover];
    case 'pan': return [PL.pan];
    default: return [];
  }
}
function applyView() {
  for (const m of engine.meshes) {
    const d = m.userData, layer = PARTS[d.part].g; let mat = d.mat, vis = !(layer && view.off.has(layer));
    const casting = d.alt === 'ghost';
    if (casting) {
      if (view.housing === 'off') vis = false;
      else if (view.housing === 'xray') mat = MAT.ghost;
    }
    if (d.alt === 'glass' && view.housing === 'solid') mat = d.solidMat;
    if (d.part === 'jacket') vis = vis && show.coolant && view.housing !== 'solid';
    if (d.part === 'chamber') vis = view.housing !== 'solid' && (show.gas || !view.off.has('castings'));
    if ((mat === MAT.oilGlass) && !show.oil) vis = false;
    if (d.clip && mat !== MAT.ghost) { const planes = clipFor(d.clip); if (planes.length) { const tag = `${d.clip}:${view.cut}`; mat = variant(mat, tag, (c) => { c.clippingPlanes = planes; }); } }
    if (view.isolate && d.part !== view.isolate) vis = false;
    if (view.isolate === d.part) vis = true;
    d.now = mat; d.solidNow = mat !== MAT.ghost && d.part !== 'jacket'; m.visible = vis; m.material = mat;
  }
  hot.part && paint(hot, true);
  renderer.clippingPlanes = view.housing === 'cutaway' && view.cut === 'slice' ? [PL.slice] : [];
  $('cutOpts').hidden = view.housing !== 'cutaway'; $('sliceRow').hidden = view.cut !== 'slice';
}

// ---- pointing at parts --------------------------------------------------------------------
let hot = { part: null, cyl: null }, pinned = null;
const same = (m, h) => m.userData.part === h.part && (h.cyl == null || m.userData.cyl == null || m.userData.cyl === h.cyl) && (h.bank == null || m.userData.bank == null || m.userData.bank === h.bank);
function paint(h, on) {
  if (!h.part) return;
  for (const m of engine.meshes) if (same(m, h)) {
    const d = m.userData; if (!d.now || d.part === 'chamber') continue;
    m.material = on ? variant(d.now, 'hot', (c) => { c.clippingPlanes = d.now.clippingPlanes; if (c.emissive) { c.emissive.set(0xff6a3d); c.emissiveIntensity = 0.26; } if (c.transparent) c.opacity = Math.min(0.75, c.opacity * 2.4); }) : d.now;
  }
}
function setHot(h) {
  if (h.part === hot.part && h.cyl === hot.cyl && h.bank === hot.bank) return;
  paint(hot, false); hot = h; paint(hot, true);
}
const ray = new THREE.Raycaster(); ray.firstHitOnly = false;
const mouse = new THREE.Vector2(), pt = { x: 0, y: 0, inside: false, down: false, moved: 0 };
// parts seen through a duct or the gas, and what they may be seen through
const INSIDE = { acis: ['plenum', 'hose'], throttlePlate: ['hose', 'plenum'], valveIn: ['chamber', 'runner'], valveEx: ['chamber', 'exManifold'], plug: ['chamber'] };
function pick() {
  const r = canvas.getBoundingClientRect(); mouse.set(((pt.x - r.left) / r.width) * 2 - 1, -((pt.y - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, camera);
  let soft = null, thru = null;                    // thru: glass duct or chamber in front
  for (const h of ray.intersectObjects(engine.meshes.filter((m) => m.visible), false)) {
    const planes = [...(h.object.userData.now?.clippingPlanes ?? []), ...renderer.clippingPlanes];
    if (planes.some((p) => p.distanceToPoint(h.point) < -1e-5)) continue;
    const d = h.object.userData;
    if (!d.solidNow) { soft ??= h; continue; }
    if (d.part === 'chamber' || d.alt === 'glass' && d.now.transparent) { thru ??= h; continue; }
    if (!thru) return h;
    const f = thru.object.userData;
    return INSIDE[d.part]?.includes(f.part) && (f.part !== 'chamber' || f.cyl === d.cyl) ? h : thru;
  }
  return thru ?? soft;
}
const holder = (d) => ({ part: d.part, cyl: d.cyl ?? null, bank: d.bank ?? null });
function liveLine(d) {
  const out = [], c = d.cyl && CYLS[d.cyl - 1];
  if (c) out.push(`Cylinder ${c.n}`); else if (d.bank) out.push(d.bank === 1 ? 'Right bank (1-3-5)' : 'Left bank (2-4-6)');
  if (c) {
    const a = cycleAngle(c, state.theta);
    if (['piston', 'chamber', 'rod', 'liner'].includes(d.part)) out.push(`${strokeName(a).toLowerCase()} stroke`);
    if (d.kind && d.part !== 'valveSeat' && d.part !== 'valveGuide') { const l = valveLift(d.kind, a, state.vvt); out.push(l > 0.01 ? `open ${l.toFixed(1)} mm` : 'closed'); }
    if (['plug', 'coil'].includes(d.part)) { const till = mod(720 - state.adv - a, 720); out.push(sparkAge(c) < flashLen() ? 'firing now' : `fires in ${till.toFixed(0)}°`); }
    if (d.part === 'injector') out.push(injecting(a) ? 'spraying' : 'closed');
  }
  if (d.part === 'acis') out.push(state.acis > 0.5 ? 'open' : 'closed');
  if (d.part === 'vvt') out.push(`${state.vvt.toFixed(0)}° advanced`);
  if (d.part === 'throttlePlate') out.push(`open ${throttleAngle(state.load).toFixed(0)}°`);
  return out.join(', ');
}
const sparkAge = (c) => mod(cycleAngle(c, state.theta) - (720 - state.adv) + 1e-4, 720);
const flashLen = () => Math.max(9, msToDeg(1.6, state.rpm));
const injecting = (a) => mod(INJECTION_END - a, 720) < msToDeg(injectionMs(state.load), state.rpm);
const tip = $('tip');
let tipKey = '';
function hover() {
  if (!pt.inside || pt.down) { if (!tip.hidden) { tip.hidden = true; } if (!pinned) setHot({ part: null }); else setHot(pinned); canvas.classList.remove('over'); return; }
  const h = pick(); canvas.classList.toggle('over', !!h);
  if (!h) { tip.hidden = true; setHot(pinned ?? { part: null }); return; }
  const d = h.object.userData, p = PARTS[d.part]; setHot(holder(d));
  const k = d.part + d.cyl; if (k !== tipKey) { tipKey = k; tip.firstElementChild.textContent = p.n; tip.lastElementChild.textContent = p.f; }
  tip.children[1].textContent = liveLine(d); tip.hidden = false;
  const box = canvas.getBoundingClientRect(), w = tip.offsetWidth, th = tip.offsetHeight, dockH = $('timing').closest('.dock').offsetHeight;
  let x = pt.x - box.left + 18, y = pt.y - box.top + 18;
  if (x + w > box.width - 8) x -= w + 34; if (y + th > box.height - dockH - 8) y -= th + 34;
  tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
}
canvas.addEventListener('pointermove', (e) => { pt.x = e.clientX; pt.y = e.clientY; pt.inside = true; if (pt.down) pt.moved += Math.abs(e.movementX) + Math.abs(e.movementY); });
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') pt.inside = false; });   // touch sends this after every tap
addEventListener('pointercancel', () => { pt.down = pt.inside = false; canvas.classList.remove('dragging'); });
canvas.addEventListener('pointerdown', (e) => { pt.x = e.clientX; pt.y = e.clientY; pt.down = true; pt.moved = 0; canvas.classList.add('dragging'); });
addEventListener('pointerup', (e) => {
  if (!pt.down) return; pt.down = false; canvas.classList.remove('dragging');
  if (pt.moved < 6 && e.target === canvas && engine) { const h = pick(); select(h ? holder(h.object.userData) : null); pt.inside = e.pointerType === 'mouse' || !!h; }
  else if (e.pointerType === 'touch') pt.inside = false;
});
canvas.addEventListener('dblclick', () => { const h = pick(); if (h) focusPart(holder(h.object.userData)); });

function select(h) {
  pinned = h; const box = $('info'); box.replaceChildren(); $('find').value = h?.part && PARTS[h.part].g ? h.part : '';
  if (!h) { if (view.isolate) { view.isolate = null; applyView(); } const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Point at any part to see its name and job. Click it to keep it here.'; box.append(p); setHot({ part: null }); return; }
  setHot(h); const p = PARTS[h.part], el = (t, x, c) => { const e = document.createElement(t); e.textContent = x; if (c) e.className = c; box.append(e); return e; };
  el('h3', p.n); el('p', p.f); if (p.d) el('p', p.d, 'muted');
  const acts = el('div', '', 'acts'), btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = t; b.addEventListener('click', () => f(b)); acts.append(b); };
  btn('Zoom to it', () => focusPart(h));
  if (p.g) btn(view.isolate ? 'Show everything' : 'Show only this', (b) => { view.isolate = view.isolate ? null : h.part; b.textContent = view.isolate ? 'Show everything' : 'Show only this'; applyView(); });
  btn('Clear', () => select(null));
}

// ---- camera ------------------------------------------------------------------------------------
let fly = null;
function flyTo(pos, target) {
  if (calm) { camera.position.copy(pos); controls.target.copy(target); return; }
  fly = { p0: camera.position.clone(), t0: controls.target.clone(), pos, target, t: 0 };
}
let inside = false;                    // looking into a cylinder: follow the ignition
controls.addEventListener('start', () => { fly = null; inside = false; });
// Panels cover the sides and the dock the bottom, so frame for the free area.
const VIEWS = {
  Overview: [[-11.8, 4.8, 8.4], [-0.1, 0.35, 0]], Front: [[0, 1.2, 14.5], [0, 0.4, 0]], Rear: [[0, 1.6, -14.5], [0, 0.4, 0]],
  'Left side': [[14.5, 1.6, 0.01], [0, 0.4, 0]], 'Right side': [[-14.5, 1.6, 0.01], [0, 0.4, 0]], Top: [[0, 14, 0.9], [0, 0, 0]], Below: [[-9.4, -7.6, 6.4], [-0.2, -0.1, 0]],
  'Timing chain': [[1.4, 1.2, 11.8], [0, 0.35, 2.1], ['belt', 'cooling', 'fan']], Valves: [[-8.6, 3.0, 2.2], [-2.0, 1.45, 0]], 'Oil pump': [[1.7, -0.5, 5.8], [0, -1.45, 2.0], ['belt', 'cooling', 'fan']],
};
let hidByView = [];                     // layers a view switched off, put back by the next view
const setLayer = (k, on) => { if (on) view.off.delete(k); else view.off.add(k); $(`la-${k}`).checked = on; };
const goView = (n) => { inside = false;
  for (const k of hidByView) setLayer(k, true);
  hidByView = (VIEWS[n][2] ?? []).filter((k) => !view.off.has(k)); for (const k of hidByView) setLayer(k, false); applyView();
  flyTo(new THREE.Vector3(...VIEWS[n][0]).multiplyScalar(fit()), new THREE.Vector3(...VIEWS[n][1])); };
const fit = () => clamp(1.55 / camera.aspect, 1, 2.2);
/** around = pick the viewing side from where the part sits, not the current one */
function focusPart(h, around = false) {
  const b = new THREE.Box3(), t = new THREE.Box3();
  for (const m of engine.meshes) if (same(m, h)) { if (m.isInstancedMesh) { m.computeBoundingBox(); t.copy(m.boundingBox).applyMatrix4(m.matrixWorld); } else t.setFromObject(m); b.union(t); }
  if (b.isEmpty()) return; inside = false;
  const c = b.getCenter(new THREE.Vector3()), size = Math.max(0.35, b.getSize(new THREE.Vector3()).length()), dir = camera.position.clone().sub(controls.target).normalize();
  if (around) dir.set(-1.1, 0.35, 0.75).addScaledVector(c, 1.1).normalize();
  flyTo(c.clone().addScaledVector(dir, size * 2.3), c);
}
function lookInside(n) {
  const c = CYLS[n - 1];
  if (view.housing !== 'cutaway' || view.cut === 'slice' || (view.cut !== 'both' && view.cut !== `bank${c.bank}`)) { setHousing('cutaway'); $('cut').value = view.cut = 'both'; applyView(); }
  const t = world(...bankToWorld(c.bank, 0, 252), c.z), up = bankToWorld(c.bank, -c.side * 3.4, 1.1);
  flyTo(t.clone().add(new THREE.Vector3(up[0], up[1] * 0.45, c.throwIx === 0 ? 0.1 : 1.2).multiplyScalar(1.1)), t); inside = true;
}
function setHousing(v) { view.housing = v; document.querySelector(`input[name=housing][value=${v}]`).checked = true; applyView(); }

// ---- controls ------------------------------------------------------------------------------------
const setPlaying = (p) => { state.playing = p; $('play').textContent = p ? 'Pause' : 'Play'; holdUntil = 0; };
const HOLD_MS = 1500; let holdUntil = 0;
// pin: index of the spark the crank is standing on; passed: index of the last spark gone by.
// Spark k is at crank angle 120k - advance, so it moves when the timing changes.
let pin = null, passed = 0;
const settle = () => { pin = null; passed = Math.floor((state.theta + state.adv + 1e-6) / 120); };
const landOn = (k) => { pin = passed = k; state.theta = 120 * k - state.adv; const n = mod(k, 6) + 1; $('follow').value = String(n); if (inside) lookInside(n); };
const step = (d) => { setPlaying(false); state.theta += d; settle(); };
function jumpToSpark() { const n = nextSpark(state.theta, state.adv, 1e-3); setPlaying(false); landOn(Math.round((n.theta + state.adv) / 120)); }
function scrubTo(d) { setPlaying(false); state.theta = Math.floor(state.theta / 720) * 720 + d; settle(); }
const slowText = (s) => (s > 0.95 ? 'real time' : `1/${Math.round(1 / s)} speed`);
function readSliders() {
  state.rpm = +$('rpm').value; state.load = +$('load').value / 100; state.scale = 10 ** (-3 + (3 * +$('slow').value) / 100);
  $('rpmOut').value = `${state.rpm} rpm`; $('loadOut').value = `${Math.round(state.load * 100)}%`; $('slowOut').value = slowText(state.scale);
}
function check(parent, id, text, on, fn, color) {
  const l = document.createElement('label'); l.className = 'check'; const i = document.createElement('input'); i.type = 'checkbox'; i.checked = on; i.id = id; const s = document.createElement('span'); s.textContent = text; l.append(i, s);
  if (color != null) { const d = document.createElement('i'); d.className = 'dot'; d.style.background = `#${color.toString(16).padStart(6, '0')}`; l.append(d); }
  i.addEventListener('change', () => { fn(i.checked); applyView(); }); parent.append(l);
}
const setFluid = (k, on) => { show[k] = on; if (k === 'air') show.gas = on; $(`fl-${k}`).checked = on; };
const setBadges = (on) => { $('badges').checked = on; $('labels').hidden = !on; };
function allFluids(on) { for (const [k] of FLUIDS) setFluid(k, on); if (view.isolate) select(null); applyView(); }
function allParts(on) { for (const [k] of LAYERS) setLayer(k, on); setBadges(on); hidByView = []; if (view.isolate) select(null); applyView(); }
function buildUi() {
  for (const on of [true, false]) { const w = on ? 'All' : 'None'; $(`fluids${w}`).addEventListener('click', () => allFluids(on)); $(`layers${w}`).addEventListener('click', () => allParts(on)); }
  for (const n of Object.keys(VIEWS)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = n; b.addEventListener('click', () => goView(n)); $('views').append(b); }
  for (const [k, n] of FLUIDS) check($('fluids'), `fl-${k}`, n, true, (v) => setFluid(k, v), FLUID_COLOR[k]);
  for (const [k, n] of LAYERS) check($('layers'), `la-${k}`, n, !view.off.has(k), (v) => { setLayer(k, v); hidByView = hidByView.filter((x) => x !== k); });
  for (const [k, n] of LAYERS) { const g = document.createElement('optgroup'); g.label = n; for (const [id, p] of Object.entries(PARTS)) if (p.g === k) g.append(new Option(p.n, id)); $('find').append(g); }
  $('find').addEventListener('change', (e) => { const id = e.target.value; if (!id) return select(null); const g = PARTS[id].g; if (view.off.has(g)) setLayer(g, true); view.isolate &&= id; applyView(); select({ part: id, cyl: null, bank: null }); focusPart({ part: id }, true); });
  $('through').addEventListener('change', (e) => { show.through = e.target.checked; });
  $('badges').addEventListener('change', (e) => { setBadges(e.target.checked); });
  for (const r of document.querySelectorAll('input[name=housing]')) r.addEventListener('change', () => { view.housing = r.value; applyView(); });
  $('cut').addEventListener('change', (e) => { view.cut = e.target.value; applyView(); if (view.cut === 'slice') flyTo(new THREE.Vector3(1.4, 1.4, 15).multiplyScalar(fit()), new THREE.Vector3(0, 0.3, 1.2)); });
  const sl = () => { view.slice = +$('slice').value; PL.slice.copy(plane(0, 0, -1, 0, 0, view.slice)); $('sliceOut').value = `${view.slice.toFixed(0)} mm`; }; $('slice').addEventListener('input', sl); sl();
  for (const id of ['rpm', 'load', 'slow']) $(id).addEventListener('input', readSliders); readSliders();
  $('play').addEventListener('click', () => setPlaying(!state.playing)); for (const b of $('steps').children) b.addEventListener('click', () => step(+b.dataset.step));
  $('nextSpark').addEventListener('click', jumpToSpark); $('hold').addEventListener('change', (e) => { state.hold = e.target.checked; });
  $('scrub').addEventListener('input', (e) => scrubTo(+e.target.value)); $('follow').addEventListener('change', (e) => { if (inside) lookInside(+e.target.value); }); $('zoomCyl').addEventListener('click', () => lookInside(+$('follow').value));
  $('about').addEventListener('click', () => $('aboutBox').showModal());
  const label = () => { $('theme').textContent = document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme'; };
  $('theme').addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* storage blocked */ } label(); }); label();
  for (const [b, p] of [['toggleLeft', 'left'], ['toggleRight', 'right']]) $(b).addEventListener('click', () => { const o = $(p).classList.toggle('open'); $(b).setAttribute('aria-expanded', o); const [ob, op] = p === 'left' ? ['toggleRight', 'right'] : ['toggleLeft', 'left']; $(op).classList.remove('open'); $(ob).setAttribute('aria-expanded', false); });
  for (const [c, t] of LEGEND) { const li = document.createElement('li'), i = document.createElement('i'); i.style.background = c; li.append(i, t); $('legend').append(li); }
  for (const c of CYLS) { const b = document.createElement('div'); b.className = 'badge'; b.textContent = c.n; $('labels').append(b); }
  $('read').innerHTML = ['Stroke', 'Crank angle', 'Piston', 'Intake valves', 'Exhaust valves', 'Injector', 'Charge burnt', 'Pressure (model)'].map((t) => `<dt>${t}</dt><dd></dd>`).join('');
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('aboutBox').open || e.target.tagName === 'SELECT') return;
    const kind = e.target.type;                       // leave a focused control the keys it uses
    if (kind === 'range' && e.key.startsWith('Arrow') || kind === 'radio' && (e.key === ' ' || e.key.startsWith('Arrow')) || kind === 'checkbox' && e.key === ' ') return;
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); setPlaying(!state.playing); }
    else if (e.key === 'ArrowRight') step(e.shiftKey ? 10 : 1); else if (e.key === 'ArrowLeft') step(e.shiftKey ? -10 : -1); else if (e.key.toLowerCase() === 'n') jumpToSpark();
  });
  // after a mouse click the shortcuts should keep working, so give the focus back
  addEventListener('click', (e) => { if (!e.detail) return; const free = () => { const f = document.activeElement; if (f?.matches('input, button') && !f.closest('dialog')) f.blur(); }; free(); setTimeout(free); });
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  chart = createChart($('timing'), scrubTo);
  new ResizeObserver(() => { document.documentElement.style.setProperty('--dock', `${document.querySelector('.dock').offsetHeight}px`); resize(); }).observe(document.querySelector('.dock'));
}

// ---- per-frame ---------------------------------------------------------------------------------------
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false);
  const dock = document.querySelector('.dock').offsetHeight; camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, dock / 2, w, h); camera.updateProjectionMatrix();
}
const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
const v3 = new THREE.Vector3();
function readouts() {
  const c = CYLS[+$('follow').value - 1], a = cycleAngle(c, state.theta), dd = $('read').querySelectorAll('dd');
  const vi = valveLift('in', a, state.vvt), vx = valveLift('ex', a, state.vvt), openTxt = (l) => (l > 0.01 ? `open ${l.toFixed(1)} mm` : 'closed');
  [strokeName(a), describeAngle(a), `${(SPEC.R + SPEC.L - pistonY(a)).toFixed(1)} mm below TDC`, openTxt(vi), openTxt(vx), injecting(a) ? 'spraying' : 'closed',
    a < 180 || a > 600 ? `${Math.round(burnFraction(a, state.adv, state.rpm) * 100)}%` : a < 362 ? '100%' : 'fresh charge', `${lerp(pressure[Math.floor(a)], pressure[(Math.floor(a) + 1) % 720], a % 1).toFixed(1)} bar`].forEach((t, i) => text(dd[i], t));
  const firing = CYLS.find((x) => sparkAge(x) < flashLen()), n = nextSpark(state.theta, state.adv);
  $('ign').classList.toggle('lit', !!firing);
  if (firing) { const age = sparkAge(firing); text($('ignMain'), `Cylinder ${firing.n} fires at ${state.adv.toFixed(1)}° before top dead centre`); text($('ignSub'), age < 0.05 ? 'This is the exact instant of the spark.' : `${age.toFixed(1)}° (${degToMs(age, state.rpm).toFixed(2)} ms) after the spark`); }
  else { text($('ignMain'), `Cylinder ${n.cyl} is next`); text($('ignSub'), `Fires in ${(n.theta - state.theta).toFixed(0)}° of crank rotation, at ${state.adv.toFixed(1)}° before top dead centre`); }
  const lw = canvas.clientWidth, lh = canvas.clientHeight;
  [...$('labels').children].forEach((b, i) => {
    const q = CYLS[i], p = v3.copy(world(...bankToWorld(q.bank, q.side * -3.5, 472), q.z)).project(camera), lit = q === firing;
    b.classList.toggle('lit', lit); text(b, lit ? `${q.n} ignition` : String(q.n));
    b.style.transform = `translate(${((p.x + 1) / 2) * lw}px, ${((1 - p.y) / 2) * lh}px) translate(-50%, -50%)`; b.hidden = p.z > 1;
  });
  const sc = $('scrub'); if (document.activeElement !== sc || state.playing) sc.value = mod(state.theta, 720);
  sc.setAttribute('aria-valuetext', `${mod(state.theta, 720).toFixed(1)} degrees`);
  text($('vvtOut'), `${state.vvt.toFixed(0)}°${+$('vvt').value < 0 ? ' (auto)' : ''}`);
}
let last = 0, lastPick = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  // engine management settles towards its targets
  const ease = 1 - Math.exp(-dt * 7), man = +$('vvt').value;
  const tv = man < 0 ? vvtAdvance(state.rpm, state.load) : man, ta = sparkAdvance(state.rpm, state.load), near = (a, b) => (Math.abs(a - b) < 0.02 ? b : lerp(a, b, ease));
  // While paused exactly on a spark, keep the crank on it if the timing changes.
  state.vvt = near(state.vvt, tv); state.adv = near(state.adv, ta); state.acis = near(state.acis, acisOpen(state.rpm, state.load) ? 1 : 0);
  if (state.playing && now >= holdUntil) {
    const next = state.theta + state.rpm * 6 * dt * state.scale; pin = null;
    if (state.hold && next + state.adv >= 120 * (passed + 1)) { landOn(passed + 1); holdUntil = now + HOLD_MS; }
    else { state.theta = next; passed = Math.max(passed, Math.floor((next + state.adv + 1e-6) / 120)); }
  } else if (pin != null) state.theta = 120 * pin - state.adv;
  else settle();
  const k = [state.rpm, state.load, state.adv.toFixed(1), state.vvt.toFixed(1)].join(); if (k !== pKey) { pKey = k; pressure = pressureTable(state.rpm, state.load, state.adv, state.vvt); }
  if (fly) { fly.t = Math.min(1, fly.t + dt / 0.9); const e = 1 - (1 - fly.t) ** 3; camera.position.lerpVectors(fly.p0, fly.pos, e); controls.target.lerpVectors(fly.t0, fly.target, e); if (fly.t === 1) fly = null; }
  controls.update();
  const side = camera.position.x > 0.3 ? -1 : camera.position.x < -0.3 ? 1 : PL.pan.normal.x; if (side !== PL.pan.normal.x) PL.pan.normal.x = side;
  const seen = !view.isolate ? show : view.isolate === 'plug' ? SPARK_ONLY : NOTHING;
  engine.update(state); comb.update(state, seen); flows.update(state, seen);
  if (now - lastPick > 45) { lastPick = now; scene.updateMatrixWorld(); hover(); }
  renderer.render(scene, camera); chart.draw(state); readouts();
}

function start() {
  const t = performance.now();
  engine = buildEngine(); comb = buildCombustion(engine); flows = buildFlows(engine);
  engine.root.scale.setScalar(S); engine.root.position.y = OY; scene.add(engine.root);
  for (const m of engine.meshes) if (!m.isInstancedMesh && m.geometry.attributes.position.count > 600) m.geometry.computeBoundsTree();
  state.adv = sparkAdvance(state.rpm, state.load); state.vvt = vvtAdvance(state.rpm, state.load); settle();
  applyView(); resize(); camera.position.set(...VIEWS.Overview[0]).multiplyScalar(fit()); controls.target.set(...VIEWS.Overview[1]); controls.update();
  new ResizeObserver(resize).observe(canvas); $('loading').hidden = true;
  window.engineApp = { state, view, show, engine, camera, controls, applyView, flyTo, lookInside, jumpToSpark, setPlaying, renderer, buildMs: performance.now() - t };
  requestAnimationFrame(tick);
}
buildUi();
// let the browser paint the loading message first
requestAnimationFrame(() => setTimeout(() => { try { start(); } catch (e) { console.error(e); $('loading').textContent = 'The 3D view could not start. Check that WebGL is enabled in this browser.'; } }, 30));
