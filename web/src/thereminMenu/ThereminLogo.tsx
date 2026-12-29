import logo from '../assets/theremin-logo.svg';

// The Theremin wordmark: one line drawn as the melody guide draws a tune, each point in the colour of
// its pitch. The file is the store artwork's ("melody low logo spectrum-blue", owner's choice, 2026-12-28),
// cropped to the line. An image rather than inline SVG, as it is made of some 2,600 circles.

const WIDTH = 757;
const HEIGHT = 166;

export function ThereminLogo({height = 60}: {height?: number}) {
  return <img src={logo} alt="Theremin" width={Math.round(height * WIDTH / HEIGHT)} height={height} style={{maxWidth: '100%'}}/>;
}
