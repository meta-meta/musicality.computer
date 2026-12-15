// Short frequency readouts for the theremin page's dials.

/** Hertz below 1 kHz, kilohertz from there, to at most four significant digits. */
export function compactHertz(hertz: number) {
  if (hertz >= 1000) {
    const k = hertz / 1000;
    return {text: String(Number(k.toPrecision(4))), unit: 'kHz', scale: 1000};
  }
  return {text: String(Number(hertz.toPrecision(4))), unit: 'Hz', scale: 1};
}
