import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Box, Button, Flex, HStack, Input, Stack, Text} from '@chakra-ui/react';
import {fromSettings, toSettings} from './params.ts';
import type {Values} from './params.ts';
import {macroValues, readMacros} from './macros.ts';
import type {Macro} from './macros.ts';
import {
  checkName,
  DesktopPresetStore,
  HeadsetPresetStore,
  headsetPageId,
  listenToHeadset,
  MAX_NAME_LENGTH,
  nextName,
  NoHeadsetError,
  oldBrowserPresets,
  settingsKey,
} from './presets.ts';
import type {PresetInfo, PresetStore} from './presets.ts';

const CURRENT_KEY = 'thereminVoice.currentPreset.v1';
type Current = {where: PresetStore['where']; name: string; key: string};

const readCurrent = (): Current | null => {
  try {
    const value = JSON.parse(localStorage.getItem(CURRENT_KEY) ?? 'null');
    return value && typeof value.name === 'string' && typeof value.key === 'string' ? value : null;
  } catch {
    return null;
  }
};

const REFRESH_MS = 5000;

/**
 * The headset's presets. In the headset's own panel (?panel=controls) Unity answers through the
 * page; in a desktop browser the development server reaches the same files over adb. Either way the
 * list is read again every few seconds while the page is visible, so a change made from the other
 * place shows up.
 */
function usePresetStore(inHeadset: boolean) {
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [bridge, setBridge] = useState<HeadsetPresetStore | null>(null);
  const [unreachable, setUnreachable] = useState('');
  const desktop = useMemo(() => new DesktopPresetStore(), []);
  const store: PresetStore | null = inHeadset ? bridge : desktop;

  useEffect(() => {
    if (!inHeadset) return;
    let found: HeadsetPresetStore | null = null;
    return listenToHeadset(reply => {
      const page = headsetPageId();
      if (!page) return;
      if (!found) {
        found = new HeadsetPresetStore(page, setPresets);
        setBridge(found);
      }
      found.receive(reply);
    });
  }, [inHeadset]);

  const refresh = useCallback(async () => {
    if (!store) return;
    try {
      setPresets(await store.list());
      setUnreachable('');
    } catch (failure) {
      // The headset bridge reports a pause the same way; only the desktop's errors mean "no headset".
      if (failure instanceof NoHeadsetError) {
        setPresets([]);
        setUnreachable(failure.message);
      }
    }
  }, [store]);

  useEffect(() => {
    if (!store) return;
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [store, refresh]);

  return {store, presets, setPresets, unreachable, refresh};
}

const KEY_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm_.()'];

/** A name field with its own keys: the headset's web panel takes pointer input only, no typing. */
function NameEditor({initial, confirmLabel, onConfirm, onCancel, error}: {
  initial: string; confirmLabel: string; onConfirm: (name: string) => void; onCancel: () => void; error: string;
}) {
  const [name, setName] = useState(initial);
  const [caps, setCaps] = useState(true);
  const problem = checkName(name);
  const type = (text: string) => setName(current => (current + text).slice(0, MAX_NAME_LENGTH));
  return (
    <Stack gap={2} p={2} borderWidth="1px" borderRadius="md">
      <Input size="sm" fontFamily="mono" value={name} maxLength={MAX_NAME_LENGTH} aria-label="Preset name"
        onChange={event => setName(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !problem) onConfirm(name); if (event.key === 'Escape') onCancel(); }}/>
      <Stack gap={1} className="name-keys">
        {KEY_ROWS.map(row => (
          <Flex key={row} gap={1} justifyContent="center">
            {[...row].map(key => {
              const shown = caps ? key.toUpperCase() : key;
              return <Button key={key} size="sm" variant="outline" minW={0} flex="1" px={0} fontFamily="mono" onClick={() => type(shown)}>{shown}</Button>;
            })}
          </Flex>
        ))}
        <Flex gap={1}>
          <Button size="sm" variant={caps ? 'solid' : 'outline'} flex="1" onClick={() => setCaps(on => !on)} aria-pressed={caps}>⇧ Caps</Button>
          <Button size="sm" variant="outline" flex="3" onClick={() => type(' ')}>space</Button>
          <Button size="sm" variant="outline" flex="1" onClick={() => setName(current => current.slice(0, -1))} aria-label="Backspace">⌫</Button>
          <Button size="sm" variant="outline" flex="1" onClick={() => setName('')}>Clear</Button>
        </Flex>
      </Stack>
      {(error || (name && problem)) && <Text fontSize="xs" color="red.500" role="alert">{error || problem}</Text>}
      <HStack justifyContent="flex-end">
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" colorPalette="cyan" disabled={!!problem} onClick={() => onConfirm(name)}>{confirmLabel}</Button>
      </HStack>
    </Stack>
  );
}

type Editing = {kind: 'saveAs' | 'rename'; initial: string; replace?: string} | null;
type Confirm = {kind: 'delete'} | {kind: 'reset'} | {kind: 'load'; name: string} | null;

/** A preset's contents from the current voice values and macro knobs. */
const presetOf = (values: Values, macros: Macro[]) => ({...toSettings(values), macros});

export function PresetsPanel({values, macros, onLoad, onLoadMacros, onReset, inHeadset}: {
  values: Values; macros: Macro[]; onLoad: (values: Values) => void; onLoadMacros: (macros: Macro[]) => void;
  /** Every knob back to its default. */
  onReset: () => void;
  /** The headset's own panel, where Unity answers; otherwise a desktop browser, through the dev server. */
  inHeadset: boolean;
}) {
  const {store, presets, setPresets, unreachable, refresh} = usePresetStore(inHeadset);
  const [oldPresets, setOldPresets] = useState(() => inHeadset ? [] : Object.keys(oldBrowserPresets.read()));
  const [copyNote, setCopyNote] = useState('');
  const [stored, setStored] = useState<Current | null>(readCurrent);
  const [editing, setEditing] = useState<Editing>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirmTimer = useRef(0);

  // A remembered preset counts only in the store it came from, and only while it still exists there.
  const current = stored && store && stored.where === store.where && presets.some(preset => preset.name === stored.name) ? stored : null;
  const key = useMemo(() => settingsKey(presetOf(values, macros)), [values, macros]);
  const changed = current ? current.key !== key : false;

  const remember = (next: Current | null) => {
    setStored(next);
    try {
      if (next) localStorage.setItem(CURRENT_KEY, JSON.stringify(next));
      else localStorage.removeItem(CURRENT_KEY);
    } catch {
      // Remembered for this page only.
    }
  };

  // A pending second press lapses after a few seconds.
  const ask = (next: Confirm) => {
    window.clearTimeout(confirmTimer.current);
    setConfirm(next);
    if (next) confirmTimer.current = window.setTimeout(() => setConfirm(null), 4000);
  };
  useEffect(() => () => window.clearTimeout(confirmTimer.current), []);

  const run = async (action: (store: PresetStore) => Promise<void>) => {
    if (!store) return;
    setBusy(true);
    setError('');
    try {
      await action(store);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const load = (name: string) => {
    if (changed && !(confirm?.kind === 'load' && confirm.name === name)) return ask({kind: 'load', name});
    ask(null);
    void run(async active => {
      const stored = await active.load(name);
      // A preset from before macros were saved has none: the current macros stay.
      const hasMacros = !!stored && typeof stored === 'object' && Array.isArray((stored as {macros?: unknown}).macros);
      const nextMacros = hasMacros ? readMacros((stored as {macros: unknown}).macros) : macros;
      // The macros set what they map, as the headset's knobs do, so the panel shows what sounds.
      const next = nextMacros.reduce((settings, macro) => ({...settings, ...macroValues(macro)}), fromSettings(stored));
      onLoad(next);
      if (hasMacros) onLoadMacros(nextMacros);
      remember({where: active.where, name, key: settingsKey(presetOf(next, nextMacros))});
    });
  };

  const save = () => current && void run(async active => {
    setPresets(await active.save(current.name, presetOf(values, macros), true));
    remember({...current, key});
  });

  const finishEditing = (name: string) => {
    if (!editing) return;
    if (editing.kind === 'saveAs') {
      const taken = presets.find(preset => preset.name.toLowerCase() === name.toLowerCase());
      // Saving over another preset takes a second press of the same button.
      if (taken && editing.replace !== name) return setEditing({...editing, initial: name, replace: name});
      void run(async active => {
        setPresets(await active.save(name, presetOf(values, macros), !!taken));
        remember({where: active.where, name, key});
        setEditing(null);
      });
    } else if (current) {
      void run(async active => {
        setPresets(await active.rename(current.name, name));
        remember({...current, name});
        setEditing(null);
      });
    }
  };

  const remove = () => {
    if (!current) return;
    if (confirm?.kind !== 'delete') return ask({kind: 'delete'});
    ask(null);
    void run(async active => {
      setPresets(await active.remove(current.name));
      remember(null);
    });
  };

  const reset = () => {
    if (changed && confirm?.kind !== 'reset') return ask({kind: 'reset'});
    ask(null);
    onReset();
  };

  // Copies the presets an earlier version kept in this browser; a name the headset already has stays here.
  const copyOld = () => void run(async active => {
    const entries = oldBrowserPresets.read();
    const skipped: string[] = [];
    let latest = presets;
    for (const [name, entry] of Object.entries(entries)) {
      if (latest.some(preset => preset.name.toLowerCase() === name.toLowerCase())) {
        skipped.push(name);
        continue;
      }
      latest = await active.save(name, entry.settings, false);
      setPresets(latest);
    }
    oldBrowserPresets.keep(skipped);
    setOldPresets(skipped);
    setCopyNote(skipped.length
      ? `Copied. The headset already has ${skipped.join(', ')}; ${skipped.length === 1 ? 'it stays' : 'they stay'} in this browser.`
      : 'Copied to the headset, and removed from this browser.');
  });

  if (!store) {
    return (
      <Stack gap={1} borderTopWidth="1px" pt={2}>
        <Text fontSize="sm" fontWeight="semibold">Presets</Text>
        <Text fontSize="xs" color="fg.muted">Waiting for the headset…</Text>
      </Stack>
    );
  }

  return (
    <Stack gap={2} borderTopWidth="1px" pt={2} className="theremin-presets">
      <Flex alignItems="baseline" gap={2} wrap="wrap">
        <Text fontSize="sm" fontWeight="semibold">Presets</Text>
        <Text fontSize="xs" color="fg.muted">{inHeadset ? 'stored on the headset' : 'on the headset, over adb'}</Text>
        <Box flex="1"/>
        <Text fontSize="xs" fontFamily="mono">
          {current ? current.name : 'unsaved'}{changed && <Text as="span" color="orange.400"> · changed</Text>}
        </Text>
      </Flex>

      {unreachable && (
        <HStack gap={2} wrap="wrap">
          <Text fontSize="xs" color="orange.400" role="status">{unreachable}</Text>
          <Button size="xs" variant="outline" onClick={() => void refresh()}>Try again</Button>
        </HStack>
      )}

      {presets.length > 0 ? (
        <Flex gap={1} wrap="wrap" role="list" aria-label="Presets">
          {presets.map(preset => {
            const pending = confirm?.kind === 'load' && confirm.name === preset.name;
            const selected = current?.name === preset.name;
            return (
              <Button key={preset.name} role="listitem" size="sm" disabled={busy}
                variant={selected ? 'solid' : 'outline'} colorPalette={pending ? 'orange' : selected ? 'cyan' : undefined}
                onClick={() => load(preset.name)} title={`Saved ${new Date(preset.modifiedUtc).toLocaleString()}`}>
                {pending ? `Discard changes, load ${preset.name}?` : preset.name}
              </Button>
            );
          })}
        </Flex>
      ) : !unreachable && (
        <Text fontSize="xs" color="fg.muted">No presets yet. Save as… keeps the current settings under a name.</Text>
      )}

      {!editing && (
        <HStack gap={1} wrap="wrap">
          <Button size="sm" variant="outline" disabled={busy || !!unreachable || !current || !changed} onClick={save}>Save</Button>
          <Button size="sm" variant="outline" disabled={busy || !!unreachable} onClick={() => { ask(null); setError(''); setEditing({kind: 'saveAs', initial: nextName(presets)}); }}>Save as…</Button>
          <Button size="sm" variant="outline" disabled={busy || !current} onClick={() => { ask(null); setError(''); setEditing({kind: 'rename', initial: current!.name}); }}>Rename…</Button>
          <Button size="sm" variant={confirm?.kind === 'delete' ? 'solid' : 'outline'} colorPalette={confirm?.kind === 'delete' ? 'red' : undefined}
            disabled={busy || !current} onClick={remove}>
            {confirm?.kind === 'delete' && current ? `Delete ${current.name}?` : 'Delete'}
          </Button>
          <Box flex="1"/>
          <Button size="sm" variant={confirm?.kind === 'reset' ? 'solid' : 'ghost'} colorPalette={confirm?.kind === 'reset' ? 'orange' : undefined}
            onClick={reset}>
            {confirm?.kind === 'reset' ? 'Discard changes and reset?' : 'Reset all knobs'}
          </Button>
        </HStack>
      )}

      {editing && (
        <NameEditor key={`${editing.kind}:${editing.initial}:${editing.replace ?? ''}`} initial={editing.initial} error={error}
          confirmLabel={editing.kind === 'rename' ? 'Rename' : editing.replace ? `Replace ${editing.replace}` : 'Save'}
          onConfirm={finishEditing} onCancel={() => { setEditing(null); setError(''); }}/>
      )}
      {!editing && error && <Text fontSize="xs" color="red.500" role="alert">{error}</Text>}

      {!inHeadset && !unreachable && oldPresets.length > 0 && (
        <HStack gap={2} wrap="wrap">
          <Text fontSize="xs" color="fg.muted">
            This browser still holds {oldPresets.length} preset{oldPresets.length === 1 ? '' : 's'} from before presets moved to the headset ({oldPresets.join(', ')}).
          </Text>
          <Button size="xs" variant="outline" disabled={busy} onClick={copyOld}>Copy to the headset</Button>
        </HStack>
      )}
      {copyNote && <Text fontSize="xs" color="fg.muted" role="status">{copyNote}</Text>}
    </Stack>
  );
}
