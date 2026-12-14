import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {BRIDGE_POINTS, MAX_STRINGS, oversamplingFor, PARAMS, sizeFor, PER_STRING, stringLabel} from './params.ts';
import type {Values} from './params.ts';

// Runs the compiled sitar string model (public/dsp/sitarString-N.wasm, one for each number of strings in STRING_SIZES, built by
// scripts/build-sitar-dsp.mjs) in an AudioWorklet. The model's bridge is laid out in samples of
// string, so its behaviour depends on the sample rate; the page runs it at 48 kHz, the rate it was
// checked at.

const NAME = 'sitarString';
/** Length in metres, tension in newtons, density in grams per metre. */
/** `model` is the string's own values (PER_STRING), when given. */
export type StringState = {length: number; tension: number; density: number; model?: Values};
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
 *
 * It also times the model, at every factor including 1: the time each block took to compute as a
 * share of the block's own duration, sent to the page about twice a second as its average and its
 * worst block. Where the worklet has no fine clock, only a 1 ms one, the average is still right
 * over hundreds of blocks but a single block cannot be timed, and `fine` says so.
 *
 * And it photographs the first string's points over the bridge: after every 128 samples the model
 * computes, their displacements with the model's time at that sample, sent in batches. Faust's own
 * report of them comes every sixth block with no time, too sparse to strobe.
 */
const oversampleModule = (factor: number) => `(() => {
  const OS = ${factor};
  const find = name => { for (let o = globalThis; o; o = Object.getPrototypeOf(o)) { const d = Object.getOwnPropertyDescriptor(o, name); if (d) return d; } };
  const realFrame = find('currentFrame').get.bind(globalThis);
  const realRate = sampleRate;
  let frame = 0;
  if (OS > 1) {
    Object.defineProperty(globalThis, 'sampleRate', {value: realRate * OS, configurable: true});
    Object.defineProperty(globalThis, 'currentFrame', {get: () => frame, configurable: true});
  }
  const fine = typeof performance === 'object' && typeof performance.now === 'function';
  const clock = fine ? () => performance.now() : () => Date.now();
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
    snap(endFrame) {
      const dsp = this.fDSPCode;
      if (!this.snapPaths) {
        if (!dsp || !dsp.fOutputsItems || !dsp.fOutputsItems.length) return;
        const number = path => Number((/y[\\s_]*(\\d+)$/.exec(path) || [])[1]);
        // Faust lists a bargraph once for each place its signal is used, so a path can come twice.
        this.snapPaths = [...new Set(dsp.fOutputsItems)].filter(path => number(path) >= 1).sort((a, b) => number(a) - number(b));
        this.snapTimes = new Float64Array(4 * OS);
        this.snapData = new Float32Array(4 * OS * this.snapPaths.length);
        this.snapCount = 0;
      }
      const points = this.snapPaths.length;
      if (!points) return;
      this.snapTimes[this.snapCount] = endFrame / (realRate * OS);
      for (let i = 0; i < points; i++) this.snapData[this.snapCount * points + i] = dsp.getParamValue(this.snapPaths[i]);
      if (++this.snapCount === this.snapTimes.length) {
        this.port.postMessage({type: 'sitar-shapes', points, times: this.snapTimes.slice(), data: this.snapData.slice()});
        this.snapCount = 0;
      }
    }
    process(inputs, outputs, parameters) {
      const began = clock();
      const first = OS > 1 ? 0 : realFrame();
      const alive = OS > 1 ? this.oversampled(inputs, outputs, parameters) : super.process(inputs, outputs, parameters);
      if (OS === 1) this.snap(first + (outputs[0] && outputs[0][0] ? outputs[0][0].length : 128));
      const took = clock() - began, n = outputs[0] && outputs[0][0] ? outputs[0][0].length : 128;
      this.loadSpent = (this.loadSpent || 0) + took;
      this.loadWorst = Math.max(this.loadWorst || 0, took);
      this.loadFrames = (this.loadFrames || 0) + n;
      if (this.loadFrames >= realRate / 2) {
        this.port.postMessage({type: 'sitar-load', average: this.loadSpent / 1000 / (this.loadFrames / realRate), peak: this.loadWorst / 1000 / (n / realRate), fine});
        this.loadSpent = this.loadWorst = this.loadFrames = 0;
      }
      return alive;
    }
    oversampled(inputs, outputs, parameters) {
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
        this.snap(start + (k + 1) * n);
      }
      for (let c = 0; c < input.length; c++) this.osLast[c] = input[c][n - 1];
      for (let c = 0; c < out.length; c++) {
        const history = this.osHistory[c], to = out[c];
        // Past the two channels that are heard come the strings' own, read only for their spectra and
        // already low-passed in the model: every OS-th sample is taken, without the filter's cost.
        if (c >= 2) { for (let i = 0; i < n; i++) to[i] = history[TAPS - 1 + i * OS + OS - 1]; history.copyWithin(0, n * OS); continue; }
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

export const SHAPE_COUNT = 1024;
export const SHAPE_POINTS = BRIDGE_POINTS * 4;

export class SitarEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  /** Displacement of the first string's points over the bridge, sampled once per audio block: the first 8 × oversampling entries are in use. */
  readonly probes = new Float32Array(BRIDGE_POINTS * 4);
  /** Each string's pickup: the envelope of its own force on the bridge, before the output gain, sampled once per audio block. */
  readonly levels = new Float32Array(MAX_STRINGS);
  /** One analyser for each string of the model, on that string's own force on the bridge (not on the output, and not changed by the output level). */
  readonly stringAnalysers: AnalyserNode[] = [];
  /** How many strings the loaded model was compiled for; it can string any number up to that. */
  size = 0;
  /** The oversampling factor running: the model's rate is this many times the context's 48 kHz. */
  oversampling = 1;
  /**
   * The last SHAPE_COUNT photographs of the first string's points over the bridge (oversampleModule),
   * as a ring: photograph i, counted from the start, is at index i % SHAPE_COUNT, `written` is how
   * many there have been, `times` the model's time of each in seconds, and `data` holds `points`
   * displacements for each, SHAPE_POINTS apart.
   */
  readonly shapes = {times: new Float64Array(SHAPE_COUNT), data: new Float32Array(SHAPE_COUNT * SHAPE_POINTS), written: 0, points: BRIDGE_POINTS};
  /** The audio thread's load as the worklet last measured it (oversampleModule): shares of a block's duration. */
  load: {average: number; peak: number; fine: boolean} | null = null;
  /** The factor that was asked for when this engine was made. */
  asked = 1;
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private addresses = new Map<string, string>();
  private pluckBatch: {started: number; at: number} | null = null;
  private pluckCounts: number[] = [];
  private sentModels: Values[] = [];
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
      const url = URL.createObjectURL(new Blob([oversampleModule(factor)], {type: 'text/javascript'}));
      try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const node = await new FaustMonoDspGenerator().createNode(context, undefined, loaded, false, 128, `sitar_string_${++processorId}`);
      if (!node) throw new Error('The browser could not create the Faust AudioWorklet.');
      for (const descriptor of node.getDescriptors()) engine.addresses.set(descriptor.label, descriptor.address);
      node.setOutputParamHandler((path, value) => {
        const string = Number(/level[\s_]*(\d+)$/.exec(path)?.[1]);
        if (string >= 1 && string <= MAX_STRINGS) engine.levels[string - 1] = value;
      });
      node.port.addEventListener('message', event => {
        const data = event.data as {type?: string; average: number; peak: number; fine: boolean; points: number; times: Float64Array; data: Float32Array} | null;
        if (data?.type === 'sitar-load') engine.load = {average: data.average, peak: data.peak, fine: data.fine};
        if (data?.type === 'sitar-shapes' && data.points <= SHAPE_POINTS) {
          const {shapes} = engine;
          shapes.points = data.points;
          for (let i = 0; i < data.times.length; i++, shapes.written++) {
            const at = shapes.written % SHAPE_COUNT;
            shapes.times[at] = data.times[i];
            shapes.data.set(data.data.subarray(i * data.points, (i + 1) * data.points), at * SHAPE_POINTS);
          }
          engine.probes.set(data.data.subarray(data.data.length - data.points));
        }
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
      // The node's one output has two channels to hear and then one for each string of the model:
      // the first two go on to the output, each of the others to that string's analyser only.
      const outputs = 2 + engine.size;
      const splitter = context.createChannelSplitter(outputs);
      const heard = context.createChannelMerger(2);
      node.connect(splitter);
      splitter.connect(heard, 0, 0);
      splitter.connect(heard, 1, 1);
      heard.connect(engine.analyser);
      // An analyser is only run when it leads to the output: each goes on to a gain of nothing.
      const sink = context.createGain();
      sink.gain.value = 0;
      sink.connect(context.destination);
      for (let i = 0; i < engine.size; i++) {
        const analyser = context.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0;
        splitter.connect(analyser, 2 + i);
        analyser.connect(sink);
        engine.stringAnalysers.push(analyser);
      }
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
    // Each string's own dials are set with the string, and its impetus with its pluck.
    for (const param of PARAMS) if (!PER_STRING.includes(param.path)) this.set(param.path, values[param.path]);
  }

  /** Sets one string (0 is the first). The DSP smooths each value, so changing a sounding string slides (length) or bends (tension) the note. */
  setString(index: number, {length, tension, density, model}: StringState) {
    this.set(`strings/length ${index + 1}`, Math.min(700, Math.max(0.005, length)));
    this.set(`strings/tension ${index + 1}`, Math.min(4000, Math.max(1, tension)));
    this.set(`strings/density ${index + 1}`, Math.min(10, Math.max(0.05, density)));
    // The string's own dials. Only what has changed is sent: a pluck sets its string again.
    if (!model) return;
    const sent = this.sentModels[index] ?? (this.sentModels[index] = {});
    for (const path of PER_STRING) {
      if (path === 'string/tension' || path === 'string/density' || path === 'string/pluck amplitude' || sent[path] === model[path]) continue;
      sent[path] = model[path];
      this.set(stringLabel(path, index + 1), model[path]);
    }
  }

  /** Which string (0 is the first) the model reports the points over the bridge of. */
  setProbe(index: number) { this.set('probe/string', Math.min(this.size, Math.max(1, index + 1))); }

  setStrings(strings: StringState[]) {
    const strung = strings.slice(0, this.size);
    this.set('strings/count', strung.length);
    strung.forEach((string, index) => this.setString(index, string));
    this.levels.fill(0, strung.length);
  }

  /**
   * Plucks one string at `strength` (0 to 1) of `amplitude`, the string's own pluck impetus (0 to 4).
   * The model has one pluck amplitude for all strings and a share of it for each; the shared one is
   * held at its top, 4, and the string's share carries the string's impetus and the strength.
   */
  pluck(index: number, string: StringState, amplitude: number, strength = 1) {
    // The pluck is given to the model with the time it is due, SETTLE_MS from now, and plucks asked
    // for within 2 ms of each other (the strings of one strum step) get the same time. The strings
    // of a step then start on the same sample at every sample rate. Left to arrive when they
    // arrive, they start in different blocks of audio, differently at each rate since a block is
    // shorter when oversampled, and strings that share partials add up differently each time.
    this.setString(index, string);
    const now = performance.now();
    if (!this.pluckBatch || now - this.pluckBatch.started >= 2) this.pluckBatch = {started: now, at: this.context.currentTime + SETTLE_MS / 1000};
    const {at} = this.pluckBatch;
    this.set('string/pluck amplitude', 4, at);
    this.set(`strings/pluck strength ${index + 1}`, Math.min(4, Math.max(0, amplitude)) / 4 * Math.min(1, Math.max(0, strength)), at);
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
