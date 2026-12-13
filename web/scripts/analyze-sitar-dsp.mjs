// Exploratory checks of the sitar string model; see musicality.meta/docs/sitar-string.md.
import {render, fundamental} from './build-sitar-dsp.mjs';
const SR = 48000;
const stats = s => { const bad = s.findIndex(v => !Number.isFinite(v)); let peak = 0; for (const v of s) if (Math.abs(v) > peak) peak = Math.abs(v); return {bad, peak}; };
/** Level of each harmonic (dB, relative to the strongest) by a windowed Fourier sum at n * f0 * stretch. */
export function harmonics(samples, f0, count, from = 0.05, seconds = 0.5) {
  const start = Math.round(from * SR), n = Math.round(seconds * SR), out = [];
  for (let k = 1; k <= count; k++) {
    // search near k*f0 for the peak, since dispersion stretches partials
    let best = 0, bestHz = 0;
    for (let hz = k * f0 * 0.97; hz <= k * f0 * 1.06; hz += Math.min(0.5, f0 / 1000)) {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); const p = 2 * Math.PI * hz * i / SR; re += w * samples[start + i] * Math.cos(p); im -= w * samples[start + i] * Math.sin(p); }
      const m = Math.hypot(re, im); if (m > best) { best = m; bestHz = hz; }
    }
    out.push({k, hz: bestHz, level: best});
  }
  const top = Math.max(...out.map(o => o.level));
  return out.map(o => ({...o, db: 20 * Math.log10(o.level / top)}));
}
const mode = process.argv[2] ?? 'basic';
if (mode === 'basic') {
  for (const [label, settings] of Object.entries({
    ideal: {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0},
    dispersion: {'bridge/flat bridge': 0},
    bridge: {'dispersion/allpass coefficient': 0},
    both: {},
  })) for (const hz of [110, 146.83, 440]) {
    const {samples} = await render({'string/frequency': hz, ...settings}, 1);
    const {bad, peak} = stats(samples);
    const cents = bad < 0 ? 1200 * Math.log2(fundamental(samples, SR, hz) / hz) : NaN;
    console.log(label.padEnd(11), String(hz).padEnd(7), 'firstBad', bad, 'peak', peak.toFixed(4), 'cents', cents.toFixed(2), 'first', Array.from(samples.slice(0, 6)).map(v => v.toFixed(4)).join(' '));
  }
}
if (mode === 'fig11') {
  // The paper's Fig. 11: plucked at one fifth, only the ideal string lacks every fifth partial.
  for (const [label, settings] of Object.entries({
    ideal: {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0},
    dispersion: {'bridge/flat bridge': 0},
    bridge: {'dispersion/allpass coefficient': 0},
    both: {},
  })) {
    const {samples} = await render({'string/frequency': 131, 'string/pluck position': 0.2, ...settings}, 1);
    const h = harmonics(samples, 131, 16);
    console.log(label.padEnd(11), h.map(o => o.db.toFixed(0).padStart(4)).join(''), ' stretch@16', (h[15].hz / (16 * h[0].hz)).toFixed(4));
  }
}
if (mode === 'more') {
  const rms = (s, a, b) => { let e = 0; for (let i = a; i < b; i++) e += s[i] * s[i]; return Math.sqrt(e / (b - a)); };
  // Decay: RMS in half-second windows.
  for (const [label, settings] of Object.entries({ideal: {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0}, both: {}, flat: {'bridge/curvature': 0}, steep: {'bridge/curvature': 0.01}})) {
    const {samples} = await render({'string/frequency': 146.83, ...settings}, 4);
    console.log('decay', label.padEnd(6), Array.from({length: 8}, (_, i) => rms(samples, i * 24000, (i + 1) * 24000).toFixed(4)).join(' '));
  }
  // Inharmonicity: partial frequencies against k * f1.
  for (const c of [0, 0.5, 0.7, 0.8, 0.9]) {
    const {samples} = await render({'string/frequency': 110, 'bridge/flat bridge': 0, 'dispersion/allpass coefficient': c, 'string/pluck position': 0.13}, 1.2);
    const h = harmonics(samples, 110, 24, 0.05, 1);
    console.log('dispersion', c, 'f1', h[0].hz.toFixed(1), [4, 8, 12, 16, 24].map(k => `${k}:${(1200 * Math.log2(h[k - 1].hz / (k * h[0].hz))).toFixed(0)}c`).join(' '));
  }
  // Extremes stay finite.
  for (const settings of [
    {'string/frequency': 40}, {'string/frequency': 1000}, {'string/frequency': 1000, 'dispersion/allpass coefficient': 0.7},
    {'bridge/stiffness Q': 0.05}, {'bridge/stiffness Q': 0.05, 'bridge/curvature': 0, 'string/pluck amplitude': 1},
    {'bridge/curvature': 0, 'bridge/slope': 0.05}, {'string/damping': 0.5, 'string/decay': 30}, {'bridge/loss d': 0.01, 'bridge/loss b': 0},
    {'output/termination only': 1}, {'string/pluck position': 0.02, 'dispersion/allpass coefficient': 0.7, 'string/decay': 30, 'string/damping': 0},
  ]) {
    const {samples} = await render(settings, 3);
    const {bad, peak} = stats(samples);
    const f = settings['string/frequency'] ?? 146.83;
    console.log('extreme', JSON.stringify(settings), 'firstBad', bad, 'peak', peak.toFixed(4), 'endRms', rms(samples, 120000, 144000).toFixed(5), 'cents', (1200 * Math.log2(fundamental(samples, SR, f) / f)).toFixed(1));
  }
}
if (mode === 'time') {
  // Harmonic levels (dB against the loudest anywhere) in successive windows: do formants move?
  for (const [label, settings] of Object.entries({ideal: {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0}, dispersion: {'bridge/flat bridge': 0}, bridge: {'dispersion/allpass coefficient': 0}, both: {}})) {
    const {samples} = await render({'string/frequency': 131, 'string/pluck position': 0.2, ...settings}, 2.2);
    console.log(label);
    for (const from of [0.02, 0.3, 0.8, 1.6]) {
      const h = harmonics(samples, 131, 30, from, 0.25);
      console.log(String(from).padStart(5), h.map(o => Math.max(-99, 20 * Math.log10(o.level)).toFixed(0).padStart(4)).join(''));
    }
  }
}
if (mode === 'tune') {
  for (const hz of [110, 220, 440, 880]) for (const [label, settings] of Object.entries({ideal: {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0}, dispersion: {'bridge/flat bridge': 0}, bridge: {'dispersion/allpass coefficient': 0}, both: {}})) {
    const {samples} = await render({'string/frequency': hz, ...settings}, 1.3);
    const h = harmonics(samples, hz, 2, 0.2, 1);
    console.log(String(hz).padEnd(5), label.padEnd(11), 'partial 1', (1200 * Math.log2(h[0].hz / hz)).toFixed(1), 'c; partial 2', (1200 * Math.log2(h[1].hz / (2 * hz))).toFixed(1), 'c; autocorrelation', (1200 * Math.log2(fundamental(samples, SR, hz) / hz)).toFixed(1), 'c');
  }
}
process.exit(0);
