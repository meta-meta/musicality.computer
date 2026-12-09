import {noteName, pitchLabel} from '../lumatone/leadSheet/labels.ts';
import type {LabelMode} from '../lumatone/leadSheet/labels.ts';
import type {SourceKind} from '../visualizer/audioSource.ts';
import {tonneggColor} from '../visualizer/color.ts';
import {equalLandmarks, harmonicLandmarks, jiLandmarks} from '../visualizer/landmarks.ts';
import type {RatioLandmark} from '../visualizer/landmarks.ts';
import type {LandmarkSet, VisualizerConfig} from '../visualizer/frame.ts';

export type SpiralView = 'focused' | 'both' | 'magnitude';
export type TetLabels = LabelMode | 'none';
export type SpiralDisplay = 'flat' | 'trail' | 'particles';
export type SpaceMouseMode = 'spiral' | 'camera';

export type SpiralSettings = {
  /** 12-TET tuning reference for A4, in Hz. */
  a4: number;
  /** Frequency of the 1:1 reference, in Hz; its octaves sit at twelve o'clock and take the 1:1 color. */
  referenceHz: number;
  octavesBelow: number;
  counterclockwise: boolean;
  octaves: number;
  fftSize: number;
  /** Phase-constancy tolerance in Hz: how far a partial may sit from a grid frequency and still show. */
  toleranceHz: number;
  view: SpiralView;
  /** Flat spiral, or the same spiral in 3D with its recent past trailing behind it as ribbons or particles. */
  display: SpiralDisplay;
  /** Seconds of history the 3D trail holds. */
  trailSeconds: number;
  /** How far along z one second of the 3D trail reaches, in units of the spiral's outer radius. */
  trailDepthPerSecond: number;
  /** Pitch width of one 3D trail column, in cents. Each column keeps its strongest analysis bin. */
  pitchStepCents: number;
  /** Time steps the 3D trail keeps along z. */
  timeSteps: number;
  /** Particle diameter, relative to the spacing between turns. */
  particleSize: number;
  particleOpacity: number;
  trailTowardViewer: boolean;
  /** Vertical field of view of the web 3D views' camera, in degrees. */
  cameraFov: number;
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
  /** Ids of the settings sections that are open, separated by commas. */
  openSections: string;
  gainDb: number;
  rangeDb: number;
  contrast: number;
  thickness: number;
  aWeighting: boolean;
  show12: boolean;
  labels12: TetLabels;
  showJi: boolean;
  jiText: string;
  /** Show the harmonic series of the 1:1 reference as landmarks. */
  showHarmonics: boolean;
  /** The highest harmonic of the reference that gets a landmark. */
  harmonicLimit: number;
  /**
   * Draw the harmonic landmarks from the fundamental of what is sounding instead of from 1:1, so they
   * turn with the note. Read by this page's views and by MusicalityVR's native spiral.
   */
  harmonicsFollow: boolean;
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
  // C4 in 12-TET from A4 = 440.
  referenceHz: 440 * 2 ** (-9 / 12),
  octavesBelow: 3,
  counterclockwise: false,
  octaves: 8,
  fftSize: 4096,
  toleranceHz: MUSIC_TOLERANCE_HZ,
  view: 'focused',
  display: 'flat',
  trailSeconds: 6,
  trailDepthPerSecond: 0.4,
  pitchStepCents: 6,
  timeSteps: 180,
  particleSize: 1,
  particleOpacity: 0.35,
  trailTowardViewer: false,
  cameraFov: 45,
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
  openSections: 'source,reference,view,level',
  gainDb: 20,
  rangeDb: 60,
  contrast: 1,
  thickness: 1,
  aWeighting: true,
  show12: true,
  labels12: 'dozenal',
  showJi: false,
  jiText: JI_PRESETS[0].ratios,
  showHarmonics: false,
  harmonicLimit: 16,
  harmonicsFollow: false,
  lightnessPerOctave: 0.1,
};

export const MIN_REFERENCE_HZ = 27.5;
export const MAX_REFERENCE_HZ = 1760;
export const MAX_HARMONIC_LIMIT = 64;
const harmonicLimit = (settings: Pick<SpiralSettings, 'harmonicLimit'>) =>
  Math.min(MAX_HARMONIC_LIMIT, Math.max(1, Math.round(settings.harmonicLimit)));

export const STORAGE_KEY = 'spiralSpectrogram.settings.v1';

export function loadSettings(): SpiralSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const merged: Record<string, unknown> = {...defaultSettings};
    for (const key of Object.keys(defaultSettings)) {
      if (typeof stored[key] === typeof merged[key]) merged[key] = stored[key];
    }
    const settings = merged as SpiralSettings;
    // Earlier versions kept the reference as a pitch class in octave 4, tuned from A4.
    if (typeof stored.referenceHz !== 'number' && typeof stored.tonic === 'number') {
      settings.referenceHz = settings.a4 * 2 ** ((stored.tonic - 9) / 12);
    }
    if (!(settings.referenceHz >= MIN_REFERENCE_HZ && settings.referenceHz <= MAX_REFERENCE_HZ)) {
      settings.referenceHz = defaultSettings.referenceHz;
    }
    return settings;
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

/** Frequency of the 1:1 reference. */
export const referenceFrequency = (settings: Pick<SpiralSettings, 'referenceHz'>) => settings.referenceHz;

/** MIDI note number of a frequency, with its fraction, in 12-TET from the settings' A4. */
const midiNumber = (settings: Pick<SpiralSettings, 'a4'>, frequency: number) =>
  69 + 12 * Math.log2(frequency / settings.a4);

/**
 * The 12-TET pitch class (0 = C) nearest the reference. The 12-TET spokes are equal steps from
 * the reference and take their names from this, so when the reference is not a 12-TET pitch the
 * names are those of the nearest notes.
 */
export const referencePitchClass = (settings: Pick<SpiralSettings, 'a4' | 'referenceHz'>) =>
  ((Math.round(midiNumber(settings, settings.referenceHz)) % 12) + 12) % 12;

/** Retune A4 and move the reference with it, so the reference stays the same note. */
export const withA4 = (settings: SpiralSettings, a4: number): SpiralSettings =>
  ({...settings, a4, referenceHz: settings.referenceHz * a4 / settings.a4});

export const minFrequency = (settings: SpiralSettings) =>
  referenceFrequency(settings) * 2 ** -settings.octavesBelow;

/**
 * The landmark sets the page shows: 12-TET, a JI tuning system, and the harmonic series of the
 * reference. Each shown set takes the next ring of labels outward, so they can show together;
 * with all three the rings are pulled closer to stay inside the margin.
 */
export function landmarkSets(settings: SpiralSettings): LandmarkSet[] {
  const sets: LandmarkSet[] = [];
  const all = settings.show12 && settings.showJi && settings.showHarmonics;
  if (settings.show12) {
    const {labels12} = settings;
    const tonic = referencePitchClass(settings);
    sets.push({
      landmarks: equalLandmarks(12, step => labels12 === 'none' ? '' : pitchLabel(tonic + step, labels12)),
      opacity: settings.showJi || settings.showHarmonics ? 0.22 : 0.4,
      labelOffset: all ? 13 : 15,
      fontSize: 14,
      tick: all ? 4 : 5,
    });
  }
  if (settings.showJi) {
    sets.push({
      landmarks: jiLandmarks(settings.jiText),
      opacity: 0.6,
      labelOffset: all ? 30 : settings.show12 ? 40 : 20,
      fontSize: 11,
      tick: all ? 18 : settings.show12 ? 26 : 6,
    });
  }
  if (settings.showHarmonics) {
    const ring = sets.length;
    sets.push({
      landmarks: harmonicLandmarks(harmonicLimit(settings)),
      follows: settings.harmonicsFollow,
      opacity: 0.6,
      labelOffset: [20, 40, 48][ring],
      fontSize: ring === 2 ? 10 : 11,
      tick: [6, 26, 37][ring],
    });
  }
  return sets;
}

const signedCents = (cents: number) => `${cents >= 0 ? '+' : '−'}${Math.abs(cents).toFixed(0)}¢`;

/** Readout text: frequency, nearest 12-TET note, and nearest JI landmark, with cents. */
export function describeFrequency(settings: SpiralSettings, frequency: number) {
  const midi = midiNumber(settings, frequency);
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
  if (settings.showHarmonics) {
    // The nearest harmonic itself, not its octave class: 6 reads as ×6 although it sits on the ×3 spoke.
    const multiple = frequency / referenceFrequency(settings);
    const harmonic = Math.round(multiple);
    if (harmonic >= 1 && harmonic <= harmonicLimit(settings)) {
      parts.push(`×${harmonic} ${signedCents(1200 * Math.log2(multiple / harmonic))}`);
    }
  }
  return parts.join('  ·  ');
}

/** The page's settings as visualizer props. `focus` says whether a focus plugin is loaded. */
export function visualizerConfig(settings: SpiralSettings, focus: boolean): VisualizerConfig {
  return {
    mode: settings.display,
    range: {referenceFrequency: referenceFrequency(settings), octavesBelow: settings.octavesBelow, octaves: settings.octaves},
    counterclockwise: settings.counterclockwise,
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
      depth: settings.trailDepthPerSecond * settings.trailSeconds,
      pitchStepCents: settings.pitchStepCents,
      timeSteps: settings.timeSteps,
      particleSize: settings.particleSize,
      particleOpacity: settings.particleOpacity,
      towardViewer: settings.trailTowardViewer,
    },
    fov: Math.min(120, Math.max(10, settings.cameraFov)),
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
