import type {FrameGrid, SourceFrame, VisualizerSource} from './frame.ts';

/** A tone whose frequency is known exactly. `level` is 0 to 1 and is drawn as the mark's thickness. */
export type Tone = {frequency: number; level: number};

const HALF_WIDTH_CENTS = 9;

// A visualizer source for tones that are known rather than measured: MIDI notes, or a
// synthesizer's own partials when it can say what it is sounding. Each tone is drawn
// as a narrow mark at its frequency. Nothing here listens to audio.
export class ToneSource implements VisualizerSource {
  private frame?: SourceFrame;
  private tones: Tone[] = [];

  /** Use the same grid as the other sources in the visualizer. */
  configure(grid: FrameGrid) {
    const current = this.frame;
    if (current && current.minFrequency === grid.minFrequency && current.binsPerOctave === grid.binsPerOctave && current.binCount === grid.binCount) return;
    this.frame = {...grid, level: new Float32Array(grid.binCount), scale: 'thickness'};
    this.render();
  }

  setTones(tones: Tone[]) {
    this.tones = tones;
    this.render();
  }

  read() {
    return this.tones.length ? this.frame : undefined;
  }

  private render() {
    const frame = this.frame;
    if (!frame) return;
    const {level, binsPerOctave, binCount, minFrequency} = frame;
    level.fill(0);
    const halfWidth = HALF_WIDTH_CENTS * binsPerOctave / 1200;
    for (const tone of this.tones) {
      if (!(tone.frequency > 0) || !(tone.level > 0)) continue;
      const centre = Math.log2(tone.frequency / minFrequency) * binsPerOctave;
      const first = Math.max(0, Math.ceil(centre - halfWidth));
      const last = Math.min(binCount - 1, Math.floor(centre + halfWidth));
      for (let k = first; k <= last; k++) {
        // A raised-cosine bump, so the mark tapers like a measured partial.
        const value = Math.min(1, tone.level) * (0.5 + 0.5 * Math.cos(Math.PI * (k - centre) / halfWidth));
        if (value > level[k]) level[k] = value;
      }
    }
  }
}

/**
 * Held MIDI notes as tones. Feed it raw MIDI messages; it tracks note on and off,
 * pitch bend, and channel pressure or breath (CC 2) per channel. Only fundamentals
 * are produced: a MIDI stream does not say what partials the receiving synthesizer makes.
 */
export class MidiTones {
  /** Frequency of a MIDI note number, which may be fractional. 12-TET from A4 = 440 Hz unless replaced. */
  frequencyOf = (note: number) => 440 * 2 ** ((note - 69) / 12);
  /** Pitch bend range in semitones each way. */
  bendRange = 2;

  private readonly held = new Map<number, number>(); // channel * 128 + note -> velocity 1..127
  private readonly bend = new Float32Array(16); // -1 to 1
  private readonly wind = new Float32Array(16).fill(-1); // 0 to 1, or -1 when the channel has sent none

  /** Returns true when the tones changed. */
  handle(data: ArrayLike<number>) {
    const status = data[0] & 0xf0;
    const channel = data[0] & 0x0f;
    if (status === 0x90 && data[2] > 0) this.held.set(channel * 128 + data[1], data[2]);
    else if (status === 0x80 || status === 0x90) this.held.delete(channel * 128 + data[1]);
    else if (status === 0xe0) this.bend[channel] = ((data[2] << 7 | data[1]) - 8192) / 8192;
    else if (status === 0xd0) this.wind[channel] = data[1] / 127;
    else if (status === 0xb0 && data[1] === 2) this.wind[channel] = data[2] / 127;
    else if (status === 0xb0 && (data[1] === 123 || data[1] === 120)) {
      for (const key of [...this.held.keys()]) if (key >> 7 === channel) this.held.delete(key);
    } else return false;
    return true;
  }

  reset() {
    this.held.clear();
    this.bend.fill(0);
    this.wind.fill(-1);
  }

  tones(): Tone[] {
    const tones: Tone[] = [];
    for (const [key, velocity] of this.held) {
      const channel = key >> 7;
      const wind = this.wind[channel];
      tones.push({
        frequency: this.frequencyOf((key & 127) + this.bend[channel] * this.bendRange),
        // A wind controller's breath is its loudness; otherwise use the key velocity.
        level: 0.25 + 0.75 * (wind >= 0 ? wind : velocity / 127),
      });
    }
    return tones;
  }
}
