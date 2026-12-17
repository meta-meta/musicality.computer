import {Dropdown} from '../components/Dropdown.tsx';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {PointerEvent as ReactPointerEvent} from 'react';
import {PopoverBody, PopoverContent, PopoverRoot, PopoverTrigger} from '../components/chakra-ui/popover.tsx';
import {inOctave, labelOf, MAX_TUNING_RATIOS, memberOf, octaveClass, parseTuning, ratioLabel, sortedRatios} from './stringParts.tsx';
import type {Ratio, RatioStyle, TuningSystem} from './stringParts.tsx';

// Both controls here are the interface lab's (musicality.meta/web/src/components): the interval
// picker is JIIntervalPicker.tsx, the tuning system control JITuningControl.tsx with the landmark
// list of TuningInspector.tsx. docs/sitar-string.md in musicality.meta lists what is left out.

const turn = (value: number) => { const t = Math.log2(value) % 1; return t < 0 ? t + 1 : t; };
/** The shorter way round from one place on the dial to another, in turns. */
const turnDelta = (from: number, to: number) => { const d = (to - from) % 1; return d > 0.5 ? d - 1 : d < -0.5 ? d + 1 : d; };
const at = (phase: number, radius: number) => ({x: 120 + Math.sin(phase * 2 * Math.PI) * radius, y: 120 - Math.cos(phase * 2 * Math.PI) * radius});
const same = (a: Ratio, b: Ratio) => a[0] === b[0] && a[1] === b[1];

/** Every landmark of the system in every octave between two frequency ratios, lowest first. */
function candidates(tuning: TuningSystem, min: number, max: number) {
  const all: Ratio[] = [];
  for (let octave = -8; octave <= 8; octave++) for (const ratio of tuning.ratios) {
    const full = inOctave(ratio, octave), value = full[0] / full[1];
    if (value >= min * (1 - 1e-9) && value <= max * (1 + 1e-9)) all.push(full);
  }
  return all.sort((a, b) => a[0] / a[1] - b[0] / b[1]);
}
const nearest = (all: Ratio[], value: number) => all.reduce((best, ratio) => Math.abs(Math.log2(ratio[0] / ratio[1] / value)) < Math.abs(Math.log2(best[0] / best[1] / value)) ? ratio : best);

type DialProps = {
  /** The interval now, as a frequency ratio to the root. It need not be a landmark. */
  value: number;
  tuning: TuningSystem;
  /** The lowest and highest ratios that can be chosen. */
  min: number; max: number;
  label: string;
  onChange: (ratio: Ratio) => void;
  /** The Tonnegg color of an interval from the root: the handle takes the interval's, each tick its landmark's in the octave the interval is in. */
  colorOf?: (value: number) => string;
  /** The small dial of a string's row: no readout in the middle, and the whole face turns it. */
  compact?: boolean;
};

/**
 * The lab's interval dial: one turn is an octave, twelve o'clock is 1:1 and its octaves, a tick
 * for each landmark of the tuning system, and a handle at the interval's place. Turning it moves
 * through the landmarks only, in whatever octave the turning has reached; the handle
 * follows the pointer's angle at any distance (the lab slows the motion outward; this does not). Scroll and the arrow keys step to
 * the next landmark, Page Up and Down move an octave, Home and End go to the ends.
 */
export function IntervalDial({value, tuning, min, max, label, onChange, colorOf, compact = false}: DialProps) {
  const dial = useRef<SVGSVGElement>(null);
  const drag = useRef<{raw: number; phase: number} | null>(null);
  // While dragging: where the pointer is and for the line and caption drawn over the page (the lab's).
  const [pointer, setPointer] = useState<{x: number; y: number; cx: number; cy: number; ring: number} | null>(null);
  const all = candidates(tuning, min, max);
  const live = useRef({value, all, onChange});
  live.current = {value, all, onChange};
  const member = memberOf(tuning, value);
  const emit = (ratio: Ratio | undefined) => { if (ratio && Math.abs(Math.log2(ratio[0] / ratio[1] / live.current.value)) > 1e-9) live.current.onChange(ratio); };
  const step = (direction: number) => {
    const {all, value} = live.current;
    if (!all.length) return;
    // From a pitch between landmarks, the next landmark that way; from a landmark, its neighbour.
    const above = all.findIndex(ratio => ratio[0] / ratio[1] > value * (1 + 1e-6));
    const below = (above < 0 ? all.length : above) - 1;
    const on = below >= 0 && Math.abs(Math.log2(all[below][0] / all[below][1] / value)) < 1e-6;
    emit(all[Math.max(0, Math.min(all.length - 1, direction > 0 ? (above < 0 ? all.length - 1 : above) : on ? below - 1 : below))]);
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    // The small dial's middle is its label, a separate element over it: the wheel is taken on both, so the page does not scroll there.
    const target = (compact ? dial.current?.parentElement : dial.current) as HTMLElement | null | undefined;
    let remainder = 0, last = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault(); event.stopPropagation();
      const now = Date.now();
      if (now - last > 250) remainder = 0;
      last = now;
      remainder -= event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1) / 100;
      const count = Math.max(-20, Math.min(20, Math.trunc(remainder)));
      remainder -= count;
      for (let i = 0; i < Math.abs(count); i++) stepRef.current(Math.sign(count));
    };
    target?.addEventListener('wheel', wheel, {passive: false});
    return () => target?.removeEventListener('wheel', wheel);
  }, [compact]);

  const place = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const radius = Math.hypot(event.clientX - cx, event.clientY - cy) * 240 / rect.width;
    const phase = Math.atan2(event.clientX - cx, -(event.clientY - cy)) / (2 * Math.PI);
    // The handle follows the pointer's angle at any distance from the dial: farther out is a longer
    // lever and so a finer hand. The lab's picker slows the motion by half for each step outward,
    // which suits its many close landmarks; with a tuning system's few, a pull outward left the
    // handle unable to reach the next one.
    const ring = 93 * rect.width / 240;
    return {phase: phase < 0 ? phase + 1 : phase, radius, preview: {x: event.clientX, y: event.clientY, cx, cy, ring}};
  };
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const held = drag.current;
    if (!held) return;
    const where = place(event);
    if (where.radius < 12) return;
    held.raw = Math.max(min, Math.min(max, held.raw * 2 ** (turnDelta(held.phase, where.phase))));
    held.phase = where.phase;
    setPointer(where.preview);
    if (live.current.all.length) emit(nearest(live.current.all, held.raw));
  };
  const release = () => { drag.current = null; setPointer(null); };
  const handle = at(turn(value), 93);
  const octave = Math.floor(Math.log2(value) + 1e-9), color = colorOf?.(value);
  return (
    <>
    <svg ref={dial} viewBox="0 0 240 240" className="interval-dial" data-compact={compact || undefined} data-off={!member || undefined} role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${ratioLabel(value, 'ratio')} of the root${member ? '' : ', between landmarks'}`}
      onKeyDown={event => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const directions: Record<string, number> = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1};
        if (event.key in directions) { event.preventDefault(); step(directions[event.key]); }
        if (event.key === 'PageUp' || event.key === 'PageDown') { event.preventDefault(); const next = value * (event.key === 'PageUp' ? 2 : 0.5); if (all.length && next >= min && next <= max) emit(nearest(all, next)); }
        if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); emit(event.key === 'Home' ? all[0] : all[all.length - 1]); }
      }}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || !all.length) return;
        const where = place(event);
        // The lab takes hold on the ring only; the small dial's middle is its label, which opens the whole picker.
        if (compact ? where.radius < 60 : where.radius < 69 || where.radius > 117) return;
        event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
        const raw = Math.max(min, Math.min(max, value * 2 ** turnDelta(turn(value), where.phase)));
        drag.current = {raw, phase: where.phase};
        setPointer(where.preview);
        emit(nearest(all, raw));
      }}
      onPointerMove={move} onPointerUp={event => { move(event); release(); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={release} onLostPointerCapture={release} onContextMenu={event => event.preventDefault()}>
      <circle cx="120" cy="120" r="93" className="interval-ring" style={color ? {stroke: `color-mix(in srgb, ${color} 55%, transparent)`} : undefined}/>
      {/* On the small dial of a string row, the middle is filled with the color of the pitch it is set to, as a Tonnegg is. */}
      {compact && color && <circle cx="120" cy="120" r="72" className="interval-body" style={{fill: color}}/>}
      <path d="M 114 14 L 120 4 L 126 14 Z" className="interval-notch"/>
      {tuning.ratios.map(ratio => { const a = at(turn(ratio[0] / ratio[1]), 74), b = at(turn(ratio[0] / ratio[1]), 88); return <line key={ratio.join(':')} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="interval-tick" style={colorOf ? {stroke: colorOf(ratio[0] / ratio[1] * 2 ** octave)} : undefined}/>; })}
      <circle cx={handle.x} cy={handle.y} r={compact ? 16 : 10} className="interval-handle" style={color ? (member ? {fill: color} : {stroke: color}) : undefined}/>
      <circle cx={handle.x} cy={handle.y} r={compact ? 5 : 3} className="interval-handle-centre"/>
    </svg>
    {pointer && typeof document !== 'undefined' && createPortal(
      <div className="interval-drag-overlay" aria-hidden="true">
        {/* As the lab's number pickers do: the line runs from the handle, which sits at the landmark, not from the ring under the pointer. The two part whenever the pointer is between landmarks or past a limit. */}
        <svg><line x1={pointer.cx + (handle.x - 120) * pointer.ring / 93} y1={pointer.cy + (handle.y - 120) * pointer.ring / 93} x2={pointer.x} y2={pointer.y}/></svg>
        <div style={{left: Math.max(8, Math.min(window.innerWidth - 170, pointer.x + 18)), top: Math.max(8, pointer.y - 34)}}>
          {ratioLabel(value, 'ratio')}
        </div>
      </div>, document.body)}
    </>
  );
}

/**
 * A string's interval picker: the small dial at the left of its row, which turns through the
 * tuning system's landmarks directly, and under it the interval as a button that opens the lab's
 * whole picker: the large dial, octave buttons, a button for each landmark in the octave the
 * string is in, and a box to type a ratio that the system has.
 */
export function StringInterval({index, hz, root, tuning, style, min, max, colorOf, onChange}: {
  index: number; hz: number; root: number; tuning: TuningSystem; style: RatioStyle; min: number; max: number;
  /** The Tonnegg color of a frequency. */
  colorOf: (hz: number) => string;
  onChange: (hz: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const value = hz / root, low = min / root, high = max / root;
  const member = memberOf(tuning, value);
  const full = member ? inOctave(member.ratio, member.octave) : null;
  const choose = (ratio: Ratio) => onChange(root * ratio[0] / ratio[1]);
  const ratioColor = (ratio: number) => colorOf(root * ratio);
  const register = Math.floor(Math.log2(value) + 1e-9);
  // In the dial's middle, as the lab's IntervalLabel has it: the interval within one octave, with a
  // chevron above it for each octave over the root's and one below, turned over, for each octave under.
  const inside = style === 'division' ? 'division' : 'ratio';
  const text = member ? labelOf(member.ratio, inside, '') : ratioLabel(value / 2 ** register, inside, '');
  const marks = Array.from({length: Math.abs(register)}, (_, i) => <span key={i}>^</span>);
  return (
    <div className="string-interval">
      <IntervalDial compact value={value} tuning={tuning} min={low} max={high} label={`String ${index + 1} interval from the root`} colorOf={ratioColor} onChange={choose}/>
      <PopoverRoot open={open} onOpenChange={event => { setOpen(event.open); setError(''); }} lazyMount unmountOnExit positioning={{placement: 'right-start'}}>
        <PopoverTrigger asChild>
          <button type="button" className="string-interval-label" data-off={!member || undefined} data-long={text.length > 5 || undefined}
            aria-label={`String ${index + 1}: ${ratioLabel(value, 'ratio')} of the root${member ? '' : ', between landmarks'}. Open the interval picker`}>
            <span className="octave-marks">{register > 0 ? marks : null}</span>
            <span>{text}</span>
            <span className="octave-marks octave-below">{register < 0 ? marks : null}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent width="17rem" maxWidth="calc(100vw - 16px)">
          <PopoverBody className="interval-picker">
            <div className="interval-picker-title">String {index + 1} · {tuning.name} · JI</div>
            <div className="interval-picker-clock">12:00 = 1:1 · the root is neutral</div>
            <div className="interval-picker-dial">
              <IntervalDial value={value} tuning={tuning} min={low} max={high} label={`String ${index + 1} interval from the root`} colorOf={ratioColor} onChange={choose}/>
              <div className="interval-picker-centre">
                <span>INTERVAL</span>
                <strong data-off={!member || undefined} style={{color: colorOf(hz)}}>{text}</strong>
                <span>{hz.toFixed(2)} Hz</span>
              </div>
            </div>
            <div className="interval-picker-octaves">
              <button type="button" disabled={value / 2 < low} aria-label="Lower the interval one octave" onClick={() => onChange(hz / 2)}>÷ 2</button>
              <span>1 turn = one octave</span>
              <button type="button" disabled={value * 2 > high} aria-label="Raise the interval one octave" onClick={() => onChange(hz * 2)}>× 2</button>
            </div>
            <div className="interval-picker-landmarks" aria-label="Tuning landmarks">
              {tuning.ratios.map(ratio => {
                const target = inOctave(ratio, register), targetValue = target[0] / target[1];
                return (
                  <button key={ratio.join(':')} type="button" aria-pressed={member !== null && same(member.ratio, ratio)} disabled={targetValue < low || targetValue > high}
                    aria-label={`Select ${labelOf(target, 'ratio', '')}`} style={{borderColor: ratioColor(targetValue)}} onClick={() => choose(target)}>{labelOf(target, style, '\n')}</button>
                );
              })}
            </div>
            <label className="interval-picker-entry">Select a ratio in this system
              <input key={text} defaultValue={full ? labelOf(full, 'ratio', '') : ''} placeholder="e.g. 3:2" aria-label={`String ${index + 1} interval as a ratio`}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                onBlur={event => {
                  const typed = event.currentTarget.value.trim();
                  if (!typed) return;
                  const match = /^(\d{1,6})\s*[/:]\s*(\d{1,6})$|^(\d{1,6})$/.exec(typed);
                  const n = Number(match?.[1] ?? match?.[3]), d = Number(match?.[2] ?? 1);
                  if (!match || !n || !d) { setError('Enter a ratio such as 3:2 or 5/4.'); return; }
                  if (!memberOf(tuning, n / d)) { setError('Add this ratio to the tuning system first.'); return; }
                  if (n / d < low || n / d > high) { setError('The string cannot reach that.'); return; }
                  setError(''); choose([n, d]);
                }}/>
            </label>
            {error && <p className="interval-picker-error" role="alert">{error}</p>}
            <p className="interval-picker-help">{member ? '' : 'This string is between landmarks; any move takes it to one. '}Arrows or scroll: the next landmark. Page Up, Page Down: an octave. Draw the pointer outward for a finer hand: the handle follows its angle. Only the tuning system's ratios can be chosen.</p>
          </PopoverBody>
        </PopoverContent>
      </PopoverRoot>
    </div>
  );
}

// ---- The tuning system control -------------------------------------------------------------------

const LATTICE_KEY = 'sitarString.lattice.v1';
const PRIMES = [3, 5, 7, 11, 13];
type Recipe = {xPrime: number; yPrime: number; xNegative: number; xPositive: number; yNegative: number; yPositive: number};
const DEFAULT_RECIPE: Recipe = {xPrime: 3, yPrime: 5, xNegative: 2, xPositive: 2, yNegative: 1, yPositive: 1};
function storedRecipe(): Recipe {
  try {
    const recipe = JSON.parse(window.localStorage.getItem(LATTICE_KEY) ?? 'null') as Recipe | null;
    const extents = recipe && [recipe.xNegative, recipe.xPositive, recipe.yNegative, recipe.yPositive];
    if (recipe && PRIMES.includes(recipe.xPrime) && PRIMES.includes(recipe.yPrime) && recipe.xPrime !== recipe.yPrime && extents!.every(e => Number.isInteger(e) && e >= 0 && e <= 4)) return recipe;
  } catch { /* The default crop serves. */ }
  return DEFAULT_RECIPE;
}
/** The lattice node x steps along one prime and y along the other, folded into the octave from 1:1. */
const nodeRatio = (recipe: Recipe, x: number, y: number): Ratio => octaveClass([
  recipe.xPrime ** Math.max(0, x) * recipe.yPrime ** Math.max(0, y),
  recipe.xPrime ** Math.max(0, -x) * recipe.yPrime ** Math.max(0, -y),
]);

/** The ring the lab draws round a lattice node: a thin tick for every landmark and a bold one for the node's own interval. */
function NodeRing({ratio, tuning, colorOf}: {ratio: Ratio; tuning: TuningSystem; colorOf?: (value: number) => string}) {
  const color = colorOf?.(ratio[0] / ratio[1]);
  const mark = (phase: number, inner: number, outer: number) => {
    const a = {x: 28 + Math.sin(phase * 2 * Math.PI) * inner, y: 28 - Math.cos(phase * 2 * Math.PI) * inner};
    const b = {x: 28 + Math.sin(phase * 2 * Math.PI) * outer, y: 28 - Math.cos(phase * 2 * Math.PI) * outer};
    return {x1: a.x, y1: a.y, x2: b.x, y2: b.y};
  };
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r="24" className="lattice-ring" style={color ? {stroke: color} : undefined}/>
      {tuning.ratios.map(landmark => <line key={landmark.join(':')} {...mark(turn(landmark[0] / landmark[1]), 20.5, 24)} className="lattice-landmark" style={colorOf ? {stroke: colorOf(landmark[0] / landmark[1])} : undefined}/>)}
      <line {...mark(turn(ratio[0] / ratio[1]), 18, 27)} className="lattice-own" style={color ? {stroke: color} : undefined}/>
    </svg>
  );
}

/**
 * The tuning system the strings' interval pickers draw on, as the lab's 2D control: a lattice with
 * a prime along each axis, every node an interval folded into one octave. A solid ring is a
 * landmark of the system and a dashed one a candidate; pressing a node adds it or takes it out.
 * 1:1 and the intervals strings are tuned to stay. Landmarks outside the crop are listed under it.
 */
export function TuningControl({tuning, inUse, style, colorOf, onChange}: {
  tuning: TuningSystem;
  /** The octave classes strings are tuned to, as 'n:d'. */
  inUse: Set<string>;
  style: RatioStyle;
  /** The Tonnegg color of an interval from the root, in the root's own octave: each ring and its tick take their interval's. */
  colorOf?: (value: number) => string;
  onChange: (tuning: TuningSystem) => void;
}) {
  const [recipe, setRecipe] = useState(storedRecipe);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { try { window.localStorage.setItem(LATTICE_KEY, JSON.stringify(recipe)); } catch { /* The crop still holds for this visit. */ } }, [recipe]);
  const has = (ratio: Ratio) => tuning.ratios.some(landmark => same(landmark, ratio));
  const kept = (ratio: Ratio) => same(ratio, [1, 1]) || inUse.has(ratio.join(':'));
  const put = (ratios: Ratio[]) => {
    const next = sortedRatios([...tuning.ratios, ...ratios]);
    if (next.length > MAX_TUNING_RATIOS) { setError(`A system holds up to ${MAX_TUNING_RATIOS} landmarks; nothing was added.`); return; }
    setError(''); onChange({...tuning, ratios: next});
  };
  const remove = (ratio: Ratio) => { if (!kept(ratio)) { setError(''); onChange({...tuning, ratios: tuning.ratios.filter(landmark => !same(landmark, ratio))}); } };
  const nodes: {x: number; y: number; ratio: Ratio}[] = [];
  for (let y = recipe.yPositive; y >= -recipe.yNegative; y--) for (let x = -recipe.xNegative; x <= recipe.xPositive; x++) nodes.push({x, y, ratio: nodeRatio(recipe, x, y)});
  const others = tuning.ratios.filter(landmark => !nodes.some(node => same(node.ratio, landmark)));
  const unused = tuning.ratios.filter(landmark => !kept(landmark));
  const extent = (key: 'xNegative' | 'xPositive' | 'yNegative' | 'yPositive', name: string) => (
    <label>{name}<input type="number" min={0} max={4} value={recipe[key]} aria-label={`${name} of the crop`}
      onChange={event => setRecipe(current => ({...current, [key]: Math.max(0, Math.min(4, Math.round(Number(event.currentTarget.value) || 0)))}))}/></label>
  );
  return (
    <section className="tuning-control" aria-label="Tuning system">
      <div className="tuning-control-heading">
        <span>JI TUNING SYSTEM · 2D CONTROL</span>
        <span>{tuning.ratios.length}/{MAX_TUNING_RATIOS} landmarks</span>
      </div>
      <input className="tuning-name" key={tuning.name} defaultValue={tuning.name} maxLength={60} aria-label="Tuning system name"
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        onBlur={event => { const name = event.currentTarget.value.trim(); if (name && name !== tuning.name) onChange({...tuning, name}); }}/>
      <div className="tuning-recipe">
        {(['x', 'y'] as const).map(axis => (
          <label key={axis}>{axis === 'x' ? '→ ×' : '↑ ×'}
            <Dropdown value={recipe[`${axis}Prime`]} aria-label={`Prime along the ${axis === 'x' ? 'horizontal' : 'vertical'} axis`}
              onValueChange={choiceValue => setRecipe(current => ({...current, [`${axis}Prime`]: Number(choiceValue)}))}>
              {PRIMES.map(prime => <option key={prime} value={prime} disabled={prime === recipe[axis === 'x' ? 'yPrime' : 'xPrime']}>{prime}</option>)}
            </Dropdown>
          </label>
        ))}
        {extent('xNegative', '← powers')}{extent('xPositive', '→ powers')}{extent('yNegative', '↓ powers')}{extent('yPositive', '↑ powers')}
      </div>
      <div className="tuning-lattice-viewport">
        <div className="tuning-lattice" style={{gridTemplateColumns: `repeat(${recipe.xNegative + recipe.xPositive + 1}, 3.5rem)`}}>
          {nodes.map(node => {
            const member = has(node.ratio), fixed = member && kept(node.ratio);
            return (
              <button key={`${node.x},${node.y}`} type="button" className="tuning-node" data-member={member || undefined} data-origin={node.x === 0 && node.y === 0 || undefined}
                aria-pressed={member} disabled={fixed}
                title={fixed ? (same(node.ratio, [1, 1]) ? '1:1 is the reference and stays' : 'A string is tuned to this; it stays') : member ? 'Take out of the tuning system' : 'Add to the tuning system'}
                aria-label={`${node.ratio.join(':')}, ${recipe.xPrime} to the power ${node.x} times ${recipe.yPrime} to the power ${node.y}: ${member ? (fixed ? 'landmark, in use' : 'landmark; press to take out') : 'candidate; press to add'}`}
                onClick={() => member ? remove(node.ratio) : put([node.ratio])}>
                <NodeRing ratio={node.ratio} tuning={tuning} colorOf={colorOf}/>
                <span>{labelOf(node.ratio, style === 'division' ? 'division' : 'ratio', '')}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="tuning-legend"><span><i data-member/>landmark</span><span><i/>candidate</span><span>→ ×{recipe.xPrime} · ↑ ×{recipe.yPrime} · octave folded</span></div>
      <div className="tuning-actions">
        <button type="button" disabled={nodes.every(node => has(node.ratio))} onClick={() => put(nodes.map(node => node.ratio))}>Include all crop intervals</button>
        <button type="button" disabled={!unused.length} onClick={() => { setError(''); onChange({...tuning, ratios: tuning.ratios.filter(kept)}); }}>Clear unused landmarks · {unused.length}</button>
      </div>
      {others.length > 0 && (
        <div className="tuning-others">
          <span>Other landmarks · {others.length}</span>
          {others.map(ratio => (
            <button key={ratio.join(':')} type="button" disabled={kept(ratio)} title={kept(ratio) ? 'A string is tuned to this; it stays' : 'Take out of the tuning system'}
              aria-label={`${ratio.join(':')}${kept(ratio) ? ', in use' : ': take out'}`} onClick={() => remove(ratio)}>{labelOf(ratio, style === 'division' ? 'division' : 'ratio', '')}{kept(ratio) ? '' : ' ×'}</button>
          ))}
        </div>
      )}
      <form className="tuning-add" onSubmit={event => {
        event.preventDefault();
        const ratios = parseTuning(draft);
        if (typeof ratios === 'string') { setError(ratios); return; }
        put(ratios); setDraft('');
      }}>
        <input value={draft} placeholder="add ratios, e.g. 7:4 or 9/8" aria-label="Ratios to add to the tuning system" onChange={event => setDraft(event.currentTarget.value)}/>
        <button type="submit" disabled={!draft.trim()}>Add landmark</button>
      </form>
      {error && <p className="interval-picker-error" role="alert">{error}</p>}
    </section>
  );
}
