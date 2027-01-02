import {useDozenalLabels} from './guide/useDozenalLabels.ts';
import {useId, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {magnitudeDb, peakOf, toneResponse} from './model.ts';
import type {Partial} from './model.ts';
import type {Values} from './params.ts';
import {ID} from './params.ts';

const MUTED = 'var(--chakra-colors-fg-muted)';
const EDGE = 'var(--chakra-colors-border)';
const ACCENT = 'var(--chakra-colors-cyan-400)';
const WARN = 'var(--chakra-colors-orange-400)';
/** What the pitch rolloff and the Nyquist fade take off each partial, on the bars and their legend. */
const ROLLOFF_COLOR = 'var(--chakra-colors-orange-400)';
const NYQUIST_COLOR = 'var(--chakra-colors-pink-400)';

// The timbre chip, the scope and the play pad are the dials package's; they are passed on here.
export {LiveScope, PAD_HIGH_MIDI, PAD_LOW_MIDI, partialColor, TimbreChip} from 'spiral-slider-dials';
export type {SweepBox} from 'spiral-slider-dials';
import {partialColor, PlayPad as PackagePlayPad} from 'spiral-slider-dials';
import type {PadProps} from 'spiral-slider-dials';

const chipAlpha = (amplitude: number) => Math.min(1, Math.abs(amplitude)) ** 0.2;

/** The play pad with its octave marks named as the guide's dozenal switch says. */
export function PlayPad(props: PadProps) {
  const [dozenal] = useDozenalLabels();
  return <PackagePlayPad labels={dozenal ? 'dozenal' : 'jazz'} {...props}/>;
}

// ---- Partial bars with phasors -----------------------------------------------------------------

const FLOOR_DB = -60;
const dbOf = (x: number) => Math.max(FLOOR_DB, 20 * Math.log10(Math.max(1e-9, Math.abs(x))));

/** Diagonal hatching in one color, for what a fade takes off a bar. */
const Hatch = ({id, color, angle}: {id: string; color: string; angle: number}) => (
  <pattern id={id} width={3} height={3} patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}>
    <line x1={0} y1={0} x2={0} y2={3} stroke={color} strokeWidth={1.4}/>
  </pattern>
);

export function PartialBars({partials, sampleRate}: {partials: Partial[]; sampleRate: number}) {
  const W = 320, H = 150, BAR = W / partials.length, GAP = 14, PH = 80;
  const id = useId();
  const y = (db: number) => H * db / FLOOR_DB;
  const line = (gain: (p: Partial) => number) => partials.map((p, i) => `${i ? 'L' : 'M'}${(i + 0.5) * BAR} ${y(dbOf(gain(p)))}`).join('');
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
    <svg className="partial-bars" viewBox={`-26 -10 ${W + 30} ${top + PH + 24}`} role="img"
      aria-label="Partial levels in decibels relative to the fundamental, with what the pitch rolloff and the Nyquist fade take off, and each partial's phase relative to a cosine">
      <defs>
        <Hatch id={`${id}-rolloff`} color={ROLLOFF_COLOR} angle={45}/>
        <Hatch id={`${id}-nyquist`} color={NYQUIST_COLOR} angle={-45}/>
      </defs>
      {[0, -20, -40, -60].map(db => (
        <g key={db}>
          <line x1={0} x2={W} y1={y(db)} y2={y(db)} stroke={EDGE} strokeWidth={0.5}/>
          <text x={-3} y={y(db) + 2} style={{fontSize: 6}} textAnchor="end" fill={MUTED}>{db}</text>
        </g>
      ))}
      <text x={W} y={-3} style={{fontSize: 6}} textAnchor="end" fill={MUTED}>level, dB</text>
      {partials.map((p, i) => {
        const x = i * BAR + 1;
        const aboveNyquist = p.hz >= sampleRate / 2;
        return (
          <g key={p.n} opacity={aboveNyquist ? 0.35 : 1}>
            <title>{`Partial ${p.n}: ${p.hz.toFixed(1)} Hz · pulse ${p.coefficient.toFixed(3)} · rolloff ×${p.rolloff.toFixed(3)} · Nyquist fade ×${p.fade.toFixed(3)} · phase ${relative(p).toFixed(0)}° from cosine`}</title>
            <rect x={x} width={BAR - 2} y={y(dbOf(p.coefficient))} height={Math.max(0, H - y(dbOf(p.coefficient)))} fill={partialColor(p.n)} opacity={0.22}/>
            <rect x={x} width={BAR - 2} y={y(dbOf(p.weight))} height={Math.max(0, H - y(dbOf(p.weight)))} fill={partialColor(p.n)} opacity={chipAlpha(p.weight) * 0.85 + 0.15}/>
            {/* Top down: the coefficient, then what the rolloff takes off, then what the Nyquist fade takes off the rest. */}
            <rect x={x} width={BAR - 2} y={y(dbOf(p.coefficient))} height={Math.max(0, y(dbOf(p.coefficient * p.rolloff)) - y(dbOf(p.coefficient)))} fill={`url(#${id}-rolloff)`}/>
            <rect x={x} width={BAR - 2} y={y(dbOf(p.coefficient * p.rolloff))} height={Math.max(0, y(dbOf(p.weight)) - y(dbOf(p.coefficient * p.rolloff)))} fill={`url(#${id}-nyquist)`}/>
          </g>
        );
      })}
      <path d={line(p => p.rolloff)} fill="none" stroke={ROLLOFF_COLOR} strokeWidth={1} strokeDasharray="4 2"/>
      <path d={line(p => p.fade)} fill="none" stroke={NYQUIST_COLOR} strokeWidth={1.2} strokeDasharray="1 1.5"/>
      {[180, 90, 0, -90, -180].map(d => (
        <g key={d}>
          <line x1={0} x2={W} y1={py(d)} y2={py(d)} stroke={EDGE} strokeWidth={d === 0 ? 0.8 : 0.4} strokeDasharray={d === 0 ? undefined : '2 2'}/>
          <text x={-3} y={py(d) + 2} style={{fontSize: 5.5}} textAnchor="end" fill={MUTED}>{d === 180 || d === -180 ? '±180' : `${d > 0 ? '+' : ''}${d}`}</text>
        </g>
      ))}
      <text x={W} y={top - 3} style={{fontSize: 6}} textAnchor="end" fill={MUTED}>phase from cosine, degrees</text>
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
        <text key={n} x={(n - 0.5) * BAR} y={top + PH + 11} style={{fontSize: 6}} textAnchor="middle" fill={MUTED}>{n}</text>
      ))}
    </svg>
  );
}

// ---- The bank pictures' legend ---------------------------------------------------------------

const LEGEND_KEY = 'thereminVoice.bankLegend.open';

/** A small picture of one mark, as the bullet of its legend line. */
function Swatch({children}: {children: ReactNode}) {
  return <svg className="legend-swatch" viewBox="0 0 16 12" aria-hidden="true">{children}</svg>;
}

/** The oscillator bank pictures' legend: one bulleted line per mark, folded away until opened. */
export function BankLegend({children}: {children?: ReactNode}) {
  const id = useId();
  const [open, setOpen] = useState(() => { try { return window.localStorage.getItem(LEGEND_KEY) === '1'; } catch { return false; } });
  const bar = partialColor(3);
  const items: [ReactNode, ReactNode][] = [
    [<rect x={4} y={1} width={8} height={11} fill={bar} opacity={0.22}/>, 'Faint bar: the pulse coefficient alone, in dB against the fundamental.'],
    [<rect x={4} y={4} width={8} height={8} fill={bar}/>, 'Solid bar: the level played, after the pitch rolloff and the Nyquist fade.'],
    [<><defs><Hatch id={`${id}-r`} color={ROLLOFF_COLOR} angle={45}/></defs><rect x={4} y={1} width={8} height={10} fill={`url(#${id}-r)`}/></>, 'Orange hatching: what the pitch rolloff takes off.'],
    [<><defs><Hatch id={`${id}-n`} color={NYQUIST_COLOR} angle={-45}/></defs><rect x={4} y={1} width={8} height={10} fill={`url(#${id}-n)`}/></>, 'Pink hatching: what the Nyquist fade takes off the rest.'],
    [<path d="M1 3L8 3L15 9" fill="none" stroke={ROLLOFF_COLOR} strokeWidth={1.4} strokeDasharray="4 2"/>, 'Orange dashes: the pitch rolloff\'s gain for each partial.'],
    [<path d="M1 3L9 3L15 10" fill="none" stroke={NYQUIST_COLOR} strokeWidth={1.6} strokeDasharray="1 1.8"/>, 'Pink dots: the Nyquist fade\'s gain for each partial.'],
    [<rect x={4} y={1} width={8} height={11} fill={bar} opacity={0.35}/>, 'Dimmed bar: a partial at or above Nyquist, which the fade silences.'],
    [<><line x1={8} y1={6} x2={8} y2={2} stroke={bar} strokeWidth={1}/><circle cx={8} cy={2.5} r={2} fill={bar}/><line x1={0} x2={16} y1={6} y2={6} stroke="currentColor" strokeWidth={0.5} opacity={0.5}/></>,
      'Dot below: the partial\'s phase against a cosine, which peaks at the start of the cycle; ±180° is inverted, and dot size follows level. Dispersion draws a curve; an odd or even offset draws a slope across that family\'s dots (n × offset, wrapping at ±180°); a negative pulse coefficient sits at ±180° unless absolute amplitudes is on.'],
    [<><path d="M8 6m-4 0a4 4 0 1 1 8 0" fill="none" stroke={bar} strokeWidth={2}/><text x={8} y={11.5} style={{fontSize: 4}} textAnchor="middle" fill="currentColor">3</text></>,
      'Chip: as MusicalityVR\'s SpiralTimbreViz, one turn per octave from twelve o\'clock, opacity by level. The numbers round it mark the first harmonic at each angle; its doublings (×2, ×4, …) share it.'],
  ];
  return (
    <details className="bank-legend" open={open} onToggle={event => {
      const next = (event.currentTarget as HTMLDetailsElement).open;
      setOpen(next);
      try { window.localStorage.setItem(LEGEND_KEY, next ? '1' : '0'); } catch { /* not kept */ }
    }}>
      <summary>Legend</summary>
      <ul>
        {items.map(([swatch, text], i) => <li key={i}><Swatch>{swatch}</Swatch><span>{text}</span></li>)}
      </ul>
      {children && <p>{children}</p>}
    </details>
  );
}

// ---- Waveform of one period --------------------------------------------------------------------

export type Trace = {samples: ArrayLike<number>; color: string; label: string; faint?: boolean};

/** A steady note's cycle, repeated periods times. Wide: three times as wide for the same height, for a full-width strip. */
export function CyclePlot({traces, periods = 2, wide = false}: {traces: Trace[]; periods?: number; wide?: boolean}) {
  const W = wide ? 960 : 320, H = 110;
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
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${periods} periods, ${traces.map(t => t.label).join(' and ')}`}>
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
            <text x={-4} y={y(db) + 3} style={{fontSize: 8}} textAnchor="end" fill={MUTED}>{db}</text>
          </g>
        ))}
        {[100, 1000, 10000].filter(hz => hz < high).map(hz => (
          <text key={hz} x={x(hz)} y={H + 12} style={{fontSize: 8}} textAnchor="middle" fill={MUTED}>{hz >= 1000 ? `${hz / 1000}k` : hz}</text>
        ))}
        {marks.map(m => m.hz < high && (
          <g key={m.label}>
            <line x1={x(m.hz)} x2={x(m.hz)} y1={0} y2={H} stroke={MUTED} strokeWidth={0.5} strokeDasharray="2 2"/>
            <text x={x(m.hz) + (x(m.hz) > W - 40 ? -2 : 2)} y={8 + 9 * marks.indexOf(m)} style={{fontSize: 7}} textAnchor={x(m.hz) > W - 40 ? 'end' : 'start'} fill={MUTED}>{m.label}</text>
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
