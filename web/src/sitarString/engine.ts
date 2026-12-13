import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {BRIDGE_POINTS, MAX_STRINGS, PARAMS, sizeFor} from './params.ts';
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
const factories = new Map<number, Promise<LooseFaustDspFactory>>();
function loadFactory(size: number) {
  const base = import.meta.env.BASE_URL;
  let factory = factories.get(size);
  if (!factory) {
    factory = Promise.all([
      fetch(`${base}dsp/${NAME}-${size}.wasm`).then(r => { if (!r.ok) throw new Error('The sitar string DSP could not load.'); return r.arrayBuffer(); }),
      fetch(`${base}dsp/${NAME}-${size}.json`).then(r => { if (!r.ok) throw new Error('The sitar string DSP description could not load.'); return r.text(); }),
    ]).then(async ([bytes, json]) => ({module: await WebAssembly.compile(bytes), json}))
      .catch(error => { factories.delete(size); throw error; });
    factories.set(size, factory);
  }
  return factory;
}

let processorId = 0;

export class SitarEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  /** Displacement of the first string's points over the bridge, sampled once per audio block. */
  readonly probes = new Float32Array(BRIDGE_POINTS);
  /** Each string's pickup: the envelope of its own force on the bridge, before the output gain, sampled once per audio block. */
  readonly levels = new Float32Array(MAX_STRINGS);
  /** How many strings the loaded model was compiled for; it can string any number up to that. */
  size = 0;
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private addresses = new Map<string, string>();
  private pluckTimers: number[][] = [];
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

  static async create(values: Values, strings: StringState[]) {
    const context = new AudioContext({sampleRate: SAMPLE_RATE, latencyHint: 'interactive'});
    const engine = new SitarEngine(context);
    try {
      engine.size = sizeFor(strings.length);
      const loaded = await loadFactory(engine.size);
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

  private set(path: string, value: number) {
    const address = this.addresses.get(path);
    if (address && Number.isFinite(value)) this.node?.setParamValue(address, value);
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

  /** Plucks one string. The pluck amplitude is shared and read as the pluck starts, so two plucks within 20 ms use the later one's. */
  pluck(index: number, string: StringState, amplitude: number) {
    const button = `strings/pluck ${index + 1}`;
    this.pluckTimers[index]?.forEach(clearTimeout);
    this.setString(index, string);
    this.set(button, 0);
    this.pluckTimers[index] = [
      window.setTimeout(() => { this.set('string/pluck amplitude', Math.min(4, Math.max(0, amplitude))); this.set(button, 1); }, SETTLE_MS),
      window.setTimeout(() => this.set(button, 0), SETTLE_MS + 60),
    ];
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
    this.pluckTimers.flat().forEach(clearTimeout);
    this.disableInput();
    this.node?.setOutputParamHandler(null);
    this.node?.stop();
    this.node?.disconnect();
    this.node?.destroy();
    this.node = null;
    if (this.context.state !== 'closed') await this.context.close();
  }
}
