import type {Landmark} from './frame.ts';

// Helpers that build landmark lists. The visualizer itself only takes the lists.

export type Ratio = {numerator: number; denominator: number};
export type RatioLandmark = Landmark & {ratio: Ratio};

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const fraction = (value: number) => value - Math.floor(value);

/** Parse "3/2 5:4 2" into reduced ratios. Entries that are not positive integer ratios are skipped. */
export function parseRatios(text: string): Ratio[] {
  const ratios: Ratio[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const match = /^(\d+)(?:[/:](\d+))?$/.exec(token);
    if (!match) continue;
    const numerator = Number(match[1]);
    const denominator = Number(match[2] ?? 1);
    if (!numerator || !denominator) continue;
    const divisor = gcd(numerator, denominator);
    ratios.push({numerator: numerator / divisor, denominator: denominator / divisor});
  }
  return ratios;
}

/** JI landmarks by octave class: 3:1 and 3:2 share one angle and keep the first label. */
export function jiLandmarks(text: string): RatioLandmark[] {
  const landmarks: RatioLandmark[] = [];
  for (const ratio of parseRatios(text)) {
    const turn = fraction(Math.log2(ratio.numerator / ratio.denominator));
    if (landmarks.some(other => Math.abs(other.turn - turn) < 1e-9)) continue;
    landmarks.push({label: `${ratio.numerator}:${ratio.denominator}`, turn, ratio});
  }
  return landmarks.sort((a, b) => a.turn - b.turn);
}

export type HarmonicLandmark = Landmark & {harmonic: number};

/**
 * The harmonic series of the reference, from 1 up to `highest`, by octave class. Harmonic 6 is an
 * octave above harmonic 3 and lies on the same spoke, so each spoke is an odd harmonic and stands
 * for its octaves too (3, 6, 12, ...).
 */
export function harmonicLandmarks(highest: number): HarmonicLandmark[] {
  const landmarks: HarmonicLandmark[] = [];
  for (let harmonic = 1; harmonic <= highest; harmonic += 2) {
    landmarks.push({label: `×${harmonic}`, turn: fraction(Math.log2(harmonic)), harmonic});
  }
  return landmarks.sort((a, b) => a.turn - b.turn);
}

/** Equal divisions of the octave, such as 12 for 12-TET. `label` names each step, counted from the reference. */
export function equalLandmarks(divisions: number, label: (step: number) => string = () => ''): Landmark[] {
  return Array.from({length: divisions}, (_, step) => ({label: label(step), turn: step / divisions}));
}
