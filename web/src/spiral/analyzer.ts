import {Fft} from './fft.ts';

// Streaming analysis after Hélie & Picasso, "The Snail: a real-time software
// application to visualize sounds" (DAFx-17), section 3.1, and MusicalityVR's
// offline SnailAnalyzer.cs:
//   A1  Hann-windowed FFT of overlapping frames
//   A2  a log-spaced frequency grid tuned to the reference (600 points per octave = 2 cents)
//   A3  linear interpolation of the complex spectrum onto that grid
//   A4  magnitude and phase
//   A5  demodulated phase: phase minus the rotation a sinusoid at the grid frequency would have made
//   A6  phase constancy: low-pass the unit phasor of the demodulated phase (Butterworth,
//       cutoff = tolerance in Hz, at the frame rate) and take its squared modulus
// Constancy is near 1 where the energy really is within ±tolerance of the grid frequency
// and near 0 elsewhere, so magnitude × constancy narrows each Fourier lobe to the tolerance.
//
// Two choices here are not in the paper:
// - Phases are referenced to the window centre (bin k times (-1)^k). A windowed sinusoid then
//   has the same phase across its main lobe, so interpolating between FFT bins does not cancel.
// - The hop is fftSize / 16. Demodulation is sampled at the frame rate, so energy one frame
//   rate away from a grid frequency also looks stationary; at 16 bins that is far down the
//   Hann sidelobes.

export type AnalyzerConfig = {
  sampleRate: number;
  fftSize: number;
  minFrequency: number;
  octaves: number;
  binsPerOctave: number;
  toleranceHz: number;
};

export const HOP_DIVISOR = 16;

export class SpiralAnalyzer {
  readonly config: AnalyzerConfig;
  readonly hop: number;
  readonly frameRate: number;
  readonly binCount: number;
  readonly frequencies: Float32Array;
  /** Linear amplitude; a full-scale sinusoid reads 1. */
  readonly magnitude: Float32Array;
  /** Phase constancy index, 0 to 1. */
  readonly constancy: Float32Array;
  frames = 0;

  private readonly fft: Fft;
  private readonly window: Float32Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;
  private readonly scale: number;
  private readonly index: Uint32Array;
  private readonly fraction: Float32Array;
  private readonly stepCos: Float64Array;
  private readonly stepSin: Float64Array;
  private readonly rotRe: Float64Array;
  private readonly rotIm: Float64Array;
  private readonly z1Re: Float64Array;
  private readonly z2Re: Float64Array;
  private readonly z1Im: Float64Array;
  private readonly z2Im: Float64Array;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;

  constructor(config: AnalyzerConfig) {
    this.config = config;
    const {sampleRate, fftSize, minFrequency, binsPerOctave} = config;
    this.fft = new Fft(fftSize);
    this.hop = fftSize / HOP_DIVISOR;
    this.frameRate = sampleRate / this.hop;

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
    this.constancy = new Float32Array(n);
    this.index = new Uint32Array(n);
    this.fraction = new Float32Array(n);
    this.stepCos = new Float64Array(n);
    this.stepSin = new Float64Array(n);
    this.rotRe = new Float64Array(n).fill(1);
    this.rotIm = new Float64Array(n);
    this.z1Re = new Float64Array(n);
    this.z2Re = new Float64Array(n);
    this.z1Im = new Float64Array(n);
    this.z2Im = new Float64Array(n);

    for (let k = 0; k < n; k++) {
      const frequency = minFrequency * 2 ** (k / binsPerOctave);
      this.frequencies[k] = frequency;
      const position = frequency * fftSize / sampleRate;
      const k0 = Math.min(fftSize / 2 - 1, Math.floor(position));
      this.index[k] = k0;
      this.fraction[k] = position - k0;
      const advance = 2 * Math.PI * frequency * this.hop / sampleRate;
      this.stepCos[k] = Math.cos(advance);
      this.stepSin[k] = Math.sin(advance);
    }
    this.setTolerance(config.toleranceHz);
  }

  /** Second-order Butterworth low-pass at the frame rate. Keeps filter state. */
  setTolerance(hz: number) {
    const fc = Math.max(0.05, Math.min(hz, this.frameRate * 0.45));
    const w = 2 * Math.PI * fc / this.frameRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / Math.SQRT2;
    const a0 = 1 + alpha;
    this.b0 = (1 - cos) / 2 / a0;
    this.b1 = (1 - cos) / a0;
    this.b2 = this.b0;
    this.a1 = -2 * cos / a0;
    this.a2 = (1 - alpha) / a0;
  }

  /** Analyze one frame of fftSize samples; successive frames must be hop samples apart. */
  process(frame: Float32Array) {
    const {re, im, window, index, fraction, magnitude, constancy, scale} = this;
    const {stepCos, stepSin, rotRe, rotIm, z1Re, z2Re, z1Im, z2Im, b0, b1, b2, a1, a2} = this;
    const size = this.fft.size;
    for (let i = 0; i < size; i++) {
      re[i] = frame[i] * window[i];
      im[i] = 0;
    }
    this.fft.transform(re, im);
    const renormalize = (this.frames & 1023) === 1023;

    for (let k = 0; k < this.binCount; k++) {
      const k0 = index[k];
      const sign = k0 & 1 ? -1 : 1;
      const r0 = re[k0] * sign;
      const i0 = im[k0] * sign;
      const f = fraction[k];
      const r = r0 + (-re[k0 + 1] * sign - r0) * f;
      const i = i0 + (-im[k0 + 1] * sign - i0) * f;
      const m = Math.sqrt(r * r + i * i);
      magnitude[k] = m * scale;

      // Accumulated rotation exp(-i 2π f t_n) of the grid frequency.
      let cr = rotRe[k] * stepCos[k] + rotIm[k] * stepSin[k];
      let ci = rotIm[k] * stepCos[k] - rotRe[k] * stepSin[k];
      if (renormalize) {
        const norm = 1 / Math.sqrt(cr * cr + ci * ci);
        cr *= norm;
        ci *= norm;
      }
      rotRe[k] = cr;
      rotIm[k] = ci;

      // Unit phasor of the demodulated phase.
      let dr = 0;
      let di = 0;
      if (m > 1e-12) {
        const ur = r / m;
        const ui = i / m;
        dr = ur * cr - ui * ci;
        di = ur * ci + ui * cr;
      }
      const yr = b0 * dr + z1Re[k];
      z1Re[k] = b1 * dr - a1 * yr + z2Re[k];
      z2Re[k] = b2 * dr - a2 * yr;
      const yi = b0 * di + z1Im[k];
      z1Im[k] = b1 * di - a1 * yi + z2Im[k];
      z2Im[k] = b2 * di - a2 * yi;
      const c = yr * yr + yi * yi;
      constancy[k] = c > 1 ? 1 : c;
    }
    this.frames++;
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
