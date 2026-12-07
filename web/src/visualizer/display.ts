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
export const guidesKey = (range: FrequencyRange, landmarks: LandmarkSet[], theme: Theme, counterclockwise = false) =>
  JSON.stringify([theme, range.octaves, landmarks, counterclockwise]);

/**
 * Draw the spiral track, landmark spokes, and labels on a square canvas of `size`
 * device pixels, where `px` is device pixels per CSS pixel. With `transparent`, only
 * the guides are drawn, for layering over a 3D scene.
 */
export function drawGuides(
  g: CanvasRenderingContext2D, size: number, px: number,
  range: FrequencyRange, sets: LandmarkSet[], theme: Theme, transparent = false, counterclockwise = false,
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
      const angle = 2 * Math.PI * landmark.turn;
      const dx = turn * Math.sin(angle);
      const dy = -Math.cos(angle);
      g.strokeStyle = css(tonneggRgb(landmark.turn, 0, theme === 'light' ? [0.45, 0.45] : [0.5, 0.5]));
      g.globalAlpha = Math.min(1, set.opacity * strength);
      g.lineWidth = px;
      g.beginPath();
      g.moveTo(centre + outer * INNER * 0.5 * dx, centre + outer * INNER * 0.5 * dy);
      g.lineTo(centre + (outer + set.tick * px) * dx, centre + (outer + set.tick * px) * dy);
      g.stroke();
      g.globalAlpha = 1;
      if (landmark.label) {
        g.fillStyle = css(tonneggRgb(landmark.turn, 0, theme === 'light' ? [0.4, 0.4] : [0.72, 0.72]));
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

export const describeHz = (frequency: number) => `${frequency.toFixed(frequency < 1000 ? 1 : 0)} Hz`;
