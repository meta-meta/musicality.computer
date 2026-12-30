import {useId} from 'react';
import {EDITOR_LETTERING, type EditorTitle} from './editorLettering.ts';
import {relit} from './menuStyle.ts';

// An editor's name drawn as the Theremin wordmark is (ThereminLogo): the same joined-up lettering, with the
// d's stem carried up like the antenna as the logo's h is, a held note leading in and another leading out.
// The logo colours each point by its pitch, its height in the word; here the heights are shades of the
// editor's own accent, so the editors can be told apart. Measures are the lettering's, and the logo's.

type Point = [number, number];
const SCALE = 60 / 170 * 0.136; // The logo's pixels to a unit in the menu, so the letters match its size.
const X_HEIGHT = -500, TOP = -1175, STEM = 70;
const VIBRATO = 235, SWING = 35;
const LEAD_IN = 920, LEAD_OUT = 1100;

// Where each name's first stroke starts and its last one ends, with a point on the way there (or on from
// there) that keeps the stroke's direction; the held notes run level from those. And the d's stem.
const JOINS: Record<EditorTitle, {start: Point; into: Point; end: Point; onward: Point; stem: number; bottom: number}> = {
  'Voice Editor': {start: [64, -482], into: [0, -482], end: [5670, -468], onward: [5740, -443], stem: 3755, bottom: 20},
  'Space Editor': {start: [88, -74], into: [30, -122], end: [6030, -468], onward: [6100, -443], stem: 4115, bottom: 390},
};

const bezier = (a: Point, b: Point, c: Point, d: Point): Point[] => Array.from({length: 41}, (_, i) => {
  const t = i / 40, u = 1 - t;
  const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
  return [at(0), at(1)];
});

/**
 * A held note from where the word's stroke stops, outwards (direction -1 or 1): the stroke settles into a
 * level line, its vibrato grows and it thins to a point.
 */
function heldNote(from: Point, onward: Point, direction: 1 | -1, length: number, radius: number) {
  const bend = 230, level = onward[1];
  const settled = from[0] + direction * bend;
  const line = bezier(from, onward, [settled - direction * 90, level], [settled, level]);
  for (let d = 8; d <= length - bend; d += 8) {
    const swell = Math.min(1, d / 420);
    line.push([settled + direction * d, level - SWING * swell * swell * (3 - 2 * swell) * Math.sin(d * 2 * Math.PI / VIBRATO)]);
  }
  const upper: string[] = [], lower: string[] = [];
  line.forEach(([x, y], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)], [bx, by] = line[Math.min(line.length - 1, i + 1)];
    const run = Math.hypot(bx - ax, by - ay) || 1;
    const along = Math.abs(x - from[0]) / length;
    const half = radius * (1 - Math.max(0, (along - 0.15) / 0.85) ** 1.4);
    const nx = -(by - ay) / run * half, ny = (bx - ax) / run * half;
    upper.push(`${(x + nx).toFixed(1)} ${(y + ny).toFixed(1)}`);
    lower.unshift(`${(x - nx).toFixed(1)} ${(y - ny).toFixed(1)}`);
  });
  return `M${[...upper, ...lower].join('L')}Z`;
}

export function EditorWordmark({title, accent}: {title: EditorTitle; accent: string}) {
  const id = useId().replace(/:/g, '');
  const {start, into, end, onward, stem, bottom} = JOINS[title];
  const left = start[0] - LEAD_IN - 10, width = end[0] + LEAD_OUT + 10 - left;
  const top = TOP - 10, height = bottom + 10 - top;
  // Low to high, as the logo's colours climb.
  const shades: [number, string][] = [[0, relit(accent, 0.5, 14)], [X_HEIGHT / 2, relit(accent, 0.66)], [X_HEIGHT, relit(accent, 0.84, -10)], [TOP, relit(accent, 0.95, -30)]];
  return (
    <svg role="img" aria-label={title} viewBox={`${left} ${top} ${width} ${height}`} width={width * SCALE} height={height * SCALE}
      style={{maxWidth: '100%'}}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={TOP}>
          {shades.map(([y, color]) => <stop key={y} offset={y / TOP} stopColor={color}/>)}
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        <path d={EDITOR_LETTERING[title]}/>
        <rect x={stem - STEM / 2} y={TOP} width={STEM} height={-TOP - 700} rx={STEM / 2}/>
        <path d={heldNote(start, into, -1, LEAD_IN, 32)}/>
        <path d={heldNote(end, onward, 1, LEAD_OUT, 31)}/>
      </g>
    </svg>
  );
}
