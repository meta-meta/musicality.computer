import {useEffect, useRef, useState} from 'react';
import {antennaRgb, css} from '../visualizer/color.ts';
import {PERFORMANCE, sectionColors} from './menuStyle.ts';
import {highestHz, type PitchRange} from './headset.ts';
import {noteName, pitchLabel} from '../lumatone/leadSheet/labels.ts';
import {hasPiece, home, pc, spelling, tuningShift, type Keyboard} from '../thereminVoice/guide/keyboard.ts';

// A snippet of the pitch line (MusicalityVR's ThereminFreqVizRetained, the frequency viz) for the
// settings that change it: a mark per note, coloured as the headset colours it (antennaRgb, after
// ThereminFreqVizRetained.PitchColor), longest at the home note and half as long at the tritone, over
// piano-key shading that starts from the home note as a piano's starts from C. Labels follow the
// dozenal switch, and name the home note C (or 0), as the guide does. The headset draws it along the pitch antenna; here it runs left to right, low to high.
// Below it, two strips the headset does not draw show what the settings add up to: each mark's concert
// pitch (the note that sounds, with its octave) and its frequency, with a callout at A4, the tuning note.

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
// The antenna's ends sit on a row above the pitch line.
const RANGE_Y = 10;
const AXIS = 50;
const RANGE = '#cbd5e1';
const BLACK = [1, 3, 6, 8, 10];
// The strips' names sit in a gutter on the left.
const GUTTER = 62;
// Text sizes, in the drawing's units (set as style: the site's CSS overrides SVG font-size attributes).
const NAME = 10;
const SMALL = 8.5;
const LABEL_Y = AXIS + 25 * MM + 15;
const CONCERT_Y = LABEL_Y + 15;
const HZ_Y = CONCERT_Y + 7; // The top of the frequencies, which read upwards.
const CALLOUT_Y = HZ_Y + 30;
const PIECE_Y = CALLOUT_Y + 18; // The piece's callout, on a row of its own so the two never collide.
const PIECE = sectionColors(PERFORMANCE.palette, 0, 1).accent;
const MUTED = '#9aa3ad';
const FAINT = '#6b7480';
const CALLOUT = '#fbbf24';

/** A frequency, compactly: three figures below 10 Hz, one decimal below 100, kilohertz from 1000. */
const formatHz = (hz: number) => hz < 10 ? `${Number(hz.toPrecision(3))} Hz` : hz < 100 ? `${hz.toFixed(1)} Hz`
  : hz < 1000 ? `${Math.round(hz)} Hz` : `${Number((hz / 1000).toFixed(2))} kHz`;

/** range: the antenna's lowest frequency and octaves, drawn as arrows at its two ends; null until known. */
export function PitchLinePreview({keyboard, dozenal, range = null}: {keyboard: Keyboard; dozenal: boolean; range?: PitchRange | null}) {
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
  const tuning = tuningShift(keyboard.a4);
  // As the guide's draw.ts: the colour wheel starts at the home note above middle C.
  const lowestHz = 440 * 2 ** ((60 + homeNote + tuning - 69) / 12);
  const color = (pitch: number) => css(antennaRgb(440 * 2 ** ((pitch + tuning - 69) / 12), lowestHz));
  // Named as the guide names them: relative to the home note, which is called C (the "red C"), and
  // spelled for the piece's key when there is one.
  const spelled = spelling(keyboard);
  const name = (offset: number) => spelled[pc(offset)];
  const actual = hasPiece(keyboard) ? spelling(keyboard, 0)[homeNote] : pitchLabel(homeNote, 'jazz');
  const notes = Array.from({length: to - from + 1}, (_, i) => from + i);
  const x = (offset: number) => GUTTER + (offset - from) * STEP;
  const width = x(to) + 10;
  // Each mark's sounding note (MIDI number) and frequency; the home note is the one above middle C.
  const pitchOf = (offset: number) => 60 + homeNote + offset;
  const hz = (offset: number) => keyboard.a4 * 2 ** ((pitchOf(offset) - 69) / 12);
  const concert = hasPiece(keyboard) && !dozenal ? spelling(keyboard, 0) : null;
  // With its octave only at each C (or 0), A4 and the piece's key note, so the names fit between the marks.
  const concertName = (offset: number) => {
    const pitch = pitchOf(offset);
    const octave = pc(pitch) === 0 || pitch === 69 || offset === tonic;
    if (concert) return concert[pc(pitch)] + (octave ? Math.floor(pitch / 12) - 1 : '');
    return octave ? noteName(pitch, dozenal ? 'dozenal' : 'jazz') : pitchLabel(pitch, dozenal ? 'dozenal' : 'jazz');
  };
  const a4 = 69 - 60 - homeNote; // A4's mark, always within FROM..TO.
  const a4Text = `A4 = ${Number(keyboard.a4.toFixed(2))} Hz`;
  // The piece's tonic (its key's own note, whatever the home note), in the octave above middle C, or the
  // next one up when that is off the left of a narrow preview.
  const tonicClass = hasPiece(keyboard) ? home({...keyboard, mode: 'song', relative: false}) : null;
  let tonic: number | null = null;
  if (tonicClass !== null) { tonic = tonicClass - homeNote; if (tonic < from) tonic += 12; }
  const tonicText = tonic === null ? '' : `${spelling(keyboard, 0)[tonicClass!]}${Math.floor(pitchOf(tonic) / 12) - 1} = ${Number(hz(tonic).toFixed(2))} Hz`;
  const height = (tonic === null ? CALLOUT_Y : PIECE_Y) + 14;
  // A frequency's nearest note at this tuning, spelled as the concert strip spells it, with the cents off it.
  const nearest = (frequency: number) => {
    const midi = 69 + 12 * Math.log2(frequency / keyboard.a4);
    const note = Math.round(midi), cents = Math.round((midi - note) * 100);
    const name = concert ? concert[pc(note)] + (Math.floor(note / 12) - 1) : noteName(note, dozenal ? 'dozenal' : 'jazz');
    return cents ? `${name} ${cents > 0 ? '+' : '−'}${Math.abs(cents)}¢` : name;
  };
  // The antenna's ends: the far end (lowest) and the near end (highest). In view, an end's arrow points
  // outward from its own place. Out of view, the lowest stays at the left edge and the highest at the
  // right, whichever side of the pitch line they lie, each arrow pointing the way its frequency lies.
  const ends = range && (() => {
    const offsetOf = (frequency: number) => 12 * Math.log2(frequency / hz(0));
    const end = (frequency: number, side: -1 | 1) => {
      const offset = offsetOf(frequency);
      const inView = offset >= from && offset <= to;
      return {
        text: `${formatHz(frequency)} · ${nearest(frequency)}`, side, inView, line: x(offset),
        anchor: inView ? x(offset) : side < 0 ? x(from) - 8 : x(to) + 8,
        direction: (inView ? side : offset < from ? -1 : 1) as -1 | 1,
      };
    };
    return [end(range.lowestHz, -1), end(highestHz(range.lowestHz, range.octaves), 1)];
  })();
  const arrow = (tipX: number, direction: -1 | 1) =>
    <path d={`M ${tipX} ${RANGE_Y} l ${-direction * 6} -3.5 v 7 Z`} fill={RANGE}/>;
  // An end's arrow and label, laid out from its anchor: rightwards for the lowest, leftwards for the highest.
  // Each spans its label's width plus 9 for the arrow. When the two would meet (both ends close together in
  // view), the highest moves right, as far as the edge; its dashed line still marks its place.
  const span = (text: string) => text.length * SMALL * 0.6 + 9;
  const push = ends ? Math.max(0, Math.min(width - 2 - ends[1].anchor,
    ends[0].anchor + span(ends[0].text) + 8 - (ends[1].anchor - span(ends[1].text)))) : 0;
  const antennaEnd = ({text, side, anchor: at, direction}: NonNullable<typeof ends>[number]) => {
    const anchor = side > 0 ? at + push : at;
    const w = text.length * SMALL * 0.6;
    const outward = direction === side; // The arrow is on the outer side of its label.
    const tip = outward ? anchor : anchor - side * (w + 9);
    const textX = outward ? anchor - side * 9 : anchor;
    return <g key={side}>
      {arrow(tip, direction)}
      <text x={textX} y={RANGE_Y + 3} textAnchor={side < 0 ? 'start' : 'end'} fill={RANGE} style={{fontFamily: 'inherit', fontSize: SMALL}}>{text}</text>
    </g>;
  };
  const highlight = (offset: number) => offset === a4 ? CALLOUT : offset === tonic ? PIECE : null;
  // A dashed line from the top through every strip, to a rounded label below them.
  const callout = (offset: number, text: string, y: number, stroke: string) => {
    const w = text.length * SMALL * 0.6 + 14;
    const left = Math.min(width - 4 - w, Math.max(GUTTER - 4, x(offset) - w / 2));
    return <g>
      <line x1={x(offset)} x2={x(offset)} y1={4} y2={y - 6} stroke={stroke} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="2 2"/>
      <rect x={left} y={y - 6} width={w} height={14} rx={7} fill="#0b1018" stroke={stroke} strokeWidth={1}/>
      <text x={left + w / 2} y={y + 4} textAnchor="middle" fill={stroke} style={{fontFamily: 'inherit', fontSize: SMALL}}>{text}</text>
    </g>;
  };
  const gutter = (text: string, y: number) => <text x={6} y={y} fill={FAINT} style={{fontFamily: 'inherit', fontSize: SMALL}}>{text}</text>;
  return (
    <div ref={frame}>
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img"
      aria-label={`Pitch line preview: ${actual} is the home note, shown in red and named ${dozenal ? '0' : 'C'}. ${a4Text}.${ends ? ` Lowest ${ends[0].text}; highest ${ends[1].text}.` : ''}${tonicText ? ` The piece's key note: ${tonicText}.` : ''}`}
      style={{display: 'block', background: '#0b1018', borderRadius: 6}}>
      {gutter('pitch line', AXIS + 2)}
      {ends && <g>
        {gutter('antenna', RANGE_Y + 3)}
        {/* In view, a faint line drops from an end to the pitch line. */}
        {ends.filter(end => end.inView).map(end =>
          <line key={end.side} x1={end.line} x2={end.line} y1={RANGE_Y + 4} y2={AXIS} stroke={RANGE} strokeOpacity={0.35} strokeDasharray="2 2"/>)}
        {ends.map(antennaEnd)}
      </g>}
      {gutter('concert', CONCERT_Y)}
      {gutter('Hz', HZ_Y + 10)}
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
      {/* Every key named; the black keys' names smaller and fainter, as the concert strip does. */}
      {notes.map(offset => {
        const black = BLACK.includes(pc(offset));
        return <text key={offset} x={x(offset)} y={AXIS + 25 * MM + 15} textAnchor="middle"
          fontWeight={pc(offset) ? 400 : 700} fill={!pc(offset) ? color(60 + homeNote + offset) : black ? FAINT : MUTED}
          style={{fontFamily: 'inherit', fontSize: !pc(offset) ? NAME + 1 : black ? SMALL : NAME}}>
          {dozenal ? pitchLabel(offset, 'dozenal') : name(offset)}
        </text>;
      })}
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
      {callout(a4, a4Text, CALLOUT_Y, CALLOUT)}
      {tonic !== null && callout(tonic, tonicText, PIECE_Y, PIECE)}
    </svg>
    </div>
  );
}
