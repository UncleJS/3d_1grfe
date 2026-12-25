// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// What happens inside the cylinders: charge, spark, flame, exhaust, and the
// injector spray. All of it is derived from the crank angle.
import * as THREE from 'three';
import {
  SPEC, DEG, CYLS, HEAD, cycleAngle, crownY, roofY, valveEvents, chargeBurnt, inhaled, exhausted,
  injectionMs, msToDeg, INJECTION_END, mod, clamp, lerp, smooth,
} from './kinematics.js';
import { INJ, portPath } from './engine.js';
import { spline } from './geo.js';

export const FLUID_COLOR = { oil: 0xffa91f, fuel: 0x86ef4f, air: 0x9fd4ff, burnt: 0xa8968c, coolant: 0xff78b4 };
const PER = 110, SPRAY = 90, rand = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

const vert = /* glsl */`
#include <common>
#include <clipping_planes_pars_vertex>
attribute float aTop; uniform float uPiston; varying vec3 vP;
void main() {
  vec3 p = position;
  p.y = mix(uPiston, 240.0 + 11.7 * max(0.0, 1.0 - abs(p.x) / 47.0), aTop);
  vP = p; vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  #include <clipping_planes_vertex>
  gl_Position = projectionMatrix * mvPosition;
}`;
const frag = /* glsl */`
#include <common>
#include <clipping_planes_pars_fragment>
uniform vec3 uPlug, uFresh; uniform float uAlpha, uFlame, uHeat, uSoot; varying vec3 vP;
void main() {
  #include <clipping_planes_fragment>
  float d = distance(vP, uPlug);
  float n = sin(vP.x * 0.31 + vP.z * 0.23) * 2.0 + sin(vP.y * 0.37 - vP.z * 0.29) * 2.0;
  float burnt = uFlame <= 0.0 ? 0.0 : 1.0 - smoothstep(uFlame - 5.0, uFlame + 1.0, d + n);
  float front = uFlame <= 0.0 ? 0.0 : exp(-pow((d + n - uFlame + 1.0) / 4.0, 2.0)) * uHeat;
  vec3 hot = mix(vec3(0.55, 0.12, 0.02), vec3(1.9, 0.85, 0.22), uHeat);
  vec3 soot = vec3(0.30, 0.25, 0.22);
  vec3 c = mix(uFresh, mix(hot, soot, uSoot), burnt) + front * vec3(1.6, 1.3, 0.8);
  float a = mix(uAlpha, mix(0.2 + 0.62 * uHeat, uAlpha, uSoot), burnt) + front * 0.5;
  gl_FragColor = vec4(c, clamp(a, 0.0, 0.92));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function gasGeometry() {
  const r = 46.6, S = 56, K = 8, pos = [], top = [], idx = [];
  const disc = (t) => {
    const base = top.length;
    for (let k = 0; k <= K; k++) for (let i = 0; i < S; i++) { const a = (i / S) * Math.PI * 2, q = (r * k) / K; pos.push(q * Math.cos(a), 0, q * Math.sin(a)); top.push(t); }
    for (let k = 0; k < K; k++) for (let i = 0; i < S; i++) { const j = (i + 1) % S, a = base + k * S + i, b = base + k * S + j, c = a + S, d = b + S; idx.push(...(t ? [a, b, c, b, d, c] : [a, c, b, b, c, d])); }
    return base + K * S;
  };
  const lo = disc(0), hi = disc(1);
  for (let i = 0; i < S; i++) { const j = (i + 1) % S; idx.push(lo + i, hi + i, lo + j, lo + j, hi + i, hi + j); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 195, 0), 90);
  return g;
}
export function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(210,228,255,.85)'); g.addColorStop(0.5, 'rgba(120,160,255,.22)'); g.addColorStop(1, 'rgba(80,120,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

export function buildCombustion(engine) {
  const geo = gasGeometry(), tex = glowTexture(), units = [];
  const FRESH = new THREE.Color(0x4d9fe0), MIX = new THREE.Color(0x63c9a8), HOT = new THREE.Color(0xb7b06a);
  const light = new THREE.PointLight(0xffa24d, 0, 1.5, 1.4); engine.root.add(light);
  for (const c of CYLS) {
    const G = new THREE.Group(); G.position.z = c.z; engine.bankG[c.bank].add(G);
    const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true,
      uniforms: { uPiston: { value: 200 }, uPlug: { value: new THREE.Vector3(c.side * HEAD.plug[0], SPEC.deck + 4, 0) }, uFresh: { value: FRESH.clone() }, uAlpha: { value: 0 }, uFlame: { value: 0 }, uHeat: { value: 0 }, uSoot: { value: 0 } } });
    const gas = new THREE.Mesh(geo, mat); gas.renderOrder = 3; G.add(gas);
    // an invisible stand-in so the chamber can be pointed at
    const pick = new THREE.Mesh(new THREE.CylinderGeometry(45.5, 45.5, 1, 20).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ visible: false }));
    pick.userData = { part: 'chamber', cyl: c.n, mat: pick.material, soft: true }; G.add(pick); engine.meshes.push(pick);
    const pts = [[2.9, 3.6], [3.5, 3.95], [2.6, 4.3], [3.3, 4.65], [2.9, 5]].map(([x, y]) => new THREE.Vector3(x, y, (x - 3) * 1.6));
    const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.set(p.x - 2.9, p.y, p.z)), false, 'catmullrom', 0), 24, 0.35, 5), new THREE.MeshBasicMaterial({ color: 0xe8f0ff, toneMapped: false }));
    arc.position.set(c.side * HEAD.plug[0], SPEC.deck - 1, 0); G.add(arc);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
    flash.material.depthTest = true; flash.position.set(c.side * HEAD.plug[0], SPEC.deck + 3, 0); flash.renderOrder = 20; G.add(flash);
    // a faint copy that shows through metal, so a hidden cylinder's spark is still noticeable
    const faint = flash.clone(); faint.material = flash.material.clone(); faint.material.depthTest = false; G.add(faint);
    units.push({ c, G, gas, mat, pick, arc, flash, faint });
  }

  // ---- particles ----
  const mk = (n, r) => {
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(r, 1), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.12 }), n);
    m.setColorAt(0, new THREE.Color(1, 1, 1)); m.frustumCulled = false; m.renderOrder = 4; engine.root.add(m); return m;
  };
  const charge = mk(6 * PER, 1.5), spray = mk(6 * SPRAY, 0.95);
  const seeds = Array.from({ length: PER }, () => {
    const r = 43 * Math.sqrt(rand()), a = rand() * Math.PI * 2;
    return { x: r * Math.cos(a), z: r * Math.sin(a), v: rand(), q: rand() < 0.5 ? 1 : -1, p: rand(), swirl: (rand() - 0.5) * 1.6 };
  }).sort((a, b) => a.p - b.p);
  const drops = Array.from({ length: SPRAY }, () => ({ a: rand() * 6.283, r: Math.sqrt(rand()), q: rand() < 0.5 ? 1 : -1, j: rand(), k: rand() }));
  const inG = HEAD.in, exG = HEAD.ex, wob = new THREE.Vector3(), col = new THREE.Color();
  const C = { air: new THREE.Color(FLUID_COLOR.air), fuel: new THREE.Color(FLUID_COLOR.fuel), burnt: new THREE.Color(FLUID_COLOR.burnt), flame: new THREE.Color(0xffb24a), warm: new THREE.Color(0xd8653a) };
  const put = (m, i, c, x, y, z, s) => {
    const a = (c.bank === 1 ? 1 : -1) * SPEC.bankAngle * DEG, ca = Math.cos(a), sa = Math.sin(a), e = m.instanceMatrix.array, o = i * 16;
    e[o] = e[o + 5] = e[o + 10] = s; e[o + 12] = x * ca - y * sa; e[o + 13] = x * sa + y * ca; e[o + 14] = z + c.z; e[o + 15] = 1;
  };
  charge.instanceMatrix.array.fill(0); spray.instanceMatrix.array.fill(0);
  const portIn = { 1: spline(portPath('in', 1)), [-1]: spline(portPath('in', -1)) };

  function update(s, show) {
    const ev = valveEvents(s.vvt); let best = 0;
    for (const u of units) {
      const c = u.c, a = cycleAngle(c, s.theta), y = crownY(a), U = u.mat.uniforms, k = (c.n - 1);
      const since = mod(a - (720 - s.adv) + 1e-4, 720);            // degrees since this cylinder's spark
      const sparkLen = Math.max(9, msToDeg(1.6, s.rpm));
      const lit = since < sparkLen ? 1 - (since / sparkLen) ** 2 * 0.85 : 0;
      const burn = chargeBurnt(a, s.adv, s.rpm);
      const after = a < 360 ? a : a - 720;                            // relative to firing TDC
      const heat = burn > 0 && a < 360 || a > 640 ? clamp(Math.exp(-Math.max(0, after - 18) / 62)) : 0;
      const inh = inhaled(a, s.vvt), out = exhausted(a), powerSide = a < ev.evc;
      const amount = 0.35 + 0.65 * s.load;
      u.gas.visible = !!show.gas;
      U.uPiston.value = y + 0.3;
      if (powerSide) {                                                 // burning or burnt
        U.uFlame.value = 72 * Math.cbrt(burn) + (burn > 0.97 ? 200 : 0); U.uHeat.value = heat * (0.55 + 0.45 * amount);
        U.uSoot.value = smooth(95, 200, a); U.uAlpha.value = 0.3 * (1 - 0.8 * out);
      } else {
        U.uFlame.value = burn > 0 ? 72 * Math.cbrt(burn) : 0; U.uHeat.value = burn > 0 ? 1 : 0; U.uSoot.value = 0;
        const sq = smooth(560, 715, a);
        U.uAlpha.value = inh * amount * lerp(0.2, 0.55, sq); U.uFresh.value.copy(FRESH).lerp(MIX, 0.55).lerp(HOT, sq * 0.65);
      }
      u.pick.position.y = y; u.pick.scale.y = Math.max(2, SPEC.deck + 6 - y);
      u.arc.visible = u.flash.visible = u.faint.visible = lit > 0 && !!show.spark;
      if (lit) { const f = 26 + 46 * lit; u.flash.scale.set(f, f, 1); u.flash.material.opacity = lit; u.faint.scale.set(f * 0.7, f * 0.7, 1); u.faint.material.opacity = lit * 0.16; }
      const glow = Math.max(lit * 0.7, burn > 0.01 && after < 150 && after > -60 ? heat * Math.min(1, burn * 3) : 0);
      if (glow > best) { best = glow; light.position.set(...worldOf(c, 0, y + 14), c.z); light.color.set(lit > 0.3 ? 0xbcd0ff : 0xff9a3d); }

      // charge particles
      for (let i = 0; i < PER; i++) {
        const o = k * PER + i, d = seeds[i];
        if (!show.gas || i > PER * amount) { put(charge, o, c, 0, 0, 0, 0); continue; }
        const hx0 = d.x * c.side, top = roofY(hx0) - 2, H = Math.max(1, top - y - 2), sw = d.swirl * after * DEG * 0.7;
        const hx = hx0 * Math.cos(sw) - d.z * Math.sin(sw), hz = hx0 * Math.sin(sw) + d.z * Math.cos(sw), hy = y + 2 + d.v * H;
        let x = hx, yy = hy, z = hz, sc = 1;
        if (powerSide) {
          const g = clamp((out - d.p * 0.86) / 0.14);
          if (g >= 1) sc = 0;
          else if (g > 0) { const e = g * g; x = lerp(hx, c.side * (exG.face[0] - 6), e); yy = lerp(hy, exG.face[1] - 1, e); z = lerp(hz, d.q * exG.z, e); }
          const dist = Math.hypot(hx - c.side * HEAD.plug[0], hy - SPEC.deck - 4, hz);
          const burnt = dist < U.uFlame.value;
          if (!burnt) col.copy(i % 5 ? C.air : C.fuel); else col.copy(C.burnt).lerp(C.warm, smooth(260, 60, a)).lerp(C.flame, heat);
        } else {
          const g = clamp((inh - d.p * 0.86) / 0.14);
          if (g <= 0) sc = 0;
          else if (g < 1) { const e = 1 - (1 - g) ** 2, rim = d.x > 0 ? 1 : -1; x = lerp(c.side * (inG.face[0] + rim * 14), hx, e); yy = lerp(inG.face[1] - 3, hy, e); z = lerp(d.q * inG.z + d.z * 0.25, hz, e); }
          const dist = Math.hypot(hx - c.side * HEAD.plug[0], hy - SPEC.deck - 4, hz);
          if (burn > 0 && dist < U.uFlame.value) col.copy(C.flame); else col.copy(i % 5 ? C.air : C.fuel);
        }
        put(charge, o, c, x, yy, z, sc); charge.setColorAt(o, col);
      }

      // injector spray: emitted through the window, rides to the valves, waits as vapour, then is drawn in
      const dur = msToDeg(injectionMs(s.load), s.rpm), t0 = INJECTION_END - dur, fly = Math.max(10, msToDeg(2.4, s.rpm));
      const nD = Math.round(SPRAY * (0.4 + 0.6 * s.load));
      for (let i = 0; i < SPRAY; i++) {
        const o = k * SPRAY + i, d = drops[i], age = mod(a - (t0 + (i / nD) * dur), 720);
        const life = mod(ev.ivo + 30 + d.k * 95 - (t0 + (i / nD) * dur), 720);
        if (!show.fuel || i >= nD || age > life) { put(spray, o, c, 0, 0, 0, 0); continue; }
        const f = clamp(age / fly), cu = portIn[d.q].getPoint(0.12 + 0.2 * d.j, wob), rr = d.r * 9;
        const drift = clamp((age - life + 26) / 26);                    // last moments: past the open valve
        const ex = cu.x + rr * Math.cos(d.a) * 0.7 + Math.sin(age * 0.05 + d.a) * 1.2, ey = cu.y + rr * Math.sin(d.a) * 0.6, ez = cu.z + rr * Math.sin(d.a);
        let x = lerp(INJ.tip[0], ex, f), yy = lerp(INJ.tip[1], ey, f), z = lerp(0, ez, f);
        x = lerp(x, inG.face[0] + 14 * Math.cos(d.a), drift); yy = lerp(yy, inG.face[1] - 4, drift); z = lerp(z, d.q * inG.z + 14 * Math.sin(d.a), drift);
        put(spray, o, c, c.side * x, yy, z, f < 1 ? 1.1 : lerp(1, 0.7, drift));
      }
    }
    light.intensity = show.spark ? best * 2.2 : 0;
    charge.instanceMatrix.needsUpdate = spray.instanceMatrix.needsUpdate = true;
    if (charge.instanceColor) charge.instanceColor.needsUpdate = true;
  }
  spray.material.color.set(FLUID_COLOR.fuel); spray.material.emissive.set(FLUID_COLOR.fuel); spray.material.emissiveIntensity = 0.35;
  spray.instanceColor = null;
  charge.material.emissiveIntensity = 0.05;
  function worldOf(c, x, y) { const a = (c.bank === 1 ? 1 : -1) * SPEC.bankAngle * DEG; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; }
  return { update };
}
