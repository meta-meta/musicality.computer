import {useEffect, useState} from 'react';
import {defaultPickerSettings, validatePickerSettings} from '../components/ratePicker/landmarks.ts';
import type {PickerSettings} from '../components/ratePicker/landmarks.ts';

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

/** The frequency dials' shared picker settings, which also place their 12 o'clock. */
export function usePickerSettings() {
  const [settings, setSettings] = useState(shared);
  useEffect(() => {
    listeners.add(setSettings);
    return () => { listeners.delete(setSettings); };
  }, []);
  return [settings, setShared] as const;
}
