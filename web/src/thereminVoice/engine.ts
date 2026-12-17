import {FaustMonoDspGenerator} from '@grame/faustwasm';
import type {FaustMonoAudioWorkletNode, LooseFaustDspFactory} from '@grame/faustwasm';
import {PARAMS, SHAPE_MIX_FADE_ID, ID} from './params.ts';
import type {Values} from './params.ts';
import {effectiveMix} from './model.ts';

// Runs the compiled development-theremin voice (public/dsp/thereminSquareOctFifth.wasm or its 1x build, built by
// scripts/build-theremin-dsp.mjs) in an AudioWorklet, so the page can be heard. As in Unity, the
// page plays frequency and gain where the antennas would, and computes shape/mix from the base mix
// and its frequency fade (FaustThereminVoice.ApplyShapeMix). Browser audition only: this is not the
// headset's audio path, and the browser's sample rate is the one chosen here.

// Two builds of the same voice, with the same controls in the same order: rectify and waveshape 2x
// oversampled, or run once per sample (thereminSquareOctFifth1x), which skips the half-sample
// oscillator bank and costs less. Unity has the same two plugins.
const dspName = (oversampled: boolean) => oversampled ? 'thereminSquareOctFifth' : 'thereminSquareOctFifth1x';
const factories = new Map<string, Promise<LooseFaustDspFactory>>();
function loadFactory(name: string) {
  const base = import.meta.env.BASE_URL;
  let factory = factories.get(name);
  if (!factory) {
    factory = Promise.all([
      fetch(`${base}dsp/${name}.wasm`).then(r => { if (!r.ok) throw new Error('The theremin DSP could not load.'); return r.arrayBuffer(); }),
      fetch(`${base}dsp/${name}.json`).then(r => { if (!r.ok) throw new Error('The theremin DSP description could not load.'); return r.text(); }),
    ]).then(async ([bytes, json]) => ({module: await WebAssembly.compile(bytes), json}))
      .catch(error => { factories.delete(name); throw error; });
    factories.set(name, factory);
  }
  return factory;
}

let processorId = 0;

export class VoiceEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  private node: FaustMonoAudioWorkletNode | null = null;
  private master: GainNode;
  private guide?: VoiceEngine;
  private loadingGuide?: Promise<void>;
  private listening = false;

  // Separate Faust instance on the same clock. Never feed its output into scoring.
  prepareGuide() {
    if (!this.loadingGuide) {
      const guide = new VoiceEngine(this.context);
      this.guide = guide;
      guide.values = this.values;
      guide.master.gain.value = 0;
      this.loadingGuide = guide.startNode(this.oversampled).then(() => {
        if (this.guide !== guide) guide.release();
        else if (this.oversampled !== guide.oversampled) return guide.setOversampled(this.oversampled);
      }).catch(error => {
        guide.release();
        this.loadingGuide = undefined;
        this.guide = undefined;
        throw error;
      });
    }
    return this.loadingGuide;
  }

  guideTone(pitch:number, volume:number, listen:boolean) {
    if (listen !== this.listening) {
      this.listening=listen;
      this.setLevel(this.level);
    }
    const guide=this.guide;
    if (!guide?.node) return;
    const sounding=Number.isFinite(pitch) && volume>0;
    if (sounding) guide.play(440*2**((pitch-69)/12),.6);
    else if (guide.gain) guide.play(guide.frequency,0);
    if (guide.level!==volume) guide.setLevel(volume);
  }
  private addresses = new Map<string, string>();
  private values: Values | null = null;
  private frequency = 220;
  private gain = 0;
  private level = 0;
  get pitchHz() { return this.frequency; }
  get amplitude() { return this.gain * this.level; }
  private oversampled = true;
  private swapping: Promise<void> = Promise.resolve();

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
   * primes the plugin first. A tilt high above Nyquist turns the filter state non-finite on the
   * first block, and it stays that way, so the values are fitted to the rate before audio runs.
   */
  static async create(valuesAt: (sampleRate: number) => Values, frequency: number, gain: number, oversampled = true) {
    // The system's own rate: the browser picks it, and the values are fitted to it (tilt high's cap).
    const context = new AudioContext({latencyHint: 'interactive'});
    const engine = new VoiceEngine(context);
    try {
      engine.values = valuesAt(context.sampleRate);
      engine.frequency = frequency;
      engine.gain = gain;
      await engine.startNode(oversampled);
      await context.resume();
      return engine;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  /** Builds a node of the chosen build, primes it with the current values, and puts it in place of the old one. */
  private async startNode(oversampled: boolean) {
    const loaded = await loadFactory(dspName(oversampled));
    const node = await new FaustMonoDspGenerator().createNode(this.context, undefined, loaded, false, 128, `theremin_voice_${++processorId}`);
    if (!node) throw new Error('The browser could not create the Faust AudioWorklet.');
    node.stop();
    const old = this.node;
    this.addresses = new Map(node.getDescriptors().map(descriptor => [descriptor.label, descriptor.address]));
    this.node = node;
    this.oversampled = oversampled;
    if (this.values) this.setValues(this.values);
    this.play(this.frequency, this.gain);
    node.connect(this.analyser);
    node.start();
    if (old) {
      old.stop();
      old.disconnect();
      old.destroy();
    }
  }

  get isOversampled() { return this.oversampled; }

  /**
   * Switches between the two builds while audio runs. The new node starts with fresh oscillators
   * and filters, so the switch can click; only the chosen build runs afterwards.
   */
  setOversampled(oversampled: boolean): Promise<void> {
    this.swapping = this.swapping.then(() =>
      this.node && oversampled !== this.oversampled && this.context.state !== 'closed' ? this.startNode(oversampled) : undefined);
    return Promise.all([this.swapping,this.guide?.node ? this.guide.setOversampled(oversampled) : undefined]).then(()=>undefined);
  }

  private set(path: string, value: number) {
    const address = this.addresses.get(path);
    if (address && Number.isFinite(value)) this.node?.setParamValue(address, value);
  }

  /** The voice's knob values; frequency and gain come from play(). */
  setValues(values: Values) {
    this.guide?.setValues(values);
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
    this.level = Math.min(1, Math.max(0, level));
    this.master.gain.setTargetAtTime(this.listening ? 0 : this.level, this.context.currentTime, 0.02);
  }

  private release() {
    this.set('source/gain', 0);
    this.node?.stop();
    this.node?.disconnect();
    this.node?.destroy();
    this.node = null;
    this.analyser.disconnect();
    this.master.disconnect();
  }

  async close() {
    await Promise.allSettled([this.swapping,this.loadingGuide,this.guide?.swapping]);
    this.guide?.release();
    this.guide=undefined;
    this.release();
    if (this.context.state !== 'closed') await this.context.close();
  }
}

/**
 * The rate an AudioContext runs at on this system (the output device's), read from a context made and
 * closed at once, so the pictures match the audio before audio is started. 48 kHz if none can be made.
 */
export function systemSampleRate() {
  try {
    const probe = new AudioContext();
    const rate = probe.sampleRate;
    void probe.close();
    return rate;
  } catch {
    return 48000;
  }
}
