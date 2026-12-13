import {useEffect, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {TimbreChip} from '../thereminVoice/views.tsx';
import type {Partial} from '../thereminVoice/model.ts';
import {BRIDGE_POINTS, bridgeHeight} from './params.ts';
import type {Values} from './params.ts';
import {tonneggRgb} from '../visualizer/color.ts';

const MUTED = 'var(--chakra-colors-fg-muted)';
const EDGE = 'var(--chakra-colors-border)';
const ACCENT = 'var(--chakra-colors-cyan-400)';
const WARN = 'var(--chakra-colors-orange-400)';
const THREAD = 'var(--chakra-colors-yellow-400)';

// ---- The string over the bridge ----------------------------------------------------------------

type BridgeProps = {
  values: Values;
  /** Live displacement of points 1..M, or null when audio is off. */
  probes: Float32Array | null;
  /** Distance between points, 1 at the reference wave speed. */
  spacing?: number;
};

/**
 * The finite-difference segment: the bridge's surface and, while audio runs, the string's points
 * over it. The points are read once per audio block (375 times a second at 48 kHz) and drawn once
 * per frame, so this is a stroboscope, like the paper's Fig. 7 and 8, not a continuous motion.
 */
export function BridgeView({values, probes, spacing = 1}: BridgeProps) {
  const W = 320, H = 150, PAD = 14;
  const stringRef = useRef<SVGPolylineElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const bridgeRef = useRef<SVGPathElement>(null);
  const scaleRef = useRef<SVGTextElement>(null);
  const threadRef = useRef<SVGLineElement>(null);
  const on = values['bridge/flat bridge'] >= 0.5;
  const heights = Array.from({length: BRIDGE_POINTS + 1}, (_, i) => bridgeHeight(values, i, spacing));
  const x = (i: number) => PAD + (W - 2 * PAD) * i / BRIDGE_POINTS;
  const latest = useRef({heights, on});
  latest.current = {heights, on};

  useEffect(() => {
    let frame = 0;
    // The vertical range follows the larger of the bridge's drop and the string's recent swing.
    let swing = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const {heights, on} = latest.current;
      const depth = Math.max(...heights.map(Math.abs));
      let peak = 0;
      if (probes) for (const v of probes) peak = Math.max(peak, Math.abs(v));
      swing = Math.max(peak, swing * 0.97);
      const range = Math.max(swing * 1.3, Math.abs(heights[0]) * 1.5, swing > 1e-5 ? 0 : depth, 1e-4);
      const y = (v: number) => H / 2 - Math.max(-1.05, Math.min(1.05, v / range)) * (H / 2 - 8);
      const points = [0, ...(probes ? Array.from(probes) : new Array(BRIDGE_POINTS).fill(0))];
      stringRef.current?.setAttribute('points', points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '));
      const bridge = bridgeRef.current;
      bridge?.setAttribute('d', `M${x(0)} ${H}` + heights.map((h, i) => `L${x(i).toFixed(1)} ${y(h).toFixed(1)}`).join('') + `L${x(BRIDGE_POINTS)} ${H}Z`);
      bridge?.setAttribute('opacity', on ? '0.35' : '0.08');
      threadRef.current?.setAttribute('y2', y(heights[0]).toFixed(1));
      const dots = dotsRef.current?.children;
      if (dots) for (let i = 0; i < dots.length; i++) {
        const touching = on && points[i + 1] <= heights[i + 1] + range * 1e-3;
        dots[i].setAttribute('cx', x(i + 1).toFixed(1));
        dots[i].setAttribute('cy', y(points[i + 1]).toFixed(1));
        dots[i].setAttribute('fill', touching ? WARN : ACCENT);
        dots[i].setAttribute('r', touching ? '4' : '2.5');
      }
      if (scaleRef.current) scaleRef.current.textContent = `±${range.toPrecision(2)} displacement units`;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [probes]);

  return (
    <figure className="stage-plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The string's points over the bridge">
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke={EDGE} strokeWidth={0.5}/>
        <path ref={bridgeRef} fill={MUTED}/>
        <polyline ref={stringRef} fill="none" stroke={ACCENT} strokeWidth={1.6}/>
        <line ref={threadRef} x1={x(0)} x2={x(0)} y1={H / 2} y2={H / 2} stroke={THREAD} strokeWidth={3} strokeLinecap="round"/>
        <circle cx={x(0)} cy={H / 2} r={3} fill={MUTED}/>
        <g ref={dotsRef}>{Array.from({length: BRIDGE_POINTS}, (_, i) => <circle key={i}/>)}</g>
        <text x={x(0)} y={12} style={{fontSize: 8}} fill={MUTED}>fixed end</text>
        <text x={W - PAD} y={12} style={{fontSize: 8}} textAnchor="end" fill={MUTED}>to the waveguide →</text>
        <text ref={scaleRef} x={W - PAD} y={H - 4} style={{fontSize: 8}} textAnchor="end" fill={MUTED}/>
      </svg>
      <figcaption>
        <span style={{color: ACCENT}}>— string</span>
        <span>shaded: bridge{on ? '' : ' (off)'}</span>
        <span style={{color: WARN}}>● touching</span>
        {values['bridge/thread height'] > 0 && <span style={{color: THREAD}}>❙ thread</span>}
      </figcaption>
    </figure>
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
 * string's frequency, relative to the strongest partial, about 15 times a second. The chip shows a
 * level as opacity to the power 0.2, so a partial 40 dB down is still at 0.4. The analyser's bins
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

export function LiveTimbreChip({analyser, frequency}: {analyser: AnalyserNode | null; frequency: number}) {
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
  return <TimbreChip partials={partials}/>;
}

// ---- Spectrogram of the browser's output -------------------------------------------------------

const TOP_HZ = 8000;
const FLOOR_DB = -100, CEILING_DB = -20;

/** Hue reference for the Tonnegg colors on this page: C, so every C is red, as on the spiral spectrogram's default. */
export const COLOR_REFERENCE_HZ = 440 * 2 ** (-9 / 12);   // C4: lightness 0.5 there

/**
 * Scrolling spectrogram, linear in frequency like the paper's Fig. 1 and 9. Each row takes the
 * full Tonnegg color of its frequency (hue from its place in the octave, lighter by 0.1 per octave
 * above the reference, on the dark canvas's range), dimmed by the level there.
 */
export function Spectrogram({analyser}: {analyser: AnalyserNode | null}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser) return;
    const g = canvas.getContext('2d')!;
    const bins = new Float32Array(analyser.frequencyBinCount);
    const top = Math.min(bins.length, Math.round(TOP_HZ / (analyser.context.sampleRate / analyser.fftSize)));
    const {width, height} = canvas;
    const column = g.createImageData(1, height);
    const binOf = (row: number) => Math.min(top - 1, Math.floor((1 - row / height) * top));
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const hues = Array.from({length: height}, (_, row) => tonneggRgb(Math.log2(Math.max(1, binOf(row)) * hzPerBin / COLOR_REFERENCE_HZ)));
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      analyser.getFloatFrequencyData(bins);
      g.drawImage(canvas, -1, 0);
      for (let row = 0; row < height; row++) {
        const level = Math.max(0, Math.min(1, (bins[binOf(row)] - FLOOR_DB) / (CEILING_DB - FLOOR_DB)));
        // Black up to the row's hue, then toward white for the loudest fifth of the range.
        const shade = Math.min(1, level * 1.25), white = Math.max(0, level * 5 - 4);
        const o = row * 4;
        for (let c = 0; c < 3; c++) column.data[o + c] = hues[row][c] * shade + (255 - hues[row][c]) * white;
        column.data[o + 3] = 255;
      }
      g.putImageData(column, width - 1, 0);
    };
    g.fillStyle = '#000';
    g.fillRect(0, 0, width, height);
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return (
    <div className="sitar-spectrogram">
      <canvas ref={canvasRef} width={640} height={220} aria-label="Spectrogram of the browser's output"/>
      <span className="sitar-spectrogram-top">{TOP_HZ / 1000} kHz</span>
      <span className="sitar-spectrogram-bottom">0 Hz · newest at the right</span>
    </div>
  );
}
