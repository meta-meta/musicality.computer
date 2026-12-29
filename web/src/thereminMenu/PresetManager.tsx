import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, HStack, Input, Stack, Text} from '@chakra-ui/react';
import {LuPencil, LuRotateCcw} from 'react-icons/lu';
import {PresetList} from './PresetList.tsx';
import {checkName, MAX_NAME_LENGTH, nextName} from '../thereminVoice/presets.ts';
import {notify, usePresetList} from './usePresetList.ts';
import type {PresetStore} from '../thereminVoice/presets.ts';

// An editor's presets, as the menu shows presets: a list with a × to delete each, then the loaded one
// and whether it has changed, Save “name” and Save as…, Rename… and a reset. Results show as toasts.
// The voice editor (thereminVoice/PresetsPanel) and the space editor (acoustics/SpacePresetsPanel)
// each give it their store and say what a preset holds.

type Current = {where: PresetStore['where']; name: string; key: string};

function readCurrent(key: string): Current | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value.name === 'string' && typeof value.key === 'string' ? value : null;
  } catch {
    return null;
  }
}

/**
 * A name field, as the menu's Save as: a field, the action and Cancel on one row, and what is wrong
 * with the name under it. On the headset Meta's system keyboard types into it (Unity's WebPanelKeyboard).
 */
function NameEditor({initial, confirmLabel, danger, note, onConfirm, onCancel, busy}: {
  initial: string; confirmLabel: string; danger?: boolean; note?: string; onConfirm: (name: string) => void; onCancel: () => void; busy: boolean;
}) {
  const [name, setName] = useState(initial);
  const problem = checkName(name);
  return (
    <Stack gap={2}>
      <Flex gap={2}>
        <Input size="sm" flex="1" fontFamily="mono" value={name} maxLength={MAX_NAME_LENGTH} aria-label="Preset name" autoFocus
          onChange={event => setName(event.currentTarget.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !problem) onConfirm(name); if (event.key === 'Escape') onCancel(); }}/>
        <Button size="sm" disabled={busy || !!problem} colorPalette={danger ? 'red' : undefined} onClick={() => onConfirm(name)}>{confirmLabel}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </Flex>
      {name && problem && <Text fontSize="xs" color="fg.error" role="alert">{problem}</Text>}
      {note && <Text fontSize="xs" color="fg.muted">{note}</Text>}
    </Stack>
  );
}

type Editing = {kind: 'saveAs' | 'rename'; initial: string; replace?: string} | null;

export function PresetManager({store, list, currentKey, content, contentKey, apply, onReset, resetLabel, source, children}: {
  store: PresetStore<unknown> | null;
  list: ReturnType<typeof usePresetList>;
  /** Where the loaded preset's name and contents key are remembered. */
  currentKey: string;
  /** What a save writes. */
  content: unknown;
  /** A key for content, to tell whether anything changed since the preset was loaded or saved. */
  contentKey: string;
  /** Applies a loaded preset's stored contents, unchecked; returns the key of what is now current. */
  apply: (stored: unknown) => string;
  /** Everything back to its default. */
  onReset: () => void;
  resetLabel: string;
  /** Where the presets are, as the list's title. */
  source: string;
  /** Anything more, under the buttons. */
  children?: ReactNode;
}) {
  const {presets, setPresets, unreachable, refresh} = list;
  const [stored, setStored] = useState<Current | null>(() => readCurrent(currentKey));
  const [editing, setEditing] = useState<Editing>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirmTimer = useRef(0);

  // A remembered preset counts only in the store it came from, and only while it still exists there.
  const current = stored && store && stored.where === store.where && presets.some(preset => preset.name === stored.name) ? stored : null;
  const changed = current ? current.key !== contentKey : false;

  const remember = (next: Current | null) => {
    setStored(next);
    try {
      if (next) localStorage.setItem(currentKey, JSON.stringify(next));
      else localStorage.removeItem(currentKey);
    } catch {
      // Remembered for this page only.
    }
  };

  // A pending second press of the reset lapses after a few seconds.
  const askReset = (on: boolean) => {
    window.clearTimeout(confirmTimer.current);
    setConfirmReset(on);
    if (on) confirmTimer.current = window.setTimeout(() => setConfirmReset(false), 4000);
  };
  useEffect(() => () => window.clearTimeout(confirmTimer.current), []);

  // Results show as toasts, as in the menu.
  const run = async (action: (store: PresetStore<unknown>) => Promise<void>, done?: string) => {
    if (!store) return;
    setBusy(true);
    try {
      await action(store);
      if (done) notify(done);
      return true;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : String(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Unsaved changes are confirmed on the preset's own button (PresetList's confirmLoad).
  const load = (name: string) => {
    askReset(false);
    void run(async active => {
      const key = apply(await active.load(name));
      remember({where: active.where, name, key});
    }, `Loaded “${name}”`);
  };

  const save = () => current && void run(async active => {
    setPresets(await active.save(current.name, content, true));
    remember({...current, key: contentKey});
  }, `Saved “${current.name}”`);

  const finishEditing = (name: string) => {
    if (!editing) return;
    if (editing.kind === 'saveAs') {
      const taken = presets.find(preset => preset.name.toLowerCase() === name.toLowerCase());
      // Saving over another preset takes a second press of the same button.
      if (taken && editing.replace !== name) return setEditing({...editing, initial: name, replace: name});
      void run(async active => {
        setPresets(await active.save(name, content, !!taken));
        remember({where: active.where, name, key: contentKey});
        setEditing(null);
      }, taken ? `Replaced “${name}”` : `Saved “${name}”`);
    } else if (current) {
      void run(async active => {
        setPresets(await active.rename(current.name, name));
        remember({...current, name});
        setEditing(null);
      }, `Renamed to “${name}”`);
    }
  };

  // Any preset can be deleted from its × (which asks once); deleting the loaded one leaves the settings unsaved.
  const remove = (name: string) => void run(async active => {
    setPresets(await active.remove(name));
    if (current?.name === name) remember(null);
  }, `Deleted “${name}”`);

  const markProduction = (name: string, on: boolean) => void run(async active => {
    setPresets(await active.setProduction(name, on));
  }, on ? `“${name}” will be in the production build` : `“${name}” is for development only`);

  const reset = () => {
    if (changed && !confirmReset) return askReset(true);
    askReset(false);
    onReset();
  };

  if (!store) return <Text fontSize="xs" color="fg.muted">Waiting for the headset…</Text>;

  return (
    <Stack gap={2} className="theremin-presets">
      {unreachable && (
        <HStack gap={2} wrap="wrap">
          <Text fontSize="xs" color="orange.400" role="status">{unreachable}</Text>
          <Button size="xs" variant="outline" onClick={() => void refresh()}>Try again</Button>
        </HStack>
      )}

      <PresetList title={source} presets={presets} current={current?.name} busy={busy} confirmLoad={changed}
        onLoad={load} onDelete={remove} onProduction={markProduction}
        empty={unreachable ? 'None to show.' : 'No presets yet. Save as… keeps the current settings under a name.'}/>

      <Flex alignItems="baseline" gap={2} wrap="wrap" borderTopWidth="1px" pt={3} mt={1}>
        <Text fontSize="xs" color="fg.muted">Loaded:</Text>
        <Text fontSize="xs" fontFamily="mono">
          {current ? current.name : 'none (unsaved)'}{changed && <Text as="span" color="orange.400"> · changed</Text>}
        </Text>
      </Flex>

      {!editing && (
        <Flex gap={2} wrap="wrap">
          {current && <Button size="sm" disabled={busy || !!unreachable || !changed} onClick={save}>Save “{current.name}”</Button>}
          <Button size="sm" variant={current ? 'outline' : 'solid'} disabled={busy || !!unreachable}
            onClick={() => { askReset(false); setEditing({kind: 'saveAs', initial: nextName(presets)}); }}>Save as…</Button>
          {current && <Button size="sm" variant="ghost" disabled={busy || !!unreachable}
            onClick={() => { askReset(false); setEditing({kind: 'rename', initial: current.name}); }}><LuPencil/> Rename…</Button>}
          <Box flex="1"/>
          <Button size="sm" variant={confirmReset ? 'solid' : 'ghost'} colorPalette={confirmReset ? 'orange' : undefined}
            onClick={reset}>
            <LuRotateCcw/> {confirmReset ? 'Discard changes and reset?' : resetLabel}
          </Button>
        </Flex>
      )}

      {editing && (
        <NameEditor key={`${editing.kind}:${editing.initial}:${editing.replace ?? ''}`} initial={editing.initial} busy={busy}
          confirmLabel={editing.kind === 'rename' ? 'Rename' : editing.replace ? 'Replace?' : 'Save'} danger={!!editing.replace}
          note={editing.replace ? `“${editing.replace}” exists. Press again to replace it.` : undefined}
          onConfirm={finishEditing} onCancel={() => setEditing(null)}/>
      )}

      {children}
    </Stack>
  );
}
