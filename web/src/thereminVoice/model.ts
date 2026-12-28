// The development theremin's Faust voice (src/dsp/thereminSquareOctFifth.dsp) restated in
// TypeScript for drawing: what each stage does to a steady note at the current settings.
// Parameter smoothing (si.smoo) is left out, since the views show settled values. The browser
// hears the compiled DSP itself (engine.ts); nothing here produces sound.

import {ID, SHAPE_MIX_FADE_ID} from './params.ts';
import type {Values} from './params.ts';

export const PARTIALS = 32;

export type Voice = {
  values: Values;
  /** Played fundamental, in Hz. */
  frequency: number;
  /** Antenna gain, 0 to 1. Applied before the nonlinear stages. */
  gain: number;
  sampleRate: number;
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const hzToPitch = (hz: number) => 69 + 12 * Math.log2(hz / 440);

// ---- Oscillator bank -------------------------------------------------------------------------

const pulseCoeff = (n: number, d: number) => Math.sin(Math.PI * n * d) / (Math.PI * n * d);
/** Pulse-wave coefficient of harmonic n for duty cycle d, relative to the fundamental's. */
export const pulseCoefficient = (n: number, d: number) => pulseCoeff(n, d) / pulseCoeff(1, d);

/**
 * The duty cycle the voice uses at this frequency (trackedDuty in the DSP): below the knee it falls
 * in proportion to frequency, held between the floor and the duty cycle set.
 */
export const trackedDuty = (frequency: number, v: Values) =>
  Math.min(v[ID.duty], Math.max(v[ID.dutyFloor], v[ID.duty] * Math.min(1, frequency / v[ID.dutyKnee])));

export function harmonicCutoff(pitch: number, v: Values) {
  const start = v[ID.rolloffStart], end = v[ID.rolloffEnd];
  const position = clamp01((pitch - start) / Math.max(0.001, end - start));
  return 32 + v[ID.rolloffAmount] * position * (v[ID.minHarmonics] - 32);
}

export const pitchRolloff = (n: number, pitch: number, v: Values) =>
  1 / (1 + (n / Math.max(1, harmonicCutoff(pitch, v))) ** v[ID.sharpness]);

export function nyquistFadeBounds(sampleRate: number, v: Values) {
  const nyquist = sampleRate / 2;
  const fadeStart = v[ID.fadeStart], fadeEnd = v[ID.fadeEnd];
  return {start: nyquist * Math.min(fadeStart, fadeEnd - 0.001), end: nyquist * Math.max(fadeEnd, fadeStart + 0.001)};
}

export function nyquistFade(hz: number, sampleRate: number, v: Values) {
  const {start, end} = nyquistFadeBounds(sampleRate, v);
  return 1 - clamp01((hz - start) / Math.max(1, end - start));
}

/**
 * The phase added to a partial's share of the voice's one running phase: π/2 (a cosine), plus the dispersion curve, plus the family offset.
 * The DSP's `n * select2(n % 2, evenPhase, oddPhase)` turns odd partials (the fundamental among
 * them) by n × odd offset and even ones by n × even offset: fundamental-cycle radians, so each
 * family moves together as a time shift.
 */
export const partialPhase = (n: number, v: Values) =>
  Math.PI / 2 + v[ID.dispersion] * ((n - 1) / 31) ** 2 + n * (n % 2 === 1 ? v[ID.oddOffset] : v[ID.evenOffset]);

export type Partial = {
  n: number;
  hz: number;
  /** Pulse coefficient as the DSP uses it: signed, or its magnitude with the absolute switch on. */
  coefficient: number;
  rolloff: number;
  fade: number;
  /** Amplitude relative to the fundamental's pulse weight, before the antenna gain. Signed. */
  weight: number;
  /** Phase of this partial as a sine, in radians, with a negative weight folded in as +π. */
  phase: number;
};

/**
 * dutyLevel in the DSP: the gain that keeps the bank's power, after rolloff and Nyquist fade, what it
 * is at the duty cycle set, so a tracked narrower pulse does not get louder. 1 when nothing tracks.
 */
export function dutyLevel(frequency: number, sampleRate: number, v: Values) {
  const pitch = hzToPitch(frequency);
  const power = (duty: number) => Array.from({length: PARTIALS}, (_, i) =>
    (pulseCoefficient(i + 1, duty) * pitchRolloff(i + 1, pitch, v) * nyquistFade(frequency * (i + 1), sampleRate, v)) ** 2)
    .reduce((sum, x) => sum + x, 0);
  return Math.sqrt(power(v[ID.duty]) / Math.max(1e-9, power(trackedDuty(frequency, v))));
}

export function partials({values: v, frequency, sampleRate}: Voice): Partial[] {
  const pitch = hzToPitch(frequency);
  const absolute = v[ID.absolute] >= 0.5;
  const duty = trackedDuty(frequency, v);
  const level = dutyLevel(frequency, sampleRate, v);
  return Array.from({length: PARTIALS}, (_, i) => {
    const n = i + 1;
    const hz = frequency * n;
    const signed = pulseCoefficient(n, duty) * level;
    const coefficient = absolute ? Math.abs(signed) : signed;
    const rolloff = pitchRolloff(n, pitch, v);
    const fade = nyquistFade(hz, sampleRate, v);
    const weight = coefficient * rolloff * fade;
    return {n, hz, coefficient, rolloff, fade, weight, phase: partialPhase(n, v) + (weight < 0 ? Math.PI : 0)};
  });
}

// ---- Shape stages ----------------------------------------------------------------------------

export const rectify = (x: number, v: Values) => {
  const amount = v[ID.rectification], softness = v[ID.softness];
  return (1 - amount) * x + amount * (Math.sqrt(x * x + softness * softness) - softness);
};

export const saturate = (x: number, v: Values) => Math.tanh(v[ID.drive] * (x + v[ID.bias])) - Math.tanh(v[ID.drive] * v[ID.bias]);

/** FaustThereminVoice.ApplyShapeMix: the mix Unity sends, faded toward 0 between the rolloff notes. */
export function effectiveMix(v: Values, frequency: number) {
  const pitch = hzToPitch(Math.min(20000, Math.max(1, frequency)));
  const start = v[ID.rolloffStart], end = v[ID.rolloffEnd];
  const progress = end > start ? clamp01((pitch - start) / (end - start)) : (pitch > start ? 1 : 0);
  return v[ID.mix] * (1 - v[SHAPE_MIX_FADE_ID] * progress);
}

export const waveshape = (x: number, v: Values, mix: number) => (1 - mix) * x + mix * saturate(x, v);

// ---- Tone: fi.spectral_tilt(4, low, high − low, tilt) and fi.lowpass(2, cutoff) --------------

type Complex = [number, number];
const mul = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c];
const div = ([a, b]: Complex, [c, d]: Complex): Complex => {
  const m = c * c + d * d;
  return [(a * c + b * d) / m, (b * c - a * d) / m];
};
/** A digital section b(z) / a(z), with a[0] = 1, evaluated at z = e^{jω}. */
function section(b: number[], a: number[], omega: number): Complex {
  const at = (coefficients: number[]): Complex => coefficients.reduce<Complex>(
    ([re, im], c, k) => [re + c * Math.cos(-omega * k), im + c * Math.sin(-omega * k)], [0, 0]);
  return div(at(b), at(a));
}

// tf1s(b1, b0, a0, w1): bilinear transform of (b1·s + b0) / (s + a0), matched at w1.
function tf1s(b1: number, b0: number, a0: number, w1: number, sampleRate: number) {
  const c = 1 / Math.tan(w1 * 0.5 / sampleRate);
  const d = a0 + c;
  return {b: [(b0 + b1 * c) / d, (b0 - b1 * c) / d], a: [1, (a0 - c) / d]};
}

function tiltSections(v: Values, sampleRate: number) {
  const order = 4;
  const f0 = v[ID.tiltLow];
  const bandwidth = Math.max(1, v[ID.tiltHigh] - v[ID.tiltLow]);
  const alpha = v[ID.tilt];
  const T = 1 / sampleRate;
  const w0 = 2 * Math.PI * f0;
  const r = ((f0 + bandwidth) / f0) ** (1 / (order - 1));
  const prewarp = (w: number) => w0 * Math.tan(w * T / 2) / Math.tan(w0 * T / 2);
  return Array.from({length: order}, (_, i) => {
    const b0 = prewarp(w0 * r ** (-alpha + i));
    const a0 = prewarp(w0 * r ** i);
    const {b, a} = tf1s(1, b0, a0, 1, sampleRate);
    const g = a0 / b0;
    return {b: b.map(x => x * g), a};
  });
}

function lowpassSection(v: Values, sampleRate: number) {
  const c = 1 / Math.tan(2 * Math.PI * v[ID.cutoff] * 0.5 / sampleRate);
  const a1 = Math.SQRT2; // fi.lowpass(2): Butterworth
  const d = 1 + a1 * c + c * c;
  return {b: [1 / d, 2 / d, 1 / d], a: [1, 2 * (1 - c * c) / d, (1 - a1 * c + c * c) / d]};
}

export type Response = {tilt: Complex; lowpass: Complex; total: Complex};

export function toneResponse(v: Values, sampleRate: number) {
  const tilt = tiltSections(v, sampleRate);
  const lowpass = lowpassSection(v, sampleRate);
  return (hz: number): Response => {
    const omega = 2 * Math.PI * hz / sampleRate;
    const t = tilt.reduce<Complex>((h, s) => mul(h, section(s.b, s.a, omega)), [1, 0]);
    const l = section(lowpass.b, lowpass.a, omega);
    return {tilt: t, lowpass: l, total: mul(t, l)};
  };
}

export const magnitudeDb = ([re, im]: Complex) => 10 * Math.log10(Math.max(1e-24, re * re + im * im));

// ---- One period through every stage ----------------------------------------------------------

export const SAMPLES_PER_CYCLE = 512;

/** The settings each stage uses, so a change to one need not compute the stages before it again. */
export const STAGE_IDS = {
  bank: [ID.duty, ID.absolute, ID.dutyKnee, ID.dutyFloor, ID.dispersion, ID.oddOffset, ID.evenOffset,
    ID.rolloffAmount, ID.rolloffStart, ID.rolloffEnd, ID.minHarmonics, ID.sharpness, ID.fadeStart, ID.fadeEnd],
  rectify: [ID.rectification, ID.softness],
  shape: [ID.drive, ID.bias, ID.mix, SHAPE_MIX_FADE_ID, ID.rolloffStart, ID.rolloffEnd],
  tone: [ID.tilt, ID.tiltLow, ID.tiltHigh, ID.cutoff],
} as const;

// One cycle of a sine and a cosine: every harmonic's samples are entries of these.
const N = SAMPLES_PER_CYCLE;
const SIN = Float64Array.from({length: N}, (_, i) => Math.sin(2 * Math.PI * i / N));
const COS = Float64Array.from({length: N}, (_, i) => Math.cos(2 * Math.PI * i / N));

/** One period of the partials' sum, times the antenna gain. */
export function bankCycle(list: Partial[], gain: number) {
  const bank = new Float64Array(N);
  for (const p of list) {
    const amplitude = gain * Math.abs(p.weight);
    if (!amplitude) continue;
    const s = amplitude * Math.cos(p.phase), c = amplitude * Math.sin(p.phase);
    for (let i = 0, at = 0; i < N; i++, at = (at + p.n) % N) bank[i] += s * SIN[at] + c * COS[at];
  }
  return bank;
}

/**
 * One period after the tone stage. It is applied to the shaped period's harmonics below Nyquist, so it
 * shows the steady state without the aliasing the nonlinear stages cause in the real DSP; the live
 * scope shows the real output.
 */
export function toneCycle(shaped: Float64Array, v: Values, frequency: number, sampleRate: number) {
  const response = toneResponse(v, sampleRate);
  const output = new Float64Array(N);
  const harmonics = Math.min(N / 2 - 1, Math.floor((sampleRate / 2) / frequency));
  let dc = 0;
  for (let i = 0; i < N; i++) dc += shaped[i];
  output.fill(dc / N); // both filters pass DC unchanged
  for (let k = 1; k <= harmonics; k++) {
    let re = 0, im = 0;
    for (let i = 0, at = 0; i < N; i++, at = (at + k) % N) {
      re += shaped[i] * COS[at];
      im -= shaped[i] * SIN[at];
    }
    const [hr, hi] = response(k * frequency).total;
    const yr = (re * hr - im * hi) * 2 / N, yi = (re * hi + im * hr) * 2 / N;
    for (let i = 0, at = 0; i < N; i++, at = (at + k) % N) output[i] += yr * COS[at] - yi * SIN[at];
  }
  return output;
}

export const peakOf = (samples: ArrayLike<number>) => {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
};
