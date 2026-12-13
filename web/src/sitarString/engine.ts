import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {BRIDGE_POINTS, PARAMS} from './params.ts';
import type {Values} from './params.ts';

// Runs the compiled sitar string model (public/dsp/sitarString.wasm, built by
// scripts/build-sitar-dsp.mjs) in an AudioWorklet. The model's bridge is laid out in samples of
// string, so its behaviour depends on the sample rate; the page runs it at 48 kHz, the rate it was
// checked at.

const NAME = 'sitarString';
/** Length in metres, tension in newtons, density in grams per metre. */
export type StringState = {length: number; tension: number; density: number};
export const SAMPLE_RATE = 48000;
/** The DSP smooths length over a few milliseconds; a pluck waits this long after a pitch change. */
const SETTLE_MS = 20;

let factory: Promise<LooseFaustDspFactory> | null = null;
function loadFactory() {
  const base = import.meta.env.BASE_URL;
  factory ??= Promise.all([
    fetch(`${base}dsp/${NAME}.wasm`).then(r => { if (!r.ok) throw new Error('The sitar string DSP could not load.'); return r.arrayBuffer(); }),
    fetch(`${base}dsp/${NAME}.json`).then(r => { if (!r.ok) throw new Error('The sitar string DSP description could not load.'); return r.text(); }),
  ]).then(async ([bytes, json]) => ({module: await WebAssembly.compile(bytes), json}))
    .catch(error => { factory = null; throw error; });
  return factory;
}

let processorId = 0;

export class SitarEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  /** Displacement of the string's points over the bridge, sampled once per audio block. */
  readonly probes = new Float32Array(BRIDGE_POINTS);
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private addresses = new Map<string, string>();
  private pluckTimers: number[] = [];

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

  static async create(values: Values, string: StringState) {
    const context = new AudioContext({sampleRate: SAMPLE_RATE, latencyHint: 'interactive'});
    const engine = new SitarEngine(context);
    try {
      const loaded = await loadFactory();
      const node = await new FaustMonoDspGenerator().createNode(context, undefined, loaded, false, 128, `sitar_string_${++processorId}`);
      if (!node) throw new Error('The browser could not create the Faust AudioWorklet.');
      for (const descriptor of node.getDescriptors()) engine.addresses.set(descriptor.label, descriptor.address);
      node.setOutputParamHandler((path, value) => {
        const point = Number(/y[\s_]*(\d+)$/.exec(path)?.[1]);
        if (point >= 1 && point <= BRIDGE_POINTS) engine.probes[point - 1] = value;
      });
      engine.node = node;
      engine.setValues(values);
      engine.setString(string);
      // The model's output is a force in displacement units per sample, a few hundredths at most.
      engine.set('output/level', 8);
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

  /** Sets the string. The DSP smooths each, so changing a sounding string slides (length) or bends (tension) the note. */
  setString({length, tension, density}: StringState) {
    this.set('string/length', Math.min(700, Math.max(0.005, length)));
    this.set('string/tension', Math.min(4000, Math.max(1, tension)));
    this.set('string/density', Math.min(10, Math.max(0.05, density)));
  }

  pluck(string: StringState, amplitude: number) {
    this.pluckTimers.forEach(clearTimeout);
    this.setString(string);
    this.set('string/pluck amplitude', Math.min(4, Math.max(0, amplitude)));
    this.set('string/pluck', 0);
    this.pluckTimers = [
      window.setTimeout(() => this.set('string/pluck', 1), SETTLE_MS),
      window.setTimeout(() => this.set('string/pluck', 0), SETTLE_MS + 60),
    ];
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
    this.pluckTimers.forEach(clearTimeout);
    this.node?.setOutputParamHandler(null);
    this.node?.stop();
    this.node?.disconnect();
    this.node?.destroy();
    this.node = null;
    if (this.context.state !== 'closed') await this.context.close();
  }
}
