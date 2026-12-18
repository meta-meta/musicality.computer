import {useEffect, useState} from 'react';
import RatePicker from '../components/ratePicker/RatePicker.tsx';
import {defaultPickerSettings, validatePickerSettings} from '../components/ratePicker/landmarks.ts';
import type {PickerSettings} from '../components/ratePicker/landmarks.ts';
import '../components/ratePicker/ratePicker.css';
import {MAX_REFERENCE_HZ, MIN_REFERENCE_HZ} from './settings.ts';

const PICKER_KEY = 'spiralSpectrogram.referencePicker.v1';

function readSaved(): PickerSettings {
  try {
    const value = JSON.parse(window.localStorage.getItem(PICKER_KEY) ?? 'null');
    const settings = validatePickerSettings(value.settings);
    return settings.landmarks === 'bpm' ? {...settings, landmarks: 'none'} : settings;
  } catch {
    return defaultPickerSettings('frequency');
  }
}

type Props = {
  /** The 1:1 reference, in Hz. */
  value: number;
  /** Tuning of A4. The dial's 12-TET grid and its twelve o'clock follow it. */
  a4: number;
  onChange: (hertz: number) => void;
  /** The dial's own settings include A4; a change there is passed on here. */
  onA4Change: (a4: number) => void;
};

/**
 * The spiral's 1:1 reference on the site's radial frequency picker. The dial's mapping and
 * landmark settings are its own, saved apart from the spiral's settings; A4 is shared.
 */
export function ReferencePicker({value, a4, onChange, onA4Change}: Props) {
  const [saved, setSaved] = useState(readSaved);
  useEffect(() => {
    try {window.localStorage.setItem(PICKER_KEY, JSON.stringify({settings: saved}));} catch { /* The mapping still applies for this visit. */ }
  }, [saved]);

  return (
    <div className="rate-picker-scope">
      <RatePicker
        label="1:1 reference"
        kind="frequency"
        showPrecision={false}
        value={value}
        min={MIN_REFERENCE_HZ}
        max={MAX_REFERENCE_HZ}
        settings={{...saved, a4Hz: a4}}
        onSettingsChange={settings => {
          if (settings.a4Hz !== a4) onA4Change(settings.a4Hz);
          setSaved(settings);
        }}
        unit="Hz"
        onChange={onChange}
      />
    </div>
  );
}
