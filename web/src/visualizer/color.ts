import Color from 'colorjs.io';
import type {ColorFunction, Theme} from './frame.ts';

const fraction = (value: number) => value - Math.floor(value);

// MusicalityVR's Tonnegg color (IntervalVizRetained.cs): OKHSL hue = position in the
// octave + 0.08333 turns so that 1:1 is red, full saturation, lightness 0.5 + 0.1 per
// octave from the reference. Lightness is clamped here so hue stays visible on a dark
// canvas across eight or more octaves; Tonneggs clamp only at 0 and 1. A light canvas
// uses a darker range, so the top octaves do not fade into the background.
export const LIGHTNESS_RANGE: Record<Theme, [number, number]> = {dark: [0.28, 0.9], light: [0.2, 0.68]};

// Match ThereminFreqVizRetained.PitchColor, including its movable pitch reference.
export function antennaRgb(hz:number, lowestHz:number):[number,number,number] {
  const hue=fraction(Math.log2(hz/lowestHz)+.05)*360;
  const lightness=Math.max(0,Math.min(1,Math.log2(hz/8)*.1));
  return new Color('okhsl',[hue,1,lightness]).to('srgb').coords.map(c=>
    Math.round(255*Math.max(0,Math.min(1,c??0)))) as [number,number,number];
}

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

/** The Tonnegg interval color as a visualizer color function. */
export function tonneggColor(lightnessPerOctave = 0.1): ColorFunction {
  // One function per setting, so the visualizer can tell by identity when colors change.
  let color = tonneggColors.get(lightnessPerOctave);
  if (!color) {
    color = (octaves, theme) => tonneggRgb(octaves, lightnessPerOctave, LIGHTNESS_RANGE[theme]);
    tonneggColors.set(lightnessPerOctave, color);
  }
  return color;
}
const tonneggColors = new Map<number, ColorFunction>();

export const css = ([r, g, b]: [number, number, number]) => `rgb(${r},${g},${b})`;
