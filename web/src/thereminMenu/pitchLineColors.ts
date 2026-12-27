import {antennaRgb, css} from '../visualizer/color.ts';
import {home, tuningShift, type Keyboard} from '../thereminVoice/guide/keyboard.ts';

/** A4, the tuning note: its callout on the pitch line preview and the Tuning dial's handle. */
export const TUNING_COLOR = '#fbbf24';

/** A note's (MIDI number's) colour on the pitch line: the headset's, its wheel starting at the home note above middle C. */
export function pitchColor(keyboard: Keyboard, pitch: number) {
  const hz = (note: number) => 440 * 2 ** ((note + tuningShift(keyboard.a4) - 69) / 12);
  return css(antennaRgb(hz(pitch), hz(60 + home(keyboard))));
}

/** The home note's red. */
export const homeColor = (keyboard: Keyboard) => pitchColor(keyboard, 60 + home(keyboard));
