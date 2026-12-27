import {noteName} from '../lumatone/leadSheet/labels.ts';
import type {SweepBox} from './views.tsx';

// What the voice editor's browser audition plays, and how its notes are named.

export type PlaySettings = {frequency: number; gain: number; level: number; hold: boolean; loop: boolean; swell: boolean; box: SweepBox};
// The sweep box starts at C2–C6, gain 0 to 0.5 (the swell's old range: the pad's default gain to silence).
export const DEFAULT_BOX: SweepBox = {low: 36, high: 84, bottom: 0, top: 0.5};
export const DEFAULT_PLAY: PlaySettings = {frequency: 110, gain: 0.5, level: 0.25, hold: false, loop: false, swell: false, box: DEFAULT_BOX};
export const isBox = (box: unknown): box is SweepBox => !!box && typeof box === 'object' &&
  (['low', 'high', 'bottom', 'top'] as const).every(key => Number.isFinite((box as Record<string, unknown>)[key]));

export const midiDetail = (midi: number, dozenal:boolean) => `MIDI ${midi.toFixed(1)} · ${noteName(Math.round(midi), dozenal?'dozenal':'jazz')}`;
