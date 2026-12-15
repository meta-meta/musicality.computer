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
  onChange: (hertz: number) => void;
};

export function HertzDial({label, value, min, max, valueDescription, onChange}: Props) {
  const [settings, setSettings] = usePickerSettings();
  return (
    <RatePicker
      label={label}
      kind="frequency"
      showPrecision={false}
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
}
