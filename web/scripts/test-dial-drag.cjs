const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const built = esbuild.buildSync({
  entryPoints: ['src/components/ratePicker/frequency.ts'],
  bundle: true, write: false, format: 'cjs', platform: 'node',
});
const mod = {exports: {}};
new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const {trackTurns, wrapTurn, clampFrequency} = mod.exports;

// At either stop, cross noon, keep turning, then retrace the same path.
// Reading the clamped result must never change the gesture's angular origin.
for (const direction of [-1, 1]) {
  const start = direction > 0 ? 20000 : 100;
  const origin = direction > 0 ? 0.95 : 0.05;
  const turns = trackTurns(origin);
  for (const degrees of [50, 110, 80, 35, 0, -45, -90, -180, -270, -360, -405]) {
    const expected = direction * degrees / 360;
    const actual = turns(wrapTurn(origin + expected));
    assert.ok(Math.abs(actual - expected) < 1e-12);
    const hz = clampFrequency(start * 2 ** actual, 100, 20000);
    assert.ok(Math.abs(hz - start * 2 ** (degrees > 0 ? 0 : expected)) < 1e-8);
  }
}
console.log('Dial reversal and wraparound passed');
