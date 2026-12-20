import {useCallback, useEffect, useState} from 'react';
import {toaster} from '../components/chakra-ui/toaster.tsx';
import {NoHeadsetError} from '../thereminVoice/presets.ts';
import type {PresetInfo, PresetStore} from '../thereminVoice/presets.ts';

// What PresetManager (an editor's presets) needs besides the panel itself.

const REFRESH_MS = 5000;

export const notify = (title: string, type: 'success' | 'error' | 'info' = 'success') =>
  toaster.create({title, type, duration: type === 'error' ? 6000 : 2500});

/**
 * Keeps a store's list current: read now, then every few seconds while the page is visible, so a
 * change made from elsewhere (the menu, or the other place the files are reached from) shows up.
 */
export function usePresetList(store: PresetStore<unknown> | null) {
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [unreachable, setUnreachable] = useState('');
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

  return {presets, setPresets, unreachable, refresh};
}
