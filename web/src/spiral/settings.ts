import {noteName, pitchLabel} from '../lumatone/leadSheet/labels.ts';
import type {LabelMode} from '../lumatone/leadSheet/labels.ts';
import type {SourceKind} from '../visualizer/audioSource.ts';
import {tonneggColor} from '../visualizer/color.ts';
import {equalLandmarks, jiLandmarks} from '../visualizer/landmarks.ts';
import type {RatioLandmark} from '../visualizer/landmarks.ts';
import type {LandmarkSet, VisualizerConfig} from '../visualizer/frame.ts';

export type SpiralView = 'focused' | 'both' | 'magnitude';
export type TetLabels = LabelMode | 'none';
export type SpiralDisplay = 'flat' | 'trail' | 'particles';
export type SpaceMouseMode = 'spiral' | 'camera';

export type SpiralSettings = {
  /** 12-TET tuning reference for A4, in Hz. */
  a4: number;
  /** Pitch class (0 = C) of the 1:1 reference; it sits at twelve o'clock and takes the 1:1 color. */
  tonic: number;
  octavesBelow: number;
  octaves: number;
  fftSize: number;
  /** Phase-constancy tolerance in Hz: how far a partial may sit from a grid frequency and still show. */
  toleranceHz: number;
  view: SpiralView;
  /** Flat spiral, or the same spiral in 3D with its recent past trailing behind it as ribbons or particles. */
  display: SpiralDisplay;
  /** Seconds of history the 3D trail holds. */
  trailSeconds: number;
  /** Pitch width of one 3D trail column, in cents. Each column keeps its strongest analysis bin. */
  pitchStepCents: number;
  /** Time steps the 3D trail keeps along z. */
  timeSteps: number;
  /** Particle diameter, relative to the spacing between turns. */
  particleSize: number;
  particleOpacity: number;
  /** Whether a 3D mouse (SpaceNavigator) moves the spiral, as if held in the hand, or the camera. */
  spaceMouseMode: SpaceMouseMode;
  spaceMouseMoveSpeed: number;
  spaceMouseRotateSpeed: number;
  /** Seconds the 3D mouse's motion takes to build up and to coast down. 0 turns inertia off. */
  spaceMouseInertia: number;
  /** Reversals for a 3D mouse's movement, in screen axes: X left and right, Y up and down, Z in and out. */
  spaceMouseInvertX: boolean;
  spaceMouseInvertY: boolean;
  spaceMouseInvertZ: boolean;
  /** Reversals for its rotation: tilt about X, yaw about Y, roll about Z. */
  spaceMouseInvertTilt: boolean;
  spaceMouseInvertRoll: boolean;
  spaceMouseInvertYaw: boolean;
  source: SourceKind;
  toneRatios: string;
  toneAudible: boolean;
  /** Draw held notes from MIDI inputs on the spiral. */
  midi: boolean;
  /** Pitch bend range of the MIDI instrument, in semitones each way. */
  midiBendRange: number;
  /** Whether the settings sidebar is open. */
  sidebar: boolean;
  gainDb: number;
  rangeDb: number;
  contrast: number;
  thickness: number;
  aWeighting: boolean;
  show12: boolean;
  labels12: TetLabels;
  showJi: boolean;
  jiText: string;
  /** OKHSL lightness added per octave above the reference. Tonneggs use 0.1. */
  lightnessPerOctave: number;
};

export const JI_PRESETS: {name: string; ratios: string}[] = [
  {name: '5-limit, 12 tones', ratios: '1/1 16/15 9/8 6/5 5/4 4/3 45/32 3/2 8/5 5/3 9/5 15/8'},
  {name: '7-limit', ratios: '1/1 16/15 10/9 9/8 7/6 6/5 5/4 4/3 7/5 45/32 3/2 8/5 5/3 7/4 9/5 15/8'},
  {name: 'Harmonics 8–16', ratios: '8/8 9/8 10/8 11/8 12/8 13/8 14/8 15/8'},
  {name: 'Pythagorean, 12 tones', ratios: '1/1 256/243 9/8 32/27 81/64 4/3 729/512 3/2 128/81 27/16 16/9 243/128'},
  {name: 'Triad 4:5:6', ratios: '1/1 5/4 3/2'},
];

export const TUNER_TOLERANCE_HZ = 1.5;
export const MUSIC_TOLERANCE_HZ = 6;

export const defaultSettings: SpiralSettings = {
  a4: 440,
  tonic: 0,
  octavesBelow: 3,
  octaves: 8,
  fftSize: 4096,
  toleranceHz: MUSIC_TOLERANCE_HZ,
  view: 'focused',
  display: 'flat',
  trailSeconds: 6,
  pitchStepCents: 6,
  timeSteps: 180,
  particleSize: 1,
  particleOpacity: 0.35,
  spaceMouseMoveSpeed: 1,
  spaceMouseRotateSpeed: 1,
  spaceMouseMode: 'spiral',
  spaceMouseInertia: 0.5,
  spaceMouseInvertX: false,
  spaceMouseInvertY: false,
  spaceMouseInvertZ: false,
  spaceMouseInvertTilt: false,
  spaceMouseInvertRoll: false,
  spaceMouseInvertYaw: false,
  source: 'mic',
  toneRatios: '1/1 5/4 3/2',
  toneAudible: false,
  midi: false,
  midiBendRange: 2,
  sidebar: true,
  gainDb: 20,
  rangeDb: 60,
  contrast: 1,
  thickness: 1,
  aWeighting: true,
  show12: true,
  labels12: 'dozenal',
  showJi: false,
  jiText: JI_PRESETS[0].ratios,
  lightnessPerOctave: 0.1,
};

const STORAGE_KEY = 'spiralSpectrogram.settings.v1';

export function loadSettings(): SpiralSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const merged: Record<string, unknown> = {...defaultSettings};
    for (const key of Object.keys(defaultSettings)) {
      if (typeof stored[key] === typeof merged[key]) merged[key] = stored[key];
    }
    return merged as SpiralSettings;
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: SpiralSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable; the settings still apply for this visit.
  }
}

/** Frequency of the 1:1 reference: the tonic pitch class in octave 4, in 12-TET from A4. */
export const referenceFrequency = (settings: Pick<SpiralSettings, 'a4' | 'tonic'>) =>
  settings.a4 * 2 ** ((settings.tonic - 9) / 12);

export const minFrequency = (settings: SpiralSettings) =>
  referenceFrequency(settings) * 2 ** -settings.octavesBelow;

/** The landmark sets the page shows: 12-TET and a JI tuning system, styled so both can show at once. */
export function landmarkSets(settings: SpiralSettings): LandmarkSet[] {
  const sets: LandmarkSet[] = [];
  if (settings.show12) {
    const {labels12, tonic} = settings;
    sets.push({
      landmarks: equalLandmarks(12, step => labels12 === 'none' ? '' : pitchLabel(tonic + step, labels12)),
      opacity: settings.showJi ? 0.22 : 0.4,
      labelOffset: 15,
      fontSize: 14,
      tick: 5,
    });
  }
  if (settings.showJi) {
    sets.push({
      landmarks: jiLandmarks(settings.jiText),
      opacity: 0.6,
      labelOffset: settings.show12 ? 40 : 20,
      fontSize: 11,
      tick: settings.show12 ? 26 : 6,
    });
  }
  return sets;
}

const signedCents = (cents: number) => `${cents >= 0 ? '+' : '−'}${Math.abs(cents).toFixed(0)}¢`;

/** Readout text: frequency, nearest 12-TET note, and nearest JI landmark, with cents. */
export function describeFrequency(settings: SpiralSettings, frequency: number) {
  const midi = 69 + 12 * Math.log2(frequency / settings.a4);
  const note = Math.round(midi);
  const parts = [
    `${frequency.toFixed(frequency < 1000 ? 1 : 0)} Hz`,
    `${noteName(note, settings.labels12 === 'none' ? 'jazz' : settings.labels12)} ${signedCents((midi - note) * 100)}`,
  ];
  if (settings.showJi) {
    const turn = Math.log2(frequency / referenceFrequency(settings));
    let best: RatioLandmark | undefined;
    let bestCents = Infinity;
    for (const landmark of jiLandmarks(settings.jiText)) {
      const difference = turn - landmark.turn;
      const cents = (difference - Math.round(difference)) * 1200;
      if (Math.abs(cents) < Math.abs(bestCents)) {
        best = landmark;
        bestCents = cents;
      }
    }
    if (best) parts.push(`${best.label} ${signedCents(bestCents)}`);
  }
  return parts.join('  ·  ');
}

/** The page's settings as visualizer props. `focus` says whether a focus plugin is loaded. */
export function visualizerConfig(settings: SpiralSettings, focus: boolean): VisualizerConfig {
  return {
    mode: settings.display,
    range: {referenceFrequency: referenceFrequency(settings), octavesBelow: settings.octavesBelow, octaves: settings.octaves},
    landmarks: landmarkSets(settings),
    level: {
      show: focus ? settings.view : 'magnitude',
      gainDb: settings.gainDb,
      rangeDb: settings.rangeDb,
      contrast: settings.contrast,
      thickness: settings.thickness,
      aWeighting: settings.aWeighting,
    },
    trail: {
      seconds: settings.trailSeconds,
      pitchStepCents: settings.pitchStepCents,
      timeSteps: settings.timeSteps,
      particleSize: settings.particleSize,
      particleOpacity: settings.particleOpacity,
    },
    mouse3d: {
      mode: settings.spaceMouseMode,
      inertia: settings.spaceMouseInertia,
      moveSpeed: settings.spaceMouseMoveSpeed,
      rotateSpeed: settings.spaceMouseRotateSpeed,
      invertX: settings.spaceMouseInvertX,
      invertY: settings.spaceMouseInvertY,
      invertZ: settings.spaceMouseInvertZ,
      invertTilt: settings.spaceMouseInvertTilt,
      invertRoll: settings.spaceMouseInvertRoll,
      invertYaw: settings.spaceMouseInvertYaw,
    },
    color: tonneggColor(settings.lightnessPerOctave),
    describe: frequency => describeFrequency(settings, frequency),
  };
}
