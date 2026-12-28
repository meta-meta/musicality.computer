import {useEffect, useMemo, useState} from 'react';
import {mock} from '../thereminMenu/mock.ts';
import {MenuPresetStore} from '../thereminMenu/MenuPresetStore.ts';
import {PresetManager} from '../thereminMenu/PresetManager.tsx';
import {usePresetList} from '../thereminMenu/usePresetList.ts';
import {DesktopPresetStore} from '../thereminVoice/presets.ts';
import type {PresetInfo, PresetStore} from '../thereminVoice/presets.ts';
import {atKnobs, firstKnown, positionsOf, readKnobs, withoutTurns} from '../thereminVoice/macros.ts';
import {DEFAULTS, readSettings} from './model.ts';
import {withMacros} from './spaceParams.ts';
import type {AcousticsSettings} from './model.ts';

// The space editor's presets: the default spaces (AcousticsPresets on the headset), the list the
// menu's Space presets shows as Defaults, managed as the voice editor manages the default voices. In
// the headset's panel they go through the menu's own requests; in a desktop browser, through the
// development server over adb; in the Unity mock, through the mock's lists.

const CURRENT_KEY = mock ? mock.currentKey + '.space' : 'acoustics.currentPreset.v1';

/** A preset's contents: the space and its macros' mappings, the same however far the knobs are turned. */
const presetOf = (settings: AcousticsSettings) => withMacros(settings, withoutTurns(settings.macros));
/** Those contents, as readSettings checks them, for telling whether anything changed. */
const keyOf = (settings: AcousticsSettings) => JSON.stringify(readSettings(presetOf(settings)));

function useSpaceStore(inHeadset: boolean, onList: (presets: PresetInfo[]) => void) {
  const [menu, setMenu] = useState<MenuPresetStore | null>(null);
  const desktop = useMemo(() => new DesktopPresetStore('space'), []);
  useEffect(() => {
    if (mock || !inHeadset) return;
    const store = new MenuPresetStore('spaceDefault', onList);
    setMenu(store);
    return () => store.close();
  }, [inHeadset]); // eslint-disable-line react-hooks/exhaustive-deps
  return (mock?.space ?? (inHeadset ? menu : desktop)) as PresetStore<unknown> | null;
}

export function SpacePresetsPanel({settings, onLoad, inHeadset}: {
  settings: AcousticsSettings;
  onLoad: (settings: AcousticsSettings) => void;
  /** The headset's own panel; otherwise a desktop browser, through the dev server. */
  inHeadset: boolean;
}) {
  const [pushed, setPushed] = useState<PresetInfo[] | null>(null);
  const store = useSpaceStore(inHeadset, setPushed);
  const list = usePresetList(store);
  const {setPresets} = list;
  useEffect(() => { if (pushed) setPresets(pushed); }, [pushed, setPresets]);
  const contentKey = useMemo(() => keyOf(settings), [settings]);

  const apply = (stored: unknown) => {
    // The knobs stay where they are, and set what the preset's macros map.
    const read = readSettings(stored);
    const next = withMacros(read, atKnobs(read.macros, firstKnown(positionsOf(settings.macros), readKnobs())));
    onLoad(next);
    return keyOf(next);
  };

  return (
    <PresetManager store={store} list={list} currentKey={CURRENT_KEY} content={presetOf(settings)} contentKey={contentKey}
      apply={apply} onReset={() => onLoad(DEFAULTS)} resetLabel="Reset all"
      source={mock ? 'Unity mock · default spaces' : inHeadset ? 'Default spaces, on the headset' : 'Default spaces, on the headset over adb'}/>
  );
}
