// Macro knobs: a design aid for collapsing the voice's many settings onto the theremin's few physical
// knobs. A macro is a value from 0 to 1; each of its mappings sets one voice parameter to a point
// between two ends, `from` at 0 and `to` at 1. The mapping is one way: turning the macro sets the
// parameters, and changing a parameter afterwards does not move the macro.
//
// Kept in localStorage apart from the voice's settings, where Unity reads them (DevelopmentTheremin).

import {clampValue, paramById, valuePerTurn} from './params.ts';
import type {Values, VoiceParam} from './params.ts';

/** The parameters a set of macros maps: the voice's (the default), or the space editor's. */
export type ParamSet = {byId: (id: number) => VoiceParam | undefined; clamp: (id: number, value: number) => number};
export const VOICE_PARAM_SET: ParamSet = {byId: paramById, clamp: clampValue};

const STORAGE_KEY = 'thereminVoice.macros.v1';

export type MacroMapping = {paramId: number; from: number; to: number};
export type Macro = {id: string; name: string; value: number; mappings: MacroMapping[]};

/**
 * Where a parameter sits at t, in the space its dial turns in: linear for the spiral dials, and
 * logarithmic (equal ratios) for frequencies, whose dials turn once per octave. Pitch parameters are
 * stored as MIDI notes, so linear is already equal ratios of frequency. A switch flips at t = 0.5
 * when its two ends differ.
 */
export function lerpParam(param: VoiceParam, from: number, to: number, t: number) {
  if (param.kind === 'switch') return (t < 0.5 ? from : to) >= 0.5 ? 1 : 0;
  if (param.kind === 'hertz' && from > 0 && to > 0) return from * (to / from) ** t;
  return from + (to - from) * t;
}

/** The parameter values a macro sets at its current value. */
export function macroValues(macro: Macro, set: ParamSet = VOICE_PARAM_SET): Values {
  return Object.fromEntries(macro.mappings.flatMap(mapping => {
    const param = set.byId(mapping.paramId);
    return param ? [[mapping.paramId, set.clamp(mapping.paramId, lerpParam(param, mapping.from, mapping.to, macro.value))]] : [];
  }));
}

/**
 * A new mapping's ends: 0 at the parameter's current value, and 1 half a turn of its dial away, so the
 * two handles start on opposite sides: half a turn of a spiral dial, 1.5 octaves on a frequency dial
 * (18 semitones for a MIDI note). Toward the parameter's maximum, unless that end is too near. A switch
 * starts off at 0 and on at 1.
 */
export function defaultMapping(param: VoiceParam, current: number, set: ParamSet = VOICE_PARAM_SET): MacroMapping {
  if (param.kind === 'switch') return {paramId: param.id, from: 0, to: 1};
  const shift = (direction: number) =>
    param.kind === 'hertz' ? current * 2 ** (1.5 * direction)
      : param.kind === 'midi' ? current + 18 * direction
        : current + direction * valuePerTurn(param) / 2;
  const up = shift(1);
  return {paramId: param.id, from: current, to: set.clamp(param.id, up <= param.max ? up : shift(-1))};
}

export function nextMacroName(macros: Macro[]) {
  for (let n = 1; ; n++) if (!macros.some(macro => macro.name === `Macro ${n}`)) return `Macro ${n}`;
}

/** A macro's name, or "unnamed" when it was cleared (its headset knob then keeps its own label). */
export const macroName = (macro: Macro) => macro.name.trim() || 'unnamed';

export const newMacro = (macros: Macro[]): Macro =>
  ({id: crypto.randomUUID(), name: nextMacroName(macros), value: 0, mappings: []});

/** Macros from stored or loaded JSON; anything malformed is dropped, and mappings to unknown parameters. */
export function readMacros(stored: unknown, set: ParamSet = VOICE_PARAM_SET): Macro[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((macro: Partial<Macro>) => {
    if (!macro || typeof macro.id !== 'string' || typeof macro.name !== 'string' || !Number.isFinite(macro.value) || !Array.isArray(macro.mappings)) return [];
    const mappings = macro.mappings.flatMap((mapping: Partial<MacroMapping>) => {
      if (!mapping || !Number.isFinite(mapping.from) || !Number.isFinite(mapping.to)) return [];
      if (typeof mapping.paramId !== 'number' || !set.byId(mapping.paramId)) return [];
      return [{paramId: mapping.paramId!, from: set.clamp(mapping.paramId!, mapping.from!), to: set.clamp(mapping.paramId!, mapping.to!)}];
    });
    return [{id: macro.id, name: macro.name, value: Math.min(1, Math.max(0, macro.value!)), mappings}];
  });
}

// ---- Where the theremin's knobs are ----
// The first three macros are on the theremin's knobs, the voice's and the space's macros of one number on
// the same knob. How far a knob is turned belongs to the player and to instrument presets, not to a voice
// or space preset: loading one of those leaves the knobs where they are, and its macros set what they map
// from there. Macros past the third have no knob, so their turn stays with their preset.

export const KNOB_COUNT = 3;
const KNOBS_KEY = 'theremin.knobs.v1';

/** Each knob's position, 0 to 1; anything else (undefined, or an instrument's -1) is not known. */
export type KnobPositions = (number | null | undefined)[];
const isPosition = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

export const positionsOf = (macros: Macro[]): KnobPositions => macros.slice(0, KNOB_COUNT).map(macro => macro.value);

/** The macros with each knob's turned to its position, where that is known. */
export const atKnobs = (macros: Macro[], positions: KnobPositions): Macro[] =>
  macros.map((macro, i) => {
    const position = i < KNOB_COUNT ? positions[i] : undefined;
    return isPosition(position) ? {...macro, value: position} : macro;
  });

/** Stored macros brought to where the knobs are now, and the values those that moved set: a knob may have
 *  been turned on another page. One that has not moved leaves its settings as they were adjusted by hand. */
export function followKnobs(stored: Macro[], positions: KnobPositions, set: ParamSet = VOICE_PARAM_SET): {macros: Macro[]; values: Values} {
  const macros = atKnobs(stored, positions);
  const moved = macros.filter((macro, i) => macro.value !== stored[i].value);
  return {macros, values: moved.reduce<Values>((values, macro) => ({...values, ...macroValues(macro, set)}), {})};
}

/** The macros as a voice or space preset keeps them: the knobs' at 0, whatever they are turned to. */
export const withoutTurns = (macros: Macro[]) => atKnobs(macros, Array(KNOB_COUNT).fill(0));

/** For each knob, the first list that knows its position. */
export const firstKnown = (...lists: KnobPositions[]): KnobPositions =>
  Array.from({length: KNOB_COUNT}, (_, i) => lists.map(list => list[i]).find(isPosition));

/** The knobs as last turned, on any of the theremin's pages or by hand. */
export function readKnobs(): KnobPositions {
  try {
    const stored = JSON.parse(localStorage.getItem(KNOBS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

/** Keeps the positions given; a knob without one keeps its last. */
export function rememberKnobs(positions: KnobPositions) {
  try {
    localStorage.setItem(KNOBS_KEY, JSON.stringify(firstKnown(positions, readKnobs())));
  } catch {
    // Known from the macros alone.
  }
}

export function loadMacros(): Macro[] {
  try {
    return readMacros(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveMacros(macros: Macro[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(macros));
  } catch {
    // Kept for this visit only.
  }
}
