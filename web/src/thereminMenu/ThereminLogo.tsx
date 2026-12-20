// The Theremin wordmark, after the app's logo: peach capitals with a pink glow, a slanted T whose
// bar overhangs the rest, two mauve speed lines running through the T's stem, and a double
// underline. Drawn as an SVG so it scales with the header. The site loads only JetBrains Mono's
// regular weight; the logo's heavy one is loaded here, for the pages that show it.

import '@fontsource/jetbrains-mono/latin-800.css';

const PEACH = '#ffd9ab';
const MAUVE = '#b5708f';
const GLOW = 'drop-shadow(0 0 2px #ff9cbc) drop-shadow(0 0 6px #e0679a)';

export function ThereminLogo({height = 40}: {height?: number}) {
  return (
    <svg role="img" aria-label="Theremin" viewBox="0 0 300 62" height={height} style={{filter: GLOW, overflow: 'visible'}}>
      {/* The font is set as a style, as the heading's CSS would beat SVG attributes.
          Measured from the logo, one unit to four of its pixels. The slanted T: a bar that overhangs
          the H, and a leaning stem that drops past the letters to the underline. */}
      <polygon points="19,1 109,1 106,11 16,11" fill={PEACH}/>
      <polygon points="54,11 76,11 60,54 38,54" fill={PEACH}/>
      {/* Speed lines, over the stem. */}
      <rect x="1" y="27.5" width="74" height="3.5" fill={MAUVE}/>
      <rect x="1" y="34.5" width="74" height="3.5" fill={MAUVE}/>
      <text x="79" y="46" textLength="215" lengthAdjust="spacingAndGlyphs" fill={PEACH}
        style={{fontFamily: "'JetBrains Mono', monospace", fontWeight: 800, fontSize: 44}}>HEREMIN</text>
      {/* The double underline. */}
      <rect x="75" y="52.5" width="222" height="2.6" fill={PEACH}/>
      <rect x="75" y="58.2" width="222" height="2.6" fill={PEACH}/>
    </svg>
  );
}
