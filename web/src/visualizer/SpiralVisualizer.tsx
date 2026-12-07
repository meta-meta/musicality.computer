import {lazy, Suspense} from 'react';
import {SpiralFlat} from './SpiralFlat.tsx';
import {PALETTE} from './display.ts';
import type {SpiralVisualizerProps} from './frame.ts';

// three.js is large, so the 3D modes load only when chosen.
const SpiralTrail3D = lazy(() => import('./SpiralTrail3D.tsx'));

/**
 * A spiral pitch visualizer: one turn per octave, with landmarks around the
 * circumference. It draws whatever its sources provide (see ./frame.ts) and knows
 * nothing about audio or MIDI. Give it a sized container; it fills it.
 */
export function SpiralVisualizer(props: SpiralVisualizerProps) {
  if (props.mode === 'flat') return <SpiralFlat {...props}/>;
  return (
    <Suspense fallback={<div style={{padding: 16, color: PALETTE[props.theme].readout}}>Loading 3D view…</div>}>
      <SpiralTrail3D {...props}/>
    </Suspense>
  );
}
