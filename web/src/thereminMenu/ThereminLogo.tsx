import logo from '../assets/theremin-logo.svg';

// The Theremin wordmark: joined-up lettering (Playwrite GB J Light, as outlines) with the h's stem carried up
// like the antenna, a held note running into the t and another leaving the n, each point in the colour of its
// pitch. The file is the store artwork's ("script logo spectrum-blue", owner's choice, 2026-12-29), cropped
// to the line. An image rather than inline SVG, as its notes are made of some 900 circles.

const WIDTH = 918;
const HEIGHT = 170;

export function ThereminLogo({height = 60}: {height?: number}) {
  return <img src={logo} alt="Theremin" width={Math.round(height * WIDTH / HEIGHT)} height={height} style={{maxWidth: '100%'}}/>;
}
