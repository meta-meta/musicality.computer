import type {FocusConfig, FocusPlugin, FocusProcessor} from '../visualizer/frame.ts';

// Phase-constancy focus: an optional plugin for the spiral visualizer.
//
// This folder is kept apart from ../visualizer on purpose. It implements steps A5 and
// A6 of Hélie & Picasso, "The Snail: a real-time software application to visualize
// sounds" (DAFx-17), section 3.1, a method that the patent family FR3022391 /
// EP3155609 (CNRS) appears to cover. The visualizer runs without this folder: delete
// it, or build with VITE_SPIRAL_FOCUS=off, and no code from it is shipped. See
// musicality.meta/docs/spiral-spectrogram.md for the legal notes.
//
//   A5  demodulated phase: phase minus the rotation a sinusoid at the grid frequency would have made
//   A6  phase constancy: low-pass the unit phasor of the demodulated phase (Butterworth,
//       cutoff = tolerance in Hz, at the frame rate) and take its squared modulus
// Constancy is near 1 where the energy really is within ±tolerance of the grid frequency
// and near 0 elsewhere, so magnitude × constancy narrows each Fourier lobe to the tolerance.
//
// Demodulation is sampled at the frame rate, so energy one frame rate away from a grid
// frequency also looks stationary; the spectrum's short hop keeps that far down the
// window's sidelobes.

class PhaseConstancy implements FocusProcessor {
  /** Phase constancy index, 0 to 1. */
  readonly focus: Float32Array;

  private readonly frameRate: number;
  private readonly stepCos: Float64Array;
  private readonly stepSin: Float64Array;
  private readonly rotRe: Float64Array;
  private readonly rotIm: Float64Array;
  private readonly z1Re: Float64Array;
  private readonly z2Re: Float64Array;
  private readonly z1Im: Float64Array;
  private readonly z2Im: Float64Array;
  private frames = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;

  constructor({sampleRate, hop, frequencies, toleranceHz}: FocusConfig) {
    const n = frequencies.length;
    this.frameRate = sampleRate / hop;
    this.focus = new Float32Array(n);
    this.stepCos = new Float64Array(n);
    this.stepSin = new Float64Array(n);
    this.rotRe = new Float64Array(n).fill(1);
    this.rotIm = new Float64Array(n);
    this.z1Re = new Float64Array(n);
    this.z2Re = new Float64Array(n);
    this.z1Im = new Float64Array(n);
    this.z2Im = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const advance = 2 * Math.PI * frequencies[k] * hop / sampleRate;
      this.stepCos[k] = Math.cos(advance);
      this.stepSin[k] = Math.sin(advance);
    }
    this.setTolerance(toleranceHz);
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

  process(re: Float32Array, im: Float32Array) {
    const {focus, stepCos, stepSin, rotRe, rotIm, z1Re, z2Re, z1Im, z2Im, b0, b1, b2, a1, a2} = this;
    const renormalize = (this.frames & 1023) === 1023;
    for (let k = 0; k < focus.length; k++) {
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
      const r = re[k];
      const i = im[k];
      const m = Math.sqrt(r * r + i * i);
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
      focus[k] = c > 1 ? 1 : c;
    }
    this.frames++;
  }
}

const plugin: FocusPlugin = {
  name: 'Phase constancy',
  create: config => new PhaseConstancy(config),
};

export default plugin;
