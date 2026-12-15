// Prints the half-band decimation taps used by src/dsp/thereminSquareOctFifth.dsp's 2x
// oversampling: a 63-tap Blackman-windowed sinc, cutoff a quarter of the doubled rate (the output
// Nyquist), normalized to unity gain at DC. A half-band filter's taps are zero at every even
// distance from the centre, so only the centre (about 0.5) and the 30 taps at odd distances, less
// the two end taps the window zeroes, are listed. `node scripts/halfband.mjs`
const taps = 63, centre = (taps - 1) / 2;
const h = Array.from({length: taps}, (_, i) => {
  const x = i - centre;
  const sinc = x === 0 ? 0.5 : Math.sin(Math.PI * x / 2) / (Math.PI * x);
  const blackman = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (taps - 1));
  return sinc * blackman;
});
const sum = h.reduce((a, b) => a + b, 0);
const normalized = h.map(v => v / sum);
console.log(`halfbandCentre = ${normalized[centre].toExponential(9)};`);
// Taps at even indices 2..60 weigh the half-sample stream 1..30 samples back.
console.log(`halfbandTaps = (\n        ${normalized.filter((_, j) => j % 2 === 0).slice(1, 31).map(v => v.toExponential(9)).join(',\n        ')}\n    );`);
