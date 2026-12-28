import {useId} from 'react';
import {relit} from './menuStyle.ts';

// An editor's name drawn as the Theremin wordmark is (ThereminLogo): one rounded line, as the melody guide
// draws a tune, with a held note leading in and another leading out, both with vibrato and fading at their
// ends. The logo colours each point by its pitch, its height in the word; here the heights are shades of the
// editor's own accent, so the editors can be told apart. The letters' measures are the logo's.

const X_HEIGHT = 40, BASE = 100, ASCENDER = -50, DESCENDER = 134;
const STROKE = 9.4;
const GAP = 18;
const SPACE = 36;
const TAIL = 92;
const SCALE = 60 / 163; // The logo's pixels to a unit in the menu, so the letters match its size.

type Glyph = {width: number; path: (x: number) => string; dot?: [number, number]};
const ring = (x: number) => `M${x + 58},70a29,29 0 1 0 -58,0a29,29 0 1 0 58,0`;
const stem = (x: number, top = X_HEIGHT, bottom = BASE) => `M${x},${top}V${bottom}`;
const GLYPHS: Record<string, Glyph> = {
  a: {width: 58, path: x => ring(x) + stem(x + 58)},
  c: {width: 50, path: x => `M${x + 49.5},49.5a29,29 0 1 0 0,41`},
  d: {width: 58, path: x => ring(x) + stem(x + 58, ASCENDER), dot: [58, ASCENDER]},
  e: {width: 58, path: x => `M${x},70H${x + 58}a29,29 0 1 0 -8.5,20.5`},
  i: {width: 0, path: x => stem(x), dot: [0, 18]},
  o: {width: 58, path: ring},
  p: {width: 58, path: x => ring(x) + stem(x, X_HEIGHT, DESCENDER)},
  r: {width: 27, path: x => stem(x) + `M${x},61a21,21 0 0 1 21,-21h6`},
  s: {width: 42, path: x => `M${x},100H${x + 27}a15,15 0 0 0 0,-30H${x + 15}a15,15 0 0 1 0,-30H${x + 40}`},
  t: {width: 39, path: x => `M${x},40h39M${x + 16},10V84a16,16 0 0 0 16,16h7`},
  v: {width: 50, path: x => `M${x},40L${x + 25},100L${x + 50},40`},
};

/** A held note from the word's edge at x outwards (direction -1 or 1), at height y: its vibrato grows and its line thins. */
function tail(x: number, y: number, direction: 1 | -1) {
  const upper: string[] = [], lower: string[] = [];
  for (let d = 0; d <= TAIL; d++) {
    const swell = Math.min(1, Math.max(0, (d - 12) / 40));
    const at = y + 5.5 * swell * Math.sin((d - 12) * 2 * Math.PI / 30);
    const half = STROKE / 2 - 2 * d / TAIL;
    const px = (x + direction * d).toFixed(1);
    upper.push(`${px},${(at - half).toFixed(1)}`);
    lower.unshift(`${px},${(at + half).toFixed(1)}`);
  }
  return `M${[...upper, ...lower].join('L')}Z`;
}

export function EditorWordmark({text, accent}: {text: string; accent: string}) {
  const id = useId().replace(/:/g, '');
  const letters = [...text.toLowerCase()];
  let x = 0;
  const strokes: string[] = [];
  const dots: [number, number][] = [];
  for (const letter of letters) {
    const glyph = GLYPHS[letter];
    if (!glyph) {
      x += SPACE - GAP;
      continue;
    }
    strokes.push(glyph.path(x));
    if (glyph.dot) dots.push([x + glyph.dot[0], glyph.dot[1]]);
    x += glyph.width + GAP;
  }
  const end = x - GAP;
  const left = -TAIL - STROKE, width = end + 2 * (TAIL + STROKE);
  const top = ASCENDER - 7, height = (letters.includes('p') ? DESCENDER : BASE) + STROKE / 2 + 1 - top;
  // Low to high, as the logo's colours climb.
  const shades: [number, string][] = [[BASE, relit(accent, 0.5, 14)], [70, relit(accent, 0.66)], [X_HEIGHT, relit(accent, 0.84, -10)], [ASCENDER, relit(accent, 0.95, -30)]];
  const fade = TAIL / width;
  return (
    <svg role="img" aria-label={text} viewBox={`${left} ${top} ${width} ${height}`} width={width * SCALE} height={height * SCALE}
      style={{maxWidth: '100%'}}>
      <defs>
        <linearGradient id={`${id}c`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={BASE} y2={ASCENDER}>
          {shades.map(([y, color]) => <stop key={y} offset={(BASE - y) / (BASE - ASCENDER)} stopColor={color}/>)}
        </linearGradient>
        <linearGradient id={`${id}f`} gradientUnits="userSpaceOnUse" x1={left} x2={left + width} y1="0" y2="0">
          <stop offset="0" stopColor="#000"/><stop offset={fade} stopColor="#fff"/>
          <stop offset={1 - fade} stopColor="#fff"/><stop offset="1" stopColor="#000"/>
        </linearGradient>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x={left} y={top} width={width} height={height}>
          <rect x={left} y={top} width={width} height={height} fill={`url(#${id}f)`}/>
        </mask>
      </defs>
      <g mask={`url(#${id}m)`} fill={`url(#${id}c)`}>
        <path d={strokes.join('')} fill="none" stroke={`url(#${id}c)`} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round"/>
        {/* The s starts on the baseline, so its note comes in there. */}
        <path d={tail(0, letters[0] === 's' ? BASE : X_HEIGHT, -1)}/>
        <path d={tail(end, X_HEIGHT, 1)}/>
        {dots.map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="6.5"/>)}
      </g>
    </svg>
  );
}
