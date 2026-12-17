import {Dropdown} from '../components/Dropdown.tsx';
import {useEffect, useRef, useState} from 'react';

/**
 * What a preset holds. A "string" preset is one string's own model (what it is made of, how it is
 * plucked, its end on the bridge), which any string can be given; an "app" preset is the rest of the instrument as the page has it
 * (the tuning system, how many strings and their tunings, the pad range, the strum pattern); a
 * "full" preset is both. Applying one leaves the other part as it is.
 */
export type PresetKind = 'full' | 'string' | 'app';
export const PRESET_KINDS: {id: PresetKind; label: string}[] = [{id: 'full', label: 'full'}, {id: 'string', label: 'string model'}, {id: 'app', label: 'app'}];
/** A preset's state as the page gives it: the model's values where the kind has them, and the playing settings that belong to the kind. */
export type InstrumentState = {kind: PresetKind; values?: Record<string, number>; play: Record<string, unknown>};
type StoredPreset = InstrumentState & {id: string; name: string};

const PRESETS_KEY = 'sitarString.presets.v1';
const FILE_FORMAT = 'musicality.sitarString.presets';
const MAX_PRESETS = 200, MAX_NAME = 60, MAX_FILE_BYTES = 2_000_000;

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const cleanName = (name: unknown) => (typeof name === 'string' ? name : '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
/** `name`, or `name 2`, `name 3`, ... when others have it. */
const freeName = (name: string, taken: string[]) => {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) if (!taken.includes(`${name} ${n}`)) return `${name} ${n}`;
};

/**
 * The user's presets, kept in this browser. `normalize` is the page's own reading of a state from
 * outside (storage or a file): it returns the state with every value checked and clamped, or null
 * when it is not one. Nothing from a file is used without passing through it.
 */
export function PresetBar({capture, apply, normalize, onList}: {
  capture: (kind: PresetKind) => InstrumentState;
  apply: (state: InstrumentState) => void;
  normalize: (raw: unknown) => InstrumentState | null;
  /** Told the string presets whenever the list changes, for the page to offer them to each string. */
  onList?: (strings: {name: string; values: Record<string, number>}[]) => void;
}) {
  const read = (list: unknown): StoredPreset[] => {
    if (!Array.isArray(list)) return [];
    const presets: StoredPreset[] = [];
    for (const item of list.slice(0, MAX_PRESETS)) {
      const state = normalize(item), name = cleanName((item as {name?: unknown} | null)?.name);
      if (state && name) presets.push({...state, id: newId(), name: freeName(name, presets.map(p => p.name))});
    }
    return presets;
  };
  const [presets, setPresets] = useState<StoredPreset[]>(() => { try { return read(JSON.parse(window.localStorage.getItem(PRESETS_KEY) ?? '[]')); } catch { return []; } });
  const [selected, setSelected] = useState('');
  const [kind, setKind] = useState<PresetKind>('full');
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const current = presets.find(preset => preset.id === selected);
  const told = useRef(onList);
  told.current = onList;
  useEffect(() => told.current?.(presets.filter(preset => preset.kind === 'string' && preset.values).map(preset => ({name: preset.name, values: preset.values!}))), [presets]);
  const store = (next: StoredPreset[], select = selected, say = '') => {
    setPresets(next); setSelected(select); setConfirming(false); setMessage(say);
    try { window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next.map(({name, kind, values, play}) => ({name, kind, values, play})))); }
    catch { setMessage('This browser would not keep the presets; they last for this visit.'); }
  };
  const names = presets.map(preset => preset.name);
  const add = (state: InstrumentState, name: string, say: string) => {
    if (presets.length >= MAX_PRESETS) { setMessage(`${MAX_PRESETS} presets is the most.`); return; }
    const preset = {...state, id: newId(), name: freeName(name, names)};
    store([...presets, preset], preset.id, `${say} "${preset.name}".`);
  };
  const download = (list: StoredPreset[], filename: string) => {
    const body = JSON.stringify({format: FILE_FORMAT, version: 1, presets: list.map(({name, kind, values, play}) => ({name, kind, values, play}))}, null, 2);
    const url = URL.createObjectURL(new Blob([body], {type: 'application/json'}));
    const link = document.createElement('a');
    link.href = url; link.download = filename;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage(`Exported ${list.length} ${list.length === 1 ? 'preset' : 'presets'} to ${filename}.`);
  };
  const load = async (chosen: File) => {
    try {
      if (chosen.size > MAX_FILE_BYTES) throw new Error('That file is too large to be a preset file.');
      const text = await chosen.text();
      const data = (() => { try { return JSON.parse(text) as {format?: unknown; presets?: unknown} | null; } catch { return null; } })();
      if (!data || data.format !== FILE_FORMAT || !Array.isArray(data.presets)) throw new Error('That is not a sitar string preset file.');
      const room = MAX_PRESETS - presets.length;
      const read_ = read(data.presets).slice(0, room);
      if (!read_.length) throw new Error(room ? 'No preset in that file could be read.' : `${MAX_PRESETS} presets is the most.`);
      const taken = [...names];
      const added = read_.map(preset => { const name = freeName(preset.name, taken); taken.push(name); return {...preset, name}; });
      const skipped = data.presets.length - added.length;
      store([...presets, ...added], selected, `Imported ${added.length} ${added.length === 1 ? 'preset' : 'presets'}${skipped ? `; ${skipped} could not be read or did not fit` : ''}.`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'That file could not be read.');
    }
  };
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset';

  return (
    <div className="preset-bar">
      <div className="preset-list" role="group" aria-label="Your presets">
        <span className="preset-heading">yours</span>
        {presets.length === 0 && <span className="preset-none">none yet</span>}
        {presets.map(preset => (
          <button key={preset.id} type="button" className="preset-chip" aria-pressed={preset.id === selected} data-kind={preset.kind}
            title={preset.kind === 'full' ? 'The whole instrument' : preset.kind === 'string' ? 'One string\'s model: given to the selected string' : 'The app part alone; the string model stays as it is'}
            onClick={() => { apply(preset); setSelected(preset.id); setConfirming(false); setMessage(''); }}>{preset.name}{preset.kind !== 'full' && <small>{preset.kind === 'string' ? 'string' : 'app'}</small>}</button>
        ))}
      </div>
      <div className="preset-actions">
        <label className="preset-name">kind
          <Dropdown value={kind} onValueChange={choiceValue => setKind(choiceValue as PresetKind)} aria-label="What a new preset holds">
            {PRESET_KINDS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </Dropdown>
        </label>
        <button type="button" onClick={() => add(capture(kind), kind === 'full' ? 'Preset' : kind === 'string' ? 'String model' : 'App', `Saved the ${kind === 'full' ? 'instrument' : kind === 'string' ? 'string model' : 'app part'} as`)}>Save as new</button>
        <button type="button" disabled={!current} title="Replace the selected preset with the instrument as it is now"
          onClick={() => current && store(presets.map(preset => preset.id === current.id ? {...preset, ...capture(current.kind)} : preset), selected, `Saved over "${current.name}".`)}>Save over</button>
        <label className="preset-name">name
          <input key={current?.id ?? 'none'} defaultValue={current?.name ?? ''} disabled={!current} maxLength={MAX_NAME} aria-label="Name of the selected preset"
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            onBlur={event => {
              if (!current) return;
              const name = cleanName(event.currentTarget.value);
              if (!name || name === current.name) { event.currentTarget.value = current.name; return; }
              const free = freeName(name, names.filter(other => other !== current.name));
              event.currentTarget.value = free;
              store(presets.map(preset => preset.id === current.id ? {...preset, name: free} : preset), selected, `Renamed to "${free}".`);
            }}/>
        </label>
        {confirming && current
          ? <>
            <button type="button" className="preset-danger" onClick={() => store(presets.filter(preset => preset.id !== current.id), '', `Deleted "${current.name}".`)}>Delete "{current.name}" for good</button>
            <button type="button" onClick={() => setConfirming(false)}>Keep it</button>
          </>
          : <button type="button" disabled={!current} onClick={() => setConfirming(true)}>Delete</button>}
        <button type="button" disabled={!current} onClick={() => current && download([current], `sitar-string-${slug(current.name)}.json`)}>Export</button>
        <button type="button" disabled={!presets.length} onClick={() => download(presets, 'sitar-string-presets.json')}>Export all</button>
        <button type="button" onClick={() => file.current?.click()}>Import</button>
        <input ref={file} type="file" accept="application/json,.json" hidden
          onChange={event => { const chosen = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (chosen) void load(chosen); }}/>
      </div>
      {message && <div className="preset-message" role="status">{message}</div>}
    </div>
  );
}
