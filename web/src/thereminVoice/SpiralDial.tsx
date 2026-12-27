import {useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {KeyboardEvent, PointerEvent} from 'react';
import {trackTurns, wrapTurn} from '../components/ratePicker/frequency.ts';
import {INNER, spiralGeometry} from './spiralGeometry.ts';
import '../components/ratePicker/ratePicker.css';

// A web counterpart of MusicalityVR's SpiralFloatPicker on a SpiralKnob: the value is linear in the
// knob's angle (value = angle / 360° × value per turn, so 0 sits at twelve o'clock) and the range is
// laid out on a spiral that winds outward from the minimum to the maximum. Turning past an end holds
// the value there, and the handle returns to the spiral when the drag ends, as the Unity knob does.
// Drawn with the rate picker's classes so the two dials read as one family.

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  perTurn: number;
  initial: number;
  /** Whole steps only, such as semitones: values snap to it, the arrow keys move by it, and a tick marks each one around the dial. */
  step?: number;
  /** Shown under the readout, such as a note name or the value in other terms. */
  detail?: string;
  /** Shown beside the readout and the range, never part of the typed value. */
  unit?: string;
  format?: (value: number) => string;
  /** Turns a typed number back into a value when format shows something other than the value itself. */
  parse?: (shown: number) => number;
  onChange: (value: number) => void;
};


const formatNumber = (value: number) => {
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  // Keep small fractions within four decimal places, including near zero.
  if (magnitude < 1) return String(Number(value.toFixed(4)));
  const text = magnitude >= 1000 ? value.toFixed(0) : value.toPrecision(4);
  return String(Number(text));
};

export function SpiralDial({label, value, min, max, perTurn, initial, step, detail, unit, format = formatNumber, parse, onChange}: Props) {
  const dialRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{turns: ReturnType<typeof trackTurns>; start: number; x: number; y: number; radius: number; moved: boolean} | null>(null);
  const [dragging, setDragging] = useState(false);
  // Where the pointer is while dragging: a dashed line runs from the handle to it, as on the rate picker.
  const [pointer, setPointer] = useState<{x: number; y: number} | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const beginEntry = () => {
    setDraft(format === formatNumber ? String(value) : format(value));
    setEditing(true);
  };
  const cancelled = useRef(false);

  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const emit = (next: number) => {
    const clamped = clamp(step ? Math.round(next / step) * step : next);
    if (Number.isFinite(clamped) && clamped !== value) onChange(clamped);
  };

  // The spiral's radius grows linearly with the value; its angle is the knob's.
  const turns = (max - min) / perTurn;
  const {at, pathBetween} = spiralGeometry(min, max, perTurn);

  const phaseAt = (clientX: number, clientY: number) => {
    const rect = dialRef.current!.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    return {phase: wrapTurn(Math.atan2(dx, -dy) / (2 * Math.PI)), radius: Math.hypot(dx, dy) * 240 / rect.width};
  };

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const gesture = drag.current;
    if (!gesture) return;
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 4) gesture.moved = true;
    setPointer({x: event.clientX, y: event.clientY});
    const location = phaseAt(event.clientX, event.clientY);
    if (location.radius < 10) return;
    emit(gesture.start + gesture.turns(location.phase) * perTurn);
  };

  // The readout sits over the dial and takes no pointer events, so the rings can be grabbed all the
  // way round; a click inside the innermost ring that does not move opens the number for typing.
  const end = (event: PointerEvent<SVGSVGElement>) => {
    const gesture = drag.current;
    if (gesture && !gesture.moved && gesture.radius < INNER - 14 && event.type === 'pointerup') beginEntry();
    drag.current = null;
    setDragging(false);
    setPointer(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const keyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const by = step ?? (event.shiftKey ? perTurn / 96 : perTurn / 24);
    const moves: Record<string, () => number> = {
      ArrowRight: () => value + by, ArrowUp: () => value + by,
      ArrowLeft: () => value - by, ArrowDown: () => value - by,
      PageUp: () => value + perTurn / 4, PageDown: () => value - perTurn / 4,
      Home: () => min, End: () => max,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    emit(moves[event.key]());
  };

  const finishEntry = () => {
    setEditing(false);
    if (cancelled.current) { cancelled.current = false; return; }
    const number = Number(draft.trim());
    if (draft.trim() && Number.isFinite(number)) emit(parse ? parse(number) : number);
  };

  const handle = at(value);
  const readout = format(value);

  return (
    <div className="frequency-picker spiral-dial">
      <div className="frequency-picker-heading"><span>{label}</span></div>
      <div className="frequency-dial-container">
        <svg
          ref={dialRef}
          className={`frequency-dial ${dragging ? 'dragging' : ''}`}
          viewBox="0 0 240 240"
          role="slider"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={`${readout}${unit ? ` ${unit}` : ''}${detail ? ` ${detail}` : ''}`}
          tabIndex={0}
          onKeyDown={keyDown}
          onDoubleClick={() => emit(initial)}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            const start = phaseAt(event.clientX, event.clientY);
            drag.current = {turns: trackTurns(start.phase), start: value, x: event.clientX, y: event.clientY, radius: start.radius, moved: false};
            setDragging(true);
            setPointer({x: event.clientX, y: event.clientY});
          }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={() => { drag.current = null; setDragging(false); setPointer(null); }}
        >
          <title>{`${turns.toFixed(0)} turns from ${format(min)} to ${format(max)}. Double-click to reset to ${format(initial)}.`}</title>
          <path d={pathBetween(min, max)} className="spiral-dial-track-back"/>
          <path d={pathBetween(min, max)} className="frequency-ring"/>
          <path d={pathBetween(min, value)} className="spiral-dial-fill"/>
          {step && Array.from({length: Math.round(perTurn / step) - 1}, (_, i) => (
            <line key={i} x1="120" y1="8" x2="120" y2="13" className="frequency-tick-major" transform={`rotate(${(i + 1) * step / perTurn * 360} 120 120)`}/>
          ))}
          <path d="M 116 13 L 120 7 L 124 13 Z" className="rate-clock-notch"/>
          <circle cx={handle.x} cy={handle.y} r="10" className="frequency-handle"/>
          <circle cx={handle.x} cy={handle.y} r="3" className="frequency-handle-center"/>
        </svg>
        <div className="frequency-center">
          {editing ? (
            <input
              className="frequency-entry"
              aria-label={label}
              autoFocus
              inputMode="decimal"
              value={draft}
              maxLength={24}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setDraft(event.target.value)}
              onBlur={finishEntry}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                if (event.key === 'Escape') { event.preventDefault(); cancelled.current = true; event.currentTarget.blur(); }
              }}
            />
          ) : (
            <button
              className="frequency-readout"
              style={{fontSize: `min(var(--spiral-readout-size, 24px), ${84 / readout.length}cqw)`}}
              title="Click to type a value"
              onClick={beginEntry}
            >
              {readout}
            </button>
          )}
          {unit && !editing && <span className="frequency-center-label frequency-center-unit">{unit}</span>}
          {detail && <span className="frequency-center-label">{detail}</span>}
        </div>
      </div>
      <div className="spiral-dial-range">{format(min)} … {format(max)}{unit ? ` ${unit}` : ''}</div>
      {pointer && dragging && dialRef.current && (() => {
        const rect = dialRef.current.getBoundingClientRect();
        const scale = rect.width / 240;
        const target = dialRef.current.closest('dialog') ?? document.body;
        return createPortal(
          <div className="rate-drag-overlay" aria-hidden="true">
            <svg><line x1={rect.left + handle.x * scale} y1={rect.top + handle.y * scale} x2={pointer.x} y2={pointer.y}/><circle cx={pointer.x} cy={pointer.y} r="6"/></svg>
            <div className="rate-drag-caption" style={{left: Math.max(8, Math.min(window.innerWidth - 210, pointer.x + 18)), top: Math.max(8, Math.min(window.innerHeight - 75, pointer.y + 18))}}>
              <strong>{label}</strong><span>{readout}{unit ? ` ${unit}` : ''}{detail ? ` · ${detail}` : ''}</span>
            </div>
          </div>, target);
      })()}
    </div>
  );
}
