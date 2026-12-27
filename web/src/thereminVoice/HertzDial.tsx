import {useRef} from 'react';
import RatePicker from '../components/ratePicker/RatePicker.tsx';
import {compactHertz} from './compactHertz.ts';
import {usePickerSettings} from './pickerSettings.ts';
import '../components/ratePicker/ratePicker.css';

// Every frequency dial on the theremin voice page is the site's radial rate picker, one turn per
// octave, sharing one landmark mapping (pickerSettings.ts).

type Props = {
  label: string;
  /** In Hz. */
  value: number;
  min: number;
  max: number;
  valueDescription?: string;
  /** If given, a double-click resets the dial to it, as the spiral dials do. */
  initial?: number;
  /**
   * For a range under an octave, such as a tuning reference: no ÷2 and ×2, no mapping settings, and
   * only the ticks within the range. Its own mapping, not the shared one: the reset value (or the
   * range's middle) at 12 o'clock, the range spread over 90% of a turn, and a tick every 1 Hz on the ring, snapping to 0.1 Hz and 0.01 Hz
   * as the pointer pulls outward. No caption follows the pointer while dragging; the readout shows the value.
   */
  narrow?: boolean;
  /** The handle's colour, to tie the dial to something drawn in that colour. */
  handleColor?: string;
  onChange: (hertz: number) => void;
};

export function HertzDial({label, value, min, max, valueDescription, initial, narrow = false, handleColor, onChange}: Props) {
  const [shared, setSettings] = usePickerSettings();
  const settings = narrow
    ? {...shared, reference: 'custom' as const, customReferenceHz: initial ?? Math.sqrt(min * max), landmarks: 'bpm' as const, bpmStep: 60,
      // The range spread over 90% of a turn, its ends apart at the bottom.
      turnsPerOctave: 0.9 / Math.log2(max / min)}
    : shared;
  const opened = useRef(-Infinity);
  const picker = (
    <RatePicker
      label={label}
      handleColor={handleColor}
      kind="frequency"
      showPrecision={false}
      showOctaveButtons={!narrow}
      showConfiguration={!narrow}
      ticksInRange={narrow}
      showDragCaption={!narrow}
      maxPrecision={narrow ? 2 : undefined}
      value={value}
      min={min}
      max={max}
      settings={settings}
      onSettingsChange={setSettings}
      unit="Hz"
      compact={compactHertz}
      onUnitChange={() => {}}
      valueDescription={valueDescription}
      rateContext={valueDescription ? <div className="spiral-dial-range">{valueDescription}</div> : undefined}
      onChange={hertz => onChange(hertz)}
    />
  );
  if (initial === undefined) return picker;
  // The readout opens a text field on a click, so a double-click on it opens the field and lands its
  // second click there. That field, opened by this double-click, is closed (Escape cancels it) and the
  // dial reset; a double-click in a field already open selects a word as usual.
  return (
    <div title={`Double-click to reset to ${initial} Hz.`}
      onClickCapture={event => {
        if ((event.target as Element).closest('.frequency-readout')) opened.current = event.timeStamp;
      }}
      onDoubleClick={event => {
        const target = event.target;
        if (target instanceof HTMLInputElement) {
          if (event.timeStamp - opened.current > 600) return;
          target.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        }
        onChange(initial);
      }}>{picker}</div>
  );
}
