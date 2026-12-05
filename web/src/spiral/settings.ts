import Color from 'colorjs.io';
import {pitchLabel} from '../lumatone/leadSheet/labels.ts';
import type {LabelMode} from '../lumatone/leadSheet/labels.ts';

export type SpiralView = 'focused' | 'both' | 'magnitude';
export type TetLabels = LabelMode | 'none';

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

export type Ratio = {numerator: number; denominator: number};
export type Landmark = {label: string; turn: number; ratio?: Ratio};

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const fraction = (value: number) => value - Math.floor(value);

/** Parse "3/2 5:4 2" into reduced ratios. Entries that are not positive integer ratios are skipped. */
export function parseRatios(text: string): Ratio[] {
  const ratios: Ratio[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const match = /^(\d+)(?:[/:](\d+))?$/.exec(token);
    if (!match) continue;
    const numerator = Number(match[1]);
    const denominator = Number(match[2] ?? 1);
    if (!numerator || !denominator) continue;
    const divisor = gcd(numerator, denominator);
    ratios.push({numerator: numerator / divisor, denominator: denominator / divisor});
  }
  return ratios;
}

/** JI landmarks by octave class: 3:1 and 3:2 share one angle and keep the first label. */
export function jiLandmarks(text: string): Landmark[] {
  const landmarks: Landmark[] = [];
  for (const ratio of parseRatios(text)) {
    const turn = fraction(Math.log2(ratio.numerator / ratio.denominator));
    if (landmarks.some(other => Math.abs(other.turn - turn) < 1e-9)) continue;
    landmarks.push({label: `${ratio.numerator}:${ratio.denominator}`, turn, ratio});
  }
  return landmarks.sort((a, b) => a.turn - b.turn);
}

export function tetLandmarks(settings: Pick<SpiralSettings, 'tonic' | 'labels12'>): Landmark[] {
  return Array.from({length: 12}, (_, step) => ({
    label: settings.labels12 === 'none' ? '' : pitchLabel(settings.tonic + step, settings.labels12),
    turn: step / 12,
  }));
}

// MusicalityVR's Tonnegg color (IntervalVizRetained.cs): OKHSL hue = position in the
// octave + 0.08333 turns so that 1:1 is red, full saturation, lightness 0.5 + 0.1 per
// octave from the reference. Lightness is clamped here so hue stays visible on a dark
// canvas across eight or more octaves; Tonneggs clamp only at 0 and 1. A light canvas
// uses a darker range, so the top octaves do not fade into the background.
export type CanvasTheme = 'dark' | 'light';
export const LIGHTNESS_RANGE: Record<CanvasTheme, [number, number]> = {dark: [0.28, 0.9], light: [0.2, 0.68]};

export function tonneggRgb(
  octavesFromReference: number,
  lightnessPerOctave = 0.1,
  [minLightness, maxLightness]: [number, number] = LIGHTNESS_RANGE.dark,
): [number, number, number] {
  const hue = fraction(fraction(octavesFromReference) + 0.08333) * 360;
  const lightness = Math.max(minLightness, Math.min(maxLightness, 0.5 + lightnessPerOctave * octavesFromReference));
  const {coords} = new Color('okhsl', [hue, 1, lightness]).to('srgb');
  return coords.map(c => Math.round(255 * Math.max(0, Math.min(1, c ?? 0)))) as [number, number, number];
}

export const css = ([r, g, b]: [number, number, number]) => `rgb(${r},${g},${b})`;
