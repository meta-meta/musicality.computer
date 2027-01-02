import {LIGHTNESS_RANGE, tonneggRgb} from 'spiral-slider-dials';
import type {ColorFunction} from './frame.ts';

// The Tonnegg and antenna colors are the dials package's; they are passed on here.
export {antennaRgb, css, LIGHTNESS_RANGE, tonneggRgb} from 'spiral-slider-dials';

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
