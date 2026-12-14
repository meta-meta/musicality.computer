/* eslint-disable react-refresh/only-export-components */
import {memo, useEffect, useState} from 'react';
import {noteName} from '../lumatone/leadSheet/labels.ts';
import {hzToMidi, midiToHz} from './params.ts';
import type {SitarEngine} from './engine.ts';

/**
 * How a pitch is written against the root: as the frequency ratio (2:1), as the share of the
 * root's string length that sounds it (1/2), or as both.
 */
export type RatioStyle = 'ratio' | 'division' | 'both';
export const RATIO_STYLES: {id: RatioStyle; label: string}[] = [
  {id: 'ratio', label: 'ratio 2:1'}, {id: 'division', label: 'division 1/2'}, {id: 'both', label: 'both'},
];

/** The fraction with a denominator up to 32 within half a cent of the ratio, or null. */
export function fractionOf(ratio: number): [number, number] | null {
  for (let d = 1; d <= 32; d++) {
    const n = Math.round(ratio * d);
    if (n > 0 && Math.abs(1200 * Math.log2(ratio * d / n)) < 0.5) return [n, d];
  }
  return null;
}

/** A frequency ratio to the root in the chosen style. Without a small fraction, decimals. */
export function ratioLabel(ratio: number, style: RatioStyle, separator = ' · ') {
  const fraction = fractionOf(ratio);
  const asRatio = fraction ? `${fraction[0]}:${fraction[1]}` : `${ratio.toFixed(3)}:1`;
  const asDivision = fraction ? (fraction[0] === fraction[1] ? '1' : `${fraction[1]}/${fraction[0]}`) : (1 / ratio).toFixed(3);
  return style === 'ratio' ? asRatio : style === 'division' ? asDivision : `${asRatio}${separator}${asDivision}`;
}

/**
 * A just tuning system as MusicalityVR's interface lab has it (musicality.meta/web/src/ji.ts): a
 * named set of ratios, each held as its octave class (from 1 up to, not including, 2), which
 * stand for themselves in every octave. A Tonnegg's interval is one of them in some octave. Here
 * the terms are small whole numbers, where the lab keeps them as digit strings of any length.
 */
export type Ratio = [numerator: number, denominator: number];
export type TuningSystem = {name: string; ratios: Ratio[]};
export const MAX_TUNING_RATIOS = 72;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
export const octaveClass = ([n, d]: Ratio): Ratio => {
  while (n < d) n *= 2;
  while (n >= 2 * d) d *= 2;
  const g = gcd(n, d);
  return [n / g, d / g];
};
const valueOf = ([n, d]: Ratio) => n / d;
export const sortedRatios = (ratios: Ratio[]) => [...new Map(ratios.map(octaveClass).map(r => [r.join(':'), r])).values()].sort((a, b) => valueOf(a) - valueOf(b));
export const DEFAULT_TUNING: TuningSystem = {name: 'JI ratios', ratios: [[1, 1], [9, 8], [5, 4], [4, 3], [3, 2], [5, 3], [15, 8]]};
export const tuningText = (system: TuningSystem) => system.ratios.map(([n, d]) => `${n}:${d}`).join(', ');

/** Reads '1, 9/8, 5:4 3/2'. Returns the octave classes in order, or a message saying what is wrong. */
export function parseTuning(text: string): Ratio[] | string {
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return 'Enter at least one ratio, such as 1, 5/4, 3/2.';
  const ratios: Ratio[] = [];
  for (const part of parts) {
    const match = /^(\d{1,5})(?:[/:](\d{1,5}))?$/.exec(part);
    const n = Number(match?.[1]), d = Number(match?.[2] ?? 1);
    if (!match || n < 1 || d < 1) return `“${part}” is not a ratio such as 3:2 or 5/4.`;
    ratios.push([n, d]);
  }
  const result = sortedRatios(ratios);
  return result.length > MAX_TUNING_RATIOS ? `Use up to ${MAX_TUNING_RATIOS} ratios.` : result;
}

export function validTuning(value: unknown): TuningSystem {
  const system = value as Partial<TuningSystem> | null;
  const ratios = Array.isArray(system?.ratios) && system.ratios.length >= 1 && system.ratios.length <= MAX_TUNING_RATIOS
    && system.ratios.every(r => Array.isArray(r) && r.length === 2 && r.every(term => Number.isInteger(term) && term >= 1 && term <= 1e9)) ? sortedRatios(system.ratios) : DEFAULT_TUNING.ratios;
  return {name: typeof system?.name === 'string' && system.name.trim() ? system.name.slice(0, 60) : DEFAULT_TUNING.name, ratios};
}

/** The system with these frequency ratios added as octave classes, where each is a small fraction; the same object when nothing is new. */
export function withRatios(system: TuningSystem, values: number[]): TuningSystem {
  const found = values.map(fractionOf).filter((f): f is Ratio => f !== null);
  const ratios = sortedRatios([...system.ratios, ...found]).slice(0, MAX_TUNING_RATIOS);
  return ratios.length === system.ratios.length ? system : {...system, ratios};
}

/** The member of the system within half a cent of this frequency ratio, as its octave class and octave, or null. */
export function memberOf(system: TuningSystem, value: number): {ratio: Ratio; octave: number} | null {
  for (const ratio of system.ratios) {
    const octaves = Math.log2(value / valueOf(ratio));
    const octave = Math.round(octaves);
    if (Math.abs(1200 * (octaves - octave)) < 0.5) return {ratio, octave};
  }
  return null;
}

/** A member of the system in some octave, as one reduced ratio. */
export const inOctave = ([n, d]: Ratio, octave: number): Ratio => octave >= 0 ? [n * 2 ** octave, d] : [n, d * 2 ** -octave];
export const labelOf = (ratio: Ratio, style: RatioStyle, separator: string) => {
  const g = gcd(ratio[0], ratio[1]), n = ratio[0] / g, d = ratio[1] / g;
  const asRatio = `${n}:${d}`, asDivision = n === d ? '1' : `${d}/${n}`;
  return style === 'ratio' ? asRatio : style === 'division' ? asDivision : `${asRatio}${separator}${asDivision}`;
};

const NATURAL = [true, false, true, false, true, true, false, true, false, true, false, true];

/**
 * A scale along a pad's pitch axis (MIDI `low` to `high`, as the pad maps it). On top: the tuning
 * system's members from the root in every octave, written in the chosen style; with little room
 * the simplest are labelled. Below: the twelve equal semitones, with
 * note names. `labels` off leaves the ticks alone, for the rows between the first and last of many.
 */
export const PadScale = memo(function PadScale({side, low, high, root, tuning, style, labels}: {side: 'top' | 'bottom'; low: number; high: number; root: number; tuning: TuningSystem; style: RatioStyle; labels: boolean}) {
  const at = (midi: number) => `${(100 * (midi - low) / (high - low)).toFixed(3)}%`;
  const ticks: {midi: number; text: string; major: boolean; shown: boolean}[] = [];
  if (side === 'bottom') {
    const span = high - low;
    for (let midi = Math.ceil(low); midi <= Math.floor(high); midi++) {
      const pitchClass = ((midi % 12) + 12) % 12;
      const name = noteName(midi, 'jazz');
      ticks.push({midi, text: pitchClass === 0 ? name : name.replace(/-?\d+$/, ''), major: pitchClass === 0, shown: pitchClass === 0 || (span <= 26 ? true : span <= 50 && NATURAL[pitchClass])});
    }
  } else {
    const lowHz = midiToHz(low), highHz = midiToHz(high);
    // About 18 labels fit across a pad without running together; the members with the smallest terms get them.
    const room = Math.max(1, Math.floor(18 / Math.max(1, Math.log2(highHz / lowHz))));
    const simplest = new Set([...tuning.ratios].sort((a, b) => a[0] * a[1] - b[0] * b[1]).slice(0, room));
    for (let octave = Math.floor(Math.log2(lowHz / root)) - 1; octave <= Math.ceil(Math.log2(highHz / root)); octave++) {
      for (const ratio of tuning.ratios) {
        const full = inOctave(ratio, octave);
        const midi = hzToMidi(root * full[0] / full[1]);
        if (midi < low - 1e-6 || midi > high + 1e-6) continue;
        ticks.push({midi, text: labelOf(full, style, '\n'), major: ratio[0] === ratio[1], shown: simplest.has(ratio)});
      }
    }
  }
  return (
    <div className="pad-scale" data-side={side} data-labels={labels || undefined} data-two-lines={(side === 'top' && style === 'both' && labels) || undefined} aria-hidden="true">
      {ticks.map(tick => (
        <span key={tick.midi} className="pad-scale-tick" data-major={tick.major || undefined} style={{left: at(tick.midi)}}>
          {labels && tick.shown && <span>{tick.text}</span>}
        </span>
      ))}
    </div>
  );
});

/**
 * How much of its time the audio thread spends running the model, as the worklet measures it:
 * the share of each block's duration taken to compute it, averaged over about half a second, and
 * the worst single block in that time. At 100% the model cannot keep up and the sound breaks up.
 */
export function LoadReadout({engine}: {engine: SitarEngine | null}) {
  const [load, setLoad] = useState<{average: number; peak: number; fine: boolean} | null>(null);
  useEffect(() => {
    setLoad(null);
    if (!engine) return;
    const timer = window.setInterval(() => setLoad(engine.load ? {...engine.load} : null), 500);
    return () => clearInterval(timer);
  }, [engine]);
  if (!engine) return null;
  if (!load) return <span className="audio-load">audio thread: measuring</span>;
  const level = load.average >= 1 ? 'over' : load.average >= 0.7 || load.peak >= 1 ? 'near' : undefined;
  return (
    <span className="audio-load" data-level={level} role="status" aria-label="Audio thread load">
      audio thread {Math.round(load.average * 100)}%{load.fine ? `, worst block ${Math.round(load.peak * 100)}%` : ''}{load.average >= 1 ? ': cannot keep up' : ''}
    </span>
  );
}
