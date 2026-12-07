import {SpectrumAnalyzer} from './spectrum.ts';
import type {FocusPlugin, SourceFrame, VisualizerSource} from './frame.ts';

export type SourceKind = 'mic' | 'tone';
export type AnalysisParams = {
  fftSize: number;
  minFrequency: number;
  octaves: number;
  /** Passed to the focus plugin, when there is one. */
  toleranceHz: number;
  focus?: FocusPlugin;
};
export type Tone = {frequencies: number[]; audible: boolean};

export const BINS_PER_OCTAVE = 600;

// Posts exact, gap-free blocks of input samples, so successive analysis frames are a
// fixed hop apart. An AnalyserNode polled per animation frame cannot give that.
const TAP = `
class SpiralTap extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1024); this.fill = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.block[this.fill++] = channel[i];
        if (this.fill === this.block.length) { this.port.postMessage(this.block.slice()); this.fill = 0; }
      }
    }
    return true;
  }
}
registerProcessor('spiral-tap', SpiralTap);
`;

type Graph = {
  context: AudioContext;
  stream?: MediaStream;
  tap: AudioWorkletNode;
  nodes: AudioNode[];
  toneBus?: GainNode;
  monitor?: GainNode;
  oscillators: OscillatorNode[];
};

// A visualizer source fed by the microphone or a built-in test tone. Owns the audio
// graph and the spectrum analyzer; keep it out of React state and Redux.
export class AudioSpectrumSource implements VisualizerSource {
  analyzer: SpectrumAnalyzer | null = null;
  frozen = false;
  onEnded?: () => void;

  private graph?: Graph;
  private generation = 0;
  private params: AnalysisParams;
  private tone: Tone = {frequencies: [], audible: false};
  private frame = new Float32Array(0);
  private pending = new Float32Array(0);
  private fill = 0;

  constructor(params: AnalysisParams) {
    this.params = params;
  }

  read(): SourceFrame | undefined {
    return this.analyzer?.frame;
  }

  get sampleRate() {
    return this.graph?.context.sampleRate ?? 0;
  }

  configure(params: AnalysisParams) {
    const previous = this.params;
    this.params = params;
    if (!this.graph) return;
    if (previous.fftSize === params.fftSize && previous.minFrequency === params.minFrequency && previous.octaves === params.octaves && previous.focus === params.focus) {
      this.analyzer?.focus?.setTolerance(params.toleranceHz);
    } else {
      this.build();
    }
  }

  setTone(tone: Tone) {
    this.tone = tone;
    this.applyTone();
  }

  async start(kind: SourceKind) {
    this.stop();
    const token = this.generation;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      if (kind === 'mic') {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires localhost or HTTPS and a browser with microphone support.');
        stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1}});
      }
      context = new AudioContext();
      const url = URL.createObjectURL(new Blob([TAP], {type: 'application/javascript'}));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (token !== this.generation) throw new Error('superseded');

      const tap = new AudioWorkletNode(context, 'spiral-tap', {numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit'});
      const mute = context.createGain();
      mute.gain.value = 0;
      tap.connect(mute);
      mute.connect(context.destination);
      const graph: Graph = {context, stream, tap, nodes: [tap, mute], oscillators: []};
      if (stream) {
        const source = context.createMediaStreamSource(stream);
        source.connect(tap);
        graph.nodes.push(source);
        stream.getAudioTracks()[0]?.addEventListener('ended', () => {
          if (this.graph === graph) {
            this.stop();
            this.onEnded?.();
          }
        }, {once: true});
      } else {
        graph.toneBus = context.createGain();
        graph.toneBus.connect(tap);
        graph.monitor = context.createGain();
        graph.monitor.gain.value = 0;
        graph.toneBus.connect(graph.monitor);
        graph.monitor.connect(context.destination);
        graph.nodes.push(graph.toneBus, graph.monitor);
      }
      this.graph = graph;
      this.build();
      this.applyTone();
      tap.port.onmessage = event => {
        if (this.graph === graph) this.push(event.data as Float32Array);
      };
      await context.resume();
    } catch (reason) {
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close().catch(() => {});
      if (token !== this.generation) return false;
      this.stop();
      throw reason instanceof Error ? reason : new Error('The audio input could not start.');
    }
    return true;
  }

  stop() {
    this.generation++;
    const graph = this.graph;
    this.graph = undefined;
    this.analyzer = null;
    if (!graph) return;
    graph.tap.port.onmessage = null;
    graph.oscillators.forEach(oscillator => oscillator.stop());
    graph.stream?.getTracks().forEach(track => track.stop());
    graph.nodes.forEach(node => node.disconnect());
    void graph.context.close().catch(() => {});
  }

  private build() {
    if (!this.graph) return;
    this.analyzer = new SpectrumAnalyzer({
      ...this.params,
      sampleRate: this.graph.context.sampleRate,
      binsPerOctave: BINS_PER_OCTAVE,
    });
    this.frame = new Float32Array(this.params.fftSize);
    this.pending = new Float32Array(this.analyzer.hop);
    this.fill = 0;
  }

  private applyTone() {
    const graph = this.graph;
    if (!graph?.toneBus || !graph.monitor) return;
    const {context} = graph;
    graph.oscillators.forEach(oscillator => {
      oscillator.stop();
      oscillator.disconnect();
    });
    // Eight partials at 1/h, so the display has overtones to show.
    const harmonics = 8;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let h = 1; h <= harmonics; h++) imag[h] = 1 / h;
    const wave = context.createPeriodicWave(real, imag, {disableNormalization: true});
    const frequencies = this.tone.frequencies.filter(f => f > 0 && f < context.sampleRate / 2);
    graph.toneBus.gain.value = 0.2 / Math.max(1, frequencies.length);
    graph.monitor.gain.value = this.tone.audible ? 0.5 : 0;
    graph.oscillators = frequencies.map(frequency => {
      const oscillator = context.createOscillator();
      oscillator.setPeriodicWave(wave);
      oscillator.frequency.value = frequency;
      oscillator.connect(graph.toneBus!);
      oscillator.start();
      return oscillator;
    });
  }

  private push(block: Float32Array) {
    const analyzer = this.analyzer;
    if (!analyzer || this.frozen) return;
    const {frame, pending} = this;
    const hop = pending.length;
    for (let i = 0; i < block.length; i++) {
      pending[this.fill++] = block[i];
      if (this.fill === hop) {
        frame.copyWithin(0, hop);
        frame.set(pending, frame.length - hop);
        analyzer.process(frame);
        this.fill = 0;
      }
    }
  }
}
