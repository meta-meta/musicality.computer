import {useEffect, useState} from 'react';
import RatePicker from '../components/ratePicker/RatePicker.tsx';
import {defaultPickerSettings, validatePickerSettings} from '../components/ratePicker/landmarks.ts';
import type {PickerSettings} from '../components/ratePicker/landmarks.ts';
import '../components/ratePicker/ratePicker.css';

// One landmark mapping for every frequency dial on the theremin voice page, saved apart from the
// voice's settings. The dials are the site's radial rate picker, one turn per octave.
const PICKER_KEY = 'thereminVoice.ratePicker.v1';

function readSaved(): PickerSettings {
  try {
    return validatePickerSettings(JSON.parse(localStorage.getItem(PICKER_KEY) ?? 'null'));
  } catch {
    return defaultPickerSettings('frequency');
  }
}

let shared = readSaved();
const listeners = new Set<(settings: PickerSettings) => void>();
const setShared = (settings: PickerSettings) => {
  shared = settings;
  try { localStorage.setItem(PICKER_KEY, JSON.stringify(settings)); } catch { /* applies for this visit */ }
  listeners.forEach(listener => listener(settings));
};

function usePickerSettings() {
  const [settings, setSettings] = useState(shared);
  useEffect(() => {
    listeners.add(setSettings);
    return () => { listeners.delete(setSettings); };
  }, []);
  return [settings, setShared] as const;
}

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
      onUnitChange={() => {}}
      valueDescription={valueDescription}
      rateContext={valueDescription ? <div className="spiral-dial-range">{valueDescription}</div> : undefined}
      onChange={hertz => onChange(hertz)}
    />
  );
}
