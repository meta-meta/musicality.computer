import Color from 'colorjs.io';
import type {IconType} from 'react-icons';
import {LuGraduationCap, LuMonitor, LuMusic, LuPuzzle} from 'react-icons/lu';

// The menu's tabs and their colours, shared with the pieces of other pages shown in it.

export type TabId = 'sound' | 'display' | 'performance' | 'addons';
export const TABS: {id: TabId; label: string; icon: IconType; palette: string}[] = [
  {id: 'sound', label: 'Sound', icon: LuMusic, palette: 'cyan'},
  {id: 'display', label: 'Display', icon: LuMonitor, palette: 'purple'},
  {id: 'performance', label: 'Play along', icon: LuGraduationCap, palette: 'green'},
  {id: 'addons', label: 'Add-ons', icon: LuPuzzle, palette: 'orange'},
];

/** The Play along tab's look, for anything elsewhere in the menu that belongs to it. */
export const PERFORMANCE = TABS.find(tab => tab.id === 'performance')!;

// A tab's sections step through shades of its colour, lightest first, evenly spaced in OKHSL
// lightness so each step looks as far from the next as any other. The saturation is that of Chakra's
// base shade (500) of the tab's palette, and the hue turns a little across the sections, centred on
// that shade's hue, so neighbours differ in colour as well as lightness and the tab's own indicator
// still agrees with them.
const PALETTE_BASE: Record<string, string> = {cyan: '#06b6d4', purple: '#a855f7', orange: '#f97316', green: '#22c55e'};
const LIGHTEST = 0.86;
const DARKEST = 0.52;
const SINGLE = 0.72;
/** Degrees of OKHSL hue from the first section to the last. */
const HUE_SPREAD = 50;

export function sectionColors(palette: string, index: number, count: number) {
  const [hue, saturation] = new Color(PALETTE_BASE[palette] ?? PALETTE_BASE.cyan).to('okhsl').coords;
  const t = count > 1 ? index / (count - 1) : 0.5;
  const lightness = count > 1 ? LIGHTEST + (DARKEST - LIGHTEST) * t : SINGLE;
  const turned = ((hue ?? 0) + HUE_SPREAD * (t - 0.5) + 360) % 360;
  const color = new Color('okhsl', [turned, saturation ?? 1, lightness]).to('srgb').toGamut();
  const accent = color.toString({format: 'hex'});
  color.alpha = 0.12;
  return {accent, tint: color.toString()};
}

/** The voice editor's shade of the Sound tab's colour (its wordmark, and the menu's voice chooser). */
export const VOICE_SHADE = {palette: 'cyan', index: 0, count: 3} as const;

/** The space editor's shade of the Sound tab's colour (its wordmark, and the menu's space chooser). */
export const SPACE_SHADE = {palette: 'cyan', index: 1, count: 3} as const;

/** A shade of an accent at another OKHSL lightness, keeping its saturation, and its hue unless turned (degrees). */
export function relit(accent: string, lightness: number, turn = 0) {
  const [hue, saturation] = new Color(accent).to('okhsl').coords;
  return new Color('okhsl', [((hue ?? 0) + turn + 360) % 360, saturation ?? 1, lightness]).to('srgb').toGamut().toString({format: 'hex'});
}
