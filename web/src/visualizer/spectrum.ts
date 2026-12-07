import {Fft} from './fft.ts';
import type {FocusPlugin, FocusProcessor, SourceFrame} from './frame.ts';

// A streaming spectrum on a log-frequency grid. This is ordinary Fourier analysis:
//   1  Hann-windowed FFT of overlapping frames
//   2  a log-spaced frequency grid tuned to the reference
//   3  linear interpolation of the complex spectrum onto that grid
//   4  magnitude
// It follows steps A1 to A4 of Hélie & Picasso, "The Snail: a real-time software
// application to visualize sounds" (DAFx-17), section 3.1. The paper's phase steps,
// A5 and A6, are not here: they are an optional focus plugin (see ./frame.ts and
// ../visualizer-focus), which receives the complex grid spectrum from this class.
//
// Two choices here are not in the paper:
// - Phases are referenced to the window centre (bin k times (-1)^k). A windowed sinusoid then
//   has the same phase across its main lobe, so interpolating between FFT bins does not cancel.
// - The hop is fftSize / 16, finer than a magnitude display needs. A focus plugin samples
//   phase at the frame rate, and a short hop pushes its aliases far down the Hann sidelobes.

export type SpectrumConfig = {
  sampleRate: number;
  fftSize: number;
  minFrequency: number;
  octaves: number;
  binsPerOctave: number;
  focus?: FocusPlugin;
  toleranceHz: number;
};

export const HOP_DIVISOR = 16;

export class SpectrumAnalyzer {
  readonly config: SpectrumConfig;
  readonly hop: number;
  readonly binCount: number;
  readonly frequencies: Float32Array;
  /** Linear amplitude; a full-scale sinusoid reads 1. */
  readonly magnitude: Float32Array;
  readonly frame: SourceFrame;
  readonly focus?: FocusProcessor;

  private readonly fft: Fft;
  private readonly window: Float32Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;
  private readonly gridRe: Float32Array;
  private readonly gridIm: Float32Array;
  private readonly scale: number;
  private readonly index: Uint32Array;
  private readonly fraction: Float32Array;

  constructor(config: SpectrumConfig) {
    this.config = config;
    const {sampleRate, fftSize, minFrequency, binsPerOctave} = config;
    this.fft = new Fft(fftSize);
    this.hop = fftSize / HOP_DIVISOR;

    const maxFrequency = Math.min(minFrequency * 2 ** config.octaves, sampleRate * 0.45);
    this.binCount = Math.max(2, Math.floor(Math.log2(maxFrequency / minFrequency) * binsPerOctave) + 1);
    const n = this.binCount;

    this.window = new Float32Array(fftSize);
    let sum = 0;
    for (let i = 0; i < fftSize; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / fftSize);
      sum += this.window[i];
    }
    this.scale = 2 / sum;
    this.re = new Float32Array(fftSize);
    this.im = new Float32Array(fftSize);

    this.frequencies = new Float32Array(n);
    this.magnitude = new Float32Array(n);
    this.gridRe = new Float32Array(n);
    this.gridIm = new Float32Array(n);
    this.index = new Uint32Array(n);
    this.fraction = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const frequency = minFrequency * 2 ** (k / binsPerOctave);
      this.frequencies[k] = frequency;
      const position = frequency * fftSize / sampleRate;
      const k0 = Math.min(fftSize / 2 - 1, Math.floor(position));
      this.index[k] = k0;
      this.fraction[k] = position - k0;
    }

    this.focus = config.focus?.create({sampleRate, hop: this.hop, frequencies: this.frequencies, toleranceHz: config.toleranceHz});
    this.frame = {minFrequency, binsPerOctave, binCount: n, level: this.magnitude, scale: 'amplitude', focus: this.focus?.focus};
  }

  /** Analyze one frame of fftSize samples; successive frames must be hop samples apart. */
  process(samples: Float32Array) {
    const {re, im, window, index, fraction, magnitude, gridRe, gridIm, scale} = this;
    const size = this.fft.size;
    for (let i = 0; i < size; i++) {
      re[i] = samples[i] * window[i];
      im[i] = 0;
    }
    this.fft.transform(re, im);
    for (let k = 0; k < this.binCount; k++) {
      const k0 = index[k];
      const sign = k0 & 1 ? -1 : 1;
      const r0 = re[k0] * sign;
      const i0 = im[k0] * sign;
      const f = fraction[k];
      const r = r0 + (-re[k0 + 1] * sign - r0) * f;
      const i = i0 + (-im[k0 + 1] * sign - i0) * f;
      gridRe[k] = r;
      gridIm[k] = i;
      magnitude[k] = Math.sqrt(r * r + i * i) * scale;
    }
    this.focus?.process(gridRe, gridIm);
  }
}

// IEC 61672 A-weighting in dB. A stand-in for the paper's ISO 226 loudness
// conversion, which needs a calibrated sound pressure level the browser does not have.
export function aWeightingDb(f: number) {
  const f2 = f * f;
  const ra = (12194 ** 2 * f2 * f2) /
    ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return 20 * Math.log10(ra) + 2;
}
