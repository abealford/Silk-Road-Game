// Caravan 0.6 Foundations: how steep and spiky are the mountains? Samples the ground on a jittered grid in the big ranges and
// reports the share of slopes over 1.0 (45°) and 2.0 (63°), the worst 2-unit step, a "spike" count (points far above all
// their neighbours at 8 units), plus the passes and the steepest road grades, so a terrain change can be checked in numbers.
//   node tools/terrain/slope_stats.js
const W = require('./harness.js')().W;
const ONLY = process.env.REGIONS ? process.env.REGIONS.split(',') : null;
const regions0 = { taurus: [34.7, 37.3], zagros: [46.1, 34.2], elburz: [52, 36.2], pamir: [74.4, 37.4], hindukush: [68.1, 34.8], tianshan: [80, 42.3], tibet: [91.9, 32.9], qinling: [108, 33.8] };
const regions = Object.fromEntries(Object.entries(regions0).filter(([k]) => !ONLY || ONLY.includes(k)));
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const out = {}; let all = { n: 0, s1: 0, s2: 0, spikes: 0, maxStep: 0 };
for (const [k, [lon, lat]] of Object.entries(regions)) {
  const [cx, cz] = W.toWorld(lon, lat); const r = { n: 0, s1: 0, s2: 0, spikes: 0, maxStep: 0, hmax: 0 };
  for (let t = 0; t < 4000; t++) {
    const x = cx + (rnd() - .5) * 2400, z = cz + (rnd() - .5) * 2400; const h = W.height(x, z); if (W.OUT.pd < 40) continue;
    const hx = W.height(x + 2, z), hz = W.height(x, z + 2); const s = Math.hypot(hx - h, hz - h) / 2;
    r.n++; if (s > 1) r.s1++; if (s > 2) r.s2++; r.maxStep = Math.max(r.maxStep, Math.abs(hx - h), Math.abs(hz - h)); r.hmax = Math.max(r.hmax, h);
    let higher = true; for (let a = 0; a < 8; a++) { const an = a / 8 * 6.283; if (W.height(x + Math.cos(an) * 8, z + Math.sin(an) * 8) > h - 6) { higher = false; break; } } if (higher) r.spikes++;
  }
  out[k] = { '>45°': (100 * r.s1 / r.n).toFixed(1) + '%', '>63°': (100 * r.s2 / r.n).toFixed(1) + '%', maxStep2u: r.maxStep.toFixed(1), spikes: r.spikes, hmax: r.hmax.toFixed(0) };
  for (const q of ['n', 's1', 's2', 'spikes']) all[q] += r[q]; all.maxStep = Math.max(all.maxStep, r.maxStep);
}
console.table(out);
console.log('ALL  >45°', (100 * all.s1 / all.n).toFixed(1) + '%', ' >63°', (100 * all.s2 / all.n).toFixed(1) + '%', ' spikes', all.spikes, ' worst 2-unit step', all.maxStep.toFixed(1));
console.log('passes', W.passes.length, W.passes.filter(p => p.name).map(p => p.name + ' ' + (p.h || 0).toFixed(0)).join(', '));
const g = W.edges.map(e => e.gcap || 0).sort((a, b) => b - a); console.log('road grade cap: max', (g[0] * 100).toFixed(1) + '%', ' edges over 14%:', g.filter(v => v > 0.1401).length, ' switchbacks', (W.switchbacks || []).length);
// measured sustained road grade over 40 units
let worst = 0; const P = W.P; for (const e of W.edges) for (let j = 20; j < e.n; j += 4) { const i = e.start + j; const d = 20 * W.STEP; worst = Math.max(worst, Math.abs(P.H[i] - P.H[i - 20]) / d); }
console.log('steepest 40-unit road stretch', (worst * 100).toFixed(1) + '%');
