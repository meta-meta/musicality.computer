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
  // A string's tension and density: set through the string's length, tension and density controls, not by these names.
  p('string/tension', 'tension, newtons', 0.55 / 1000 * (2 * 0.88 * 146.83) ** 2, 1, 4000),
  p('string/density', 'density, grams per metre', 0.55, 0.2, 3),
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

/**
 * What each string has for itself: what it is made of, how it is plucked, and its end on the
 * bridge. The rest (body, input, output) is the whole instrument's.
 */
export const PER_STRING = ['string/tension', 'string/density', 'string/pluck amplitude', 'string/pluck position', 'string/pluck noise', 'string/pluck noise cutoff', 'string/decay', 'string/damping',
  'dispersion/allpass coefficient', 'bridge/flat bridge', 'bridge/curvature', 'bridge/slope', 'bridge/thread height', 'bridge/stiffness Q', 'bridge/loss d', 'bridge/loss b'];
/** The model's name for one string's control: 'bridge/curvature' of string 2 is 'strings/curvature 2'. */
export const stringLabel = (path: string, string: number) => `strings/${path.split('/')[1]} ${string}`;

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

/** The model's values from something stored or imported: every known control, clamped to its range, and the defaults for the rest. */
export function valuesFrom(raw: unknown): Values {
  const values = defaultValues();
  if (!raw || typeof raw !== 'object') return values;
  const given = raw as Record<string, unknown>;
  for (const param of PARAMS) { const value = given[param.path]; if (typeof value === 'number' && Number.isFinite(value)) values[param.path] = clampValue(param.path, value); }
  // Settings saved when the thread had a position: that was a slope of -2 x curvature x position, and is kept as one.
  const position = given['bridge/thread position'];
  if (typeof position === 'number' && position > 0) values['bridge/slope'] = clampValue('bridge/slope', values['bridge/slope'] - 2 * values['bridge/curvature'] * position);
  return values;
}

/** One string's own values from something stored or imported: each clamped to its range, and `fallback`'s (or the default) for any missing. */
export function modelFrom(raw: unknown, fallback?: Values): Values {
  const all = valuesFrom({...fallback, ...(raw && typeof raw === 'object' ? raw : {})});
  return Object.fromEntries(PER_STRING.map(path => [path, all[path]]));
}
export const sameModel = (a: Values, b: Values) => PER_STRING.every(path => Math.abs(a[path] - b[path]) <= 1e-9 * Math.max(1, Math.abs(a[path])));

export function loadValues(): Values {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored?.dsp === 'sitarString') return valuesFrom(stored.values);
  } catch { /* defaults */ }
  return defaultValues();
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
