import {useLayoutEffect, useRef, useState} from 'react';
import type {KeyboardEvent, PointerEvent, RefObject} from 'react';
import {createPortal} from 'react-dom';
import {turnDelta, wrapTurn} from '../components/ratePicker/frequency.ts';

// A macro mapping's two ends, drawn over a parameter's dial: handle 0 is where the parameter sits with
// the macro at 0, handle 1 where it sits at 1, and a band runs between them. The overlay is portalled
// into the dial's own container (both the spiral dial and the rate picker have one), so the dial
// components are unchanged and the handles share their 240 × 240 view box. Dragging a handle turns
// it the way the dial turns its own handle.

type End = 0 | 1;
type Point = {x: number; y: number};

type Props = {
  /** An element around the dial; the overlay goes into its `.frequency-dial-container`. */
  around: RefObject<HTMLElement | null>;
  label: string;
  from: number;
  to: number;
  /** Where each end's handle sits in the view box. */
  position: (value: number, end: End) => Point;
  /** A path through the view box from `from` to `to`. */
  band: string;
  /** The value after turning a handle by `turns` (whole turns, signed), clamped to the dial's range. */
  turn: (value: number, turns: number) => number;
  format: (value: number) => string;
  onChange: (from: number, to: number) => void;
};

export function RangeHandles({around, label, from, to, position, band, turn, format, onChange}: Props) {
  const [container, setContainer] = useState<Element | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{end: End; phase: number; raw: number} | null>(null);
  const [active, setActive] = useState<End | null>(null);

  useLayoutEffect(() => {
    setContainer(around.current?.querySelector('.frequency-dial-container') ?? null);
  }, [around]);

  const phaseAt = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    return {phase: wrapTurn(Math.atan2(dx, -dy) / (2 * Math.PI)), radius: Math.hypot(dx, dy) * 240 / rect.width};
  };

  const set = (end: End, value: number) => onChange(end === 0 ? value : from, end === 1 ? value : to);

  const handle = (end: End) => {
    const value = end === 0 ? from : to;
    const {x, y} = position(value, end);
    const keyDown = (event: KeyboardEvent<SVGGElement>) => {
      const turns: Record<string, number> = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1};
      if (!(event.key in turns)) return;
      event.preventDefault();
      event.stopPropagation();
      set(end, turn(value, turns[event.key] / (event.shiftKey ? 96 : 24)));
    };
    return (
      <g key={end} className={`macro-handle macro-handle-${end} ${active === end ? 'active' : ''}`} tabIndex={0} role="slider"
        aria-label={`${label}: macro at ${end}`} aria-valuetext={format(value)}
        onKeyDown={keyDown}
        onPointerDown={(event: PointerEvent<SVGGElement>) => {
          if (!event.isPrimary || event.button !== 0) return;
          // The dial underneath must not start its own drag.
          event.stopPropagation();
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {end, phase: phaseAt(event.clientX, event.clientY).phase, raw: value};
          setActive(end);
        }}
        onPointerMove={(event: PointerEvent<SVGGElement>) => {
          const gesture = drag.current;
          if (!gesture || gesture.end !== end) return;
          const location = phaseAt(event.clientX, event.clientY);
          if (location.radius < 10) return;
          gesture.raw = turn(gesture.raw, turnDelta(gesture.phase, location.phase));
          gesture.phase = location.phase;
          set(end, gesture.raw);
        }}
        onPointerUp={event => { drag.current = null; setActive(null); event.currentTarget.releasePointerCapture(event.pointerId); }}
        onPointerCancel={() => { drag.current = null; setActive(null); }}
        onLostPointerCapture={() => { drag.current = null; setActive(null); }}>
        <title>{`Macro at ${end}: ${format(value)}`}</title>
        <circle cx={x} cy={y} r="11"/>
        <text x={x} y={y} dy="0.35em" textAnchor="middle">{end}</text>
      </g>
    );
  };

  if (!container) return null;
  return createPortal(
    <svg ref={svgRef} className="macro-range" viewBox="0 0 240 240" aria-hidden={false}>
      <path d={band} className="macro-range-band"/>
      {handle(0)}
      {handle(1)}
    </svg>,
    container,
  );
}
