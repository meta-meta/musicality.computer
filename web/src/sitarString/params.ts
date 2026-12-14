// Controls of the sitar string model (src/dsp/sitarString.dsp), after S. Siddiq, "A Physical Model
// of the Nonlinear Sitar String", Archives of Acoustics 37(1), 2012. Keep paths, ranges and initial
// values in step with the .dsp. Each string's length and tension, the plucks, mute and level are
// played by the page, not stored here.

export type SitarParam = {
  path: string;
  name: string;
  initial: number;
  min: number;
  max: number;
  kind: 'dial' | 'switch';
  unit?: string;
};

const p = (path: string, name: string, initial: number, min: number, max: number, kind: SitarParam['kind'] = 'dial', unit?: string): SitarParam =>
  ({path, name, initial, min, max, kind, unit});

export const PARAMS: SitarParam[] = [
  p('string/pluck amplitude', 'pluck impetus', 0.8, 0, 4),
  p('string/pluck position', 'pluck position', 0.2, 0.02, 0.98),
  p('string/pluck noise', 'pluck noise', 0, 0, 1),
  p('string/pluck noise cutoff', 'noise cutoff, Hz', 3000, 200, 12000),
  p('string/decay', 'decay, seconds', 8, 0.1, 30),
  p('string/damping', 'damping', 0.05, 0, 0.5),
  p('dispersion/allpass coefficient', 'allpass coefficient', 0.6, 0, 0.9),
  p('bridge/flat bridge', 'flat bridge', 1, 0, 1, 'switch'),
  p('bridge/curvature', 'curvature', 0.0005, 0, 0.01),
  p('bridge/slope', 'slope', 0, -0.05, 0.05),
  p('bridge/thread height', 'thread height', 0, 0, 0.1),
  p('bridge/stiffness Q', 'stiffness Q', 0, 0, 0.05),
  p('bridge/loss d', 'loss d', 0.00005, 0, 0.002),
  p('bridge/loss b', 'loss b', 0.97, 0, 1),
  p('body/coupling', 'coupling', 0.3, 0, 1),
  p('body/size', 'size', 1, 0.5, 2),
  p('body/resonance', 'resonance Q', 25, 2, 80),
  p('body/level', 'level', 0.5, 0, 4),
  p('input/to strings', 'input to strings', 0, 0, 1),
  p('input/to body', 'input to body', 0, 0, 1),
  p('output/split', 'left nut, right body', 0, 0, 1, 'switch'),
  p('output/termination only', 'fixed-end force only', 0, 0, 1, 'switch'),
];

export const PARAM = Object.fromEntries(PARAMS.map(param => [param.path, param])) as Record<string, SitarParam>;

/** The numbers of strings the model is compiled for: SIZES in scripts/build-sitar-dsp.mjs. The page loads the smallest that holds its strings. */
export const STRING_SIZES = [4, 8, 12, 16, 20];
export const MAX_STRINGS = 20;
export const sizeFor = (count: number) => STRING_SIZES.find(size => size >= count) ?? MAX_STRINGS;
/**
 * Oversampling factors and the string sizes each is compiled for: OVERSAMPLING in
 * scripts/build-sitar-dsp.mjs. At a factor the model runs at that many times 48 kHz with that many
 * times the points over the bridge. Every size is compiled at every factor at the owner's request,
 * though the larger ones cost more than a browser's audio thread may have.
 */
export const OVERSAMPLING: Record<number, number[]> = {1: STRING_SIZES, 2: STRING_SIZES, 4: STRING_SIZES};
export const OVERSAMPLING_FACTORS = [1, 2, 4];
/** The highest factor up to the one asked for that is compiled for this many strings. */
export const oversamplingFor = (count: number, wanted: number) =>
  [...OVERSAMPLING_FACTORS].reverse().find(factor => factor <= wanted && OVERSAMPLING[factor].includes(sizeFor(count))) ?? 1;

/** Finite-difference points over the bridge: M in the .dsp, and the number of probe outputs. */
export const BRIDGE_POINTS = 8;

export type Values = Record<string, number>;

export const defaultValues = (): Values => Object.fromEntries(PARAMS.map(param => [param.path, param.initial]));

export const clampValue = (path: string, value: number) => {
  const param = PARAM[path];
  if (!param || !Number.isFinite(value)) return param?.initial ?? 0;
  const clamped = Math.min(param.max, Math.max(param.min, value));
  return param.kind === 'switch' ? Math.round(clamped) : clamped;
};

const STORAGE_KEY = 'sitarString.settings.v1';

export function loadValues(): Values {
  const values = defaultValues();
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored?.dsp === 'sitarString' && stored.values && typeof stored.values === 'object') {
      for (const param of PARAMS) if (typeof stored.values[param.path] === 'number') values[param.path] = clampValue(param.path, stored.values[param.path]);
      // Settings saved when the thread had a position: that was a slope of -2 x curvature x position, and is kept as one.
      const position = stored.values['bridge/thread position'];
      if (typeof position === 'number' && position > 0) values['bridge/slope'] = clampValue('bridge/slope', values['bridge/slope'] - 2 * values['bridge/curvature'] * position);
    }
  } catch { /* defaults */ }
  return values;
}

export function saveValues(values: Values) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({version: 1, dsp: 'sitarString', values})); } catch { /* applies for this visit */ }
}

/** The four models the paper compares in its Fig. 9 to 11. */
export const VARIANTS: {id: string; label: string; bridge: number; dispersion: boolean}[] = [
  {id: 'both', label: 'Dispersion and flat bridge', bridge: 1, dispersion: true},
  {id: 'bridge', label: 'Only flat bridge', bridge: 1, dispersion: false},
  {id: 'dispersion', label: 'Only dispersion', bridge: 0, dispersion: true},
  {id: 'ideal', label: 'Ideal string', bridge: 0, dispersion: false},
];

/** Height of the bridge's surface under a point, as the .dsp works it out. Spacing is the distance between points, 1 at the reference wave speed. */
export const bridgeHeight = (values: Values, point: number, spacing = 1) => {
  const x = point * spacing;
  const curvature = values['bridge/curvature'];
  return -(values['bridge/thread height'] + values['bridge/slope'] * x + curvature * x * x);
};

// String length. In the model a higher note is a shorter string at the same wave speed: the bridge
// stays eight samples of string long whatever the pitch, as a fretted string keeps its bridge. The
// paper gives no length, tension or density. The reference string puts the default note, 146.83 Hz,
// on 88 cm, with the density of a 0.3 mm steel wire; its tension follows from those.
export const MIN_HZ = 1;
export const MAX_HZ = 1500;
export const WAVE_SPEED = 2 * 0.88 * 146.83;   // metres per second, reference string
export const DEFAULT_DENSITY = 0.55;                                       // grams per metre
export const DEFAULT_TENSION = DEFAULT_DENSITY / 1000 * WAVE_SPEED ** 2;   // newtons
export const DENSITY_RANGE = [0.2, 3] as const;
export const TENSION_RANGE = [10, 120] as const;
export const waveSpeed = (tension: number, density: number) => Math.sqrt(tension / (density / 1000));
export const hzToLengthCm = (hz: number, speed = WAVE_SPEED) => 100 * speed / (2 * hz);
export const lengthCmToHz = (cm: number, speed = WAVE_SPEED) => 100 * speed / (2 * cm);
/** The most tension the .dsp takes; a bend on the pad can go past the tension dial's range, up to this. */
export const MAX_TENSION = 4000;
/** The least it takes. */
export const MIN_TENSION = 1;

export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
