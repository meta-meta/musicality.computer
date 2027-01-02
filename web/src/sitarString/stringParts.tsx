/* eslint-disable react-refresh/only-export-components */
import {memo, useEffect, useState} from 'react';
import {noteName} from '../lumatone/leadSheet/labels.ts';
import {hzToMidi, midiToHz} from './params.ts';
import type {SitarEngine} from './engine.ts';

// Ratios, how they are written, and tuning systems are the dials package's; they are passed on here for the page's own imports.
export * from 'spiral-slider-dials';
import {inOctave, labelOf} from 'spiral-slider-dials';
import type {RatioStyle, TuningSystem} from 'spiral-slider-dials';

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
