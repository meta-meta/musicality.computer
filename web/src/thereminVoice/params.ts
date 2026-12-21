// The development theremin's Faust voice (thereminSquareOctFifth), as MusicalityVR's
// DevelopmentTheremin.cs lists it on the theremin-synth-upgrade branch. Keep the two in step:
// the array order is the parameter ID order in the plugin's Faust UI JSON, and the ranges and
// initial values are DevelopmentTheremin's.

export type ParamKind = 'linear' | 'hertz' | 'midi' | 'switch';

export type VoiceParam = {
  /** Faust parameter ID, or -1 for the voice's own mix fade with pitch (presets: shapeMixFrequencyFade). */
  id: number;
  path: string;
  initial: number;
  min: number;
  max: number;
  kind: ParamKind;
  /** How much one turn of its spiral dial changes it, where not a quarter of its range (valuePerTurn). */
  perTurn?: number;
  /** Played by the theremin itself or meant for the Faust IDE: stored, but not shown. */
  hidden?: boolean;
  note?: string;
};

const p = (id: number, path: string, initial: number, min: number, max: number, kind: ParamKind = 'linear', extra: Partial<VoiceParam> = {}): VoiceParam =>
  ({id, path, initial, min, max, kind, ...extra});

export const SHAPE_MIX_FADE_ID = -1;

/**
 * Faust parameter IDs, in the order of the plugin's UI JSON (alphabetical by path). Use these
 * names, never bare numbers: a new control shifts every ID after it, as `phase/odd offset` did.
 */
export const ID = {
  fadeEnd: 0, fadeStart: 1, cutoff: 2, dispersion: 3, evenOffset: 4, oddOffset: 5,
  bias: 6, drive: 7, mix: 8, rectification: 9, softness: 10, absolute: 11, duty: 12,
  frequency: 13, gain: 14, pitch: 15, usePitchSlider: 16, minHarmonics: 17, rolloffAmount: 18,
  rolloffEnd: 19, sharpness: 20, rolloffStart: 21, tilt: 22, tiltHigh: 23, tiltLow: 24,
  dutyFloor: 25, dutyKnee: 26,
} as const;

const TAU = 2 * Math.PI;

export const PARAMS: VoiceParam[] = [
  p(ID.fadeEnd, 'antialias/fade end', 0.98, 0.5, 0.999),
  p(ID.fadeStart, 'antialias/fade start', 0.75, 0.4, 0.95),
  p(ID.cutoff, 'filter/cutoff', 12000, 100, 20000, 'hertz'),
  p(ID.dispersion, 'phase/dispersion', 0, -25.1327, 25.1327),
  p(ID.evenOffset, 'phase/even offset', 0, -TAU, TAU),
  p(ID.oddOffset, 'phase/odd offset', 0, -TAU, TAU),
  p(ID.bias, 'shape/bias', 0, -1, 1),
  p(ID.drive, 'shape/drive', 1, 0.1, 10),
  p(ID.mix, 'shape/mix', 0, 0, 1),
  p(ID.rectification, 'shape/rectification', 0, 0, 1),
  p(ID.softness, 'shape/rectifier softness', 0.02, 0.0001, 0.2),
  p(ID.absolute, 'source/absolute partial amplitudes', 0, 0, 1, 'switch'),
  p(ID.duty, 'source/duty cycle', 0.25, 0.02, 0.98),
  p(ID.frequency, 'source/frequency', 60, 1, 20000, 'hertz', {hidden: true, note: 'Played by the pitch antenna.'}),
  p(ID.gain, 'source/gain', 0, 0, 1, 'linear', {hidden: true, note: 'Played by the volume antenna.'}),
  p(ID.pitch, 'source/pitch', 36, 0, 127, 'midi', {hidden: true, note: 'Faust IDE only.'}),
  p(ID.usePitchSlider, 'source/use pitch slider', 0, 0, 1, 'switch', {hidden: true, note: 'Faust IDE only; always off in the app.'}),
  p(ID.minHarmonics, 'tone/min harmonics at high pitch', 2.5, 1, 32),
  p(ID.rolloffAmount, 'tone/pitch rolloff amount', 0.7, 0, 1),
  p(ID.rolloffEnd, 'tone/pitch rolloff end', 96, 0, 127, 'midi'),
  p(ID.sharpness, 'tone/pitch rolloff sharpness', 4, 0.5, 16),
  p(ID.rolloffStart, 'tone/pitch rolloff start', 48, 0, 127, 'midi'),
  p(ID.tilt, 'tone/tilt', 0, -1, 1),
  p(ID.tiltHigh, 'tone/tilt high', 16000, 1000, 20000, 'hertz', {note: 'Unity holds this below 0.4 × its output sample rate.'}),
  p(ID.tiltLow, 'tone/tilt low', 100, 20, 2000, 'hertz'),
  p(ID.dutyFloor, 'tracking/duty floor', 0.02, 0.01, 0.5),
  p(ID.dutyKnee, 'tracking/duty knee', 20, 20, 4000, 'hertz', {note: 'At 20 Hz no audible note is changed.'}),
];

if (PARAMS.some((param, index) => param.id !== index)) throw new Error('thereminVoice PARAMS are out of ID order.');

/** Not a Faust parameter: FaustThereminVoice fades shape/mix out with pitch over the rolloff range. */
export const SHAPE_MIX_FADE = p(SHAPE_MIX_FADE_ID, 'shape/mix fade with pitch', 0, 0, 1);

export const GROUPS = ['source', 'tracking', 'shape', 'tone', 'filter', 'phase', 'antialias'] as const;
export type Group = typeof GROUPS[number];

export const groupOf = (param: VoiceParam) => param.path.slice(0, param.path.indexOf('/')) as Group;
/** A voice parameter by ID, including the mix fade with pitch (SHAPE_MIX_FADE_ID); undefined if none. */
export const paramById = (id: number): VoiceParam => id === SHAPE_MIX_FADE_ID ? SHAPE_MIX_FADE : PARAMS[id];
export const nameOf = (param: VoiceParam) => param.path.slice(param.path.indexOf('/') + 1);

export const visibleParams = (group: Group) => [
  ...PARAMS.filter(param => !param.hidden && groupOf(param) === group),
  ...(group === 'shape' ? [SHAPE_MIX_FADE] : []),
];

// DevelopmentTheremin gives each knob a quarter of its range per turn.
export const valuePerTurn = (param: VoiceParam) => param.kind === 'switch' ? 1 : param.perTurn ?? (param.max - param.min) / 4;

// Settings are stored in the same shape as DevelopmentTheremin's snapshot files (version 3), so
// Unity can read the page's entry with the snapshot loader's checks and apply it the same way.
export const STORAGE_KEY = 'thereminVoice.settings.v1';
/**
 * Whether rectify and waveshape run 2x oversampled: true or false as JSON, true when absent. Not part
 * of the settings or presets: it picks which of two builds of the voice runs (the browser's wasm,
 * Unity's plugin), so turning it off saves CPU. DevelopmentTheremin reads it with the settings.
 */
export const OVERSAMPLING_KEY = 'thereminVoice.oversampling.v1';
export const DSP_NAME = 'thereminSquareOctFifth';

export type VoiceSettings = {
  version: 3;
  dsp: typeof DSP_NAME;
  capturedUtc: string;
  shapeMixFrequencyFade: number;
  parameters: {id: number; path: string; value: number}[];
};

export type Values = Record<number, number>;

export const defaultValues = (): Values =>
  Object.fromEntries([...PARAMS, SHAPE_MIX_FADE].map(param => [param.id, param.initial]));

const clampTo = (param: VoiceParam, value: number) => {
  const clamped = Math.min(param.max, Math.max(param.min, value));
  return param.kind === 'switch' ? (clamped >= 0.5 ? 1 : 0) : clamped;
};

export const clampValue = (id: number, value: number) => {
  const param = id === SHAPE_MIX_FADE_ID ? SHAPE_MIX_FADE : PARAMS[id];
  return clampTo(param, value);
};

export function toSettings(values: Values): VoiceSettings {
  return {
    version: 3,
    dsp: DSP_NAME,
    capturedUtc: new Date().toISOString(),
    shapeMixFrequencyFade: values[SHAPE_MIX_FADE_ID],
    // The pitch switch is held off in the app, as DevelopmentTheremin does on load.
    parameters: PARAMS.map(param => ({id: param.id, path: param.path, value: param.id === ID.usePitchSlider ? 0 : values[param.id]})),
  };
}

/** Reads a stored or imported snapshot. Anything that does not match this voice falls back to the defaults. */
export function fromSettings(value: unknown): Values {
  const values = defaultValues();
  if (!value || typeof value !== 'object') return values;
  const settings = value as Partial<VoiceSettings>;
  if (settings.dsp !== DSP_NAME || !Array.isArray(settings.parameters)) return values;
  const version = Number((settings as {version?: unknown}).version);
  if (!(version >= 1 && version <= 3)) return values;
  // Before version 3 there was one `phase/even-odd offset` at ID 4, which turned odd partials by a
  // fixed angle. As DevelopmentTheremin.LoadLatestSnapshot does: its value goes to the odd offset,
  // the even offset stays 0, and later IDs move up one. The odd offset is now multiplied by the
  // harmonic number, so a nonzero old value sounds different.
  const entries = version >= 3 ? settings.parameters : settings.parameters.map(entry =>
    !entry || entry.id < ID.evenOffset ? entry
      : {...entry, id: entry.id + 1, path: entry.path === 'phase/even-odd offset' ? 'phase/odd offset' : entry.path});
  for (const entry of entries) {
    const param = PARAMS[entry?.id];
    if (!param || entry.path !== param.path || !Number.isFinite(entry.value)) continue;
    values[param.id] = clampTo(param, entry.value);
  }
  if (Number.isFinite(settings.shapeMixFrequencyFade)) values[SHAPE_MIX_FADE_ID] = clampTo(SHAPE_MIX_FADE, settings.shapeMixFrequencyFade!);
  return values;
}

export function loadValues(): Values {
  try {
    return fromSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return defaultValues();
  }
}

export function saveValues(values: Values) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSettings(values)));
  } catch {
    // Without storage the values still apply on this page; Unity will not see them.
  }
}

export const midiToHz = (midi: number, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz: number, a4 = 440) => 69 + 12 * Math.log2(hz / a4);

/** The values the voice actually runs with: DevelopmentTheremin.RuntimeMax holds tilt high below 0.4 × the sample rate. */
export const runtimeValues = (values: Values, sampleRate: number): Values =>
  ({...values, [ID.tiltHigh]: Math.min(values[ID.tiltHigh], sampleRate * 0.4)});
