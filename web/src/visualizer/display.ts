import {aWeightingDb} from './spectrum.ts';
import {css, tonneggRgb} from './color.ts';
import type {FrequencyRange, LandmarkSet, LevelConfig, SourceFrame, Theme, VisualizerSource} from './frame.ts';

// Drawing shared by the flat and 3D views.

export const FONT = `'Jetbrains Mono', monospace`;
/** Radius of the lowest frequency, as a fraction of the outer radius. */
export const INNER = 0.1;
/** CSS pixels around the spiral for landmark labels. */
export const MARGIN = 58;
/** Half the thickest mark, as a fraction of the spacing between turns. */
export const HALF_RING = 0.47;

// Canvas colors per theme. Marks fade toward the background, so quiet partials
// recede in either theme.
export const PALETTE: Record<Theme, {background: string; track: string; grey: number; readout: string; alphaFloor: number}> = {
  dark: {background: '#08080a', track: 'rgba(255,255,255,0.09)', grey: 110, readout: 'rgba(255,255,255,0.92)', alphaFloor: 0.25},
  // Over a light background, low alpha reads as pale, so start higher.
  light: {background: '#fafafa', track: 'rgba(0,0,0,0.12)', grey: 140, readout: 'rgba(0,0,0,0.87)', alphaFloor: 0.5},
};

export const minFrequency = (range: FrequencyRange) => range.referenceFrequency * 2 ** -range.octavesBelow;

/** Everything the guide drawing depends on, for cache keys. */
export const guidesKey = (range: FrequencyRange, landmarks: LandmarkSet[], theme: Theme, counterclockwise = false, followTurn = 0) =>
  JSON.stringify([theme, range.octaves, landmarks, counterclockwise, followTurn]);

/**
 * Draw the spiral track, landmark spokes, and labels on a square canvas of `size`
 * device pixels, where `px` is device pixels per CSS pixel. With `transparent`, only
 * the guides are drawn, for layering over a 3D scene. Sets that follow the fundamental are
 * turned by `followTurn`, a fraction of an octave.
 */
export function drawGuides(
  g: CanvasRenderingContext2D, size: number, px: number,
  range: FrequencyRange, sets: LandmarkSet[], theme: Theme, transparent = false, counterclockwise = false, followTurn = 0,
) {
  const turn = counterclockwise ? -1 : 1;
  const centre = size / 2;
  const outer = size / 2 - MARGIN * px;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  if (transparent) {
    g.clearRect(0, 0, size, size);
  } else {
    g.fillStyle = PALETTE[theme].background;
    g.fillRect(0, 0, size, size);
  }

  g.beginPath();
  for (let i = 0; i <= range.octaves * 120; i++) {
    const octave = i / 120;
    const angle = 2 * Math.PI * octave;
    const r = outer * (INNER + (1 - INNER) * octave / range.octaves);
    g.lineTo(centre + turn * r * Math.sin(angle), centre - r * Math.cos(angle));
  }
  g.strokeStyle = PALETTE[theme].track;
  g.lineWidth = px;
  g.stroke();

  // Spokes and labels take the hue of their position in the octave.
  const strength = theme === 'light' ? 1.4 : 1;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const set of sets) {
    g.font = `${set.fontSize * px}px ${FONT}`;
    for (const landmark of set.landmarks) {
      const at = landmark.turn + (set.follows ? followTurn : 0);
      const angle = 2 * Math.PI * at;
      const dx = turn * Math.sin(angle);
      const dy = -Math.cos(angle);
      g.strokeStyle = css(tonneggRgb(at, 0, theme === 'light' ? [0.45, 0.45] : [0.5, 0.5]));
      g.globalAlpha = Math.min(1, set.opacity * strength);
      g.lineWidth = px;
      g.beginPath();
      g.moveTo(centre + outer * INNER * 0.5 * dx, centre + outer * INNER * 0.5 * dy);
      g.lineTo(centre + (outer + set.tick * px) * dx, centre + (outer + set.tick * px) * dy);
      g.stroke();
      g.globalAlpha = 1;
      if (landmark.label) {
        g.fillStyle = css(tonneggRgb(at, 0, theme === 'light' ? [0.4, 0.4] : [0.72, 0.72]));
        g.fillText(landmark.label, centre + (outer + set.labelOffset * px) * dx, centre + (outer + set.labelOffset * px) * dy);
      }
    }
  }
}

/** The frames to draw this animation frame, on one shared grid. */
export type Frames = {
  list: SourceFrame[];
  minFrequency: number;
  binsPerOctave: number;
  /** The longest frame's bin count. */
  binCount: number;
};

/** Read every source. Frames whose grid differs from the first one's are skipped. */
export function readFrames(sources: VisualizerSource[], frames: Frames): Frames | undefined {
  frames.list.length = 0;
  frames.binCount = 0;
  for (const source of sources) {
    const frame = source.read();
    if (!frame) continue;
    if (!frames.list.length) {
      frames.minFrequency = frame.minFrequency;
      frames.binsPerOctave = frame.binsPerOctave;
    } else if (frame.binsPerOctave !== frames.binsPerOctave || Math.abs(frame.minFrequency / frames.minFrequency - 1) > 1e-6) {
      continue;
    }
    frames.list.push(frame);
    frames.binCount = Math.max(frames.binCount, frame.binCount);
  }
  return frames.list.length ? frames : undefined;
}

export const emptyFrames = (): Frames => ({list: [], minFrequency: 0, binsPerOctave: 0, binCount: 0});

/** Per-bin level weighting in dB, for 'amplitude' frames. */
export function weightsDb(frames: Frames, aWeighting: boolean) {
  const weights = new Float32Array(frames.binCount);
  if (!aWeighting) return weights;
  for (let k = 0; k < weights.length; k++) weights[k] = aWeightingDb(frames.minFrequency * 2 ** (k / frames.binsPerOctave));
  return weights;
}

/**
 * Fill `thickness` (0 to 1 per bin) and `focus` (0 to 1 per bin, for the grey view) from
 * the frames, keeping the stronger source where they overlap. Returns the bin of the
 * strongest focused tone among the 'amplitude' frames, or -1 when nothing stands out.
 */
export function computeThickness(frames: Frames, level: LevelConfig, weights: Float32Array, thickness: Float32Array, focus: Float32Array) {
  const focused = level.show === 'focused';
  let peak = -1;
  let peakValue = 0.2;
  thickness.fill(0);
  focus.fill(1);
  for (const frame of frames.list) {
    const values = frame.level;
    const frameFocus = frame.focus;
    for (let k = 0; k < frame.binCount; k++) {
      let value: number;
      let steady = 1;
      if (frame.scale === 'thickness') {
        value = values[k];
      } else {
        const db = 20 * Math.log10(values[k] + 1e-12) + level.gainDb + weights[k];
        let amount = (db + level.rangeDb) / level.rangeDb;
        if (amount <= 0) continue;
        if (amount > 1) amount = 1;
        const shaped = level.contrast === 1 ? amount : Math.pow(amount, level.contrast);
        if (frameFocus) steady = frameFocus[k];
        value = focused ? shaped * steady : shaped;
        if (shaped * steady > peakValue) {
          peakValue = shaped * steady;
          peak = k;
        }
      }
      if (value > thickness[k]) {
        thickness[k] = value;
        focus[k] = steady;
      }
    }
  }
  return peak;
}

const FOLLOW_HARMONICS = 10;
const FOLLOW_SECONDS = 0.05;
/** Follow turns are rounded to this fraction of an octave (0.6 cents), so a steady note leaves the guides cached. */
const FOLLOW_STEP = 1 / 2000;
/** A fundamental this close to the held one, in octaves (50 cents), is the same note moving: vibrato or a glide. */
const FOLLOW_NEAR = 1 / 24;
/** A different note must be the best guess for this long, in milliseconds, before the spokes go to it. */
const FOLLOW_CONFIRM_MS = 70;
/** ...and must score this much better than the held note still does. */
const FOLLOW_MARGIN = 1.1;
/** Thickness below which a peak is not a candidate, and below which the held note counts as ended. */
const FOLLOW_FLOOR = 0.25;

const harmonicOffsets = new Map<number, Int32Array>();
function offsetsFor(binsPerOctave: number) {
  let offsets = harmonicOffsets.get(binsPerOctave);
  if (!offsets) {
    offsets = Int32Array.from({length: FOLLOW_HARMONICS}, (_, h) => Math.round(binsPerOctave * Math.log2(h + 1)));
    harmonicOffsets.set(binsPerOctave, offsets);
  }
  return offsets;
}

/** How much the harmonic series on bin k carries: harmonics 1 to 10, each within two bins, weighted 1/sqrt(h). */
function harmonicScore(thickness: Float32Array, k: number, count: number, offsets: Int32Array) {
  let score = 0;
  for (let h = 0; h < offsets.length; h++) {
    const j = k + offsets[h];
    if (j + 2 >= count) break;
    score += Math.max(thickness[j - 2], thickness[j - 1], thickness[j], thickness[j + 1], thickness[j + 2]) / Math.sqrt(h + 1);
  }
  return score;
}

const estimate = {bin: -1, score: 0};

/**
 * A guess at the fundamental from the drawn thickness: among clear peaks, the one whose harmonic
 * series carries the most. This is a heuristic, not a pitch detector: it follows the strongest
 * harmonic stack, and a peak with no partner harmonics still counts as a fundamental. Returns -1
 * when nothing stands out. The same rule as MusicalityVR's SpiralVisualizer.EstimateFundamentalBin.
 */
export function estimateFundamentalBin(thickness: Float32Array, count: number, binsPerOctave: number) {
  const offsets = offsetsFor(binsPerOctave);
  estimate.bin = -1;
  estimate.score = 0;
  for (let k = 3; k < count - 3; k++) {
    const value = thickness[k];
    if (value < FOLLOW_FLOOR || value < thickness[k - 1] || value <= thickness[k + 1]) continue;
    const score = harmonicScore(thickness, k, count, offsets);
    if (score > estimate.score) {
      estimate.score = score;
      estimate.bin = k;
    }
  }
  return estimate.bin;
}

/** Where the following landmark sets have turned to. Keep one per view. */
export type Follower = {
  turn: number;
  started: boolean;
  last: number;
  /** The bin of the note being followed, or -1. */
  bin: number;
  /** A different note waiting to be confirmed, and since when (ms); -1 when there is none. */
  pending: number;
  pendingSince: number;
};
export const newFollower = (): Follower => ({turn: 0, started: false, last: 0, bin: -1, pending: -1, pendingSince: 0});

/**
 * Move the follower toward the fundamental of what `thickness` shows. `now` is in milliseconds.
 *
 * A guess near the held note is followed at once, so vibrato and glides stay live, and so is any
 * guess once the held note has ended. A different note while the held one still sounds has to
 * score clearly better and stay the best guess for FOLLOW_CONFIRM_MS, which drops the brief wrong
 * guesses at onsets and between notes at the cost of that delay on a legato change. The spokes
 * ease to the note the short way round, so a steady note does not make them shimmer. With nothing
 * sounding they stay where they were.
 */
export function followFundamental(follower: Follower, thickness: Float32Array, frames: Frames, range: FrequencyRange, now: number) {
  const seconds = Math.min(0.25, Math.max(0, (now - follower.last) / 1000));
  follower.last = now;
  const count = frames.binCount;
  const best = estimateFundamentalBin(thickness, count, frames.binsPerOctave);
  const near = Math.max(1, Math.round(frames.binsPerOctave * FOLLOW_NEAR));
  if (best < 0) {
    follower.pending = -1;
  } else if (follower.bin < 0 || Math.abs(best - follower.bin) <= near) {
    follower.bin = best;
    follower.pending = -1;
  } else {
    // What the held note still carries, at its strongest bin within reach.
    const offsets = offsetsFor(frames.binsPerOctave);
    let held = 0;
    let heldPeak = 0;
    for (let k = Math.max(3, follower.bin - near); k <= Math.min(count - 4, follower.bin + near); k++) {
      if (thickness[k] > heldPeak) heldPeak = thickness[k];
      const score = harmonicScore(thickness, k, count, offsets);
      if (score > held) held = score;
    }
    if (heldPeak < FOLLOW_FLOOR) {
      follower.bin = best;
      follower.pending = -1;
    } else if (estimate.score < held * FOLLOW_MARGIN) {
      follower.pending = -1;
    } else if (follower.pending < 0 || Math.abs(best - follower.pending) > near) {
      follower.pending = best;
      follower.pendingSince = now;
    } else {
      follower.pending = best;
      if (now - follower.pendingSince >= FOLLOW_CONFIRM_MS) {
        follower.bin = best;
        follower.pending = -1;
      }
    }
  }
  if (follower.bin < 0) return;

  const octaves = Math.log2(frames.minFrequency / range.referenceFrequency) + follower.bin / frames.binsPerOctave;
  const turn = octaves - Math.floor(octaves);
  if (!follower.started) {
    follower.turn = turn;
    follower.started = true;
    return;
  }
  // The short way round: the difference is brought into -0.5 to 0.5 of a turn.
  let difference = turn - follower.turn;
  difference -= Math.round(difference);
  follower.turn += difference * (1 - Math.exp(-seconds / FOLLOW_SECONDS));
  follower.turn -= Math.floor(follower.turn);
}

/** The turn to draw following sets at this frame; 0 when no set follows, which also forgets the last note. */
export function followTurn(follower: Follower, sets: LandmarkSet[]) {
  if (!sets.some(set => set.follows)) {
    follower.started = false;
    follower.bin = follower.pending = -1;
    return 0;
  }
  return follower.started ? Math.round(follower.turn / FOLLOW_STEP) * FOLLOW_STEP : 0;
}

export const describeHz = (frequency: number) => `${frequency.toFixed(frequency < 1000 ? 1 : 0)} Hz`;
