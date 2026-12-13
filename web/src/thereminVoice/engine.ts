import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {PARAMS, SHAPE_MIX_FADE_ID, ID} from './params.ts';
import type {Values} from './params.ts';
import {effectiveMix} from './model.ts';

// Runs the compiled development-theremin voice (public/dsp/thereminSquareOctFifth.wasm, built by
// scripts/build-theremin-dsp.mjs) in an AudioWorklet, so the page can be heard. As in Unity, the
// page plays frequency and gain where the antennas would, and computes shape/mix from the base mix
// and its frequency fade (FaustThereminVoice.ApplyShapeMix). Browser audition only: this is not the
// headset's audio path, and the browser's sample rate is the one chosen here.

const NAME = 'thereminSquareOctFifth';
let factory: Promise<LooseFaustDspFactory> | null = null;
function loadFactory() {
  const base = import.meta.env.BASE_URL;
  factory ??= Promise.all([
    fetch(`${base}dsp/${NAME}.wasm`).then(r => { if (!r.ok) throw new Error('The theremin DSP could not load.'); return r.arrayBuffer(); }),
    fetch(`${base}dsp/${NAME}.json`).then(r => { if (!r.ok) throw new Error('The theremin DSP description could not load.'); return r.text(); }),
  ]).then(async ([bytes, json]) => ({module: await WebAssembly.compile(bytes), json}))
    .catch(error => { factory = null; throw error; });
  return factory;
}

let processorId = 0;

export class VoiceEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private addresses = new Map<string, string>();
  private values: Values | null = null;
  private frequency = 220;
  private gain = 0;

  private constructor(context: AudioContext) {
    this.context = context;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 4096;
    this.master = context.createGain();
    this.master.gain.value = 0.25;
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
   * Values are set before the node processes anything: like Unity's DevelopmentTheremin.Awake, which
   * primes the plugin first. At 24 kHz the DSP's own tilt-high default (16 kHz) turns the filter
   * state non-finite on the first block, and it stays that way.
   */
  static async create(sampleRate: number, values: Values, frequency: number, gain: number) {
    const context = new AudioContext({sampleRate, latencyHint: 'interactive'});
    const engine = new VoiceEngine(context);
    try {
      const loaded = await loadFactory();
      const node = await new FaustMonoDspGenerator().createNode(context, undefined, loaded, false, 128, `theremin_voice_${++processorId}`);
      if (!node) throw new Error('The browser could not create the Faust AudioWorklet.');
      node.stop();
      for (const descriptor of node.getDescriptors()) engine.addresses.set(descriptor.label, descriptor.address);
      engine.node = node;
      engine.setValues(values);
      engine.play(frequency, gain);
      node.connect(engine.analyser);
      node.start();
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

  /** The voice's knob values; frequency and gain come from play(). */
  setValues(values: Values) {
    this.values = values;
    for (const param of PARAMS) {
      if (param.id === ID.frequency || param.id === ID.gain || param.id === ID.mix) continue;
      this.set(param.path, param.id === ID.usePitchSlider ? 0 : values[param.id]);
    }
    this.applyMix();
  }

  play(frequency: number, gain: number) {
    this.frequency = Math.min(20000, Math.max(1, frequency));
    this.gain = Math.min(1, Math.max(0, gain));
    this.set('source/frequency', this.frequency);
    this.set('source/gain', this.gain);
    this.applyMix();
  }

  private applyMix() {
    if (this.values && SHAPE_MIX_FADE_ID in this.values) this.set('shape/mix', effectiveMix(this.values, this.frequency));
  }

  private probe = new Float32Array(1024);
  /** False once the DSP's output has gone non-finite; its filter state does not recover from that. */
  outputFinite() {
    this.analyser.getFloatTimeDomainData(this.probe);
    return this.probe.every(Number.isFinite);
  }

  setLevel(level: number) {
    this.master.gain.setTargetAtTime(Math.min(1, Math.max(0, level)), this.context.currentTime, 0.02);
  }

  async close() {
    this.set('source/gain', 0);
    this.node?.stop();
    this.node?.disconnect();
    this.node?.destroy();
    this.node = null;
    if (this.context.state !== 'closed') await this.context.close();
  }
}
