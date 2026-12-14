import {useEffect, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {TimbreChip} from '../thereminVoice/views.tsx';
import type {Partial} from '../thereminVoice/model.ts';
import {BRIDGE_POINTS, bridgeHeight} from './params.ts';
import {SHAPE_COUNT, SHAPE_POINTS} from './engine.ts';
import type {SitarEngine} from './engine.ts';
import type {Values} from './params.ts';
import {LIGHTNESS_RANGE, tonneggRgb} from '../visualizer/color.ts';

const MUTED = 'var(--chakra-colors-fg-muted)';
const EDGE = 'var(--chakra-colors-border)';
const ACCENT = 'var(--chakra-colors-cyan-400)';
const WARN = 'var(--chakra-colors-orange-400)';
const THREAD = 'var(--chakra-colors-yellow-400)';

// ---- The string over the bridge ----------------------------------------------------------------

type BridgeProps = {
  values: Values;
  /** Live displacement of points 1..M (it may be longer; the rest is unused), or null when audio is off. */
  probes: Float32Array | null;
  /** The photographs to strobe (SitarEngine.shapes), or null when audio is off. */
  shapes?: SitarEngine['shapes'] | null;
  /** The first string's set frequency, where the search for its real period starts. */
  frequency?: number;
  /** The oversampling factor of the model shown: it has 8 × this many points on the same length of bridge. */
  oversampling?: number;
  /** Distance between points, 1 at the reference wave speed. */
  spacing?: number;
};

/**
 * The finite-difference segment: the bridge's surface and, while audio runs, the string's points
 * over it, as many as the running model has (8, 16 or 32 on the same length of bridge).
 *
 * The string moves through its cycle hundreds of times a second, far faster than a screen draws.
 * The model photographs the points every 128 of its samples (375 times a second at 48 kHz, more
 * when oversampled), each with its time. With the strobe on, every frame shows one of the
 * photographs of the last 0.2 s, unaltered: the one taken nearest the place in the string's cycle
 * that the picture has reached, a place that moves on through the cycle as many times a second as the speed slider says
 * (0.75 to begin with; at 0 it stands still, one place in the cycle seen over and over).
 * That is a stroboscope, as the paper's Fig. 7 and 8 are: slow motion assembled from different
 * cycles, true to the string as far as one cycle is like the next. The place in the cycle needs
 * the string's real period, which the bridge moves some cents from the set one, so it is measured
 * four times a second: the frequency within 4% of the set one at which the last half second of
 * photographs of the point furthest from the fixed end agree best. With the strobe off, every
 * frame shows the newest photograph, wherever in its cycle that fell.
 */
/** Room drawn behind the bridge's crown, in points of the default string. */
const BACK_ROOM = 8;
const STROBE_KEY = 'sitarString.strobe.v1';
const STROBE_DEFAULT = 0.75, STROBE_SLOWEST = 0.05, STROBE_FASTEST = 5;
// The slider's travel: 0 stands still, the rest runs from the slowest to the fastest by equal ratios.
const strobeAt = (t: number) => t <= 0 ? 0 : STROBE_SLOWEST * (STROBE_FASTEST / STROBE_SLOWEST) ** t;
const strobeTravel = (hz: number) => hz <= 0 ? 0 : Math.log(hz / STROBE_SLOWEST) / Math.log(STROBE_FASTEST / STROBE_SLOWEST);
function storedStrobe() {
  try { const hz = Number(JSON.parse(window.localStorage.getItem(STROBE_KEY) ?? 'null')); return Number.isFinite(hz) && hz >= 0 && hz <= STROBE_FASTEST ? hz : STROBE_DEFAULT; } catch { return STROBE_DEFAULT; }
}
const STROBE_WINDOW = 0.2;
const FIT_WINDOW = 0.5;

/** The frequency near `nominal` that the photographs' last point follows most strongly, or `nominal` when it is still. */
function measuredFrequency(shapes: SitarEngine['shapes'], nominal: number) {
  const last = shapes.written - 1, points = shapes.points;
  if (last < 8) return nominal;
  const newest = shapes.times[last % SHAPE_COUNT];
  const t: number[] = [], v: number[] = [];
  for (let i = last, n = 0; i >= 0 && n < SHAPE_COUNT; i--, n++) {
    const at = i % SHAPE_COUNT, age = newest - shapes.times[at];
    if (age > FIT_WINDOW) break;
    // A raised-cosine window, so the ends of the half second do not blur the measurement.
    t.push(-age); v.push(shapes.data[at * SHAPE_POINTS + points - 1] * (0.5 + 0.5 * Math.cos(2 * Math.PI * (age / FIT_WINDOW - 0.5))));
  }
  const mean = v.reduce((sum, x) => sum + x, 0) / v.length;
  const power = (hz: number) => {
    let re = 0, im = 0;
    for (let i = 0; i < t.length; i++) { const angle = 2 * Math.PI * hz * t[i]; re += (v[i] - mean) * Math.cos(angle); im += (v[i] - mean) * Math.sin(angle); }
    return re * re + im * im;
  };
  const STEPS = 40, step = nominal * 0.04 / STEPS;
  let best = 0, bestPower = -1;
  const powers: number[] = [];
  for (let k = -STEPS; k <= STEPS; k++) { const p = power(nominal + k * step); powers.push(p); if (p > bestPower) { bestPower = p; best = k; } }
  if (!(bestPower > 1e-16)) return nominal;
  // The top of a parabola through the best step and its neighbours.
  const a = powers[best + STEPS - 1], b = bestPower, c = powers[best + STEPS + 1];
  const shift = a !== undefined && c !== undefined && a + c - 2 * b < 0 ? 0.5 * (a - c) / (a + c - 2 * b) : 0;
  return nominal + (best + shift) * step;
}

export function BridgeView({values, probes, shapes = null, frequency = 0, spacing = 1, oversampling = 1}: BridgeProps) {
  const [strobe, setStrobe] = useState(true);
  const [strobeHz, setStrobeHz] = useState(storedStrobe);
  useEffect(() => { try { window.localStorage.setItem(STROBE_KEY, JSON.stringify(strobeHz)); } catch { /* The speed still holds for this visit. */ } }, [strobeHz]);
  const speedRef = useRef<HTMLSpanElement>(null);
  const M = BRIDGE_POINTS * oversampling;
  const W = 320, H = 150, PAD = 14;
  const stringRef = useRef<SVGPolylineElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const bridgeRef = useRef<SVGPathElement>(null);
  const behindRef = useRef<SVGPathElement>(null);
  const endRef = useRef<SVGCircleElement>(null);
  const endLabelRef = useRef<SVGTextElement>(null);
  const scaleRef = useRef<SVGTextElement>(null);
  const threadRef = useRef<SVGCircleElement>(null);
  const crownRef = useRef<SVGGElement>(null);
  const on = values['bridge/flat bridge'] >= 0.5;
  const heights = Array.from({length: M + 1}, (_, i) => bridgeHeight(values, i / oversampling, spacing));
  // The picture is drawn from the bridge's side: along it, distances are from the place the bridge's
  // crown when a negative slope puts that ahead of the string's end (and from the end otherwise), in
  // points of the default string; the thread and the string's end are `back` behind that, as far as
  // the picture has room. Heights are above the surface at that place, where the model counts them
  // from the string's end, `lift` higher. A negative slope thus shows as the thread sitting further
  // back on the same bridge, which is the same surface.
  const curve = values['bridge/curvature'];
  const back = curve > 0 && values['bridge/slope'] < 0 ? Math.min(BACK_ROOM, -values['bridge/slope'] / (2 * curve)) : 0;
  const tilt = values['bridge/slope'] + 2 * curve * back;
  const lift = values['bridge/thread height'] + tilt * back - curve * back * back;
  const surface = (b: number) => -(tilt * b + curve * b * b);
  const reach = BRIDGE_POINTS * spacing;
  const shapeKey = [tilt, curve, values['bridge/thread height'], spacing].join();
  const latest = useRef({heights, on, M, strobe, strobeHz, frequency, back, lift, surface, reach, shapeKey});
  latest.current = {heights, on, M, strobe, strobeHz, frequency, back, lift, surface, reach, shapeKey};

  useEffect(() => {
    let frame = 0;
    // The vertical scale is held still, so the bridge's profile stays where it is while the string
    // moves: it is the first of 1, 2, 5, 10... times a power of ten that holds the string's widest
    // lasting swing and the thread, and it steps down only when that has needed less than 0.4 of it
    // for some seconds. It starts again when the bridge is reshaped.
    let swing = 0, held = 0, heldFor = '', recent = 0;
    const stepUp = (v: number) => { const unit = 10 ** Math.floor(Math.log10(v)); return unit * ([1, 2, 5].find(m => m * unit >= v) ?? 10); };
    // The strobe: the place in the cycle the picture has reached, in cycles, and the string's measured frequency.
    let place = 0, hz = 0, fitted = -1, fittedFor = 0, then = performance.now();
    // A photograph's place in the cycle is counted from the time of the last measurement, `since`, where the
    // count stood at `turns`: counted from the start of audio, a new measurement a tenth of a hertz off would
    // move every photograph's place by a large part of a cycle, and the picture would jump.
    let since = 0, turns = 0;
    const shape = new Float32Array(SHAPE_POINTS);
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const {heights, on, M, strobe, strobeHz, frequency, back, lift, surface, reach, shapeKey} = latest.current;
      const now = performance.now();
      place = (place + strobeHz * Math.min(0.1, (now - then) / 1000)) % 1;
      then = now;
      let strobed = false;
      if (shapes && shapes.written > 0 && shapes.points === M) {
        const last = shapes.written - 1, newest = shapes.times[last % SHAPE_COUNT];
        let chosen = last % SHAPE_COUNT;
        if (strobe && frequency > 0) {
          if (fittedFor !== frequency || now - fitted > 250) { turns = (turns + (newest - since) * hz) % 1; since = newest; hz = measuredFrequency(shapes, frequency); fitted = now; fittedFor = frequency; }
          let least = Infinity;
          for (let i = last, n = 0; i >= 0 && n < SHAPE_COUNT; i--, n++) {
            const at = i % SHAPE_COUNT, age = newest - shapes.times[at];
            if (age > STROBE_WINDOW) break;
            const turn = turns + (shapes.times[at] - since) * hz - place, off = Math.abs(turn - Math.round(turn));
            // Of photographs equally near the place in the cycle, the newer: the string is dying away meanwhile.
            const cost = off + 0.02 * age / STROBE_WINDOW;
            if (cost < least) { least = cost; chosen = at; }
          }
          strobed = true;
        }
        shape.set(shapes.data.subarray(chosen * SHAPE_POINTS, chosen * SHAPE_POINTS + M));
      } else if (probes) shape.set(probes.subarray(0, M));
      if (speedRef.current) speedRef.current.textContent = strobed && swing > 1e-5 ? (strobeHz > 0 ? `one cycle in ${(1 / strobeHz).toPrecision(2)} s, about ${Math.round(hz / strobeHz)}× slower than the string (${hz.toFixed(1)} Hz)` : `standing still: one place in the cycle of the string (${hz.toFixed(1)} Hz)`) : '';
      // The bridge end is on the right, as the instrument is usually looked at; the string runs off to the left.
      const xAt = (b: number) => W - PAD - (W - 2 * PAD) * (b + BACK_ROOM) / (BACK_ROOM + reach);
      const x = (i: number) => xAt(i / M * reach - back);
      let peak = 0;
      // The swing of the photograph shown: the instant of a pluck sends a far wider one through, which the strobe seldom lands on.
      if (probes) for (let i = 0; i < M; i++) peak = Math.max(peak, Math.abs(shape[i]));
      swing = Math.max(peak, swing * 0.97);
      if (shapeKey !== heldFor) { heldFor = shapeKey; held = 0; }
      // Room is kept for the bridge under the string as well: its drop, up to four thread heights when there is a thread to see.
      let drop = 0;
      for (let k = 0; k <= 16; k++) drop = Math.max(drop, Math.abs(surface(reach * k / 16)));
      // The swing the scale answers to rises over a second or two and falls over a few: the moment after a pluck is far wider than the ringing that follows, and is let run off the picture.
      recent = peak > recent ? recent + (peak - recent) * 0.01 : Math.max(peak, recent * 0.995);
      const needed = Math.max(Math.abs(lift) + recent * 1.15, Math.abs(lift) * 1.5, Math.abs(surface(-back)) * 1.2, Math.min(drop, heights[0] < 0 ? Math.max(Math.abs(heights[0]) * 4, 1e-3) : 0.05), 1e-4);
      if (needed > held || needed < held * 0.4) held = stepUp(needed);
      const range = held;
      const yAt = (v: number) => H / 2 - Math.max(-1.05, Math.min(1.05, v / range)) * (H / 2 - 8);
      const y = (v: number) => yAt(v + lift);
      const points = [0, ...(probes ? Array.from(shape.subarray(0, M)) : new Array(M).fill(0))];
      stringRef.current?.setAttribute('points', points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '));
      // The surface the model has is the part from the string's end onward; behind the end the same curve is carried on, fainter, to show the bridge whole.
      const profile = (from: number, to: number) => {
        let d = `M${xAt(from).toFixed(1)} ${H}`;
        for (let k = 0; k <= 48; k++) { const b = from + (to - from) * k / 48; d += `L${xAt(b).toFixed(1)} ${yAt(surface(b)).toFixed(1)}`; }
        return d + `L${xAt(to).toFixed(1)} ${H}Z`;
      };
      bridgeRef.current?.setAttribute('d', profile(-back, reach - back));
      bridgeRef.current?.setAttribute('opacity', on ? '0.35' : '0.08');
      behindRef.current?.setAttribute('d', profile(-BACK_ROOM, -back));
      behindRef.current?.setAttribute('opacity', on ? '0.14' : '0.04');
      // The thread, seen end on: it fills the gap it makes between the string's end and the surface under it.
      const gap = (y(heights[0]) - y(0)) / 2;
      threadRef.current?.setAttribute('cx', x(0).toFixed(1));
      threadRef.current?.setAttribute('cy', (y(0) + gap).toFixed(1));
      threadRef.current?.setAttribute('r', Math.abs(gap).toFixed(1));
      endRef.current?.setAttribute('cx', x(0).toFixed(1));
      endRef.current?.setAttribute('cy', y(0).toFixed(1));
      endLabelRef.current?.setAttribute('x', x(0).toFixed(1));
      // The crown: where the surface is highest, when that is under the string and not at its end.
      const crown = heights.reduce((best, h, i) => h > heights[best] ? i : best, 0);
      crownRef.current?.setAttribute('visibility', on && crown > 0 && crown < M ? 'visible' : 'hidden');
      crownRef.current?.setAttribute('transform', `translate(${x(crown).toFixed(1)} ${y(heights[crown]).toFixed(1)})`);
      const dots = dotsRef.current?.children;
      if (dots) for (let i = 0; i < Math.min(M, dots.length); i++) {
        const touching = on && points[i + 1] <= heights[i + 1] + range * 1e-3;
        dots[i].setAttribute('cx', x(i + 1).toFixed(1));
        dots[i].setAttribute('cy', y(points[i + 1]).toFixed(1));
        dots[i].setAttribute('fill', touching ? WARN : ACCENT);
        dots[i].setAttribute('r', String((touching ? 4 : 2.5) * (M > 16 ? 0.6 : M > 8 ? 0.8 : 1)));
      }
      if (scaleRef.current) scaleRef.current.textContent = `${M} points · ±${range.toPrecision(2)} displacement units`;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [probes, shapes]);

  return (
    <>
    <figure className="stage-plot bridge-sticky">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The string's points over the bridge">
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke={EDGE} strokeWidth={0.5}/>
        <path ref={behindRef} fill={MUTED}/>
        <path ref={bridgeRef} fill={MUTED}/>
        <polyline ref={stringRef} fill="none" stroke={ACCENT} strokeWidth={1.6}/>
        <circle ref={threadRef} r={0} fill={THREAD}/>
        <g ref={crownRef} visibility="hidden"><line y1={3} y2={12} stroke={MUTED} strokeWidth={0.8}/><text y={20} textAnchor="middle" style={{fontSize: 7}} fill={MUTED}>crown</text></g>
        <circle ref={endRef} r={3} fill={MUTED}/>
        <g ref={dotsRef}>{Array.from({length: M}, (_, i) => <circle key={i}/>)}</g>
        <text ref={endLabelRef} y={12} style={{fontSize: 8}} textAnchor="middle" fill={MUTED}>fixed end</text>
        <text x={PAD} y={12} style={{fontSize: 8}} fill={MUTED}>← to the waveguide</text>
        <text ref={scaleRef} x={PAD} y={H - 4} style={{fontSize: 8}} fill={MUTED}/>
      </svg>
      <figcaption>
        <span style={{color: ACCENT}}>— string</span>
        <span>shaded: bridge{on ? '' : ' (off)'}</span>
        <span style={{color: WARN}}>● touching</span>
        {values['bridge/thread height'] > 0 && <span style={{color: THREAD}}>● thread, end on</span>}
      </figcaption>
      <figcaption>
        <label><input type="checkbox" checked={strobe} onChange={event => setStrobe(event.currentTarget.checked)}/> strobe (slow motion)</label>
        {strobe && <label>speed <input type="range" min={0} max={1} step={0.01} value={strobeTravel(strobeHz)} aria-label="Strobe speed: cycles shown per second" aria-valuetext={strobeHz > 0 ? `${strobeHz.toPrecision(2)} cycles a second` : 'standing still'}
          onChange={event => setStrobeHz(Number(strobeAt(Number(event.currentTarget.value)).toPrecision(2)))} onDoubleClick={() => setStrobeHz(STROBE_DEFAULT)}/></label>}
        <span ref={speedRef}/>
      </figcaption>
    </figure>
    <figure className="stage-plot bridge-notes">
      <figcaption>
        The bridge is on the right, the rest of the string off to the left. The grey profile is the bridge as the model has it, and it stays put: the vertical scale only changes, in steps, when the string's lasting swing or the thread needs more or much less room, or when the bridge is reshaped. The instant after a pluck swings far wider and runs off the picture. Heights are enlarged many times against the length. The model's string ends at the thread and has no bridge behind it; the fainter grey there carries the same curve on, to show where on the bridge the thread sits. A negative slope is drawn as what it is on a curved bridge: the string's end sitting further back from the crown. {values['bridge/thread height'] > 0 && 'The thread is the yellow disc, end on, as tall as the gap it makes between the string\'s end and the surface.'}
      </figcaption>
      <figcaption>
        {strobe
          ? 'Every frame is one real photograph of the points, unaltered, picked from the last 0.2 s for its place in the string\'s cycle, so the cycle plays slowly. The frames come from different cycles: what changes from one cycle to the next shows as flicker, not as it happened.'
          : 'Every frame is the newest photograph of the points, wherever in its cycle it fell: the string really is there, but the frames do not follow one another.'}
      </figcaption>
    </figure>
    </>
  );
}

// ---- Timbre chip of the browser's output --------------------------------------------------------

const CHIP_PARTIALS = 32;
const CHIP_FLOOR = 10 ** (-60 / 20);
const quiet = (frequency: number): Partial[] =>
  Array.from({length: CHIP_PARTIALS}, (_, i) => ({n: i + 1, hz: (i + 1) * frequency, coefficient: 0, rolloff: 1, fade: 1, weight: 0, phase: 0}));

/**
 * The theremin voice page's timbre chip (MusicalityVR's SpiralTimbreViz), measured instead of
 * worked out: each partial's level is the strongest analyser bin within 2% of that multiple of the
 * string's frequency, relative to the strongest partial, about 15 times a second. The theremin page's chip
 * shows a level as opacity to the power 0.2, so a partial 40 dB down is still at 0.4; here each
 * partial is an outline filled by its level in decibels (see liveAlpha), for more contrast. The analyser's bins
 * are 11.7 Hz wide at 48 kHz, so partials of notes below about 70 Hz run together.
 */
/** A pickup level as a glow from 0 to 1: nothing below -80 dB, full at -30 dB, just under where a firm pluck peaks. A string answering another sits near -50 dB. */
const glowOf = (level: number) => Math.min(1, Math.max(0, (20 * Math.log10(Math.max(level, 1e-9)) + 80) / 50));

/**
 * Wraps one string's pad and sets --glow on it from that string's pickup, each animation frame and
 * without a React render; sitarString.css draws the glow in --glow-color.
 */
export function PickupGlow({levels, index, color, children}: {levels: Float32Array | null; index: number; color: string; children: ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.setProperty('--glow', '0');
    if (!levels) return;
    let frame = 0;
    const draw = () => {
      element.style.setProperty('--glow', glowOf(levels[index]).toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [levels, index]);
  return <div ref={ref} className="pickup-glow" style={{'--glow-color': color} as CSSProperties}>{children}</div>;
}

/** How full a partial's outline is drawn on this page's chips: empty at 50 dB or more under the strongest partial, full at the strongest, by equal steps per decibel. */
const liveAlpha = (weight: number) => Math.max(0, Math.min(1, 1 + 20 * Math.log10(Math.max(weight, 1e-6)) / 50));

export function LiveTimbreChip({analyser, frequency, theme = 'dark', label}: {analyser: AnalyserNode | null; frequency: number; theme?: 'light' | 'dark'; label?: string}) {
  const [partials, setPartials] = useState<Partial[]>(() => quiet(frequency));
  const hz = useRef(frequency);
  hz.current = frequency;
  useEffect(() => {
    if (!analyser) { setPartials(quiet(hz.current)); return; }
    const bins = new Float32Array(analyser.frequencyBinCount);
    const binHz = analyser.context.sampleRate / analyser.fftSize;
    let frame = 0, count = 0;
    const read = () => {
      frame = requestAnimationFrame(read);
      if (count++ % 4) return;
      analyser.getFloatFrequencyData(bins);
      const next = quiet(hz.current);
      let strongest = CHIP_FLOOR;
      for (const partial of next) {
        const centre = partial.hz / binHz, reach = Math.max(1, centre * 0.02);
        let db = -Infinity;
        for (let bin = Math.max(1, Math.round(centre - reach)); bin <= Math.min(bins.length - 1, Math.round(centre + reach)); bin++) db = Math.max(db, bins[bin]);
        partial.weight = Number.isFinite(db) ? 10 ** (db / 20) : 0;
        strongest = Math.max(strongest, partial.weight);
      }
      for (const partial of next) partial.weight /= strongest;
      setPartials(next);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  // The chip's colors are its partials' own; on the light theme they fade into white where a partial is weak, as into black on the dark.
  return <span className="live-timbre-chip" data-theme={theme} title={label ? `${label}: the partials of ${frequency.toFixed(1)} Hz in this string's own force on the bridge` : undefined}><TimbreChip partials={partials} outline={theme === 'light' ? '#fff' : '#000'} alphaOf={liveAlpha}/></span>;
}

// ---- Spectrogram of the browser's output -------------------------------------------------------

const CEILING_DB = -20;
/** The lowest frequency of the logarithmic scale. */
const LOG_LOW_HZ = 40;

/** Hue reference for the Tonnegg colors on this page: C, so every C is red, as on the spiral spectrogram's default. */
export const COLOR_REFERENCE_HZ = 440 * 2 ** (-9 / 12);   // C4: lightness 0.5 there

/**
 * Scrolling spectrogram, linear in frequency like the paper's Fig. 1 and 9. Each row takes the
 * full Tonnegg color of its frequency (hue from its place in the octave, lighter by 0.1 per octave
 * above the reference, within the theme's range), by the level there: on the dark theme up from
 * black to the color and on toward white, on the light theme down from white to the color and on
 * toward black.
 */
export function Spectrogram({analyser, theme = 'dark', topHz = 8000, floorDb = -100, log = false, height: shownHeight = 110}: {analyser: AnalyserNode | null; theme?: 'light' | 'dark'; topHz?: number; floorDb?: number; log?: boolean; height?: number}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser) return;
    const g = canvas.getContext('2d')!;
    const bins = new Float32Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const top = Math.min(bins.length, Math.round(topHz / hzPerBin));
    const {width, height} = canvas;
    const column = g.createImageData(1, height);
    const binOf = (row: number) => log
      ? Math.max(1, Math.min(top - 1, Math.round(LOG_LOW_HZ * (topHz / LOG_LOW_HZ) ** (1 - (row + 0.5) / height) / hzPerBin)))
      : Math.min(top - 1, Math.floor((1 - row / height) * top));
    const hues = Array.from({length: height}, (_, row) => tonneggRgb(Math.log2(Math.max(1, binOf(row)) * hzPerBin / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]));
    // The canvas's ground, and the far end the loudest levels run to.
    const ground = theme === 'light' ? 255 : 0, extreme = 255 - ground;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      analyser.getFloatFrequencyData(bins);
      g.drawImage(canvas, -1, 0);
      for (let row = 0; row < height; row++) {
        const level = Math.max(0, Math.min(1, (bins[binOf(row)] - floorDb) / (CEILING_DB - floorDb)));
        // From the ground to the row's hue, then toward the far end for the loudest fifth of the range.
        const shade = Math.min(1, level * 1.25), beyond = Math.max(0, level * 5 - 4);
        const o = row * 4;
        for (let c = 0; c < 3; c++) { const hue = ground + (hues[row][c] - ground) * shade; column.data[o + c] = hue + (extreme - hue) * beyond; }
        column.data[o + 3] = 255;
      }
      g.putImageData(column, width - 1, 0);
    };
    g.fillStyle = theme === 'light' ? '#fff' : '#000';
    g.fillRect(0, 0, width, height);
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, theme, topHz, floorDb, log]);
  return (
    <div className="sitar-spectrogram" data-theme={theme} style={{'--spectrogram-height': `${shownHeight}px`} as CSSProperties}>
      <canvas ref={canvasRef} width={640} height={220} aria-label="Spectrogram of the browser's output"/>
      <span className="sitar-spectrogram-top">{topHz / 1000} kHz</span>
      <span className="sitar-spectrogram-bottom">{log ? `${LOG_LOW_HZ} Hz · logarithmic` : '0 Hz · linear'} · {floorDb} to {CEILING_DB} dB · newest at the right</span>
    </div>
  );
}

// ---- The output's two pictures and their controls ------------------------------------------------

const OUTPUT_KEY = 'sitarString.output.v1';
const TOPS = [2000, 4000, 8000, 16000], FLOORS = [-60, -80, -100, -120], PERIODS = [1, 2, 3, 6, 12], SIZES = [60, 80, 110, 160, 240];
/** The waveform's vertical zoom: 0 fits it to its own peak, the rest show +-1 / zoom from top to bottom. */
const ZOOMS = [0, 1, 2, 4, 8, 16, 32, 64];
type OutputView = {top: number; floor: number; log: boolean; spectrogramHeight: number; periods: number; vertical: number; phosphor: boolean; scopeHeight: number};
const OUTPUT_DEFAULT: OutputView = {top: 8000, floor: -100, log: false, spectrogramHeight: 110, periods: 3, vertical: 0, phosphor: true, scopeHeight: 80};
function storedOutput(): OutputView {
  try {
    const v = JSON.parse(window.localStorage.getItem(OUTPUT_KEY) ?? 'null') ?? {};
    const pick = (value: unknown, among: number[], otherwise: number) => among.includes(value as number) ? value as number : otherwise;
    return {
      top: pick(v.top, TOPS, OUTPUT_DEFAULT.top), floor: pick(v.floor, FLOORS, OUTPUT_DEFAULT.floor), log: v.log === true,
      spectrogramHeight: pick(v.spectrogramHeight, SIZES, OUTPUT_DEFAULT.spectrogramHeight),
      periods: pick(v.periods, PERIODS, OUTPUT_DEFAULT.periods), vertical: pick(v.vertical, ZOOMS, v.fit === false ? 1 : 0), phosphor: v.phosphor !== false, scopeHeight: pick(v.scopeHeight, SIZES, OUTPUT_DEFAULT.scopeHeight),
    };
  } catch { return OUTPUT_DEFAULT; }
}

/** The spectrogram and the waveform of the browser's output with one row of controls each, kept in this browser. */
export function OutputViews({analyser, theme, scope}: {analyser: AnalyserNode | null; theme: 'light' | 'dark'; scope: (props: {periods: number; fit: boolean; zoom: number; phosphor: boolean}) => ReactNode}) {
  const [view, setView] = useState(storedOutput);
  const change = (patch: {[K in keyof OutputView]?: OutputView[K]}) => setView(current => {
    const next = {...current, ...patch};
    try { window.localStorage.setItem(OUTPUT_KEY, JSON.stringify(next)); } catch { /* not kept */ }
    return next;
  });
  const choice = (label: string, value: number, among: number[], text: (n: number) => string, set: (n: number) => void) => (
    <label>{label}
      <select value={value} onChange={event => set(Number(event.target.value))}>{among.map(n => <option key={n} value={n}>{text(n)}</option>)}</select>
    </label>
  );
  return (
    <>
      <div className="output-controls" role="group" aria-label="Spectrogram controls">
        <b>spectrogram</b>
        {choice('top', view.top, TOPS, n => `${n / 1000} kHz`, top => change({top}))}
        <label>scale
          <select value={view.log ? 'log' : 'linear'} onChange={event => change({log: event.target.value === 'log'})}>
            <option value="linear">linear</option><option value="log">logarithmic</option>
          </select>
        </label>
        {choice('floor', view.floor, FLOORS, n => `${n} dB`, floor => change({floor}))}
        {choice('height', view.spectrogramHeight, SIZES, n => `${n} px`, spectrogramHeight => change({spectrogramHeight}))}
      </div>
      <Spectrogram analyser={analyser} theme={theme} topHz={view.top} floorDb={view.floor} log={view.log} height={view.spectrogramHeight}/>
      <div className="output-controls" role="group" aria-label="Waveform controls">
        <b>waveform</b>
        {choice('periods', view.periods, PERIODS, n => String(n), periods => change({periods}))}
        {choice('vertical', view.vertical, ZOOMS, n => n ? `×${n} (±${Number((1 / n).toPrecision(3))})` : 'fitted to the peak', vertical => change({vertical}))}
        <label>drawn
          <select value={view.phosphor ? 'phosphor' : 'line'} onChange={event => change({phosphor: event.target.value === 'phosphor'})}>
            <option value="phosphor">phosphor screen</option><option value="line">plain line</option>
          </select>
        </label>
        {choice('height', view.scopeHeight, SIZES, n => `${n} px`, scopeHeight => change({scopeHeight}))}
      </div>
      <div style={{'--scope-height': `${view.scopeHeight}px`} as CSSProperties}>{scope({periods: view.periods, fit: view.vertical === 0, zoom: view.vertical || 1, phosphor: view.phosphor})}</div>
    </>
  );
}
