import {useEffect, useId, useRef, useState} from 'react';
import {PERFORMANCE, sectionColors} from './menuStyle.ts';
import {highestHz, type PitchRange} from './headset.ts';
import {noteName, pitchLabel} from '../lumatone/leadSheet/labels.ts';
import {hasPiece, home, pc, spelling, type Keyboard} from '../thereminVoice/guide/keyboard.ts';
import {TUNING_COLOR, pitchColor} from './pitchLineColors.ts';

// A snippet of the pitch line (MusicalityVR's ThereminFreqVizRetained, the frequency viz) for the
// settings that change it: a mark per note, coloured as the headset colours it (antennaRgb, after
// ThereminFreqVizRetained.PitchColor), longest at the home note and half as long at the tritone, over
// piano-key shading that starts from the home note as a piano's starts from C. Labels follow the
// dozenal switch, and name the home note C (or 0), as the guide does; the headset draws the same names
// when its labels are on. The headset draws the line from the pitch antenna to the hand; here it runs left to
// right, low to high, and fades at both sides, being only a part of it.
// Below it, a separate strip shows what the settings add up to: each mark's concert pitch (the note that
// sounds, with its octave) and its frequency, with a callout at A4, the tuning note. The last row is the
// theremin's range, its lowest note at the left and its highest at the right: not to the scale above.

const STEP = 18;
// The notes always shown: from a tone below the home note to a tone above its octave, which holds A4.
// A wider preview adds notes either side rather than growing, at SCALE pixels a unit.
const FROM = -2;
const TO = 14;
const SCALE = 1.3;
// ThereminFreqVizRetained's lengths, in millimetres, drawn at MM pixels each. Note marks rise from the
// pitch axis (home 50, tritone 25, the rest 12.5, from 5); piano marks hang below it (white keys 25,
// black 20, from 4), twice as thick, flat-ended, white or grey.
const MM = 0.6;
const AXIS = 36;
const RANGE = '#cbd5e1';
const BLACK = [1, 3, 6, 8, 10];
// The strips' names sit in a gutter on the left.
const GUTTER = 84;
// How far the pitch line fades at each side.
const FADE = STEP * 2.5;
// Text sizes, in the drawing's units (set as style: the site's CSS overrides SVG font-size attributes).
const NAME = 10;
const SMALL = 8.5;
const LABEL_Y = AXIS + 25 * MM + 15;
// The concert strip, a panel of its own under the pitch line.
const STRIP_Y = LABEL_Y + 12;
const CONCERT_Y = STRIP_Y + 13;
const HZ_Y = CONCERT_Y + 7; // The top of the frequencies, which read upwards.
const STRIP_END = HZ_Y + 26;
const CALLOUT_Y = STRIP_END + 12;
const PIECE_Y = CALLOUT_Y + 18; // The piece's callout, on a row of its own so the two never collide.
const PIECE = sectionColors(PERFORMANCE.palette, 0, 1).accent;
const MUTED = '#9aa3ad';
const FAINT = '#6b7480';

/** A frequency, compactly: three figures below 10 Hz, one decimal below 100, kilohertz from 1000. */
const formatHz = (hz: number) => hz < 10 ? `${Number(hz.toPrecision(3))} Hz` : hz < 100 ? `${hz.toFixed(1)} Hz`
  : hz < 1000 ? `${Math.round(hz)} Hz` : `${Number((hz / 1000).toFixed(2))} kHz`;

/** range: the theremin's lowest frequency and octaves, on the last row; null until known. */
export function PitchLinePreview({keyboard, dozenal, range = null}: {keyboard: Keyboard; dozenal: boolean; range?: PitchRange | null}) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const extra = Math.max(0, Math.floor((available / SCALE - GUTTER - 10) / STEP) + 1 - (TO - FROM + 1));
  const from = FROM - Math.floor(extra / 2), to = TO + Math.ceil(extra / 2);
  const homeNote = home(keyboard);
  const color = (pitch: number) => pitchColor(keyboard, pitch);
  // Named as the guide names them: relative to the home note, which is called C (the "red C"), and
  // spelled for the key they are in.
  const spelled = spelling(keyboard);
  const name = (offset: number) => spelled[pc(offset)];
  const concert = spelling(keyboard, 0);
  const actual = concert[homeNote];
  const notes = Array.from({length: to - from + 1}, (_, i) => from + i);
  const x = (offset: number) => GUTTER + (offset - from) * STEP;
  const width = x(to) + 10;
  // Each mark's sounding note (MIDI number) and frequency; the home note is the one above middle C.
  const pitchOf = (offset: number) => 60 + homeNote + offset;
  const hz = (offset: number) => keyboard.a4 * 2 ** ((pitchOf(offset) - 69) / 12);
  // B♯ and C♭ belong to the octave their letter is in.
  const octaveOf = (pitch: number) => {
    const written = concert[pc(pitch)];
    return Math.floor(pitch / 12) - 1 + (written === 'C♭' ? 1 : written === 'B♯' ? -1 : 0);
  };
  const fullName = (pitch: number) => dozenal ? noteName(pitch, 'dozenal') : concert[pc(pitch)] + octaveOf(pitch);
  // With its octave only at each C (or 0), A4 and the piece's key note, so the names fit between the marks.
  const concertName = (offset: number) => {
    const pitch = pitchOf(offset);
    const octave = pc(pitch) === 0 || pitch === 69 || offset === tonic;
    return octave ? fullName(pitch) : dozenal ? pitchLabel(pitch, 'dozenal') : concert[pc(pitch)];
  };
  const a4 = 69 - 60 - homeNote; // A4's mark, always within FROM..TO.
  const a4Text = `A4 = ${Number(keyboard.a4.toFixed(2))} Hz`;
  // The piece's tonic (its key's own note, whatever the home note), in the octave above middle C, or the
  // next one up when that is off the left of a narrow preview.
  const tonicClass = hasPiece(keyboard) ? home({...keyboard, mode: 'song', relative: false}) : null;
  let tonic: number | null = null;
  if (tonicClass !== null) { tonic = tonicClass - homeNote; if (tonic < from) tonic += 12; }
  const tonicText = tonic === null ? '' : `${fullName(pitchOf(tonic))} = ${Number(hz(tonic).toFixed(2))} Hz`;
  const rangeY = (tonic === null ? CALLOUT_Y : PIECE_Y) + 26;
  const height = range ? rangeY + 10 : rangeY - 12;
  // A frequency's nearest note at this tuning, spelled as the concert strip spells it, with the cents off it.
  const nearest = (frequency: number) => {
    const midi = 69 + 12 * Math.log2(frequency / keyboard.a4);
    const note = Math.round(midi), cents = Math.round((midi - note) * 100);
    const name = fullName(note);
    return cents ? `${name} ${cents > 0 ? '+' : '−'}${Math.abs(cents)}¢` : name;
  };
  const end = (frequency: number) => `${formatHz(frequency)} · ${nearest(frequency)}`;
  const ends = range && {lowest: end(range.lowestHz), highest: end(highestHz(range.lowestHz, range.octaves))};
  const highlight = (offset: number) => offset === a4 ? TUNING_COLOR : offset === tonic ? PIECE : null;
  // A dashed line from the note's highlighted column in the strip to a rounded label below.
  const callout = (offset: number, text: string, y: number, stroke: string) => {
    const w = text.length * SMALL * 0.6 + 14;
    const left = Math.min(width - 4 - w, Math.max(4, x(offset) - w / 2));
    return <g>
      <line x1={x(offset)} x2={x(offset)} y1={STRIP_END} y2={y - 6} stroke={stroke} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="2 2"/>
      <rect x={left} y={y - 6} width={w} height={14} rx={7} fill="#0b1018" stroke={stroke} strokeWidth={1}/>
      <text x={left + w / 2} y={y + 4} textAnchor="middle" fill={stroke} style={{fontFamily: 'inherit', fontSize: SMALL}}>{text}</text>
    </g>;
  };
  const gutter = (text: string, y: number) => <text x={6} y={y} fill={FAINT} style={{fontFamily: 'inherit', fontSize: SMALL}}>{text}</text>;
  return (
    <div ref={frame}>
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img"
      aria-label={`Pitch line preview: ${actual} is the home note, shown in red and named ${dozenal ? '0' : 'C'}. ${a4Text}.${ends ? ` Range: ${ends.lowest} to ${ends.highest}.` : ''}${tonicText ? ` The piece's key note: ${tonicText}.` : ''}`}
      style={{display: 'block', background: '#0b1018', borderRadius: 6}}>
      <defs>
        <linearGradient id={`${id}-fade`} gradientUnits="userSpaceOnUse" x1={x(from) - 8} x2={width} y1={0} y2={0}>
          <stop offset={0} stopColor="#fff" stopOpacity={0.08}/>
          <stop offset={FADE / (width - x(from) + 8)} stopColor="#fff"/>
          <stop offset={1 - FADE / (width - x(from) + 8)} stopColor="#fff"/>
          <stop offset={1} stopColor="#fff" stopOpacity={0.08}/>
        </linearGradient>
        <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={STRIP_Y}>
          <rect x={x(from) - 8} y={0} width={width - x(from) + 8} height={STRIP_Y} fill={`url(#${id}-fade)`}/>
        </mask>
      </defs>
      {gutter('pitch line', AXIS + 2)}
      <rect x={0} y={STRIP_Y} width={width} height={STRIP_END - STRIP_Y} fill="#18212e"/>
      {gutter('concert pitch', CONCERT_Y)}
      {gutter('Hz', HZ_Y + 10)}
      <g mask={`url(#${id}-mask)`}>
      {notes.map(offset => {
        const key = pc(offset);
        const length = key === 0 ? 50 : key === 6 ? 25 : 12.5;
        return <line key={offset} x1={x(offset)} x2={x(offset)} y1={AXIS - 5 * MM} y2={AXIS - length * MM}
          stroke={color(60 + homeNote + offset)} strokeWidth={2} strokeLinecap="round"/>;
      })}
      {notes.map(offset => {
        const black = BLACK.includes(pc(offset));
        return <line key={offset} x1={x(offset)} x2={x(offset)} y1={AXIS + 4 * MM} y2={AXIS + (black ? 20 : 25) * MM}
          stroke={black ? '#555555' : '#ffffff'} strokeOpacity={black ? 0.8 : 0.5} strokeWidth={4} strokeLinecap="butt"/>;
      })}
      {/* Every key named; the black keys' names fainter, as the concert strip does. */}
      {notes.map(offset => {
        const black = BLACK.includes(pc(offset));
        return <text key={offset} x={x(offset)} y={LABEL_Y} textAnchor="middle"
          fontWeight={pc(offset) ? 400 : 700} fill={!pc(offset) ? color(60 + homeNote + offset) : black ? FAINT : MUTED}
          style={{fontFamily: 'inherit', fontSize: !pc(offset) ? NAME + 1 : NAME}}>
          {dozenal ? pitchLabel(offset, 'dozenal') : name(offset)}
        </text>;
      })}
      </g>
      {notes.map(offset => {
        const marked = highlight(offset);
        const accidental = BLACK.includes(pc(pitchOf(offset)));
        return <text key={offset} x={x(offset)} y={CONCERT_Y} textAnchor="middle"
          fill={marked ?? (accidental ? FAINT : MUTED)} fontWeight={marked ? 700 : 400} style={{fontFamily: 'inherit', fontSize: SMALL}}>
          {concertName(offset)}
        </text>;
      })}
      {notes.map(offset => {
        const marked = highlight(offset);
        // Read upwards, as a vertical axis label is, ending at the strip's top.
        return <text key={offset} transform={`translate(${x(offset) + 2} ${HZ_Y}) rotate(-90)`} textAnchor="end"
          fill={marked ?? MUTED} fontWeight={marked ? 700 : 400} style={{fontFamily: 'inherit', fontSize: SMALL}}>
          {hz(offset) < 100 ? hz(offset).toFixed(1) : Math.round(hz(offset))}
        </text>;
      })}
      {callout(a4, a4Text, CALLOUT_Y, TUNING_COLOR)}
      {tonic !== null && callout(tonic, tonicText, PIECE_Y, PIECE)}
      {ends && (() => {
        const letter = SMALL * 0.6, middle = width / 2, half = 'range'.length * letter / 2 + 8;
        const left = 6 + ends.lowest.length * letter + 8, right = width - 6 - ends.highest.length * letter - 8;
        const text = {fontFamily: 'inherit', fontSize: SMALL};
        return <g fill={RANGE}>
          <text x={6} y={rangeY + 3} style={text}>{ends.lowest}</text>
          <text x={width - 6} y={rangeY + 3} textAnchor="end" style={text}>{ends.highest}</text>
          <text x={middle} y={rangeY + 3} textAnchor="middle" fill={FAINT} style={text}>range</text>
          {/* A line from the lowest to the highest, broken by its name, where there is room. */}
          {middle - half > left && <line x1={left} x2={middle - half} y1={rangeY} y2={rangeY} stroke={FAINT}/>}
          {right > middle + half && <line x1={middle + half} x2={right} y1={rangeY} y2={rangeY} stroke={FAINT}/>}
        </g>;
      })()}
    </svg>
    </div>
  );
}
