import '@fontsource/jetbrains-mono/latin-800.css';
import {relit} from './menuStyle.ts';

// An editor's name drawn as the Theremin wordmark is (ThereminLogo): heavy capitals with a glow, a
// slanted, larger first letter with two speed lines through it, and a double underline. The colours
// come from one accent: the letters a pale shade of it, the glow the accent, the lines a deep shade.

const SIZE = 44;
const ADVANCE = 30.7; // per capital, as the Theremin wordmark spaces HEREMIN

export function EditorWordmark({text, accent, height = 40}: {text: string; accent: string; height?: number}) {
  const letters = text.toUpperCase();
  const first = letters[0];
  const rest = letters.slice(1);
  // Where the rest of the word starts: as the Theremin H does its T, just clear of the slanted letter's top.
  const start = 44;
  const length = rest.length * ADVANCE;
  const width = start + length + 6;
  const pale = relit(accent, 0.93);
  const deep = relit(accent, 0.5);
  const font = {fontFamily: "'JetBrains Mono', monospace", fontWeight: 800};
  return (
    <svg role="img" aria-label={text} viewBox={`0 0 ${width} 62`} height={height}
      style={{filter: `drop-shadow(0 0 2px ${accent}) drop-shadow(0 0 6px ${deep})`, overflow: 'visible'}}>
      {/* The font is set as a style, as the heading's CSS would beat SVG attributes. */}
      <text x={16} y={52} transform="skewX(-16)" style={{...font, fontSize: 64}} fill={pale} aria-hidden="true">{first}</text>
      {/* Speed lines, over the first letter. */}
      <rect x="1" y="27.5" width={start - 10} height="3.5" fill={deep}/>
      <rect x="1" y="34.5" width={start - 10} height="3.5" fill={deep}/>
      <text x={start} y={46} textLength={length} lengthAdjust="spacingAndGlyphs" fill={pale}
        style={{...font, fontSize: SIZE}} aria-hidden="true">{rest}</text>
      {/* The double underline. */}
      <rect x={start - 4} y="52.5" width={length + 7} height="2.6" fill={pale}/>
      <rect x={start - 4} y="58.2" width={length + 7} height="2.6" fill={pale}/>
    </svg>
  );
}
