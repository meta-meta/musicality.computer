import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {BRIDGE_POINTS, MAX_STRINGS, oversamplingFor, PARAMS, sizeFor} from './params.ts';
import type {Values} from './params.ts';

// Runs the compiled sitar string model (public/dsp/sitarString-N.wasm, one for each number of strings in STRING_SIZES, built by
// scripts/build-sitar-dsp.mjs) in an AudioWorklet. The model's bridge is laid out in samples of
// string, so its behaviour depends on the sample rate; the page runs it at 48 kHz, the rate it was
// checked at.

const NAME = 'sitarString';
/** Length in metres, tension in newtons, density in grams per metre. */
export type StringState = {length: number; tension: number; density: number};
export const SAMPLE_RATE = 48000;
/** The DSP smooths length over a few milliseconds; a pluck waits this long after a pitch change. */
const SETTLE_MS = 20;

// One compiled model for each number of strings in STRING_SIZES, loaded when first needed.
const factories = new Map<string, Promise<LooseFaustDspFactory>>();
function loadFactory(size: number, oversampling: number) {
  const base = import.meta.env.BASE_URL;
  const file = `${NAME}-${size}${oversampling > 1 ? `-x${oversampling}` : ''}`;
  let factory = factories.get(file);
  if (!factory) {
    factory = Promise.all([
      fetch(`${base}dsp/${file}.wasm`).then(r => { if (!r.ok) throw new Error('The sitar string DSP could not load.'); return r.arrayBuffer(); }),
      fetch(`${base}dsp/${file}.json`).then(r => { if (!r.ok) throw new Error('The sitar string DSP description could not load.'); return r.text(); }),
    ]).then(async ([bytes, json]) => ({module: await WebAssembly.compile(bytes), json}))
      .catch(error => { factories.delete(file); throw error; });
    factories.set(file, factory);
  }
  return factory;
}

let processorId = 0;

/**
 * Oversampling inside the audio worklet. The browser's audio stays at its usual rate; this module,
 * added to the worklet before Faust's own, makes the Faust processor believe the rate is `factor`
 * times higher, runs it `factor` blocks for each block of the browser's, and brings the result back
 * down with a low-pass of its own (Kaiser-windowed sinc, 40 taps per factor: flat to 19 kHz, 80 dB
 * down from 25 kHz). The other way, an AudioContext at 96 or 192 kHz, leaves that conversion to the
 * browser, and the owner heard the tone change with it.
 *
 * It relies on three things faustwasm 0.23 does in the worklet: it reads `sampleRate` and
 * `registerProcessor` from the global scope when its module is evaluated, and `currentFrame` from
 * the global scope in every block, to place timed parameter changes.
 */
const oversampleModule = (factor: number) => `(() => {
  const OS = ${factor};
  const find = name => { for (let o = globalThis; o; o = Object.getPrototypeOf(o)) { const d = Object.getOwnPropertyDescriptor(o, name); if (d) return d; } };
  const realFrame = find('currentFrame').get.bind(globalThis);
  const realRate = sampleRate;
  let frame = 0;
  Object.defineProperty(globalThis, 'sampleRate', {value: realRate * OS, configurable: true});
  Object.defineProperty(globalThis, 'currentFrame', {get: () => frame, configurable: true});
  const TAPS = 40 * OS + 1, BETA = 7.857, CUT = 22000 / (realRate * OS);
  const i0 = x => { let sum = 1, term = 1; for (let k = 1; k < 30; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };
  const fir = new Float32Array(TAPS);
  let total = 0;
  for (let i = 0; i < TAPS; i++) {
    const t = i - (TAPS - 1) / 2, r = 2 * i / (TAPS - 1) - 1;
    fir[i] = (t === 0 ? 2 * CUT : Math.sin(2 * Math.PI * CUT * t) / (Math.PI * t)) * i0(BETA * Math.sqrt(1 - r * r)) / i0(BETA);
    total += fir[i];
  }
  for (let i = 0; i < TAPS; i++) fir[i] /= total;
  const register = registerProcessor;
  globalThis.registerProcessor = (name, Base) => register(name, class extends Base {
    process(inputs, outputs, parameters) {
      const out = outputs[0], n = out[0] ? out[0].length : 128, input = inputs[0] || [];
      if (!this.osOut || this.osOut.length !== out.length || this.osN !== n) {
        this.osN = n;
        this.osOut = out.map(() => new Float32Array(n));
        this.osHistory = out.map(() => new Float32Array(TAPS - 1 + n * OS));
        this.osIn = [];
        this.osParams = {};
        this.osParamBuffers = {};
        this.osLast = [];
      }
      while (this.osIn.length < input.length) { this.osIn.push(new Float32Array(n)); this.osLast.push(0); }
      const start = realFrame() * OS;
      let alive = true;
      for (let k = 0; k < OS; k++) {
        // The input, by straight lines between its samples.
        for (let c = 0; c < input.length; c++) {
          const from = input[c], to = this.osIn[c];
          for (let i = 0; i < n; i++) {
            const at = (k * n + i + 1) / OS, j = Math.ceil(at) - 1, part = at - j;
            const before = j > 0 ? from[j - 1] : this.osLast[c];
            to[i] = before + (from[j] - before) * part;
          }
        }
        // Each parameter's values for this part of the block. Given the whole block each time, a
        // change inside it would be made again in every part: a pluck would fire OS times.
        for (const path in parameters) {
          const from = parameters[path];
          if (from.length === 1) { this.osParams[path] = from; continue; }
          const to = this.osParamBuffers[path] || (this.osParamBuffers[path] = new Float32Array(n));
          for (let i = 0; i < n; i++) to[i] = from[Math.floor((k * n + i) / OS)];
          this.osParams[path] = to;
        }
        frame = start + k * n;
        alive = super.process([this.osIn.slice(0, input.length)], [this.osOut], this.osParams) && alive;
        for (let c = 0; c < out.length; c++) this.osHistory[c].set(this.osOut[c], TAPS - 1 + k * n);
      }
      for (let c = 0; c < input.length; c++) this.osLast[c] = input[c][n - 1];
      for (let c = 0; c < out.length; c++) {
        const history = this.osHistory[c], to = out[c];
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let j = 0, at = i * OS + OS - 1; j < TAPS; j++) sum += fir[j] * history[at + j];
          to[i] = sum;
        }
        history.copyWithin(0, n * OS);
      }
      return alive;
    }
  });
})();`;

export class SitarEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  /** Displacement of the first string's points over the bridge, sampled once per audio block. */
  readonly probes = new Float32Array(BRIDGE_POINTS);
  /** Each string's pickup: the envelope of its own force on the bridge, before the output gain, sampled once per audio block. */
  readonly levels = new Float32Array(MAX_STRINGS);
  /** How many strings the loaded model was compiled for; it can string any number up to that. */
  size = 0;
  /** The oversampling factor running: the model's rate is this many times the context's 48 kHz. */
  oversampling = 1;
  /** The factor that was asked for when this engine was made. */
  asked = 1;
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private addresses = new Map<string, string>();
  private pluckBatch: {started: number; at: number} | null = null;
  private pluckCounts: number[] = [];
  private input: {stream: MediaStream; source: MediaStreamAudioSourceNode} | null = null;

  private constructor(context: AudioContext) {
    this.context = context;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0;
    this.master = context.createGain();
    this.master.gain.value = 0.5;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    this.analyser.connect(this.master);
    this.master.connect(limiter);
    limiter.connect(context.destination);
  }

  /**
   * `oversampling` is the factor asked for. The one used is the highest up to it that is compiled
   * for this many strings. The browser's audio runs at 48 kHz whatever the factor; the model is
   * oversampled inside the worklet (oversampleModule).
   */
  static async create(values: Values, strings: StringState[], oversampling = 1) {
    const factor = oversamplingFor(strings.length, oversampling);
    const context = new AudioContext({sampleRate: SAMPLE_RATE, latencyHint: 'interactive'});
    const engine = new SitarEngine(context);
    try {
      engine.size = sizeFor(strings.length);
      engine.oversampling = factor;
      engine.asked = oversampling;
      const loaded = await loadFactory(engine.size, factor);
      if (factor > 1) {
        const url = URL.createObjectURL(new Blob([oversampleModule(factor)], {type: 'text/javascript'}));
        try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      }
      const node = await new FaustMonoDspGenerator().createNode(context, undefined, loaded, false, 128, `sitar_string_${++processorId}`);
      if (!node) throw new Error('The browser could not create the Faust AudioWorklet.');
      for (const descriptor of node.getDescriptors()) engine.addresses.set(descriptor.label, descriptor.address);
      node.setOutputParamHandler((path, value) => {
        const point = Number(/y[\s_]*(\d+)$/.exec(path)?.[1]);
        if (point >= 1 && point <= BRIDGE_POINTS) engine.probes[point - 1] = value;
        const string = Number(/level[\s_]*(\d+)$/.exec(path)?.[1]);
        if (string >= 1 && string <= MAX_STRINGS) engine.levels[string - 1] = value;
      });
      engine.node = node;
      engine.setValues(values);
      engine.setStrings(strings);
      // The model's output is a force in displacement units per sample, a few hundredths at most.
      engine.set('output/level', 8);
      // The model has an audio input. A silent source keeps that input fed when no microphone is
      // connected, so the worklet always has a channel to read.
      const silence = context.createConstantSource();
      silence.offset.value = 0;
      silence.connect(node);
      silence.start();
      node.connect(engine.analyser);
      await context.resume();
      return engine;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  /** `time`, in the context's seconds, is when the model takes the value; without it, as soon as it arrives. */
  private set(path: string, value: number, time?: number) {
    const address = this.addresses.get(path);
    if (address && Number.isFinite(value)) this.node?.setParamValue(address, value, time);
  }

  setValues(values: Values) {
    for (const param of PARAMS) this.set(param.path, values[param.path]);
  }

  /** Sets one string (0 is the first). The DSP smooths each value, so changing a sounding string slides (length) or bends (tension) the note. Density is shared. */
  setString(index: number, {length, tension, density}: StringState) {
    this.set(`strings/length ${index + 1}`, Math.min(700, Math.max(0.005, length)));
    this.set(`strings/tension ${index + 1}`, Math.min(4000, Math.max(1, tension)));
    this.set('string/density', Math.min(10, Math.max(0.05, density)));
  }

  setStrings(strings: StringState[]) {
    const strung = strings.slice(0, this.size);
    this.set('strings/count', strung.length);
    strung.forEach((string, index) => this.setString(index, string));
    this.levels.fill(0, strung.length);
  }

  /** Plucks one string. The pluck amplitude is shared and read as the pluck starts, so plucks that start together use the last one's. */
  pluck(index: number, string: StringState, amplitude: number) {
    // The pluck is given to the model with the time it is due, SETTLE_MS from now, and plucks asked
    // for within 2 ms of each other (the strings of one strum step) get the same time. The strings
    // of a step then start on the same sample at every sample rate. Left to arrive when they
    // arrive, they start in different blocks of audio, differently at each rate since a block is
    // shorter when oversampled, and strings that share partials add up differently each time.
    this.setString(index, string);
    const now = performance.now();
    if (!this.pluckBatch || now - this.pluckBatch.started >= 2) this.pluckBatch = {started: now, at: this.context.currentTime + SETTLE_MS / 1000};
    const {at} = this.pluckBatch;
    this.set('string/pluck amplitude', Math.min(4, Math.max(0, amplitude)), at);
    this.set(`strings/pluck count ${index + 1}`, this.pluckCounts[index] = (this.pluckCounts[index] ?? 0) % 1000000 + 1, at);
  }

  get inputOn() { return this.input !== null; }

  /**
   * Feeds the browser's audio input (a microphone or line in) to the model, which routes it by its
   * "input" controls. The browser's echo cancelling, noise suppression and gain control are asked
   * off, since they are made for speech. The browser asks the user for permission.
   */
  async enableInput() {
    if (this.input || !this.node) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser offers no audio input here (it needs a secure page).');
    const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
    if (!this.node || this.context.state === 'closed') { stream.getTracks().forEach(track => track.stop()); return; }
    const source = this.context.createMediaStreamSource(stream);
    source.connect(this.node);
    this.input = {stream, source};
  }

  disableInput() {
    this.input?.source.disconnect();
    this.input?.stream.getTracks().forEach(track => track.stop());
    this.input = null;
  }

  mute(on: boolean) {
    this.set('string/mute', on ? 1 : 0);
  }

  setLevel(level: number) {
    this.master.gain.setTargetAtTime(Math.min(1, Math.max(0, level)), this.context.currentTime, 0.02);
  }

  private check = new Float32Array(1024);
  outputFinite() {
    this.analyser.getFloatTimeDomainData(this.check);
    return this.check.every(Number.isFinite);
  }

  async close() {
    this.disableInput();
    this.node?.setOutputParamHandler(null);
    this.node?.stop();
    this.node?.disconnect();
    this.node?.destroy();
    this.node = null;
    if (this.context.state !== 'closed') await this.context.close();
  }
}
