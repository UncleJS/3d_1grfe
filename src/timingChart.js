// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// One row per cylinder over 720 degrees of crank rotation.
import { CYLS, valveEvents, injectionMs, msToDeg, INJECTION_END, burnDuration, BURN_DELAY, mod } from './kinematics.js';

const LEFT = 30;
export function createChart(canvas, onScrub) {
  const ctx = canvas.getContext('2d'), base = document.createElement('canvas'), bx = base.getContext('2d');
  let W = 0, H = 0, dpr = 1, key = '';
  const x = (deg) => LEFT + (deg / 720) * (W - LEFT);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function span(c, from, to, y, h, fill) {           // cycle angles of cylinder c, wrapped to the chart
    const a = mod(from + c.tdc, 720), len = to - from; bx.fillStyle = fill;
    bx.fillRect(x(a), y, x(Math.min(720, a + len)) - x(a), h);
    if (a + len > 720) bx.fillRect(x(0), y, x(a + len - 720) - x(0), h);
  }
  function drawBase(s) {
    base.width = canvas.width; base.height = canvas.height; bx.setTransform(dpr, 0, 0, dpr, 0, 0); bx.clearRect(0, 0, W, H);
    const top = 14, rh = (H - top) / 6, e = valveEvents(s.vvt), P = { p: css('--power'), e: css('--exhaust'), i: css('--intake'), c: css('--compression') };
    bx.font = '11px "Segoe UI", system-ui, sans-serif'; bx.textBaseline = 'middle';
    CYLS.forEach((c, k) => {
      const y = top + k * rh, h = rh - 3;
      [[0, P.p], [180, P.e], [360, P.i], [540, P.c]].forEach(([a, col]) => span(c, a, a + 180, y, h, col));
      const b = Math.max(3, h * 0.28);
      span(c, e.evo, e.evc, y, b, '#f1ded0'); span(c, e.ivo, e.ivc, y, b, '#cfe8ff');
      span(c, INJECTION_END - msToDeg(injectionMs(s.load), s.rpm), INJECTION_END, y + h - b, b, '#86ef4f');
      span(c, 720 - s.adv + BURN_DELAY, 720 - s.adv + BURN_DELAY + burnDuration(s.rpm), y + h - b, b, '#ffd23f');
      bx.fillStyle = css('--text'); bx.textAlign = 'right'; bx.fillText(String(c.n), LEFT - 8, y + h / 2);
      const sx = x(mod(720 - s.adv + c.tdc, 720)); bx.fillStyle = css('--spark'); bx.fillRect(sx - 1, y - 1.5, 2, h + 3);
      bx.beginPath(); bx.moveTo(sx + 1.5, y - 2); bx.lineTo(sx - 4, y + h * 0.56); bx.lineTo(sx, y + h * 0.5); bx.lineTo(sx - 1.5, y + h + 2); bx.lineTo(sx + 4, y + h * 0.4); bx.lineTo(sx, y + h * 0.46); bx.closePath(); bx.fill();
    });
    bx.textAlign = 'center'; bx.fillStyle = css('--muted');
    for (let d = 0; d <= 720; d += 90) {
      bx.textAlign = d === 720 ? 'right' : d === 0 ? 'left' : 'center'; bx.fillText(`${d}°`, x(d), 5.5);
      bx.fillStyle = css('--grid'); bx.fillRect(x(d) - 0.5, top - 2, 1, H - top); bx.fillStyle = css('--muted');
    }
  }
  function draw(s) {
    const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
    if (r.width !== W || r.height !== H || canvas.width !== Math.round(r.width * dpr)) { W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); key = ''; }
    if (!W) return;
    const k = [s.vvt.toFixed(1), s.adv.toFixed(1), s.rpm, s.load, document.documentElement.dataset.theme].join();
    if (k !== key) { key = k; drawBase(s); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const px = x(mod(s.theta, 720)); ctx.fillStyle = css('--accent'); ctx.fillRect(px - 1.25, 10, 2.5, H - 10);
    ctx.beginPath(); ctx.moveTo(px - 6, 6); ctx.lineTo(px + 6, 6); ctx.lineTo(px, 14); ctx.closePath(); ctx.fill();
  }
  const at = (ev) => { const r = canvas.getBoundingClientRect(); onScrub(Math.min(719.99, Math.max(0, ((ev.clientX - r.left - LEFT) / (r.width - LEFT)) * 720))); };
  canvas.addEventListener('pointerdown', (ev) => { canvas.setPointerCapture(ev.pointerId); at(ev); });
  canvas.addEventListener('pointermove', (ev) => { if (canvas.hasPointerCapture(ev.pointerId)) at(ev); });
  return { draw };
}
export const LEGEND = [
  ['var(--power)', 'Power'], ['var(--exhaust)', 'Exhaust'], ['var(--intake)', 'Intake'], ['var(--compression)', 'Compression'],
  ['#f1ded0', 'Exhaust valves open'], ['#cfe8ff', 'Intake valves open'], ['#86ef4f', 'Fuel injected'], ['#ffd23f', 'Burning'], ['var(--spark)', 'Ignition'],
];
