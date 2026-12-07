import {useCallback, useEffect, useMemo, useState} from 'react';
import {SpiralVisualizer} from './visualizer/SpiralVisualizer.tsx';
import {useSpiralSources} from './spiral/useSpiralEngine.ts';
import type {SpiralStatus} from './spiral/useSpiralEngine.ts';
import {loadSettings, visualizerConfig} from './spiral/settings.ts';
import type {SpiralSettings} from './spiral/settings.ts';
import {readCommand, REMOTE_VIEW, sendStatus, watchCommand, watchSettings} from './spiral/remote.ts';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';

// The spiral spectrogram's 3D view alone, filling the window, drawn side by side for a
// stereo panel: the left half of the window is the left eye's image. It has no controls,
// because page elements would land in one eye only. It uses the settings saved by /spiral
// in this browser, with these overrides from the address:
//   ?source=tone|mic   ?display=trail|particles   ?audible=1 (hear the test tone)
// It never saves settings.
//
// By itself it starts at once. With ?remote=1 it follows a controls page instead
// (/spiral?panel=controls, see spiral/remote.ts): Start, Stop, Freeze, and every settings
// change made there apply here as they happen.

function stereoSettings(): SpiralSettings {
  const saved = loadSettings();
  const query = new URLSearchParams(window.location.search);
  const source = query.get('source');
  const display = query.get('display');
  return {
    ...saved,
    source: source === 'tone' || source === 'mic' ? source : saved.source,
    // The flat view has no depth to show.
    display: display === 'trail' || display === 'particles' ? display : saved.display === 'flat' ? 'trail' : saved.display,
    toneAudible: query.has('audible') ? query.get('audible') !== '0' : saved.toneAudible,
  };
}

export default function SpiralStereoPage() {
  useTitle('Spiral spectrogram (stereo) · musicality.computer');
  const [settings, setSettings] = useState(stereoSettings);
  const [command, setCommand] = useState(() => REMOTE_VIEW ? readCommand() : {running: true, frozen: false});
  useEffect(() => {
    if (!REMOTE_VIEW) return;
    const stopSettings = watchSettings(() => setSettings(stereoSettings()));
    const stopCommand = watchCommand(setCommand);
    return () => {
      stopSettings();
      stopCommand();
    };
  }, []);

  const onStatus = useCallback((next: SpiralStatus, message?: string) => {
    if (REMOTE_VIEW) sendStatus({status: next, error: message ?? ''});
    if (message) {
      console.warn(`[spiral stereo] ${message}`);
      setCommand(current => ({...current, running: false}));
    } else if (next === 'listening') {
      console.info('[spiral stereo] listening');
    }
  }, []);

  const {sources, focusLoaded} = useSpiralSources({settings, running: command.running, frozen: command.frozen, onStatus});
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  const config = useMemo(() => visualizerConfig(settings, focusLoaded), [settings, focusLoaded]);
  // Alone, a press starts it where the browser wanted a gesture first.
  const press = REMOTE_VIEW ? undefined : () => setCommand(current => ({...current, running: true}));

  return (
    <div style={{position: 'fixed', inset: 0, zIndex: 10000}} onPointerDown={press}>
      <SpiralVisualizer sources={sources} frozen={command.frozen} theme={theme} stereo {...config}/>
    </div>
  );
}
