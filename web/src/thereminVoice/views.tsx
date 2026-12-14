import {useEffect, useMemo, useRef} from 'react';
import type {PointerEvent as ReactPointerEvent} from 'react';
import Color from 'colorjs.io';
import {magnitudeDb, peakOf, toneResponse} from './model.ts';
import type {Partial} from './model.ts';
import type {Values} from './params.ts';
import {hzToMidi, midiToHz, ID} from './params.ts';

const INK = 'var(--chakra-colors-fg)';
const MUTED = 'var(--chakra-colors-fg-muted)';
const EDGE = 'var(--chakra-colors-border)';
const ACCENT = 'var(--chakra-colors-cyan-400)';
const WARN = 'var(--chakra-colors-orange-400)';

// ---- Partial colour: SpiralTimbreViz.FreqToColor ----------------------------------------------

// MusicalityVR colours a partial by FreqToColor(interval × 4, saturation, alpha): OKHSL hue
// 27° + one turn per octave, lightness 0.1 + 0.05 per octave of 4·f, alpha amplitude^(1/10), squared.
const colorCache = new Map<number, string>();
export function partialColor(n: number) {
  let color = colorCache.get(n);
  if (!color) {
    const f = n * 4;
    const hue = ((27 + 360 * Math.log2(f)) % 360 + 360) % 360;
    const lightness = 0.1 + Math.log2(f * 4) * 0.05;
    const coords = new Color('okhsl', [hue, 1, lightness]).to('srgb').coords;
    const [r, g, b] = coords.map(c => Math.round(255 * Math.max(0, Math.min(1, c ?? 0))));
    color = `rgb(${r},${g},${b})`;
    colorCache.set(n, color);
  }
  return color;
}
const chipAlpha = (amplitude: number) => Math.min(1, Math.abs(amplitude)) ** 0.2;
/** How strongly a silent partial's outline is drawn, where a chip has outlines. */
const OUTLINE_OPACITY = 0.3;

// ---- Timbre chip: SpiralTimbreViz -------------------------------------------------------------

// The SpiralTimbreViz prefab's geometry: radius 0 + 0.1 per octave of the partial's ratio, angle
// one turn per octave from twelve o'clock, an arc 0.8 octave-spacings thick and (5 − turns/2)°
// either side (a full ring for the fundamental), on a guide spiral with spokes for odd harmonics.
const PER_OCTAVE = 0.1;
const radiusAt = (degrees: number) => PER_OCTAVE * degrees / 360;
const polar = (degrees: number, radius: number) =>
  [Math.sin(degrees * Math.PI / 180) * radius, -Math.cos(degrees * Math.PI / 180) * radius] as const;

function arcPath(theta: number, half: number, radius: number) {
  const [x0, y0] = polar(theta - half, radius);
  const [x1, y1] = polar(theta + half, radius);
  return `M${x0} ${y0}A${radius} ${radius} 0 ${half * 2 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/**
 * `outline` is not SpiralTimbreViz's: with it every partial is drawn as an outline in its color on
 * the ground color given, and filled by `alphaOf` of its level (the chip's own opacity rule when
 * not given), so a silent partial is an empty outline instead of a faint arc.
 */
export function TimbreChip({partials, outline, alphaOf = chipAlpha}: {partials: Partial[]; outline?: string; alphaOf?: (weight: number) => number}) {
  const highest = partials.length;
  const maxAngle = 360 * Math.log2(highest);
  const highestOctave = Math.floor(Math.log2(highest));
  const guide = useMemo(() => {
    const points = [polar(0, PER_OCTAVE * Math.floor(maxAngle / 360) + PER_OCTAVE / 2)];
    for (let a = 0; a < maxAngle + 10; a += 10) points.push(polar(a, radiusAt(a) + PER_OCTAVE / 2));
    return 'M' + points.map(([x, y]) => `${x.toFixed(4)} ${y.toFixed(4)}`).join('L');
  }, [maxAngle]);
  const spokes = useMemo(() => {
    const lines: string[] = [];
    for (let p = 3; p < highest; p += 2) {
      const angle = 360 * Math.log2(p) - 360;
      const octave = Math.floor(Math.log2(p));
      const outer = p * 2 ** (highestOctave - octave);
      const angleOuter = 360 * Math.log2(outer) - (outer > highest ? 360 : 0);
      const [x0, y0] = polar(angle, radiusAt(angle) + PER_OCTAVE / 2);
      const [x1, y1] = polar(angle, radiusAt(angleOuter) + PER_OCTAVE / 2);
      lines.push(`M${x0} ${y0}L${x1} ${y1}`);
    }
    return lines.join('');
  }, [highest, highestOctave]);
  const extent = radiusAt(maxAngle) + PER_OCTAVE;

  return (
    <svg className="timbre-chip" viewBox={`${-extent} ${-extent} ${extent * 2} ${extent * 2}`} role="img"
      aria-label="Timbre chip: each partial on a spiral of octaves, opacity by level">
      <path d={guide + spokes} fill="none" stroke="rgba(128,128,128,0.5)" strokeWidth={PER_OCTAVE * 0.075}/>
      {partials.map(p => {
        const theta = 360 * Math.log2(p.n);
        const half = theta === 0 ? 179.9 : 5 - theta / 720;
        const radius = radiusAt(theta);
        const opacity = alphaOf(p.weight);
        const edge = PER_OCTAVE * 0.07;
        if (theta === 0) return (
          <g key={p.n}>
            {outline && <circle r={PER_OCTAVE * 0.4 - edge / 2} fill={outline} stroke={partialColor(p.n)} strokeOpacity={OUTLINE_OPACITY} strokeWidth={edge}/>}
            <circle r={PER_OCTAVE * 0.4} fill={partialColor(p.n)} opacity={opacity}/>
          </g>
        );
        return (
          <g key={p.n} fill="none">
            {outline && <path d={arcPath(theta, half, radius)} stroke={partialColor(p.n)} strokeOpacity={OUTLINE_OPACITY} strokeWidth={PER_OCTAVE * 0.8}/>}
            {outline && <path d={arcPath(theta, Math.max(0.1, half - edge / radius * 180 / Math.PI), radius)} stroke={outline} strokeWidth={PER_OCTAVE * 0.8 - edge * 2}/>}
            <path d={arcPath(theta, half, radius)} stroke={partialColor(p.n)} strokeWidth={PER_OCTAVE * 0.8} opacity={opacity}/>
          </g>
        );
      })}
    </svg>
  );
}

// ---- Partial bars with phasors -----------------------------------------------------------------

const FLOOR_DB = -60;
const dbOf = (x: number) => Math.max(FLOOR_DB, 20 * Math.log10(Math.max(1e-9, Math.abs(x))));

export function PartialBars({partials, sampleRate}: {partials: Partial[]; sampleRate: number}) {
  const W = 320, H = 150, BAR = W / partials.length, GAP = 14, PH = 80;
  const y = (db: number) => H * db / FLOOR_DB;
  const curve = partials.map((p, i) => `${i ? 'L' : 'M'}${(i + 0.5) * BAR} ${y(dbOf(p.rolloff * p.fade))}`).join('');
  // Phase relative to a cosine (the DSP's π/2 start), wrapped to ±180°: 0 peaks at the start of
  // the cycle, positive is earlier, ±180° is inverted.
  const top = H + GAP;
  const relative = (p: Partial) => {
    const turn = (p.phase - Math.PI / 2) / (2 * Math.PI);
    return (turn - Math.round(turn)) * 360;
  };
  const py = (degrees: number) => top + PH / 2 - degrees / 180 * (PH / 2);
  const level = (p: Partial) => Math.max(0, 1 + dbOf(p.weight) / -FLOOR_DB);
  return (
    <svg className="partial-bars" viewBox={`-40 -6 ${W + 44} ${top + PH + 22}`} role="img"
      aria-label="Partial levels in decibels relative to the fundamental, and each partial's phase relative to a cosine">
      {[0, -20, -40, -60].map(db => (
        <g key={db}>
          <line x1={0} x2={W} y1={y(db)} y2={y(db)} stroke={EDGE} strokeWidth={0.5}/>
          <text x={-4} y={y(db) + 3} fontSize={8} textAnchor="end" fill={MUTED}>{db}</text>
        </g>
      ))}
      <text x={W} y={-1} fontSize={7} textAnchor="end" fill={MUTED}>level, dB</text>
      {partials.map((p, i) => {
        const x = i * BAR + 1;
        const aboveNyquist = p.hz >= sampleRate / 2;
        return (
          <g key={p.n} opacity={aboveNyquist ? 0.35 : 1}>
            <title>{`Partial ${p.n}: ${p.hz.toFixed(1)} Hz · pulse ${p.coefficient.toFixed(3)} · rolloff ×${p.rolloff.toFixed(3)} · Nyquist fade ×${p.fade.toFixed(3)} · phase ${relative(p).toFixed(0)}° from cosine`}</title>
            <rect x={x} width={BAR - 2} y={y(dbOf(p.coefficient))} height={Math.max(0, H - y(dbOf(p.coefficient)))} fill={partialColor(p.n)} opacity={0.22}/>
            <rect x={x} width={BAR - 2} y={y(dbOf(p.weight))} height={Math.max(0, H - y(dbOf(p.weight)))} fill={partialColor(p.n)} opacity={chipAlpha(p.weight) * 0.85 + 0.15}/>
          </g>
        );
      })}
      <path d={curve} fill="none" stroke={INK} strokeWidth={1} strokeDasharray="3 2" opacity={0.7}/>
      {[180, 90, 0, -90, -180].map(d => (
        <g key={d}>
          <line x1={0} x2={W} y1={py(d)} y2={py(d)} stroke={EDGE} strokeWidth={d === 0 ? 0.8 : 0.4} strokeDasharray={d === 0 ? undefined : '2 2'}/>
          <text x={-4} y={py(d) + 3} fontSize={7} textAnchor="end" fill={MUTED}>{d === 180 || d === -180 ? '±180' : `${d > 0 ? '+' : ''}${d}`}</text>
        </g>
      ))}
      <text x={W} y={top - 3} fontSize={7} textAnchor="end" fill={MUTED}>phase from cosine, degrees</text>
      {partials.map((p, i) => {
        const silent = Math.abs(p.weight) < 1e-6;
        return (
          <g key={p.n}>
            <line x1={(i + 0.5) * BAR} x2={(i + 0.5) * BAR} y1={py(0)} y2={py(relative(p))} stroke={partialColor(p.n)} strokeWidth={1} opacity={silent ? 0.15 : 0.5}/>
            <circle cx={(i + 0.5) * BAR} cy={py(relative(p))} r={silent ? 1.5 : 2 + 2 * level(p)} fill={silent ? 'none' : partialColor(p.n)} stroke={partialColor(p.n)} strokeWidth={0.8} opacity={silent ? 0.4 : 1}/>
          </g>
        );
      })}
      {[1, 4, 8, 16, 32].map(n => (
        <text key={n} x={(n - 0.5) * BAR} y={top + PH + 14} fontSize={8} textAnchor="middle" fill={MUTED}>{n}</text>
      ))}
    </svg>
  );
}

// ---- Waveform of one period --------------------------------------------------------------------

export type Trace = {samples: ArrayLike<number>; color: string; label: string; faint?: boolean};

export function CyclePlot({traces, periods = 2}: {traces: Trace[]; periods?: number}) {
  const W = 320, H = 110;
  const peak = Math.max(1e-6, ...traces.map(t => peakOf(t.samples)));
  const scale = (H / 2 - 4) / peak;
  const path = (samples: ArrayLike<number>) => {
    const n = samples.length;
    let d = '';
    for (let i = 0; i <= n * periods; i++) {
      const x = W * i / (n * periods);
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${(H / 2 - samples[i % n] * scale).toFixed(1)}`;
    }
    return d;
  };
  return (
    <figure className="stage-plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`One period, ${traces.map(t => t.label).join(' and ')}`}>
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke={EDGE} strokeWidth={0.5}/>
        {traces.map(t => <path key={t.label} d={path(t.samples)} fill="none" stroke={t.color} strokeWidth={t.faint ? 1 : 1.6} opacity={t.faint ? 0.45 : 1}/>)}
      </svg>
      <figcaption>
        {traces.map(t => <span key={t.label} style={{color: t.color, opacity: t.faint ? 0.7 : 1}}>— {t.label}</span>)}
        <span>peak {peak.toFixed(3)}</span>
      </figcaption>
    </figure>
  );
}

// ---- Transfer curve ----------------------------------------------------------------------------

export function TransferPlot({curve, inputPeak, label}: {curve: (x: number) => number; inputPeak: number; label: string}) {
  const S = 130;
  const range = Math.max(1, inputPeak * 1.15);
  const to = (v: number) => S / 2 - v / range * (S / 2 - 2);
  const points: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = -range + 2 * range * i / 120;
    points.push(`${i ? 'L' : 'M'}${(S / 2 + x / range * (S / 2 - 2)).toFixed(1)} ${to(curve(x)).toFixed(1)}`);
  }
  const band = inputPeak / range * (S / 2 - 2);
  return (
    <figure className="stage-plot transfer-plot">
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`${label}: output against input`}>
        <rect x={S / 2 - band} width={band * 2} y={0} height={S} fill={ACCENT} opacity={0.08}/>
        <line x1={0} x2={S} y1={S / 2} y2={S / 2} stroke={EDGE} strokeWidth={0.5}/>
        <line x1={S / 2} x2={S / 2} y1={0} y2={S} stroke={EDGE} strokeWidth={0.5}/>
        <line x1={2} y1={S - 2} x2={S - 2} y2={2} stroke={MUTED} strokeWidth={0.5} strokeDasharray="2 2"/>
        <path d={points.join('')} fill="none" stroke={ACCENT} strokeWidth={1.6}/>
      </svg>
      <figcaption><span>{label}</span><span>±{range.toFixed(2)}; shaded: input swing</span></figcaption>
    </figure>
  );
}

// ---- Tone filters' frequency response ----------------------------------------------------------

export function ResponsePlot({values, sampleRate, fundamental}: {values: Values; sampleRate: number; fundamental: number}) {
  const W = 320, H = 130, TOP = 18, BOTTOM = -36;
  const low = 20, high = sampleRate / 2;
  const x = (hz: number) => W * Math.log(hz / low) / Math.log(high / low);
  const y = (db: number) => H * (TOP - Math.max(BOTTOM, Math.min(TOP, db))) / (TOP - BOTTOM);
  const {tilt, lowpass, total, harmonics} = useMemo(() => {
    const response = toneResponse(values, sampleRate);
    const paths = {tilt: '', lowpass: '', total: ''};
    for (let i = 0; i <= 200; i++) {
      const hz = low * (high / low) ** (i / 200) * (i === 200 ? 0.999 : 1);
      const r = response(hz);
      const prefix = i ? 'L' : 'M';
      paths.tilt += `${prefix}${x(hz).toFixed(1)} ${y(magnitudeDb(r.tilt)).toFixed(1)}`;
      paths.lowpass += `${prefix}${x(hz).toFixed(1)} ${y(magnitudeDb(r.lowpass)).toFixed(1)}`;
      paths.total += `${prefix}${x(hz).toFixed(1)} ${y(magnitudeDb(r.total)).toFixed(1)}`;
    }
    const harmonics: {hz: number; db: number}[] = [];
    for (let k = 1; k * fundamental < high && k <= 64; k++) harmonics.push({hz: k * fundamental, db: magnitudeDb(response(k * fundamental).total)});
    return {...paths, harmonics};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- x and y follow sampleRate
  }, [values, sampleRate, fundamental]);
  const marks = [{hz: values[ID.tiltLow], label: 'tilt low'}, {hz: Math.min(values[ID.tiltHigh], sampleRate * 0.4), label: 'tilt high'}, {hz: values[ID.cutoff], label: 'cutoff'}];
  return (
    <figure className="stage-plot">
      <svg viewBox={`-28 -4 ${W + 36} ${H + 20}`} role="img" aria-label="Frequency response of the tilt and low-pass filters">
        {[12, 0, -12, -24, -36].map(db => (
          <g key={db}>
            <line x1={0} x2={W} y1={y(db)} y2={y(db)} stroke={EDGE} strokeWidth={0.5}/>
            <text x={-4} y={y(db) + 3} fontSize={8} textAnchor="end" fill={MUTED}>{db}</text>
          </g>
        ))}
        {[100, 1000, 10000].filter(hz => hz < high).map(hz => (
          <text key={hz} x={x(hz)} y={H + 12} fontSize={8} textAnchor="middle" fill={MUTED}>{hz >= 1000 ? `${hz / 1000}k` : hz}</text>
        ))}
        {marks.map(m => m.hz < high && (
          <g key={m.label}>
            <line x1={x(m.hz)} x2={x(m.hz)} y1={0} y2={H} stroke={MUTED} strokeWidth={0.5} strokeDasharray="2 2"/>
            <text x={x(m.hz) + (x(m.hz) > W - 40 ? -2 : 2)} y={8 + 9 * marks.indexOf(m)} fontSize={7} textAnchor={x(m.hz) > W - 40 ? 'end' : 'start'} fill={MUTED}>{m.label}</text>
          </g>
        ))}
        <path d={tilt} fill="none" stroke={WARN} strokeWidth={1} strokeDasharray="4 2"/>
        <path d={lowpass} fill="none" stroke={MUTED} strokeWidth={1} strokeDasharray="4 2"/>
        <path d={total} fill="none" stroke={ACCENT} strokeWidth={1.8}/>
        {harmonics.map((h, i) => <circle key={i} cx={x(h.hz)} cy={y(h.db)} r={1.8} fill={i < 32 ? partialColor(i + 1) : MUTED}/>)}
      </svg>
      <figcaption>
        <span style={{color: WARN}}>- - tilt</span>
        <span>- - low-pass</span>
        <span style={{color: ACCENT}}>— both</span>
        <span>dots: harmonics of the note</span>
      </figcaption>
    </figure>
  );
}

// ---- Live scope of the browser's output --------------------------------------------------------

/**
 * `periods` is how many periods of `frequency` to show (as many as the analyser's buffer holds, if
 * fewer); `fit` scales the trace to its own peak, and off it draws against +-1 / `zoom`.
 * `phosphor` draws it as on a cathode-ray tube's screen: a glowing trace on a dark ground that fades
 * over about a fifth of a second instead of being wiped each frame, so successive sweeps overlay.
 */
export function LiveScope({analyser, frequency, periods = 3, fit = true, zoom = 1, phosphor = false}: {analyser: AnalyserNode | null; frequency: number; periods?: number; fit?: boolean; zoom?: number; phosphor?: boolean}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frequencyRef = useRef(frequency);
  frequencyRef.current = frequency;
  const view = useRef({periods, fit, zoom, phosphor});
  view.current = {periods, fit, zoom, phosphor};
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext('2d')!;
    const buffer = new Float32Array(analyser?.fftSize ?? 0);
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      // The canvas has as many pixels as it takes on screen, so the trace and its text are not stretched.
      const scale = window.devicePixelRatio || 1;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      g.setTransform(scale, 0, 0, scale, 0, 0);
      const style = getComputedStyle(canvas);
      const glow = view.current.phosphor;
      if (glow) {
        // What is on the screen loses a sixth of its light each frame; the readout's corner is wiped so its numbers do not smear.
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = 'rgba(0,0,0,0.16)';
        g.fillRect(0, 0, width, height);
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, Math.min(width, 330), 19);
      } else g.clearRect(0, 0, width, height);
      g.globalAlpha = glow ? 0.25 : 1;
      g.strokeStyle = style.getPropertyValue('--scope-grid') || '#444';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, height / 2); g.lineTo(width, height / 2); g.stroke();
      g.globalAlpha = 1;
      if (!analyser) return;
      analyser.getFloatTimeDomainData(buffer);
      const period = analyser.context.sampleRate / frequencyRef.current;
      const span = Math.min(buffer.length / 2, Math.max(64, Math.round(period * view.current.periods)));
      // Trigger on a rising zero crossing so a steady note stands still.
      let start = 0;
      for (let i = 1; i < buffer.length - span; i++) if (buffer[i - 1] < 0 && buffer[i] >= 0) { start = i; break; }
      // Not fitted, the picture's top and bottom are +-1 / zoom, and what goes past them is cut off at the edge.
      const peak = view.current.fit ? Math.max(0.05, peakOf(buffer)) : 1 / view.current.zoom;
      const ink = (glow && style.getPropertyValue('--scope-phosphor')) || style.getPropertyValue('--scope-ink') || '#4dd';
      g.strokeStyle = ink;
      g.lineWidth = 1.5;
      if (glow) { g.shadowColor = ink; g.shadowBlur = 7; g.globalCompositeOperation = 'lighter'; }
      g.beginPath();
      for (let i = 0; i < span; i++) {
        const px = width * i / span, py = height / 2 - Math.max(-1, Math.min(1, buffer[start + i] / peak)) * (height / 2 - 4);
        if (i) g.lineTo(px, py); else g.moveTo(px, py);
      }
      g.stroke();
      g.shadowBlur = 0; g.globalCompositeOperation = 'source-over';
      g.fillStyle = style.getPropertyValue('--scope-grid') || '#888';
      g.font = '11px JetBrains Mono, monospace';
      const shown = span / period;
      g.fillText(`peak ${peakOf(buffer).toFixed(3)} · ${Number.isInteger(shown) ? shown : shown.toFixed(1)} periods · ${view.current.fit ? 'fitted to the peak' : `±${Number((1 / view.current.zoom).toPrecision(3))} top to bottom`}`, 6, 14);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return <canvas ref={canvasRef} className="live-scope" data-phosphor={phosphor || undefined} width={640} height={160} aria-label="Live waveform of the browser's output"/>;
}

// ---- Play pad ----------------------------------------------------------------------------------

export const PAD_LOW_MIDI = 24;
export const PAD_HIGH_MIDI = 108;

type PadProps = {
  frequency: number;
  gain: number;
  sounding: boolean;
  markers: {midi: number; label: string}[];
  onPlay: (frequency: number, gain: number, held: boolean) => void;
  /** Pitch at the left and right edges, as MIDI numbers; C1 to C8 unless given. */
  low?: number;
  high?: number;
};

/** Pitch across, volume up: a flat stand-in for the two antennas. */
export function PlayPad({frequency, gain, sounding, markers, onPlay, low = PAD_LOW_MIDI, high = PAD_HIGH_MIDI}: PadProps) {
  const ref = useRef<HTMLDivElement>(null);
  const read = (event: ReactPointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const fy = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    return {hz: midiToHz(low + fx * (high - low)), gain: 1 - fy};
  };
  const at = (midi: number) => `${100 * (midi - low) / (high - low)}%`;
  const firstC = Math.ceil(low / 12) * 12;
  const position = hzToMidi(frequency);
  return (
    <div
      ref={ref}
      className={`play-pad ${sounding ? 'sounding' : ''}`}
      role="application"
      aria-label="Play pad: pitch across, volume up. Hold to sound."
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        // Nothing else is to come of a press here: no text selection, and no menu or callout from a long hold on a touch screen.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const {hz, gain: g} = read(event);
        onPlay(hz, g, true);
      }}
      onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const {hz, gain: g} = read(event);
        onPlay(hz, g, true);
      }}
      onPointerUp={event => { const {hz, gain: g} = read(event); onPlay(hz, g, false); }}
      onPointerCancel={() => onPlay(frequency, gain, false)}
    >
      {Array.from({length: Math.floor((high - firstC) / 12) + 1}, (_, i) => firstC + i * 12).map(midi => (
        <span key={midi} className="pad-octave" style={{left: at(midi)}}>C{midi / 12 - 1}</span>
      ))}
      {markers.map(m => <span key={m.label} className="pad-marker" style={{left: at(m.midi)}}>{m.label}</span>)}
      <span className="pad-dot" style={{left: at(position), top: `${100 * (1 - gain)}%`}}/>
    </div>
  );
}
