import {Dropdown} from './components/Dropdown.tsx';
import {Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import type {CSSProperties} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Grid, Heading, HStack, Link, Stack, Text} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {IoChevronDown, IoChevronForward} from 'react-icons/io5';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Slider} from './components/chakra-ui/slider.tsx';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';
import {css, LIGHTNESS_RANGE, tonneggRgb} from './visualizer/color.ts';
import {noteName} from './lumatone/leadSheet/labels.ts';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {LiveScope, PlayPad} from './thereminVoice/views.tsx';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';
import './sitarString/sitarString.css';
import {clampValue, DEFAULT_DENSITY, DEFAULT_TENSION, defaultValues, DENSITY_RANGE, hzToLengthCm, hzToMidi, MAX_TENSION, midiToHz, MIN_TENSION, lengthCmToHz, loadValues, modelFrom, PER_STRING, sameModel, valuesFrom, MAX_HZ, MIN_HZ, MAX_STRINGS, OVERSAMPLING_FACTORS, oversamplingFor, PARAM, saveValues, sizeFor, TENSION_RANGE, VARIANTS, WAVE_SPEED, waveSpeed} from './sitarString/params.ts';
import type {Values} from './sitarString/params.ts';
import {SitarEngine} from './sitarString/engine.ts';
import {PRESET_KINDS, PresetBar} from './sitarString/presets.tsx';
import type {InstrumentState, PresetKind} from './sitarString/presets.tsx';
import {BridgeView, COLOR_REFERENCE_HZ, LiveTimbreChip, OutputViews, PickupGlow} from './sitarString/views.tsx';
import {ColorModeButton} from './colorMode.tsx';
import {DEFAULT_TUNING, fractionOf, LoadReadout, octaveClass, PadScale, RATIO_STYLES, validTuning, withRatios} from './sitarString/stringParts.tsx';
import {StringInterval, TuningControl} from './sitarString/tuning.tsx';
import type {RatioStyle, TuningSystem} from './sitarString/stringParts.tsx';
import {PracticeTempoInput} from './lumatone/practice/PracticeTempoInput.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';

// A sitar string after S. Siddiq, "A Physical Model of the Nonlinear Sitar String", Archives of
// Acoustics 37(1), 73-79 (2012), written in Faust (src/dsp/sitarString.dsp) and run in the browser.
// Laid out like the theremin voice page: the left column plays and shows the sound, the right
// column holds the model's controls in signal order. What the paper leaves open, and how it was
// filled in, is recorded in musicality.meta/docs/sitar-string.md.

const PANEL_WIDTH = '640px';
const PAPER = 'https://doi.org/10.2478/v10168-012-0010-y';

type Stage = {
  id: string; emoji: string; title: string; step: number; about: string; paths: string[]; note?: string;
  /** The stage's controls under headings of their own, each with its note, in place of one grid. */
  groups?: {title: string; paths: string[]; note: string}[];
};

const STAGES: Stage[] = [
  {
    id: 'pluck', emoji: '🪕', title: '1 · Pluck', step: 0,
    about: 'The string is pulled into a triangle at the pluck position and let go. At one fifth of the string, an ideal string has no 5th, 10th or 15th partial (the Young-Helmholtz law); the paper shows the sitar, and the model with its bridge, break that rule.',
    paths: ['string/pluck amplitude', 'string/pluck position', 'string/pluck noise', 'string/pluck noise cutoff'],
    note: 'Pluck position is the fraction of the string\'s length from the bridge: 0.02 is beside the bridge, 0.98 beside the far end. An ideal string sounds the same at 0.2 and 0.8; with the bridge on, the two differ. Impetus is how far the string is pulled, in the unit the bridge\'s heights are measured in, so a harder pluck is not only louder: it wraps further round the bridge and buzzes more. Strum and the top of a pad use the dial\'s value; lower on a pad is softer. Not from the paper, which sets the string\'s starting shape directly: here one period of that shape\'s travelling wave is fed into the loop, so a new pluck adds to a string that is still sounding. Pluck noise replaces that much of the triangle with one period of low-passed noise, a different one each pluck, as the paper\'s author advises; the cutoff sets how bright it is. With noise, the pluck position matters less and the 5th, 10th and 15th partials are no longer missing.',
  },
  {
    id: 'waveguide', emoji: '➰', title: '2 · Waveguide', step: 2,
    about: 'Most of the string is a delay loop: two travelling waves, reflected with a change of sign at each end. A low-pass filter in the loop makes high partials die sooner. The paper names no filter; this is a two-point average.',
    paths: ['string/decay', 'string/damping'],
    note: 'Length, tension and density set the pitch together: frequency = √(tension ÷ density) ÷ (2 × length). The model sounds from 1 to 1500 Hz, so the length dial runs between the lengths that give those two pitches at the current tension and density, and one turn of it doubles the length. Below about 40 Hz the output filter that removes any steady push on the bridge also thins the lowest partials. Length works as a fret does, so half the length is an octave up, and turning any of the three slides a sounding note. Tension and density are shared by the four strings; each has its own length, which pressing its pad sets, and the length dial follows the string last played. Dragging sideways on a pad while holding changes that string\'s tension to reach the pitch under the pointer, which the model smooths over about 20 ms. Tension and density also set how hard the string pulls on the bridge for the same movement, so a tighter or heavier string is louder, and how far apart the eight points over the bridge lie (' + (800 * WAVE_SPEED / 48000).toFixed(1) + ' cm in all for the default string), so the same bridge looks shorter to a faster string. The paper gives none of the three; the defaults put 146.83 Hz on 88 cm of 0.3 mm steel. Decay is the time the loop alone takes to fall 60 dB; the bridge takes more. Damping moves the filter from none (0) to an equal average of two samples (0.5).',
  },
  {
    id: 'dispersion', emoji: '🌈', title: '3 · Dispersion', step: 4,
    about: 'A stiff string carries high frequencies faster than low ones, so its partials are stretched sharp and its shape changes as it rings. The paper finds this as important as the bridge: without it, the model shows no moving formants. Eight first-order allpass filters in the loop delay low frequencies more than high.',
    paths: ['dispersion/allpass coefficient'],
    note: '0 is no dispersion. The same coefficient stretches high notes more than low ones: at 0.6 the 2nd partial is under 1 cent sharp at 220 Hz and 6 cents at 440 Hz. The cascade\'s delay has to fit in one period, so the coefficient is held back on high notes.',
  },
  {
    id: 'bridge', emoji: '🌉', title: '4 · Flat bridge', step: 7,
    about: 'The last stretch of string before its fixed end, eight samples of wave travel at 48 kHz, is worked out point by point: 8 points, or 16 or 32 on the same stretch when oversampled, as the picture shows (the paper\'s Eq. 13). A point cannot pass below the bridge\'s curved surface: it is held on it, and the energy of that motion is lost. As the string wraps and unwraps, its sounding length changes within each cycle, which is the sitar\'s buzz. Every string has this bridge; the picture shows string 1.',
    paths: ['bridge/flat bridge', 'bridge/curvature', 'bridge/slope', 'bridge/thread height', 'bridge/stiffness Q', 'bridge/loss d', 'bridge/loss b'],
    groups: [
      {
        title: 'Bridge shape', paths: ['bridge/flat bridge', 'bridge/curvature', 'bridge/slope'],
        note: 'Not from the paper, which gives no profile. From the string\'s end the surface drops by slope × n + curvature × n² at n points\' distance, in points of the default string and in the displacement unit of the pluck impetus. With both at 0 the bridge is a plane the string rests on, and the note dies in under a second. A negative slope has the surface rise toward the string before the curvature turns it down, so its crown lies ahead of the string\'s end, by −slope ÷ (2 × curvature) points; that is the same surface as sliding the string\'s end back along the bridge, and the picture draws it so. This is where the thread\'s place along the bridge is set (it was a dial of its own, "thread position"; position p is slope −2 × curvature × p). The switch takes the surface away and leaves the paper\'s plain fixed end.',
      },
      {
        title: 'Thread', paths: ['bridge/thread height'],
        note: 'The tanpura\'s jiva, not from the paper. Height lifts the string\'s end clear of the surface under it, which the shape dials cannot do: with them alone the surface always meets the string at its end. The string grazes the crown when the height is near slope² ÷ (4 × curvature). Rendered offline on one string without the body, at the default curvature: a slope of −0.004 alone made the note much brighter and shorter (a third of the level after a second), height 0.002 alone changed little, and the two together were brighter again, most of all from one to two seconds in. The tanpura presets set both.',
      },
      {
        title: 'Loss and stiffness', paths: ['bridge/loss d', 'bridge/loss b', 'bridge/stiffness Q'],
        note: 'These act only on the stretch of string over the bridge. Loss d is how much is taken from the string at every step of the calculation there (a step is one sample at 48 kHz, whatever the oversampling). Loss b divides that between two things: the share b is plain damping, the same for every partial, so the motion shrinks by b × d a step; the rest, (1 − b) × d, pulls the string back toward rest like a weak spring, which damps nothing and raises the lowest motions slightly. At b = 1 it is all damping, at b = 0 none. With the paper\'s values, 0.00005 and 0.97, a wave would fade to a third in about 0.4 s if it stayed over the bridge; it is there for about a twentieth of each period of the default string, so this loss alone would take some seconds, and the loop\'s own decay and the bridge\'s contact usually end the note first. This reading is worked out from the equation as it is coded here, not quoted from the paper. Stiffness Q is Eq. 13\'s dispersion term, which is unstable as printed; the page slows this stretch to keep it stable, which detunes the note, by about 12 cents at its largest.',
      },
    ],
  },
  {
    id: 'body', emoji: '🎃', title: '5 · Body', step: 8,
    about: 'Not from the paper, which has one string and no body. Every string pulls on one bridge, the bridge sits on a body with six damped resonances, and the body moves the bridge a little under every string. That movement is how a string that was not plucked comes to ring when another sounds a pitch it shares.',
    paths: ['body/coupling', 'body/size', 'body/resonance', 'body/level'],
    note: 'Coupling is how far the bridge yields: 0 is the paper\'s fixed end, and at 1 a steady pull moves the bridge a tenth as far as the string\'s nearest point. The more coupling, the sooner the strings give their energy to the body and to each other, so they ring for less time. Size scales every resonance, larger being lower; they start at 98, 185, 272, 405, 610 and 880 Hz, which are not measured from an instrument. Resonance Q is how long they ring. Level is how much of the body\'s ringing is added to the sound. A string tighter or heavier than the default is heard louder but does not move the bridge more.',
  },
  {
    id: 'input', emoji: '🎤', title: '6 · Audio input', step: 10,
    about: 'A microphone or line input can be fed into the model in two places: into every string\'s loop, where the strings ring at whatever pitches they share with it, and onto the body, which then shakes the bridge under the strings.',
    paths: ['input/to strings', 'input/to body'],
    note: 'Both start at 0, so switching the input on changes nothing until a dial is turned. With loudspeakers the microphone hears the strings and feeds them back; use headphones or keep the dials low. The browser\'s echo cancelling, noise suppression and automatic gain are asked off.',
  },
  {
    id: 'output', emoji: '🔊', title: '7 · Output', step: 11,
    about: 'The paper takes the force of the string on the bridge as the sound, with no body and no sympathetic strings. Here that is the pull at the fixed end plus the force of every point pressed on the bridge. The switch leaves the contact forces out.',
    paths: ['output/split', 'output/termination only'],
    note: 'With "left nut, right body" off, both channels carry the bridge force plus the body, as before. With it on, the left channel is the strings\' force on their far end, the nut, and the right is the body\'s resonances alone, at the Body stage\'s level dial. The nut feels the wave the bridge has shaped but not the string\'s push on the bridge\'s surface, so it is a little duller than the bridge force. The spectrogram, scope and timbre chip show the two channels mixed. Not from the paper.',
  },
];

// Pluck positions at simple fractions of the string, measured from the bridge. Plucking at p/q
// leaves an ideal string without partials q, 2q, 3q...; the second row is the same places counted
// from the far end, which sound the same on an ideal string and differ with the bridge on.
const PLUCK_RATIOS: [number, number][][] = [
  [[1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [1, 10], [1, 12], [1, 16]],
  [[2, 5], [3, 7], [2, 7], [2, 9], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]],
];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// The pad's pitch range is set by the player, within C-4 (1.02 Hz) to F♯6 (1480 Hz), about all the model plays.
const PAD_MIN_MIDI = -36;
const PAD_MAX_MIDI = 90;
const PAD_STOPS = 128;

const OPEN_KEY = 'sitarString.openSections.v1';
const PLAY_KEY = 'sitarString.play.v1';

function readJson<T extends object>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' ? {...fallback, ...value} : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* applies for this visit */ }
};

type PlaySettings = {
  /** Each string's own pitch at the shared tension, which sets its length; and the strength it was last plucked at, 0 to 1. */
  frequencies: number[]; amplitudes: number[];
  /** The string last played: the one the length dial, the scope and the timbre chip follow. */
  selected: number;
  /** The root (Sa), in Hz. Each string's pitch is shown and can be set as a multiple of it, and moving it moves every string. */
  root: number;
  /** A name for each string, from a preset: '' once the string is retuned. */
  names: string[];
  level: number; repeat: boolean; padLow: number; padHigh: number;
  /** Each string's own model values (PER_STRING): what it is made of, how it is plucked, its end on the bridge. */
  models: Values[];
  /** The strum pattern: for each step, the strings plucked on it as bits (string 1 is bit 0). 0 is a rest. */
  pattern: number[];
  /** Seconds per step, and the share of each pair of steps that the first one takes: 0.5 is even. */
  /** Strum tempo, and how many pattern steps make a beat. */
  bpm: number; stepsPerBeat: number; swing: number;
  /** 0 to 1: how far each pluck of the pattern strays, at random, in time and strength. */
  humanize: number;
  /** Oversampling asked for: 1, 2 or 4 times 48 kHz, with as many times the points over the bridge. */
  oversampling: number;
  /** The just tuning system the strings' Tonneggs choose from and the pads' upper scale shows. */
  tuning: TuningSystem;
  /** How intervals from the root are written. */
  ratioStyle: RatioStyle;
};
/** At full humanize a pluck lands up to this many seconds early or late, and is as soft as this share of the impetus. */
const HUMANIZE_SECONDS = 0.04;
const HUMANIZE_SOFTEST = 0.5;
const ROOT_RANGE = [20, 1000] as const;
/** A multiple of the root as a fraction when one with a denominator up to 32 is within half a cent, else as a decimal. */
function multipleText(ratio: number) {
  for (let d = 1; d <= 32; d++) {
    const n = Math.round(ratio * d);
    if (n > 0 && Math.abs(1200 * Math.log2(ratio * d / n)) < 0.5) return d === 1 ? `${n}` : `${n}/${d}`;
  }
  return ratio.toFixed(ratio < 10 ? 4 : 2);
}
/** Reads '3/2', '1.5' or '2'. */
function parseMultiple(text: string) {
  const [top, bottom, ...more] = text.split('/').map(part => Number(part.trim()));
  const value = more.length ? NaN : bottom === undefined ? top : top / bottom;
  return Number.isFinite(value) && value > 0 ? value : null;
}
const MAX_STEPS = 16;
const BPM_RANGE = [10, 420] as const;
const STEPS_PER_BEAT = [1, 2, 3, 4, 6, 8];
const stepSecondsOf = (settings: {bpm: number; stepsPerBeat: number}) => 60 / (settings.bpm * settings.stepsPerBeat);
/** A step time as a tempo: the fewest steps to a beat that keep it at or under 240 BPM. */
function tempoOf(stepSeconds: number) {
  const stepsPerBeat = STEPS_PER_BEAT.find(steps => 60 / (stepSeconds * steps) <= 240) ?? 8;
  return {stepsPerBeat, bpm: Math.min(BPM_RANGE[1], Math.max(BPM_RANGE[0], Number((60 / (stepSeconds * stepsPerBeat)).toFixed(3))))};
}
const SWING_RANGE = [0.5, 0.8] as const;
/** When step `index` starts, in steps from the start of the pattern. Swing delays every second step. */
const stepStart = (index: number, swing: number) => index - index % 2 + (index % 2 ? 2 * swing : 0);
// A tanpura-like set on the default note: the string itself, a fifth above, and two an octave above.
const DEFAULT_PLAY: PlaySettings = {
  frequencies: [1, 1.5, 2, 2].map(ratio => 146.83 * ratio), amplitudes: Array(4).fill(0.8), selected: 0, names: Array(4).fill(''), root: 146.83,
  level: 0.5, repeat: false, padLow: 24, padHigh: PAD_MAX_MIDI, models: Array.from({length: 4}, () => modelFrom(null)),
  // Each string in turn, then two steps of rest.
  pattern: [1, 2, 4, 8, 0, 0], bpm: 150, stepsPerBeat: 1, swing: 0.5, humanize: 0, oversampling: 1, tuning: DEFAULT_TUNING, ratioStyle: 'ratio',
};

const loadPlay = (): PlaySettings => playFrom((() => { try { return JSON.parse(window.localStorage.getItem(PLAY_KEY) ?? 'null') as unknown; } catch { return null; } })(), loadValues());

/** The playing settings from something stored or imported: each part checked and clamped, and the default for any that is missing or wrong. */
function playFrom(raw: unknown, legacyValues?: unknown): PlaySettings {
  // What was given, without the defaults filled in: settings from before the tempo picker hold a step time and no tempo.
  const saved = (raw && typeof raw === 'object' ? raw : {}) as {bpm?: number; stepSeconds?: number; tension?: unknown; density?: unknown; models?: unknown};
  // The one tension and density of older settings are read below, into every string's model, and not kept.
  const {tension: _tension, density: _density, ...kept} = saved;
  void _tension; void _density;
  const stored: PlaySettings = {...DEFAULT_PLAY, ...kept as object};
  const frequencies = Array.isArray(stored.frequencies) && stored.frequencies.length >= 1 && stored.frequencies.length <= MAX_STRINGS && stored.frequencies.every(Number.isFinite)
    ? stored.frequencies.map(hz => Math.min(MAX_HZ, Math.max(MIN_HZ, hz))) : DEFAULT_PLAY.frequencies;
  const count = frequencies.length;
  return {
    ...stored,
    frequencies,
    amplitudes: Array.isArray(stored.amplitudes) && stored.amplitudes.length === count && stored.amplitudes.every(Number.isFinite) ? stored.amplitudes.map(v => Math.min(1, Math.max(0, v))) : Array(count).fill(0.8),
    root: Number.isFinite(stored.root) ? Math.min(ROOT_RANGE[1], Math.max(ROOT_RANGE[0], stored.root)) : DEFAULT_PLAY.root,
    names: Array.isArray(stored.names) && stored.names.length === count && stored.names.every(name => typeof name === 'string') ? stored.names : Array(count).fill(''),
    selected: Number.isInteger(stored.selected) && stored.selected >= 0 && stored.selected < count ? stored.selected : 0,
    pattern: Array.isArray(stored.pattern) && stored.pattern.length >= 1 && stored.pattern.length <= MAX_STEPS && stored.pattern.every(Number.isInteger)
      ? stored.pattern.map(step => step & (2 ** count - 1)) : DEFAULT_PLAY.pattern,
    // Settings saved before the tempo picker held a step time in seconds.
    ...(Number.isFinite(saved.bpm) && Number.isFinite(stored.bpm) && STEPS_PER_BEAT.includes(stored.stepsPerBeat)
      ? {bpm: Math.min(BPM_RANGE[1], Math.max(BPM_RANGE[0], stored.bpm)), stepsPerBeat: stored.stepsPerBeat}
      : tempoOf(Number.isFinite(saved.stepSeconds) ? Math.min(2, Math.max(0.05, saved.stepSeconds!)) : 0.4)),
    tuning: withRatios(validTuning(stored.tuning), frequencies.map(hz => hz / (Number.isFinite(stored.root) ? stored.root : DEFAULT_PLAY.root))),
    ratioStyle: RATIO_STYLES.some(option => option.id === stored.ratioStyle) ? stored.ratioStyle : 'ratio',
    oversampling: OVERSAMPLING_FACTORS.includes(stored.oversampling) ? stored.oversampling : 1,
    humanize: Number.isFinite(stored.humanize) ? Math.min(1, Math.max(0, stored.humanize)) : 0,
    swing: Number.isFinite(stored.swing) ? Math.min(SWING_RANGE[1], Math.max(SWING_RANGE[0], stored.swing)) : DEFAULT_PLAY.swing,
    level: Number.isFinite(stored.level) ? Math.min(1, Math.max(0, stored.level)) : DEFAULT_PLAY.level,
    repeat: stored.repeat === true,
    // Settings from before each string had its own dials held one set for all, with one tension and density: every string gets those.
    // So does a string's model that lacks a value (the impetus, shared until later): it takes the old shared one.
    models: (() => {
      const shared = modelFrom({...(legacyValues && typeof legacyValues === 'object' ? legacyValues : {}), ...(typeof saved.tension === 'number' ? {'string/tension': saved.tension} : {}), ...(typeof saved.density === 'number' ? {'string/density': saved.density} : {})});
      const given = Array.isArray(saved.models) ? saved.models.slice(0, count).map(model => modelFrom(model, shared)) : [];
      return Array.from({length: count}, (_, index) => given[index] ?? given[given.length - 1] ?? shared);
    })(),
    ...(Number.isFinite(stored.padLow) && Number.isFinite(stored.padHigh) && stored.padLow >= 0 && stored.padHigh <= PAD_MAX_MIDI && stored.padHigh - stored.padLow >= 12
      ? {padLow: stored.padLow, padHigh: stored.padHigh} : {padLow: DEFAULT_PLAY.padLow, padHigh: DEFAULT_PLAY.padHigh}),
  };
}

/** The playing settings no preset holds: those of this visit or this screen. */
const NOT_INSTRUMENT = ['level', 'repeat', 'oversampling', 'ratioStyle'];
/** The playing settings that are the string model's, with the model's dials: what every string is made of. The rest of the instrument's are the app's. */
const STRING_PLAY = ['models'];
/** The playing settings a preset of a kind holds. */
const playOf = (play: PlaySettings, kind: PresetKind): Record<string, unknown> => kind === 'string' ? {} : Object.fromEntries(Object.entries(play).filter(([key]) =>
  !NOT_INSTRUMENT.includes(key) && (kind === 'full' || !STRING_PLAY.includes(key))));

/**
 * A preset's state from storage or a file, checked; null when it lacks a part its kind has. A
 * string preset is one string's own values; an app preset the playing settings without the strings'
 * models; a full preset the whole instrument's values, every string's model and the app's settings.
 * A preset without a kind is a full one.
 */
const normalizeInstrument = (raw: unknown): InstrumentState | null => {
  const given = raw as {kind?: unknown; values?: unknown; play?: unknown} | null;
  if (!given || typeof given !== 'object') return null;
  const kind = PRESET_KINDS.find(option => option.id === given.kind)?.id ?? 'full';
  const hasValues = !!given.values && typeof given.values === 'object', hasPlay = !!given.play && typeof given.play === 'object';
  if (kind === 'string') {
    if (!hasValues) return null;
    // String presets from before each string had its own dials kept tension and density apart.
    const old = (hasPlay ? given.play : {}) as {tension?: unknown; density?: unknown};
    return {kind, values: modelFrom({...(typeof old.tension === 'number' ? {'string/tension': old.tension} : {}), ...(typeof old.density === 'number' ? {'string/density': old.density} : {}), ...given.values as object}), play: {}};
  }
  if (!hasPlay || kind === 'full' && !hasValues) return null;
  return {kind, ...(kind === 'full' ? {values: valuesFrom(given.values)} : {}), play: playOf(playFrom(given.play, given.values), kind)};
};

const Note = ({children}: {children: ReactNode}) => <Text fontSize="xs" color="fg.muted" lineHeight="1.5">{children}</Text>;
const midiDetail = (hz: number) => `${noteName(Math.round(hzToMidi(hz)), 'jazz')} · MIDI ${hzToMidi(hz).toFixed(1)}`;
const replaced = <T,>(list: T[], index: number, value: T) => list.map((item, i) => i === index ? value : item);
const UNBENT: number[] = Array(MAX_STRINGS).fill(1);

/**
 * The strings' bends, kept outside the page's state: a drag on a pad changes one many times a
 * second, and only what shows that string's bend is to draw again, not the page.
 */
type BendStore = {get: () => number[]; set: (next: number[] | ((current: number[]) => number[])) => void; subscribe: (listener: () => void) => () => void};
const bendStore = (): BendStore => {
  let bends = UNBENT;
  const listeners = new Set<() => void>();
  return {
    get: () => bends,
    set: next => {
      const value = typeof next === 'function' ? next(bends) : next;
      if (value === bends || value.every((bend, index) => bend === bends[index])) return;
      bends = value;
      listeners.forEach(listener => listener());
    },
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
};
/** Draws its children with one string's bend, again whenever that bend changes. */
function Bent({store, index, children}: {store: BendStore; index: number; children: (bend: number) => ReactNode}) {
  return children(useSyncExternalStore(store.subscribe, () => store.get()[index]));
}

// Tunings to start from. Ratios are to the root (Sa), in just intonation. The string orders follow common descriptions of the instruments; the sitar's
// sympathetic strings are retuned for each raga, and the set here is a major scale (Bilawal).
type Preset = {id: string; label: string; strings: [name: string, ratio: number][]; pattern: number[]; stepSeconds: number; values?: Values};
// The crown four points ahead of the string's end, at the default curvature: slope = -2 x 0.0005 x 4.
const JIVA: Values = {'bridge/thread height': 0.002, 'bridge/slope': -0.004};
const NO_THREAD: Values = {'bridge/thread height': 0};
const tanpura = (id: string, label: string, first: [string, number]): Preset => ({
  id, label, strings: [first, ['Sa', 1], ['Sa', 1], ['Sa, low', 1 / 2]], pattern: [1, 2, 4, 8, 0], stepSeconds: 0.55, values: JIVA,
});
// The sitar's 13 sympathetic strings, on a major scale from the Sa an octave above the played Sa.
const SYMPATHETIC: Preset['strings'] = [['Sa', 2], ['Ni', 15 / 8], ['Sa', 2], ['Re', 9 / 4], ['Ga', 5 / 2], ['Ma', 8 / 3], ['Pa', 3], ['Dha', 10 / 3], ['Ni', 15 / 4], ['Sa', 4], ['Re', 9 / 2], ['Ga', 5], ['Ma', 16 / 3]];
const PRESETS: Preset[] = [
  {id: 'one', label: 'One string (the paper)', strings: [['', 1]], pattern: [1, 0, 0, 0], stepSeconds: 0.6},
  {id: 'four', label: 'Four strings', strings: [['', 1], ['', 3 / 2], ['', 2], ['', 2]], pattern: [1, 2, 4, 8, 0, 0], stepSeconds: 0.4},
  tanpura('tanpura-pa', 'Tanpura, Pa', ['Pa, low', 3 / 4]),
  tanpura('tanpura-ma', 'Tanpura, Ma', ['Ma, low', 2 / 3]),
  tanpura('tanpura-ni', 'Tanpura, Ni', ['Ni, low', 15 / 16]),
  {
    id: 'sitar', label: 'Sitar, 7 played and 13 sympathetic',
    strings: [
      ['Ma, played', 4 / 3], ['Sa', 1], ['Pa, low', 3 / 4], ['Sa, low', 1 / 2], ['Pa', 3 / 2], ['Sa, chikari', 2], ['Sa, high chikari', 4],
      ...SYMPATHETIC.map(([name, ratio]): [string, number] => [`${name}, sympathetic`, ratio]),
    ],
    // The played string, then the two chikari strings together, twice.
    pattern: [1, 96, 96, 0], stepSeconds: 0.3, values: NO_THREAD,
  },
  {
    // For feeding with the audio input, or sweeping: the pattern runs a nail across all 13, then waits.
    id: 'sympathetic', label: 'Sitar, the 13 sympathetic alone', strings: SYMPATHETIC,
    pattern: [...SYMPATHETIC.map((_, index) => 2 ** index), 0, 0, 0], stepSeconds: 0.07, values: NO_THREAD,
  },
];

// One string as the DSP takes it. A bend keeps the length and changes the tension, as pulling a string sideways does.
const tensionOf = (settings: PlaySettings, index: number) => settings.models[index]['string/tension'];
const densityOf = (settings: PlaySettings, index: number) => settings.models[index]['string/density'];
const stringOf = (settings: PlaySettings, index: number, ratio = 1) => ({
  // The string's pitch is the app's; its length follows from that and from its own tension and density.
  length: waveSpeed(tensionOf(settings, index), densityOf(settings, index)) / (2 * settings.frequencies[index]),
  tension: tensionOf(settings, index) * ratio * ratio,
  density: densityOf(settings, index),
  model: settings.models[index],
});

export default function SitarStringPage() {
  useTitle('Sitar string · musicality.computer');
  /** The whole instrument's dials (body, input, output). Each string's own are in play.models. */
  const [shared, setShared] = useState<Values>(loadValues);
  const [open, setOpen] = useState<string[]>(() => readJson(OPEN_KEY, {list: STAGES.map(stage => stage.id)}).list);
  const [play, setPlay] = useState<PlaySettings>(loadPlay);
  // What the Model panel shows and edits: the instrument's dials with the selected string's own.
  const values = useMemo<Values>(() => ({...shared, ...play.models[play.selected]}), [shared, play.models, play.selected]);
  const valuesNow = useRef(values);
  valuesNow.current = values;
  const setValues = (update: Values | ((current: Values) => Values)) => {
    const next = typeof update === 'function' ? update(valuesNow.current) : update;
    valuesNow.current = next;
    setShared(next);
    setPlay(current => ({...current, models: replaced(current.models, current.selected, modelFrom(next))}));
  };
  /** The string presets the user has, for each row's choice. */
  const [stringPresets, setStringPresets] = useState<{name: string; values: Values}[]>([]);
  const [engine, setEngine] = useState<SitarEngine | null>(null);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [held, setHeld] = useState<boolean[]>(() => Array(MAX_STRINGS).fill(false));
  /** Pitch ratio of each string's bend, set by dragging on its pad and kept after letting go: its tension is the shared one times the square. */
  const bendsNow = useRef<BendStore>(null as unknown as BendStore);
  bendsNow.current ??= bendStore();
  const bendsOf = bendsNow.current, setBends = bendsOf.set;
  const [inputOn, setInputOn] = useState(false);
  const [inputError, setInputError] = useState('');
  const padLow = Math.min(PAD_MAX_MIDI - 12, Math.max(PAD_MIN_MIDI, play.padLow));
  const padHigh = Math.min(PAD_MAX_MIDI, Math.max(padLow + 12, play.padHigh));
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  const lightness = theme === 'light' ? 0.45 : 0.72;

  // The pads' pitch axis in full Tonnegg colors (hue by place in the octave, lighter by octave), in 128 steps; sitarString.css fades it out toward a soft pluck.
  const padHues = useMemo(() => {
    const stops = Array.from({length: PAD_STOPS + 1}, (_, i) =>
      `${css(tonneggRgb(Math.log2(midiToHz(padLow + (padHigh - padLow) * i / PAD_STOPS) / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]))} ${(100 * i / PAD_STOPS).toFixed(2)}%`);
    return `linear-gradient(to right, ${stops.join(', ')})`;
  }, [theme, padLow, padHigh]);

  useEffect(() => saveValues(shared), [shared]);
  useEffect(() => writeJson(OPEN_KEY, {list: open}), [open]);
  useEffect(() => writeJson(PLAY_KEY, play), [play]);

  const set = (path: string, value: number) => setValues(current => ({...current, [path]: clampValue(path, value)}));

  // ---- Browser audio ----
  const running = useRef<SitarEngine | null>(null);
  running.current = engine;
  const strumTimers = useRef<number[]>([]);
  useEffect(() => () => { strumTimers.current.forEach(clearTimeout); void running.current?.close(); }, []);
  const startAudio = async () => {
    setStarting(true);
    setEngineError('');
    try {
      await running.current?.close();
      setInputOn(false);
      const next = await SitarEngine.create(values, play.frequencies.map((_, index) => stringOf(play, index)), play.oversampling);
      next.setLevel(play.level);
      setEngine(next);
      return next;
    } catch (error) {
      setEngine(null);
      setEngineError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setStarting(false);
    }
  };
  const stopAudio = useCallback(async () => {
    const current = running.current;
    setEngine(null);
    setInputOn(false);
    await current?.close();
  }, []);
  const toggleInput = async (on: boolean) => {
    setInputError('');
    const current = running.current;
    if (!current) return;
    if (!on) { current.disableInput(); setInputOn(false); return; }
    try {
      await current.enableInput();
      setInputOn(current.inputOn);
    } catch (error) {
      setInputOn(false);
      setInputError(error instanceof Error ? error.message : String(error));
    }
  };
  useEffect(() => engine?.setValues(shared), [engine, shared]);
  useEffect(() => engine?.setProbe(play.selected), [engine, play.selected]);
  useEffect(() => engine?.setLevel(play.level), [engine, play.level]);
  const speed = waveSpeed(tensionOf(play, play.selected), densityOf(play, play.selected));
  const tonnegg = useCallback((hz: number) => css(tonneggRgb(Math.log2(hz / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme])), [theme]);
  // The octave classes the strings are tuned to: the tuning system keeps those landmarks.
  const tunedClasses = new Set(play.frequencies.map(hz => fractionOf(hz / play.root)).flatMap(fraction => fraction ? [octaveClass(fraction).join(':')] : []));
  const selected = play.selected;
  const soundingOf = (index: number, bend: number) => Math.min(MAX_HZ, play.frequencies[index] * bend);
  useEffect(() => engine?.setStrings(play.frequencies.map((_, index) => stringOf(play, index, bendsOf.get()[index]))), [engine, play.frequencies, play.models, bendsOf]); // eslint-disable-line react-hooks/exhaustive-deps
  // A bend goes to the model as it is made, without the page drawing again.
  useEffect(() => {
    if (!engine) return;
    let sent = bendsOf.get();
    return bendsOf.subscribe(() => {
      const bends = bendsOf.get(), now = latest.current;
      now.frequencies.forEach((_, index) => { if (bends[index] !== sent[index]) engine.setString(index, stringOf(now, index, bends[index])); });
      sent = bends;
    });
  }, [engine, bendsOf]);
  // The model is compiled for 4, 8, 12, 16 and 20 strings; when the count needs another size, audio starts again with it.
  const count = play.frequencies.length;
  useEffect(() => {
    if (!engine) return;
    const wanted = oversamplingFor(count, play.oversampling);
    if (engine.size !== sizeFor(count) || (engine.oversampling !== wanted && engine.asked !== play.oversampling)) void restart.current();
  }, [engine, count, play.oversampling]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Adds strings at the last string's pitch, or takes strings off the end. */
  const setCount = (next: number) => {
    const size = Math.min(MAX_STRINGS, Math.max(1, next));
    setBends(UNBENT);
    setPlay(current => {
      const grow = <T,>(list: T[], fill: T) => [...list, ...Array<T>(Math.max(0, size - list.length)).fill(fill)].slice(0, size);
      return {
        ...current,
        frequencies: grow(current.frequencies, current.frequencies[current.frequencies.length - 1]),
        amplitudes: grow(current.amplitudes, 0.8), names: grow(current.names, ''),
        // A new string is made as the last one is.
        models: grow(current.models, current.models[current.models.length - 1]),
        selected: Math.min(current.selected, size - 1),
        pattern: current.pattern.map(step => step & (2 ** size - 1)),
      };
    });
  };
  /** Moves the root and every string with it, each keeping its multiple. */
  const setRoot = (hz: number) => {
    const root = Math.min(ROOT_RANGE[1], Math.max(ROOT_RANGE[0], hz));
    setPlay(current => ({...current, root, frequencies: current.frequencies.map(f => Math.min(MAX_HZ, Math.max(MIN_HZ, f * root / current.root)))}));
  };
  // A preset of the user's is the whole instrument: the model's values and the playing settings but
  // for those that belong to this visit or this screen (output level, repeat, oversampling, how intervals are written).
  const captureInstrument = (kind: PresetKind): InstrumentState => kind === 'string'
    ? {kind, values: {...latest.current.models[latest.current.selected]}, play: {}}
    : {kind, ...(kind === 'full' ? {values: {...shared}} : {}), play: playOf(latest.current, kind)};
  /** Gives one string a string preset's values. Its pitch stays: that is the app's. */
  const assignModel = (index: number, model: Values) => {
    setBends(current => replaced(current, index, 1));
    setPlay(current => ({...current, models: replaced(current.models, index, modelFrom(model))}));
  };
  const applyInstrument = (state: InstrumentState) => {
    // A string preset goes to the selected string and leaves the rest as it is.
    if (state.kind === 'string') { if (state.values) assignModel(latest.current.selected, state.values); return; }
    setBends(UNBENT);
    stopStrum();
    if (state.values) setShared(valuesFrom(state.values));
    // The preset's settings go over the current ones, so the part it does not hold stays as it is.
    setPlay(current => ({...playFrom({...current, ...state.play}), level: current.level, repeat: false, oversampling: current.oversampling, ratioStyle: current.ratioStyle}));
  };
  const applyPreset = (preset: Preset) => {
    setBends(UNBENT);
    setPlay(current => ({
      ...current, selected: 0,
      frequencies: preset.strings.map(([, ratio]) => Math.min(MAX_HZ, Math.max(MIN_HZ, current.root * ratio))), names: preset.strings.map(([name]) => name),
      amplitudes: Array(preset.strings.length).fill(0.8), pattern: preset.pattern, ...tempoOf(preset.stepSeconds),
      // Every string is made as the first was, with what the preset sets (the thread).
      models: preset.strings.map(() => modelFrom({...current.models[0], ...preset.values})),
      // A preset's intervals join the tuning system, as cloning a Tonnegg adds its interval in the lab.
      tuning: withRatios(current.tuning, preset.strings.map(([, ratio]) => ratio)),
    }));
  };
  // The model has no state that recovers from a non-finite sample; start it again if one appears.
  const restart = useRef(startAudio);
  restart.current = startAudio;
  useEffect(() => {
    if (!engine) return;
    const timer = setInterval(() => {
      if (engine.outputFinite()) return;
      clearInterval(timer);
      void restart.current().then(() => setEngineError('The model\'s output went non-finite, so audio was restarted with the current settings.'));
    }, 500);
    return () => clearInterval(timer);
  }, [engine]);

  const latest = useRef(play);
  latest.current = play;
  /** Strength is the share of the string's impetus dial: the pad's height from a pad, and from Strum the height each string's pad was last pressed at. */
  const heldNow = useRef(held);
  heldNow.current = held;
  /** A string left bent keeps its tension when Strum plucks it; a press on its pad passes 1 and starts it afresh. */
  const pluck = (index: number, frequency = latest.current.frequencies[index], strength = 1, bend = bendsOf.get()[index]) =>
    running.current?.pluck(index, stringOf({...latest.current, frequencies: replaced(latest.current.frequencies, index, frequency)}, index, bend), latest.current.models[index]['string/pluck amplitude'], strength);
  /** The step of the pattern now playing, for the grid to show; -1 when none. */
  const [playingStep, setPlayingStep] = useState(-1);
  /**
   * Plays the strum pattern once from its start, and again when it ends for as long as Repeat is on.
   * The pattern, step time and swing are read as each pass starts. A string held on its pad at its
   * step is passed over.
   */
  const strum = () => {
    strumTimers.current.forEach(clearTimeout);
    const {pattern, swing, humanize} = latest.current;
    const stepSeconds = stepSecondsOf(latest.current);
    strumTimers.current = pattern.map((_, step) => window.setTimeout(() => setPlayingStep(step), stepStart(step, swing) * stepSeconds * 1000));
    // Each pluck gets its own random shift in time, so strings on one step spread a little, and its
    // own softening; the softening is of the impetus its string's pad was last pressed with.
    pattern.forEach((strings, step) => {
      const soften = () => 1 - humanize * (1 - HUMANIZE_SOFTEST) * Math.random();
      // Strings due at the same moment are plucked from one timer, so the engine gets them together
      // and starts them on the same sample; from separate timers they can come milliseconds apart.
      const due = new Map<number, number[]>();
      for (let index = 0; index < latest.current.frequencies.length; index++) {
        if (!(strings & 1 << index)) continue;
        const shift = humanize * HUMANIZE_SECONDS * (2 * Math.random() - 1);
        const delay = Math.max(0, stepStart(step, swing) * stepSeconds + shift) * 1000;
        due.set(delay, [...due.get(delay) ?? [], index]);
      }
      for (const [delay, indexes] of due) {
        strumTimers.current.push(window.setTimeout(() => { for (const index of indexes) if (!heldNow.current[index]) pluck(index, undefined, latest.current.amplitudes[index] * soften()); }, delay));
      }
    });
    strumTimers.current.push(window.setTimeout(() => {
      if (latest.current.repeat && running.current) strum();
      else setPlayingStep(-1);
    }, pattern.length * stepSeconds * 1000));
  };
  const stopStrum = () => { strumTimers.current.forEach(clearTimeout); setPlayingStep(-1); };
  const setFrequency = (index: number, frequency: number) => {
    const hz = Math.min(MAX_HZ, Math.max(MIN_HZ, frequency));
    setPlay(current => ({...current, selected: index, frequencies: replaced(current.frequencies, index, hz), names: replaced(current.names, index, '')}));
  };
  /** The selected string's tension and density. Its pitch is kept, so its length changes with them. */
  const setString = (tension: number, density: number) =>
    setValues(current => ({...current, 'string/tension': tension, 'string/density': density}));
  useEffect(() => {
    if (!engine || !play.repeat) return;
    strum();
    return stopStrum;
  }, [engine, play.repeat]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pad plucks its string where it is pressed. Dragging sideways while held changes that string's
  // tension, not its length, so that it sounds the pitch under the pointer: tighter to the right,
  // slacker to the left. Letting go leaves it there; the next press on the pad starts from the shared tension.
  // Where each pad was pressed, and whether the pointer has since gone far enough to bend. Without
  // that threshold the pointer's jitter in a plain click leaves the string a few cents off, which is
  // enough to stop a string tuned to the same note from answering it.
  const presses = useRef(Array.from({length: MAX_STRINGS}, () => ({hz: 0, bending: false})));
  const onPad = (index: number) => (frequency: number, amplitude: number, down: boolean) => {
    const pointer = Math.min(MAX_HZ, Math.max(MIN_HZ, frequency));
    const press = presses.current[index];
    if (down && !held[index]) {
      press.hz = pointer;
      press.bending = false;
      const hz = pointer;
      setBends(current => replaced(current, index, 1));
      setPlay(current => ({...current, selected: index, frequencies: replaced(current.frequencies, index, hz), amplitudes: replaced(current.amplitudes, index, amplitude), names: replaced(current.names, index, '')}));
      pluck(index, hz, amplitude, 1);
    } else if (down) {
      // No dead zone: the note bends from the first movement.
      press.bending = true;
      const base = latest.current;
      // The bend is measured from where the pad was pressed.
      const hz = base.frequencies[index] * pointer / press.hz;
      const highest = Math.min(MAX_HZ / base.frequencies[index], Math.sqrt(MAX_TENSION / tensionOf(base, index)));
      const lowest = Math.max(MIN_HZ / base.frequencies[index], Math.sqrt(MIN_TENSION / tensionOf(base, index)));
      setBends(current => replaced(current, index, Math.min(highest, Math.max(lowest, hz / base.frequencies[index]))));
    }
    // Letting go leaves the string at the tension it was dragged to, until its pad is pressed again.
    setHeld(current => current[index] === down ? current : replaced(current, index, down));
  };

  const variant = VARIANTS.find(v => (values['bridge/flat bridge'] >= 0.5 ? 1 : 0) === v.bridge && (values['dispersion/allpass coefficient'] > 0) === v.dispersion);
  const chooseVariant = (id: string) => {
    const next = VARIANTS.find(v => v.id === id)!;
    const dispersion = PARAM['dispersion/allpass coefficient'];
    setValues(current => ({
      ...current,
      'bridge/flat bridge': next.bridge,
      'dispersion/allpass coefficient': next.dispersion ? (current[dispersion.path] > 0 ? current[dispersion.path] : dispersion.initial) : 0,
      // Eq. 13's own dispersion term goes with the dispersion switch.
      'bridge/stiffness Q': next.dispersion ? current['bridge/stiffness Q'] : 0,
    }));
  };

  const cell = (path: string) => {
    const param = PARAM[path];
    return param.kind === 'switch' ? (
      <Box key={path} className="theremin-cell theremin-cell-wide theremin-switch" data-own={PER_STRING.includes(path) || undefined}>
        <Switch size="sm" checked={values[path] >= 0.5} onCheckedChange={event => set(path, event.checked ? 1 : 0)}>{param.name}</Switch>
      </Box>
    ) : (
      <Box key={path} className="theremin-cell" data-own={PER_STRING.includes(path) || undefined}>
        <SpiralDial label={param.name} value={values[path]} min={param.min} max={param.max} initial={param.initial}
          perTurn={(param.max - param.min) / 4} detail={param.unit} onChange={value => set(path, value)}/>
      </Box>
    );
  };

  const section = (stage: Stage) => {
    const isOpen = open.includes(stage.id);
    const color = css(tonneggRgb(stage.step / 12, 0, [lightness, lightness]));
    const changed = stage.paths.filter(path => Math.abs(values[path] - PARAM[path].initial) > 1e-12).length;
    return (
      <Stack key={stage.id} gap={2} borderTopWidth="1px" pt={2}>
        <Heading as="h2" size="sm" color={color}>
          <Flex as="button" w="full" alignItems="center" gap={2} py={1} textAlign="left" cursor="pointer"
            aria-expanded={isOpen} aria-controls={`sitar-section-${stage.id}`}
            onClick={() => setOpen(current => current.includes(stage.id) ? current.filter(other => other !== stage.id) : [...current, stage.id])}>
            <span aria-hidden="true">{stage.emoji}</span>
            <Box flex="1">{stage.title}</Box>
            {!isOpen && changed > 0 && <Text as="span" fontSize="xs" fontWeight="normal" color="fg.muted">{changed} changed</Text>}
            {isOpen ? <IoChevronDown aria-hidden="true"/> : <IoChevronForward aria-hidden="true"/>}
          </Flex>
        </Heading>
        {isOpen && (
          <Stack id={`sitar-section-${stage.id}`} gap={3} pl={3} pb={1} borderLeftWidth="2px" borderLeftColor={color}>
            <Note>{stage.about}</Note>
            {stage.id === 'bridge' && (
              // The picture is of the selected string, at the tension it is bent to.
              <Bent store={bendsOf} index={selected}>{bend => (
                <BridgeView values={values} probes={engine?.probes ?? null} shapes={engine?.shapes ?? null} frequency={soundingOf(selected, bend)} spacing={speed * bend / WAVE_SPEED} oversampling={engine?.oversampling ?? oversamplingFor(count, play.oversampling)}/>
              )}</Bent>
            )}
            {stage.id === 'input' && (
              <Stack gap={1}>
                <Switch size="sm" disabled={!engine} checked={inputOn} onCheckedChange={event => void toggleInput(event.checked)}>Use the audio input{engine ? '' : ' (start audio first)'}</Switch>
                {inputError && <Text fontSize="sm" color="red.500" role="alert">{inputError}</Text>}
              </Stack>
            )}
            {stage.note && <Note>{stage.note}</Note>}
            <Grid className="theremin-grid" gap={3}>
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell">
                  {/* The dial turns in octaves (its value is log2 of the length), so the whole range fits and each turn doubles the string. */}
                  <SpiralDial label={`string ${selected + 1} length, cm`} value={Math.log2(hzToLengthCm(play.frequencies[selected], speed))} min={Math.log2(hzToLengthCm(MAX_HZ, speed))} max={Math.log2(hzToLengthCm(MIN_HZ, speed))} initial={Math.log2(88)}
                    perTurn={1} format={octaves => { const cm = 2 ** octaves; return cm >= 1000 ? cm.toFixed(0) : cm.toFixed(1); }} parse={cm => Math.log2(Math.max(0.1, cm))}
                    onChange={octaves => setFrequency(selected, lengthCmToHz(2 ** octaves, speed))}/>
                </Box>
              )}
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell" data-own>
                  <SpiralDial label="tension, newtons" value={values['string/tension']} min={TENSION_RANGE[0]} max={TENSION_RANGE[1]} initial={DEFAULT_TENSION}
                    perTurn={30} format={n => n.toFixed(1)} onChange={n => setString(Math.min(TENSION_RANGE[1], Math.max(TENSION_RANGE[0], n)), values['string/density'])}/>
                </Box>
              )}
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell" data-own>
                  <SpiralDial label="density, grams per metre" value={values['string/density']} min={DENSITY_RANGE[0]} max={DENSITY_RANGE[1]} initial={DEFAULT_DENSITY}
                    perTurn={0.7} format={g => g.toFixed(2)} onChange={g => setString(values['string/tension'], Math.min(DENSITY_RANGE[1], Math.max(DENSITY_RANGE[0], g)))}/>
                </Box>
              )}
              {!stage.groups && stage.paths.map(cell)}
            </Grid>
            {stage.groups?.map(group => (
              <Stack key={group.title} gap={2} role="group" aria-label={group.title}>
                <Text fontSize="sm" fontWeight="semibold" color={color}>{group.title}</Text>
                <Note>{group.note}</Note>
                <Grid className="theremin-grid" gap={3}>{group.paths.map(cell)}</Grid>
              </Stack>
            ))}
            {stage.id === 'pluck' && (
              <Stack gap={1}>
                <Note>Pluck position at simple fractions of the string from the bridge. At p/q an ideal string has no partial q, 2q, 3q and so on. The second row has the in-between places and the same nodes counted from the far end.</Note>
                {PLUCK_RATIOS.map((row, i) => (
                  <Flex key={i} role="group" aria-label="Pluck position presets" gap={1} wrap="wrap">
                    {row.map(([p, q]) => {
                      const active = Math.abs(values['string/pluck position'] - p / q) < 0.0006;
                      return (
                        <Button key={`${p}/${q}`} size="xs" minW="2.6rem" variant={active ? 'solid' : 'outline'} aria-pressed={active}
                          title={`${(p / q).toFixed(3)} of the string from the bridge: no ${ordinal(q)}, ${ordinal(2 * q)}, ${ordinal(3 * q)}… partial on an ideal string`}
                          onClick={() => set('string/pluck position', p / q)}>
                          {p}/{q}
                        </Button>
                      );
                    })}
                  </Flex>
                ))}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
    );
  };

  return (
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice sitar-string" style={{'--pad-hues': padHues, '--string-color': tonnegg(play.frequencies[play.selected])} as CSSProperties}>
      <Stack display={CONTROLS_ONLY ? 'none' : 'flex'} flex="1" minW={0} p={3} gap={3} overflowY={{lg: 'auto'}} borderRightWidth={{lg: '1px'}}>
        <Flex alignItems="flex-start" gap={2}>
          <Box flex="1">
            <Heading as="h1" size="md">Sitar string</Heading>
            <Text fontSize="xs" color="fg.muted">
              A physical model after{' '}
              <Link href={PAPER} target="_blank" rel="noreferrer" textDecoration="underline">Siddiq, “A Physical Model of the Nonlinear Sitar String” (2012)</Link>,
              written in Faust and run in this browser. Beyond the paper's one string: four strings on a shared body, and an audio input.{' '}
              <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
            </Text>
          </Box>
          <ColorModeButton/>
        </Flex>
        <Stack gap={2}>
          <HStack wrap="wrap" gap={2}>
            <Button size="sm" colorPalette={engine ? 'red' : 'green'} loading={starting} onClick={() => engine ? void stopAudio() : void startAudio()}>
              {engine ? 'Stop audio' : 'Start audio'}
            </Button>
            <Button size="sm" variant="outline" disabled={!engine} onClick={strum}>Strum</Button>
            <Button size="sm" variant="outline" disabled={!engine}
              onPointerDown={() => engine?.mute(true)} onPointerUp={() => engine?.mute(false)} onPointerLeave={() => engine?.mute(false)}
              onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') engine?.mute(true); }} onKeyUp={() => engine?.mute(false)}>
              Mute (hold)
            </Button>
            <Switch size="sm" checked={play.repeat} onCheckedChange={event => setPlay(current => ({...current, repeat: event.checked}))}>Repeat the pattern</Switch>
          </HStack>
          {engineError && <Text fontSize="sm" color="red.500" role="alert">{engineError}</Text>}
          <Stack gap={1}>
            <Text fontSize="xs" fontWeight="semibold">Oversampling</Text>
            <Flex gap={1} alignItems="center" wrap="wrap">
              {OVERSAMPLING_FACTORS.map(factor => (
                <Button key={factor} size="xs" variant={play.oversampling === factor ? 'solid' : 'outline'} aria-pressed={play.oversampling === factor}
                  onClick={() => setPlay(current => ({...current, oversampling: factor}))}>{factor}×</Button>
              ))}
              <Text fontSize="xs" color="fg.muted">
                {engine ? `running ${engine.oversampling}×, ${48 * engine.oversampling} kHz, ${8 * engine.oversampling} points over the bridge` : `${8 * oversamplingFor(count, play.oversampling)} points over the bridge`}
              </Text>
              <LoadReadout engine={engine}/>
            </Flex>
            <Note>The points over the bridge lie one sample of wave travel apart, so the model resolves the bridge only as finely as its sample rate. At 2× and 4× the model runs at 96 and 192 kHz with 16 and 32 points on the same length of bridge, which the paper's author advises. The browser's audio stays at 48 kHz: the model is run faster inside it and its sound brought back down here, with nothing above 22 kHz kept. It costs about that many times squared in work, and every string runs whether it is plucked or not, so many strings at 4× may be more than the audio thread can do in time: the sound then breaks up. Changing it starts audio again.</Note>
          </Stack>
          <Stack gap={1}>
            <Text fontSize="xs" fontWeight="semibold">Presets</Text>
            <Flex gap={1} wrap="wrap">
              {PRESETS.map(preset => <Button key={preset.id} size="xs" variant="outline" onClick={() => applyPreset(preset)}>{preset.label}</Button>)}
            </Flex>
            <PresetBar capture={captureInstrument} apply={applyInstrument} normalize={normalizeInstrument} onList={setStringPresets}/>
            <Note>The presets above set strings, tuning and pattern on the instrument as it is. Yours are of three kinds. A string model preset holds one string's own dials (what it is made of, how it is plucked, its impetus, its end on the bridge, tension and density): pressing it gives them to the selected string, and each string's row has a list to give it one; a string keeps its pitch. A row shows the preset its dials match, or "own dials"; there is no lasting tie, so changing a preset later does not change strings that were given it. An app preset holds the tuning system, how many strings there are and what each is tuned to, the root, the pad range, and the strum pattern with its tempo, swing and humanize; it leaves every string's dials alone. A full preset holds both, for every string, and the instrument's own dials (body, input, output). None holds the output level, repeat, oversampling, or how intervals are written. Choose the kind, then Save as new keeps that part as it is now (for a string preset, the selected string); Save over replaces the selected preset with it, in the kind it has. To copy a preset, select it and Save as new. They are kept in this browser; Export writes the selected one, or all, to a file, and Import adds a file's presets to the list, each value checked against its range.</Note>
            <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
              <span>{count} {count === 1 ? 'string' : 'strings'}</span>
              <Button size="2xs" variant="outline" aria-label="One string fewer" disabled={count <= 1} onClick={() => setCount(count - 1)}>−</Button>
              <Button size="2xs" variant="outline" aria-label="One string more" disabled={count >= MAX_STRINGS} onClick={() => setCount(count + 1)}>+</Button>
              <span>up to {MAX_STRINGS}</span>
            </Flex>
            <Flex gap={4} wrap="wrap" alignItems="flex-start">
              <Box className="theremin-cell" alignSelf="flex-start" style={{'--rp-accent': tonnegg(play.root)} as CSSProperties}>
                <SpiralDial label="root (Sa), Hz" value={Math.log2(play.root)} min={Math.log2(ROOT_RANGE[0])} max={Math.log2(ROOT_RANGE[1])} initial={Math.log2(DEFAULT_PLAY.root)}
                  perTurn={1} format={octaves => (2 ** octaves).toFixed(2)} parse={hz => Math.log2(Math.max(1, hz))}
                  onChange={octaves => setRoot(2 ** octaves)}/>
              </Box>
              <TuningControl tuning={play.tuning} inUse={tunedClasses} style={play.ratioStyle} colorOf={ratio => tonnegg(play.root * ratio)} onChange={tuning => setPlay(current => ({...current, tuning}))}/>
            </Flex>
            <Flex alignItems="center" gap={1} wrap="wrap" fontSize="xs" color="fg.muted">
              <span>write intervals as</span>
              {RATIO_STYLES.map(option => (
                <Button key={option.id} size="2xs" variant={play.ratioStyle === option.id ? 'solid' : 'outline'} aria-pressed={play.ratioStyle === option.id}
                  onClick={() => setPlay(current => ({...current, ratioStyle: option.id}))}>{option.label}</Button>
              ))}
            </Flex>
            <Note>The tuning system beside the root is the set of just intervals the strings can be tuned to: its landmarks, each standing for itself in every octave. In the lattice each step right multiplies by one prime and each step up by another, folded into one octave; a solid ring is a landmark, a dashed one a candidate, and pressing a node adds it or takes it out (1:1 and intervals in use stay). The small dial at the left of each string is its interval picker: one turn is an octave, twelve o'clock is the root, and it moves only through the landmarks; the interval under it opens the whole picker. The same landmarks are marked along the top of each pad, and the twelve equal semitones along the bottom. An interval can be written as its frequency ratio (2:1), as the share of the root's string length that sounds it (1/2), or both. A preset or a typed multiple adds the landmarks it needs; a string pressed on its pad between landmarks stays there, shown dashed, until its picker is moved.</Note>
            <Note>The root is {midiDetail(play.root)}. Every string is a multiple of it, shown beside the string and editable there as a fraction or a decimal (3/2, 1.5). Turning the root moves all the strings together; one turn is an octave, and a click on the number lets you type one.</Note>
            <Note>A preset sets the number of strings, their tuning from the root in just intonation, and the strum pattern; the tanpuras also put the thread under the string, and the sitar takes it out. Every string is the same model with the same settings, so a sympathetic string differs from a played one only in that the pattern leaves it alone. The sitar's sympathetic strings are tuned here to a major scale; players retune them for each raga.</Note>
          </Stack>
          <Note>Every string sits on one body and has its own pad. Press a pad to pluck that string: pitch across, and up for a harder pluck, to the string's own impetus at the top. The ring on a pad is as large as its string's impetus (the dial under Pluck, for the selected string) and as high as the pad was last pressed. Drag sideways while holding to change its tension: the string follows the pointer to the pitch under it, tighter to the right and slacker to the left, at the length it was plucked at. Letting go leaves it at that pitch and tension; the next press on its pad starts again from the shared tension. Each pad glows, in its string's color, with the level of that string alone. Strum plucks each string as hard as its pad was last pressed (the ring's height; 80% of its impetus until it has been) and plays the pattern below once, leaving out any string you are holding.{engine ? '' : ' Start audio first.'}</Note>
          {play.frequencies.map((_, index) => <Bent key={index} store={bendsOf} index={index}>{bend => {
            const hz = soundingOf(index, bend);
            return (
              <div className="sitar-string-row" data-many={count > 8 ? 'most' : count > 4 ? 'some' : undefined} data-selected={index === selected || undefined}
                // The pad's ring is 14 px across at the default impetus and grows with the square root, so its area goes with the impetus.
                style={{'--string-color': tonnegg(hz), '--ring': `${Math.min(34, Math.max(6, 14 * Math.sqrt(play.models[index]['string/pluck amplitude'] / 0.8))).toFixed(1)}px`} as CSSProperties}
                // A press anywhere on the row selects its string: on its picker, name, preset list or chip as well as its pad.
                onPointerDown={() => setPlay(current => current.selected === index ? current : {...current, selected: index})}>
                {/* The picker shows the pitch the string was bent to once its pad is let go, not at every move of the drag. */}
                <StringInterval index={index} hz={held[index] ? play.frequencies[index] : hz} root={play.root} tuning={play.tuning} style={play.ratioStyle} min={MIN_HZ} max={MAX_HZ} colorOf={tonnegg}
                  onChange={target => { setBends(current => replaced(current, index, 1)); setFrequency(index, target); }}/>
                <div className="sitar-string-main">
                <div className="string-info">
                  <button type="button" className="string-name" data-selected={index === selected || undefined} aria-pressed={index === selected}
                    title={index === selected ? 'Selected: the Model panel shows this string\'s dials' : 'Select this string, to see and edit its dials in the Model panel'}
                    onClick={() => setPlay(current => ({...current, selected: index}))}>String {index + 1}{play.names[index] ? ` · ${play.names[index]}` : ''}{index === selected ? ' · selected' : ''}</button>
                  {stringPresets.length > 0 && (
                    <Dropdown className="string-preset" aria-label={`String ${index + 1} string preset`} value={stringPresets.find(preset => sameModel(preset.values, play.models[index]))?.name ?? ''}
                      onValueChange={choiceValue => { const preset = stringPresets.find(option => option.name === choiceValue); if (preset) assignModel(index, preset.values); }}>
                      <option value="">own dials</option>
                      {stringPresets.map(preset => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
                    </Dropdown>
                  )}
                  <span aria-hidden="true">×</span>
                  <input key={`${index}:${play.frequencies[index]}:${play.root}`} className="string-multiple" aria-label={`String ${index + 1} as a multiple of the root`}
                    defaultValue={multipleText(play.frequencies[index] / play.root)} size={6}
                    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                    onBlur={event => {
                      const multiple = parseMultiple(event.currentTarget.value);
                      if (multiple && Math.abs(multiple - play.frequencies[index] / play.root) > 1e-9) {
                        setFrequency(index, play.root * multiple);
                        setPlay(current => ({...current, tuning: withRatios(current.tuning, [multiple])}));
                      }
                      else event.currentTarget.value = multipleText(play.frequencies[index] / play.root);
                    }}/>
                  <span>{hz.toFixed(1)} Hz · {midiDetail(hz)}</span>
                  <span className="string-length">{hzToLengthCm(play.frequencies[index], speed).toFixed(1)} cm</span>
                  {bend !== 1 && <span>bend {bend > 1 ? '+' : '−'}{Math.abs(1200 * Math.log2(bend)).toFixed(0)} cents · {(tensionOf(play, index) * bend * bend).toFixed(tensionOf(play, index) * bend * bend < 10 ? 2 : 1)} N</span>}
                </div>
                <PadScale side="top" low={padLow} high={padHigh} root={play.root} tuning={play.tuning} style={play.ratioStyle} labels={count <= 4 || index === 0}/>
                <PickupGlow levels={engine?.levels ?? null} index={index} color={css(tonneggRgb(Math.log2(hz / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]))}>
                  <PlayPad frequency={hz} gain={play.amplitudes[index]} sounding={held[index]} markers={[]} onPlay={onPad(index)} low={padLow} high={padHigh}/>
                </PickupGlow>
                <PadScale side="bottom" low={padLow} high={padHigh} root={play.root} tuning={play.tuning} style={play.ratioStyle} labels={count <= 4 || index === count - 1}/>
                </div>
                <LiveTimbreChip analyser={engine?.stringAnalysers[index] ?? null} frequency={hz} theme={theme} label={`String ${index + 1}`}/>
              </div>
            );
          }}</Bent>)}
          <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
            <Button size="xs" variant="outline" disabled={count >= MAX_STRINGS} onClick={() => setCount(count + 1)}>+ string</Button>
            {count >= MAX_STRINGS && <span>{MAX_STRINGS} is the most</span>}
          </Flex>
          <Note>The chip at the right of each string is its timbre chip: the first 32 partials of that string's note on a spiral of octaves, as on the theremin voice page, but measured: from that string's own force on the bridge, before the body and the output level, so a chip lights only for what its own string does. Each arc is an outline, filled more the stronger that partial is against the string's strongest: empty at 50 dB under it or less. Octaves of a partial lie on one spoke. A string that was not plucked still lights, faintly, when the others set it ringing through the body. Plucked at one fifth, an ideal string leaves the 5th, 10th and 15th dark; the bridge lights them. Stretched partials are looked for within 2% of their harmonic place, and notes below about 70 Hz are too low for this picture to separate.</Note>
          <Stack gap={1} className="strum-pattern">
            <Text fontSize="xs" fontWeight="semibold">Strum pattern</Text>
            <div className="strum-grid" style={{gridTemplateColumns: `2.5rem repeat(${play.pattern.length}, minmax(0, 1.6rem))`}}>
              {play.frequencies.map((_, index) => (
                <Fragment key={index}>
                  <span className="strum-label">{index + 1}</span>
                  {play.pattern.map((strings, step) => {
                    const on = (strings & 1 << index) !== 0;
                    return (
                      <button key={step} type="button" className="strum-cell" data-on={on || undefined} data-now={step === playingStep || undefined} data-off-beat={step % 2 === 1 || undefined}
                        aria-pressed={on} aria-label={`String ${index + 1}, step ${step + 1}`}
                        onClick={() => setPlay(current => ({...current, pattern: replaced(current.pattern, step, current.pattern[step] ^ 1 << index)}))}/>
                    );
                  })}
                </Fragment>
              ))}
            </div>
            <Flex alignItems="center" gap={2} wrap="wrap" fontSize="xs" color="fg.muted">
              <span>{play.pattern.length} steps</span>
              <Button size="2xs" variant="outline" aria-label="One step fewer" disabled={play.pattern.length <= 1} onClick={() => setPlay(current => ({...current, pattern: current.pattern.slice(0, -1)}))}>−</Button>
              <Button size="2xs" variant="outline" aria-label="One step more" disabled={play.pattern.length >= MAX_STEPS} onClick={() => setPlay(current => ({...current, pattern: [...current.pattern, 0]}))}>+</Button>
              <span>one pass {(play.pattern.length * stepSecondsOf(play)).toFixed(2)} s</span>
            </Flex>
            <Flex alignItems="center" gap={2} wrap="wrap" fontSize="xs" color="fg.muted">
              <Text as="span" minW="4.5rem">tempo</Text>
              <PracticeTempoInput bpm={play.bpm} disabled={false} label="Strum tempo" onChange={bpm => setPlay(current => ({...current, bpm: Math.min(BPM_RANGE[1], Math.max(BPM_RANGE[0], bpm))}))}/>
              <span>BPM ·</span>
              {STEPS_PER_BEAT.map(steps => (
                <Button key={steps} size="2xs" variant={play.stepsPerBeat === steps ? 'solid' : 'outline'} aria-pressed={play.stepsPerBeat === steps} aria-label={`${steps} steps to a beat`}
                  onClick={() => setPlay(current => ({...current, stepsPerBeat: steps}))}>{steps}</Button>
              ))}
              <span>{play.stepsPerBeat === 1 ? 'step' : 'steps'} to a beat</span>
            </Flex>
            <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
              <Text as="span" minW="4.5rem">swing</Text>
              <Slider flex="1" size="sm" min={SWING_RANGE[0]} max={SWING_RANGE[1]} step={0.01} value={[play.swing]} aria-label={['Swing']}
                onValueChange={event => setPlay(current => ({...current, swing: event.value[0]}))}/>
              <Text as="span" minW="3.5rem" textAlign="right">{Math.round(play.swing * 100)}%</Text>
            </Flex>
            <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
              <Text as="span" minW="4.5rem">humanize</Text>
              <Slider flex="1" size="sm" min={0} max={1} step={0.01} value={[play.humanize]} aria-label={['Humanize']}
                onValueChange={event => setPlay(current => ({...current, humanize: event.value[0]}))}/>
              <Text as="span" minW="3.5rem" textAlign="right">{Math.round(play.humanize * 100)}%</Text>
            </Flex>
            <Note>Each column is a step and each row a string: click a square to pluck that string on that step. An empty column is a rest. Swing is the share of each pair of steps given to the first: 50% is even, 67% is a triplet feel. Humanize moves each pluck at random, up to 40 ms early or late and down to half the impetus at 100%. Changes are taken up when the pattern next starts.</Note>
          </Stack>
          <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
            <span>pad range</span>
            <Slider flex="1" size="sm" min={PAD_MIN_MIDI} max={PAD_MAX_MIDI} step={1} minStepsBetweenThumbs={12} value={[padLow, padHigh]} aria-label={['Lowest pad pitch', 'Highest pad pitch']}
              onValueChange={event => setPlay(current => ({...current, padLow: event.value[0], padHigh: event.value[1]}))}/>
            <span>{noteName(padLow, 'jazz')} to {noteName(padHigh, 'jazz')}</span>
          </Flex>
          <Flex gap={4} wrap="wrap" fontSize="xs" color="fg.muted">
            <span>string {selected + 1} impetus {values['string/pluck amplitude'].toFixed(2)}</span>
            <Flex alignItems="center" gap={2} minW="12rem">
              <span>output level</span>
              <Slider flex="1" size="sm" min={0} max={1} step={0.01} value={[play.level]} aria-label={['Output level']}
                onValueChange={event => setPlay(current => ({...current, level: event.value[0]}))}/>
            </Flex>
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">The paper's four models</Text>
          <Note>The paper compares these in its Fig. 9 to 11. Each button sets the bridge switch and the dispersion; the other controls stay as they are.</Note>
          <Flex role="radiogroup" aria-label="Model" gap={1} wrap="wrap">
            {VARIANTS.map(v => (
              <Button key={v.id} size="xs" role="radio" aria-checked={variant?.id === v.id} variant={variant?.id === v.id ? 'solid' : 'outline'} onClick={() => chooseVariant(v.id)}>
                {v.label}
              </Button>
            ))}
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Spectrogram and waveform</Text>
          <Note>The browser's output, 0 to 8 kHz, in Tonnegg colors as the pad is: hue by place in the octave with C red, lighter with each octave up. The paper's Fig. 1 shows bands of strong partials that fall in frequency as a sitar note rings, and its Fig. 9 shows them in the model only when dispersion and the bridge are both on.</Note>
          <Note>Both stay at the bottom of this column while the rest scrolls. The waveform is the output over some periods of the selected string's note. Each has a row of controls, kept in this browser: the spectrogram's top frequency, a linear or logarithmic frequency scale (logarithmic starts at 40 Hz and puts octaves at equal distances), the level drawn as nothing (its floor), and its height; the waveform's number of periods, its vertical scale (fitted to its own peak, which hides how loud it is, or a fixed zoom from ×1, full scale, to ×64, at which a wave is cut off at the edge when it is larger than the picture), whether it is drawn as on a phosphor screen (a glowing green trace that fades over about a fifth of a second, so successive sweeps overlay and an unsteady wave shows as a blur) or as a plain line wiped each frame, and its height. Changing a spectrogram control clears its history.</Note>
        </Stack>
        <div className="output-sticky">
          <OutputViews analyser={engine?.analyser ?? null} theme={theme} storageKey="sitarString.output.v1"
            scope={view => <Bent store={bendsOf} index={selected}>{bend => <LiveScope analyser={engine?.analyser ?? null} frequency={soundingOf(selected, bend)} {...view}/>}</Bent>}/>
        </div>
      </Stack>

      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} gap={3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}}>
        <Box>
          <Heading as="h2" size="md">Model</Heading>
          <Flex className="model-editing" alignItems="center" gap={2} wrap="wrap" style={{'--string-color': tonnegg(play.frequencies[selected])} as CSSProperties}>
            <span className="model-editing-string">String {selected + 1}{play.names[selected] ? ` · ${play.names[selected]}` : ''}</span>
            <Button size="2xs" variant="outline" disabled={count < 2} title="Give every string this string's own dials. Their pitches stay."
              onClick={() => setPlay(current => ({...current, models: current.models.map(() => current.models[current.selected])}))}>Copy its dials to all strings</Button>
          </Flex>
          <Text fontSize="xs" color="fg.muted">
            The string in signal order. Dials with a bar in the string's color are that string's own: what it is made of, how it is plucked, and its end on the bridge. The others (body, input, output) are the whole instrument's. Select a string by pressing its pad or its name. Double-click a dial to reset it; click its number to type one.
          </Text>
        </Box>
        {STAGES.map(section)}
        <Box borderTopWidth="1px" pt={2}>
          <Button size="sm" variant="ghost" onClick={() => { setShared(defaultValues()); setPlay(current => ({...current, models: current.models.map(() => modelFrom(null))})); }}>Reset all dials, on every string</Button>
        </Box>
      </Stack>
    </Flex>
  );
}
