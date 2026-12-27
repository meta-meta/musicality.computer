import {useEffect, useState} from 'react';

/**
 * The frequency the theremin plays, or last played, in Hz; null until it has played. While the voice
 * editor is open in the headset, Unity (DevelopmentTheremin) sees the flag set here and sends a
 * `thereminNote` event with `detail: {hz}` as the pitch moves, only while the theremin sounds.
 */
export function usePlayedNote(inHeadset: boolean) {
  const [played, setPlayed] = useState<number | null>(null);
  useEffect(() => {
    if (!inHeadset) return;
    const host = window as Window & {__thereminVoiceOpen?: boolean};
    const onNote = (event: Event) => {
      const hz = (event as CustomEvent<{hz: number}>).detail?.hz;
      if (Number.isFinite(hz) && hz > 0) setPlayed(hz);
    };
    host.__thereminVoiceOpen = true;
    window.addEventListener('thereminNote', onNote);
    return () => {
      host.__thereminVoiceOpen = false;
      window.removeEventListener('thereminNote', onNote);
    };
  }, [inHeadset]);
  return played;
}
