import {useRef, useState} from 'react';
import type {KeyboardEvent, PointerEvent} from 'react';
import {turnDelta, wrapTurn} from '../components/ratePicker/frequency.ts';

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
  /** Shown under the readout, such as a unit or a note name. */
  detail?: string;
  format?: (value: number) => string;
  /** Turns a typed number back into a value when format shows something other than the value itself. */
  parse?: (shown: number) => number;
  onChange: (value: number) => void;
};

const CENTER = 120;
const INNER = 44;
const OUTER = 100;

const formatNumber = (value: number) => {
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  const text = magnitude >= 1000 ? value.toFixed(0) : magnitude >= 100 ? value.toFixed(1) : magnitude >= 1 ? value.toFixed(2) : value.toPrecision(3);
  return String(Number(text));
};

export function SpiralDial({label, value, min, max, perTurn, initial, detail, format = formatNumber, parse, onChange}: Props) {
  const dialRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{phase: number; raw: number; x: number; y: number; radius: number; moved: boolean} | null>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelled = useRef(false);

  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const emit = (next: number) => {
    const clamped = clamp(next);
    if (Number.isFinite(clamped) && clamped !== value) onChange(clamped);
  };

  // The spiral's radius grows linearly with the value; its angle is the knob's.
  const turns = (max - min) / perTurn;
  const at = (v: number) => {
    const radius = INNER + (OUTER - INNER) * (v - min) / (max - min);
    const angle = 2 * Math.PI * (v / perTurn);
    return {x: CENTER + Math.sin(angle) * radius, y: CENTER - Math.cos(angle) * radius};
  };
  const pathBetween = (from: number, to: number) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / perTurn * 96));
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const {x, y} = at(from + (to - from) * i / steps);
      d += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    return d;
  };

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
    const location = phaseAt(event.clientX, event.clientY);
    if (location.radius < 10) return;
    gesture.raw += turnDelta(gesture.phase, location.phase) * perTurn;
    gesture.phase = location.phase;
    emit(gesture.raw);
  };

  // The readout sits over the dial and takes no pointer events, so the rings can be grabbed all the
  // way round; a click inside the innermost ring that does not move opens the number for typing.
  const end = (event: PointerEvent<SVGSVGElement>) => {
    const gesture = drag.current;
    if (gesture && !gesture.moved && gesture.radius < INNER - 14 && event.type === 'pointerup') { setDraft(parse ? format(value) : String(value)); setEditing(true); }
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const keyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const step = event.shiftKey ? perTurn / 96 : perTurn / 24;
    const moves: Record<string, () => number> = {
      ArrowRight: () => value + step, ArrowUp: () => value + step,
      ArrowLeft: () => value - step, ArrowDown: () => value - step,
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
          aria-valuetext={`${readout}${detail ? ` ${detail}` : ''}`}
          tabIndex={0}
          onKeyDown={keyDown}
          onDoubleClick={() => emit(initial)}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            const start = phaseAt(event.clientX, event.clientY);
            drag.current = {phase: start.phase, raw: value, x: event.clientX, y: event.clientY, radius: start.radius, moved: false};
            setDragging(true);
          }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={() => { drag.current = null; setDragging(false); }}
        >
          <title>{`${turns.toFixed(0)} turns from ${format(min)} to ${format(max)}. Double-click to reset to ${format(initial)}.`}</title>
          <path d={pathBetween(min, max)} className="spiral-dial-track-back"/>
          <path d={pathBetween(min, max)} className="frequency-ring"/>
          <path d={pathBetween(min, value)} className="spiral-dial-fill"/>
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
              style={{fontSize: readout.length > 7 ? 18 : 24}}
              title="Click to type a value"
              onClick={() => { setDraft(parse ? format(value) : String(value)); setEditing(true); }}
            >
              {readout}
            </button>
          )}
          {detail && <span className="frequency-center-label">{detail}</span>}
        </div>
      </div>
      <div className="spiral-dial-range">{format(min)} … {format(max)}</div>
    </div>
  );
}
