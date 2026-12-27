/* eslint-disable react-refresh/only-export-components */
import {useEffect, useState} from 'react';
import type {CSSProperties} from 'react';
import {PopoverBody, PopoverContent, PopoverRoot, PopoverTrigger} from '../../components/chakra-ui/popover.tsx';
import RatePicker from '../../components/ratePicker/RatePicker.tsx';
import {defaultPickerSettings, validatePickerSettings} from '../../components/ratePicker/landmarks.ts';
import type {PickerSettings} from '../../components/ratePicker/landmarks.ts';
import type {RateUnit} from '../../components/ratePicker/frequency.ts';
import '../../components/ratePicker/ratePicker.css';

export const TEMPO_PICKER_KEY = 'musicality.tempo-picker.v1';
const MIN_BPM = 10, MAX_BPM = 420;
type Saved = {settings: PickerSettings; unit: RateUnit};

export function readTempoPicker(storage: Pick<Storage, 'getItem'>): Saved {
  try {
    const value = JSON.parse(storage.getItem(TEMPO_PICKER_KEY) ?? 'null');
    return {settings: validatePickerSettings(value.settings), unit: value.unit === 'Hz' ? 'Hz' : 'BPM'};
  } catch {
    return {settings: defaultPickerSettings('tempo'), unit: 'BPM'};
  }
}

/**
 * A user-facing tempo dial for a fixed range: BPM only, with no mapping settings or help text. The ring is
 * linear: the whole range spreads evenly over 90% of one turn with `center` at 12 o'clock, so every 1 BPM
 * tick is drawn, equally spaced, and the ticks never change as the value moves. Pulling outward snaps to 0.1 BPM.
 * Clicking the 12 o'clock arrow or double-clicking the dial returns to `center`.
 */
function PlainTempoDial({bpm, onChange, label, min, max, center}: {bpm: number; onChange: (value: number) => void; label: string; min: number; max: number; center: number}) {
  const settings: PickerSettings = {...defaultPickerSettings('tempo'), reference: 'custom', customReferenceHz: center / 60,
    hzPerTurn: (max - min) / 60 / .9};
  return <RatePicker label={label} kind="tempo" value={bpm / 60} min={min / 60} max={max / 60} settings={settings}
    onSettingsChange={() => {}} unit="BPM" bare showPrecision={false} showOctaveButtons={false} showConfiguration={false}
    ticksInRange showDragCaption={false} maxPrecision={1} onReset={() => onChange(center)}
    onChange={hertz => onChange(Number((hertz * 60).toFixed(6)))}/>;
}

// Mounted only while the popover is open, so each opening reads the saved
// mapping even when another tempo control changed it.
function TempoDial({bpm, onChange, label, min, max}: {bpm: number; onChange: (value: number) => void; label: string; min: number; max: number}) {
  const [saved, setSaved] = useState<Saved>(() => {
    try {return readTempoPicker(window.localStorage);} catch {return {settings: defaultPickerSettings('tempo'), unit: 'BPM'};}
  });
  useEffect(() => {
    try {window.localStorage.setItem(TEMPO_PICKER_KEY, JSON.stringify(saved));} catch { /* The mapping still applies while open. */ }
  }, [saved]);
  // The picker works in hertz; practice tempo stays in BPM.
  return <RatePicker label={label} kind="tempo" value={bpm / 60} min={min / 60} max={max / 60}
    settings={saved.settings} onSettingsChange={settings => setSaved(current => ({...current, settings}))}
    unit={saved.unit} onUnitChange={unit => setSaved(current => ({...current, unit}))}
    onChange={hertz => onChange(Number((hertz * 60).toFixed(6)))}/>;
}

/** The look of a button that opens a dial. */
export const dialButtonStyle = (disabled: boolean): CSSProperties => ({minWidth: 65, padding: '2px 8px', border: '1px solid var(--chakra-colors-border)', borderRadius: 4, fontVariantNumeric: 'tabular-nums', textAlign: 'left', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1});

/**
 * min and max are in BPM; they default to the practice range, 10–420. With `plain` (the BPM at 12 o'clock),
 * the dial is the plain user-facing one for that range. `unit` names the unit inside the button, for controls with no label after it.
 */
export function PracticeTempoInput({bpm, onChange, disabled, label = 'Tempo', min = MIN_BPM, max = MAX_BPM, plain, unit}: {
  bpm: number; onChange: (value: number) => void; disabled: boolean; label?: string; min?: number; max?: number; plain?: number; unit?: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {if (disabled) setOpen(false);}, [disabled]);
  return <PopoverRoot open={open} onOpenChange={event => setOpen(event.open)} lazyMount unmountOnExit positioning={{placement: 'bottom-start'}}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={`${label}: ${Number(bpm.toFixed(3))} BPM. Open tempo dial`} data-tempo-trigger="true" disabled={disabled}
        style={dialButtonStyle(disabled)}>
        {Number(bpm.toFixed(2))}{unit && <span style={{marginLeft: 8, color: 'var(--chakra-colors-fg-muted)'}}>{unit}</span>}
      </button>
    </PopoverTrigger>
    <PopoverContent width="300px" maxWidth="calc(100vw - 16px)">
      <PopoverBody className="rate-picker-scope" maxHeight="min(80vh, 720px)" overflowY="auto">
        {plain === undefined
          ? <TempoDial bpm={bpm} onChange={onChange} label={label} min={min} max={max}/>
          : <PlainTempoDial bpm={bpm} onChange={onChange} label={label} min={min} max={max} center={plain}/>}
      </PopoverBody>
    </PopoverContent>
  </PopoverRoot>;
}
