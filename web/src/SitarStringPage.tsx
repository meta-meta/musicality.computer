import {Fragment, useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {clampValue, DEFAULT_DENSITY, DEFAULT_TENSION, defaultValues, DENSITY_RANGE, hzToLengthCm, hzToMidi, MAX_TENSION, midiToHz, MIN_TENSION, lengthCmToHz, loadValues, MAX_HZ, MIN_HZ, MAX_STRINGS, OVERSAMPLING, OVERSAMPLING_FACTORS, oversamplingFor, PARAM, saveValues, sizeFor, TENSION_RANGE, VARIANTS, WAVE_SPEED, waveSpeed} from './sitarString/params.ts';
import type {Values} from './sitarString/params.ts';
import {SitarEngine} from './sitarString/engine.ts';
import {BridgeView, COLOR_REFERENCE_HZ, LiveTimbreChip, PickupGlow, Spectrogram} from './sitarString/views.tsx';
import {ColorModeButton} from './colorMode.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';

// A sitar string after S. Siddiq, "A Physical Model of the Nonlinear Sitar String", Archives of
// Acoustics 37(1), 73-79 (2012), written in Faust (src/dsp/sitarString.dsp) and run in the browser.
// Laid out like the theremin voice page: the left column plays and shows the sound, the right
// column holds the model's controls in signal order. What the paper leaves open, and how it was
// filled in, is recorded in musicality.meta/docs/sitar-string.md.

const PANEL_WIDTH = '640px';
const PAPER = 'https://doi.org/10.2478/v10168-012-0010-y';

type Stage = {id: string; emoji: string; title: string; step: number; about: string; paths: string[]; note?: string};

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
    about: 'The last eight samples of string before its fixed end are worked out point by point (the paper\'s Eq. 13). A point cannot pass below the bridge\'s curved surface: it is held on it, and the energy of that motion is lost. As the string wraps and unwraps, its sounding length changes within each cycle, which is the sitar\'s buzz. Every string has this bridge; the picture shows string 1.',
    paths: ['bridge/flat bridge', 'bridge/curvature', 'bridge/slope', 'bridge/thread height', 'bridge/thread position', 'bridge/stiffness Q', 'bridge/loss d', 'bridge/loss b'],
    note: 'The surface drops by slope × n + curvature × n² at point n, in the displacement unit of the pluck impetus; the paper gives no profile. With both at 0 the bridge is a plane the string rests on, and the note dies in under a second. The thread is the tanpura\'s jiva, also not from the paper: its height lifts the string\'s end off the surface, and its position is how far the surface\'s crown lies in front of it, in points of the default string, so the surface rises toward the string before it falls away. The string grazes the crown when the height is near curvature × position². Stiffness Q is Eq. 13\'s dispersion term, which is unstable as printed; the page slows this segment to keep it stable, which detunes the note, by about 12 cents at its largest. Loss d and b are the paper\'s values.',
  },
  {
    id: 'body', emoji: '🪘', title: '5 · Body', step: 8,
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
  level: number; repeat: boolean; tension: number; density: number; padLow: number; padHigh: number;
  /** The strum pattern: for each step, the strings plucked on it as bits (string 1 is bit 0). 0 is a rest. */
  pattern: number[];
  /** Seconds per step, and the share of each pair of steps that the first one takes: 0.5 is even. */
  stepSeconds: number; swing: number;
  /** 0 to 1: how far each pluck of the pattern strays, at random, in time and strength. */
  humanize: number;
  /** Oversampling asked for: 1, 2 or 4 times 48 kHz, with as many times the points over the bridge. */
  oversampling: number;
  /** Whether a press on a pad takes the nearest semitone, so that strings can be put on exactly the same note. */
  snap: boolean;
};
/** How far, as a share of the pad's width, the pointer must travel from a press before it bends the string. */
const BEND_START = 0.015;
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
const STEP_SECONDS_RANGE = [0.05, 2] as const;
const SWING_RANGE = [0.5, 0.8] as const;
/** When step `index` starts, in steps from the start of the pattern. Swing delays every second step. */
const stepStart = (index: number, swing: number) => index - index % 2 + (index % 2 ? 2 * swing : 0);
// A tanpura-like set on the default note: the string itself, a fifth above, and two an octave above.
const DEFAULT_PLAY: PlaySettings = {
  frequencies: [1, 1.5, 2, 2].map(ratio => 146.83 * ratio), amplitudes: Array(4).fill(0.8), selected: 0, names: Array(4).fill(''), root: 146.83,
  level: 0.5, repeat: false, tension: DEFAULT_TENSION, density: DEFAULT_DENSITY, padLow: 24, padHigh: PAD_MAX_MIDI,
  // Each string in turn, then two steps of rest.
  pattern: [1, 2, 4, 8, 0, 0], stepSeconds: 0.4, swing: 0.5, humanize: 0, snap: true, oversampling: 1,
};

function loadPlay(): PlaySettings {
  const stored = readJson(PLAY_KEY, DEFAULT_PLAY);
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
    stepSeconds: Number.isFinite(stored.stepSeconds) ? Math.min(STEP_SECONDS_RANGE[1], Math.max(STEP_SECONDS_RANGE[0], stored.stepSeconds)) : DEFAULT_PLAY.stepSeconds,
    oversampling: OVERSAMPLING_FACTORS.includes(stored.oversampling) ? stored.oversampling : 1,
    humanize: Number.isFinite(stored.humanize) ? Math.min(1, Math.max(0, stored.humanize)) : 0,
    swing: Number.isFinite(stored.swing) ? Math.min(SWING_RANGE[1], Math.max(SWING_RANGE[0], stored.swing)) : DEFAULT_PLAY.swing,
  };
}

const Note = ({children}: {children: ReactNode}) => <Text fontSize="xs" color="fg.muted" lineHeight="1.5">{children}</Text>;
const midiDetail = (hz: number) => `${noteName(Math.round(hzToMidi(hz)), 'jazz')} · MIDI ${hzToMidi(hz).toFixed(1)}`;
const replaced = <T,>(list: T[], index: number, value: T) => list.map((item, i) => i === index ? value : item);
const UNBENT: number[] = Array(MAX_STRINGS).fill(1);

// Tunings to start from. Ratios are to the root (Sa), in just intonation. The string orders follow common descriptions of the instruments; the sitar's
// sympathetic strings are retuned for each raga, and the set here is a major scale (Bilawal).
type Preset = {id: string; label: string; strings: [name: string, ratio: number][]; pattern: number[]; stepSeconds: number; values?: Values};
const JIVA: Values = {'bridge/thread height': 0.002, 'bridge/thread position': 4};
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
const stringOf = (settings: PlaySettings, index: number, ratio = 1) => ({
  length: waveSpeed(settings.tension, settings.density) / (2 * settings.frequencies[index]),
  tension: settings.tension * ratio * ratio,
  density: settings.density,
});

export default function SitarStringPage() {
  useTitle('Sitar string · musicality.computer');
  const [values, setValues] = useState<Values>(loadValues);
  const [open, setOpen] = useState<string[]>(() => readJson(OPEN_KEY, {list: STAGES.map(stage => stage.id)}).list);
  const [play, setPlay] = useState<PlaySettings>(loadPlay);
  const [engine, setEngine] = useState<SitarEngine | null>(null);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [held, setHeld] = useState<boolean[]>(() => Array(MAX_STRINGS).fill(false));
  /** Pitch ratio of each string's bend, set by dragging on its pad and kept after letting go: its tension is the shared one times the square. */
  const [bends, setBends] = useState<number[]>(UNBENT);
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

  useEffect(() => saveValues(values), [values]);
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
  useEffect(() => engine?.setValues(values), [engine, values]);
  useEffect(() => engine?.setLevel(play.level), [engine, play.level]);
  const speed = waveSpeed(play.tension, play.density);
  const selected = play.selected;
  const soundingOf = (index: number) => Math.min(MAX_HZ, play.frequencies[index] * bends[index]);
  const sounding = soundingOf(selected);
  // The bridge picture draws the first string.
  const spacing = speed * bends[0] / WAVE_SPEED;
  useEffect(() => engine?.setStrings(play.frequencies.map((_, index) => stringOf(play, index, bends[index]))), [engine, play.frequencies, play.tension, play.density, bends]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const applyPreset = (preset: Preset) => {
    setBends(UNBENT);
    setPlay(current => ({
      ...current, selected: 0,
      frequencies: preset.strings.map(([, ratio]) => Math.min(MAX_HZ, Math.max(MIN_HZ, current.root * ratio))), names: preset.strings.map(([name]) => name),
      amplitudes: Array(preset.strings.length).fill(0.8), pattern: preset.pattern, stepSeconds: preset.stepSeconds,
    }));
    if (preset.values) setValues(current => ({...current, ...preset.values}));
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
  const impetus = useRef(values['string/pluck amplitude']);
  impetus.current = values['string/pluck amplitude'];
  /** Strength is the share of the impetus dial: 1 from the buttons, the pad's height from a pad. */
  const heldNow = useRef(held);
  heldNow.current = held;
  const bendsNow = useRef(bends);
  bendsNow.current = bends;
  /** A string left bent keeps its tension when Strum plucks it; a press on its pad passes 1 and starts it afresh. */
  const pluck = (index: number, frequency = latest.current.frequencies[index], strength = 1, bend = bendsNow.current[index]) =>
    running.current?.pluck(index, stringOf({...latest.current, frequencies: replaced(latest.current.frequencies, index, frequency)}, index, bend), impetus.current * strength);
  /** The step of the pattern now playing, for the grid to show; -1 when none. */
  const [playingStep, setPlayingStep] = useState(-1);
  /**
   * Plays the strum pattern once from its start, and again when it ends for as long as Repeat is on.
   * The pattern, step time and swing are read as each pass starts. A string held on its pad at its
   * step is passed over.
   */
  const strum = () => {
    strumTimers.current.forEach(clearTimeout);
    const {pattern, stepSeconds, swing, humanize} = latest.current;
    strumTimers.current = pattern.map((_, step) => window.setTimeout(() => setPlayingStep(step), stepStart(step, swing) * stepSeconds * 1000));
    // Each pluck gets its own random shift in time, so strings on one step spread a little; the
    // strength is drawn once for a step, because the model has one pluck strength for all strings.
    pattern.forEach((strings, step) => {
      const strength = 1 - humanize * (1 - HUMANIZE_SOFTEST) * Math.random();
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
        strumTimers.current.push(window.setTimeout(() => { for (const index of indexes) if (!heldNow.current[index]) pluck(index, undefined, strength); }, delay));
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
  /** A new tension or density keeps every string's length, so the pitches move, as they do at a tuning peg. */
  const setString = (tension: number, density: number) => {
    const current = latest.current;
    const ratio = waveSpeed(tension, density) / waveSpeed(current.tension, current.density);
    // The root moves with them, so each string keeps its multiple.
    setPlay(now => ({...now, tension, density, root: Math.min(ROOT_RANGE[1], Math.max(ROOT_RANGE[0], now.root * ratio)), frequencies: now.frequencies.map(hz => Math.min(MAX_HZ, Math.max(MIN_HZ, hz * ratio)))}));
  };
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
      // Semitones are counted from the root, so the root and its octaves are always among them.
      const root = latest.current.root;
      const hz = latest.current.snap ? Math.min(MAX_HZ, Math.max(MIN_HZ, root * 2 ** (Math.round(12 * Math.log2(pointer / root)) / 12))) : pointer;
      setBends(current => replaced(current, index, 1));
      setPlay(current => ({...current, selected: index, frequencies: replaced(current.frequencies, index, hz), amplitudes: replaced(current.amplitudes, index, amplitude), names: replaced(current.names, index, '')}));
      pluck(index, hz, amplitude, 1);
    } else if (down) {
      const semitones = 12 * Math.log2(pointer / press.hz);
      if (!press.bending && Math.abs(semitones) < BEND_START * (padHigh - padLow)) { setHeld(current => replaced(current, index, down)); return; }
      press.bending = true;
      const base = latest.current;
      // The bend is measured from where the pad was pressed, so a snapped note bends from its own pitch.
      const hz = base.frequencies[index] * pointer / press.hz;
      const highest = Math.min(MAX_HZ / base.frequencies[index], Math.sqrt(MAX_TENSION / base.tension));
      const lowest = Math.max(MIN_HZ / base.frequencies[index], Math.sqrt(MIN_TENSION / base.tension));
      setBends(current => replaced(current, index, Math.min(highest, Math.max(lowest, hz / base.frequencies[index]))));
    }
    // Letting go leaves the string at the tension it was dragged to, until its pad is pressed again.
    setHeld(current => replaced(current, index, down));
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
            {stage.id === 'bridge' && <BridgeView values={values} probes={engine?.probes ?? null} spacing={spacing}/>}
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
                <Box className="theremin-cell">
                  <SpiralDial label="tension, newtons" value={play.tension} min={TENSION_RANGE[0]} max={TENSION_RANGE[1]} initial={DEFAULT_TENSION}
                    perTurn={30} format={n => n.toFixed(1)} onChange={n => setString(Math.min(TENSION_RANGE[1], Math.max(TENSION_RANGE[0], n)), play.density)}/>
                </Box>
              )}
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell">
                  <SpiralDial label="density, grams per metre" value={play.density} min={DENSITY_RANGE[0]} max={DENSITY_RANGE[1]} initial={DEFAULT_DENSITY}
                    perTurn={0.7} format={g => g.toFixed(2)} onChange={g => setString(play.tension, Math.min(DENSITY_RANGE[1], Math.max(DENSITY_RANGE[0], g)))}/>
                </Box>
              )}
              {stage.paths.map(path => {
                const param = PARAM[path];
                return param.kind === 'switch' ? (
                  <Box key={path} className="theremin-cell theremin-cell-wide theremin-switch">
                    <Switch size="sm" checked={values[path] >= 0.5} onCheckedChange={event => set(path, event.checked ? 1 : 0)}>{param.name}</Switch>
                  </Box>
                ) : (
                  <Box key={path} className="theremin-cell">
                    <SpiralDial label={param.name} value={values[path]} min={param.min} max={param.max} initial={param.initial}
                      perTurn={(param.max - param.min) / 4} detail={param.unit} onChange={value => set(path, value)}/>
                  </Box>
                );
              })}
            </Grid>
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
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice sitar-string" style={{'--pad-hues': padHues} as CSSProperties}>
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
            </Flex>
            {oversamplingFor(count, play.oversampling) < play.oversampling && <Text fontSize="xs" color="orange.500">{play.oversampling}× is built for up to {Math.max(...OVERSAMPLING[play.oversampling])} strings; with {count} it runs {oversamplingFor(count, play.oversampling)}×.</Text>}
            <Note>The points over the bridge lie one sample of wave travel apart, so the model resolves the bridge only as finely as its sample rate. At 2× and 4× the model runs at 96 and 192 kHz with 16 and 32 points on the same length of bridge, which the paper's author advises. The browser's audio stays at 48 kHz: the model is run faster inside it and its sound brought back down here, with nothing above 22 kHz kept. It costs about that many times squared in work, and every string runs whether it is plucked or not, so many strings at 4× may be more than the audio thread can do in time: the sound then breaks up. Changing it starts audio again.</Note>
          </Stack>
          <Stack gap={1}>
            <Text fontSize="xs" fontWeight="semibold">Presets</Text>
            <Flex gap={1} wrap="wrap">
              {PRESETS.map(preset => <Button key={preset.id} size="xs" variant="outline" onClick={() => applyPreset(preset)}>{preset.label}</Button>)}
            </Flex>
            <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
              <span>{count} {count === 1 ? 'string' : 'strings'}</span>
              <Button size="2xs" variant="outline" aria-label="One string fewer" disabled={count <= 1} onClick={() => setCount(count - 1)}>−</Button>
              <Button size="2xs" variant="outline" aria-label="One string more" disabled={count >= MAX_STRINGS} onClick={() => setCount(count + 1)}>+</Button>
              <span>up to {MAX_STRINGS}</span>
            </Flex>
            <Box className="theremin-cell" alignSelf="flex-start">
              <SpiralDial label="root (Sa), Hz" value={Math.log2(play.root)} min={Math.log2(ROOT_RANGE[0])} max={Math.log2(ROOT_RANGE[1])} initial={Math.log2(DEFAULT_PLAY.root)}
                perTurn={1} format={octaves => (2 ** octaves).toFixed(2)} parse={hz => Math.log2(Math.max(1, hz))}
                onChange={octaves => setRoot(2 ** octaves)}/>
            </Box>
            <Note>The root is {midiDetail(play.root)}. Every string is a multiple of it, shown beside the string and editable there as a fraction or a decimal (3/2, 1.5). Turning the root moves all the strings together; one turn is an octave, and a click on the number lets you type one.</Note>
            <Note>A preset sets the number of strings, their tuning from the root in just intonation, and the strum pattern; the tanpuras also put the thread under the string, and the sitar takes it out. Every string is the same model with the same settings, so a sympathetic string differs from a played one only in that the pattern leaves it alone. The sitar's sympathetic strings are tuned here to a major scale; players retune them for each raga.</Note>
          </Stack>
          <Note>Every string sits on one body and has its own pad. Press a pad to pluck that string: pitch across, and up for a harder pluck, to the impetus dial's value at the top. Drag sideways while holding to change its tension: the string follows the pointer to the pitch under it, tighter to the right and slacker to the left, at the length it was plucked at. Letting go leaves it at that pitch and tension; the next press on its pad starts again from the shared tension. Each pad glows, in its string's color, with the level of that string alone. Strum plays the pattern below once, leaving out any string you are holding.{engine ? '' : ' Start audio first.'}</Note>
          {play.frequencies.map((_, index) => {
            const hz = soundingOf(index), bend = bends[index];
            return (
              <Stack key={index} gap={0.5} className="sitar-string-row" data-many={count > 8 ? 'most' : count > 4 ? 'some' : undefined}>
                <Flex gap={3} wrap="wrap" alignItems="baseline" fontSize="xs" color="fg.muted">
                  <Text as="span" fontWeight="semibold" color={index === selected ? 'fg' : 'fg.muted'}>String {index + 1}{play.names[index] ? ` · ${play.names[index]}` : ''}</Text>
                  <span aria-hidden="true">×</span>
                  <input key={`${index}:${play.frequencies[index]}:${play.root}`} className="string-multiple" aria-label={`String ${index + 1} as a multiple of the root`}
                    defaultValue={multipleText(play.frequencies[index] / play.root)} size={6}
                    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                    onBlur={event => {
                      const multiple = parseMultiple(event.currentTarget.value);
                      if (multiple && Math.abs(multiple - play.frequencies[index] / play.root) > 1e-9) setFrequency(index, play.root * multiple);
                      else event.currentTarget.value = multipleText(play.frequencies[index] / play.root);
                    }}/>
                  <span>{hz.toFixed(1)} Hz · {midiDetail(hz)}</span>
                  <span className="string-length">{hzToLengthCm(play.frequencies[index], speed).toFixed(1)} cm</span>
                  {bend !== 1 && <span>bend {bend > 1 ? '+' : '−'}{Math.abs(1200 * Math.log2(bend)).toFixed(0)} cents · {(play.tension * bend * bend).toFixed(play.tension * bend * bend < 10 ? 2 : 1)} N</span>}
                </Flex>
                <PickupGlow levels={engine?.levels ?? null} index={index} color={css(tonneggRgb(Math.log2(hz / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]))}>
                  <PlayPad frequency={hz} gain={play.amplitudes[index]} sounding={held[index]} markers={[]} onPlay={onPad(index)} low={padLow} high={padHigh}/>
                </PickupGlow>
              </Stack>
            );
          })}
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
              <span>one pass {(play.pattern.length * play.stepSeconds).toFixed(2)} s</span>
            </Flex>
            <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
              <Text as="span" minW="4.5rem">step time</Text>
              <Slider flex="1" size="sm" min={Math.log2(STEP_SECONDS_RANGE[0])} max={Math.log2(STEP_SECONDS_RANGE[1])} step={0.01} value={[Math.log2(play.stepSeconds)]} aria-label={['Step time']}
                onValueChange={event => setPlay(current => ({...current, stepSeconds: 2 ** event.value[0]}))}/>
              <Text as="span" minW="3.5rem" textAlign="right">{play.stepSeconds.toFixed(2)} s</Text>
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
          <Switch size="sm" checked={play.snap} onCheckedChange={event => setPlay(current => ({...current, snap: event.checked}))}>Pads pluck the nearest semitone</Switch>
          <Note>With this on, a press takes the nearest of the twelve equal semitones counted from the root, so two strings pressed at the same note are exactly in tune, which a string needs before it answers another: 10 cents apart it answers a fifth as much. A drag still bends freely, once the pointer has moved a little way.</Note>
          <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
            <span>pad range</span>
            <Slider flex="1" size="sm" min={PAD_MIN_MIDI} max={PAD_MAX_MIDI} step={1} minStepsBetweenThumbs={12} value={[padLow, padHigh]} aria-label={['Lowest pad pitch', 'Highest pad pitch']}
              onValueChange={event => setPlay(current => ({...current, padLow: event.value[0], padHigh: event.value[1]}))}/>
            <span>{noteName(padLow, 'jazz')} to {noteName(padHigh, 'jazz')}</span>
          </Flex>
          <Flex gap={4} wrap="wrap" fontSize="xs" color="fg.muted">
            <span>impetus {values['string/pluck amplitude'].toFixed(2)}</span>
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
          <Text fontSize="sm" fontWeight="semibold">Timbre chip</Text>
          <Flex gap={3} alignItems="center">
            <LiveTimbreChip analyser={engine?.analyser ?? null} frequency={sounding}/>
            <Note>The first 32 partials of the sounding note on a spiral of octaves, as on the theremin voice page, but measured from the browser's output: each arc is brighter the stronger that partial is against the strongest one. Octaves of a partial lie on one spoke. Plucked at one fifth, an ideal string leaves the 5th, 10th and 15th dark; the bridge lights them. Stretched partials are looked for within 2% of their harmonic place, and notes below about 70 Hz are too low for this picture to separate.</Note>
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Spectrogram</Text>
          <Note>The browser's output, 0 to 8 kHz, in Tonnegg colors as the pad is: hue by place in the octave with C red, lighter with each octave up. The paper's Fig. 1 shows bands of strong partials that fall in frequency as a sitar note rings, and its Fig. 9 shows them in the model only when dispersion and the bridge are both on.</Note>
          <Spectrogram analyser={engine?.analyser ?? null}/>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Waveform</Text>
          <LiveScope analyser={engine?.analyser ?? null} frequency={sounding}/>
        </Stack>
      </Stack>

      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} gap={3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}}>
        <Box>
          <Heading as="h2" size="md">Model</Heading>
          <Text fontSize="xs" color="fg.muted">
            The string in signal order. Double-click a dial to reset it; click its number to type one.
          </Text>
        </Box>
        {STAGES.map(section)}
        <Box borderTopWidth="1px" pt={2}>
          <Button size="sm" variant="ghost" onClick={() => setValues(defaultValues())}>Reset all dials</Button>
        </Box>
      </Stack>
    </Flex>
  );
}
