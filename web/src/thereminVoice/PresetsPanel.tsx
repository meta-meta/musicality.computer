import {mock} from '../thereminMenu/mock.ts';
import {useEffect, useMemo, useState} from 'react';
import {Button, HStack, Text} from '@chakra-ui/react';
import {PresetManager} from '../thereminMenu/PresetManager.tsx';
import {notify, usePresetList} from '../thereminMenu/usePresetList.ts';
import {fromSettings, toSettings} from './params.ts';
import type {Values} from './params.ts';
import {atKnobs, firstKnown, macroValues, positionsOf, readKnobs, readMacros, withoutTurns} from './macros.ts';
import type {Macro} from './macros.ts';
import {
  DesktopPresetStore,
  HeadsetPresetStore,
  headsetPageId,
  listenToHeadset,
  oldBrowserPresets,
  settingsKey,
} from './presets.ts';
import type {PresetInfo, PresetStore} from './presets.ts';

// The voice editor's presets: the default voices (ThereminPresets on the headset), managed as
// PresetManager manages any editor's presets.

const CURRENT_KEY = mock ? mock.currentKey+'.voice' : 'thereminVoice.currentPreset.v1';

/**
 * The headset's presets. In the headset's own panel (?panel=controls) Unity answers through the
 * page (DevelopmentTheremin's preset requests); in a desktop browser the development server reaches
 * the same files over adb.
 */
function useVoiceStore(inHeadset: boolean, onList: (presets: PresetInfo[]) => void) {
  const [bridge, setBridge] = useState<HeadsetPresetStore | null>(null);
  const desktop = useMemo(() => new DesktopPresetStore(), []);
  useEffect(() => {
    if (mock || !inHeadset) return;
    let found: HeadsetPresetStore | null = null;
    return listenToHeadset(reply => {
      const page = headsetPageId();
      if (!page) return;
      if (!found) {
        found = new HeadsetPresetStore(page, presets => onList(presets));
        setBridge(found);
      }
      found.receive(reply);
    });
  }, [inHeadset]); // eslint-disable-line react-hooks/exhaustive-deps
  return (mock?.voice ?? (inHeadset ? bridge : desktop)) as PresetStore<unknown> | null;
}

/** The values with each macro setting what it maps. */
const turned = (values: Values, macros: Macro[]) => macros.reduce((settings, macro) => ({...settings, ...macroValues(macro)}), values);
/** A preset's contents: the voice and its macros' mappings, the same however far the knobs are turned. */
const presetOf = (values: Values, macros: Macro[]) => {
  const kept = withoutTurns(macros);
  return {...toSettings(turned(values, kept)), macros: kept};
};

export function PresetsPanel({values, macros, onLoad, onLoadMacros, onReset, inHeadset}: {
  values: Values; macros: Macro[]; onLoad: (values: Values) => void; onLoadMacros: (macros: Macro[]) => void;
  /** Every knob back to its default. */
  onReset: () => void;
  /** The headset's own panel, where Unity answers; otherwise a desktop browser, through the dev server. */
  inHeadset: boolean;
}) {
  // The headset bridge pushes lists unasked; they reach the list through this.
  const [pushed, setPushed] = useState<PresetInfo[] | null>(null);
  const store = useVoiceStore(inHeadset, setPushed);
  const list = usePresetList(store);
  const {setPresets} = list;
  useEffect(() => { if (pushed) setPresets(pushed); }, [pushed, setPresets]);
  const content = useMemo(() => presetOf(values, macros), [values, macros]);
  const contentKey = useMemo(() => settingsKey(content), [content]);

  const apply = (stored: unknown) => {
    // A preset from before macros were saved has none: the current macros stay.
    const hasMacros = !!stored && typeof stored === 'object' && Array.isArray((stored as {macros?: unknown}).macros);
    const nextMacros = hasMacros
      ? atKnobs(readMacros((stored as {macros: unknown}).macros), firstKnown(positionsOf(macros), readKnobs()))
      : macros;
    // The knobs stay where they are, and set what the preset's macros map, as on the headset.
    const next = turned(fromSettings(stored), nextMacros);
    onLoad(next);
    if (hasMacros) onLoadMacros(nextMacros);
    return settingsKey(presetOf(next, nextMacros));
  };

  // Copies the presets an earlier version kept in this browser; a name the headset already has stays here.
  const [oldPresets, setOldPresets] = useState(() => inHeadset ? [] : Object.keys(oldBrowserPresets.read()));
  const [copying, setCopying] = useState(false);
  const copyOld = async () => {
    if (!store) return;
    setCopying(true);
    try {
      const entries = oldBrowserPresets.read();
      const skipped: string[] = [];
      let latest = list.presets;
      for (const [name, entry] of Object.entries(entries)) {
        if (latest.some(preset => preset.name.toLowerCase() === name.toLowerCase())) {
          skipped.push(name);
          continue;
        }
        latest = await store.save(name, entry.settings, false);
        setPresets(latest);
      }
      oldBrowserPresets.keep(skipped);
      setOldPresets(skipped);
      notify(skipped.length
        ? `Copied. The headset already has ${skipped.join(', ')}; ${skipped.length === 1 ? 'it stays' : 'they stay'} in this browser.`
        : 'Copied to the headset, and removed from this browser.', skipped.length ? 'info' : 'success');
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : String(failure), 'error');
    } finally {
      setCopying(false);
    }
  };

  return (
    <PresetManager store={store} list={list} currentKey={CURRENT_KEY} content={content} contentKey={contentKey}
      apply={apply} onReset={onReset} resetLabel="Reset all knobs"
      source={mock ? 'Unity mock · default voices' : inHeadset ? 'Default voices, on the headset' : 'Default voices, on the headset over adb'}>
      {!inHeadset && !list.unreachable && oldPresets.length > 0 && (
        <HStack gap={2} wrap="wrap">
          <Text fontSize="xs" color="fg.muted">
            This browser still holds {oldPresets.length} preset{oldPresets.length === 1 ? '' : 's'} from before presets moved to the headset ({oldPresets.join(', ')}).
          </Text>
          <Button size="xs" variant="outline" disabled={copying} onClick={() => void copyOld()}>Copy to the headset</Button>
        </HStack>
      )}
    </PresetManager>
  );
}
