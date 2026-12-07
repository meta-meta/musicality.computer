import type {Tone, ToneSource} from './toneSource.ts';

// Tones pushed into the page by a host that knows exactly what it is sounding, such as
// MusicalityVR sending its theremin's partials to a web panel. The host calls
//   window.xrTones.set(name, [frequencyHz, amplitude, frequencyHz, amplitude, ...])
// as often as it likes; amplitudes are linear, 0 to 1. Each name is one instrument, and
// its latest list replaces its previous one. An instrument that has not been heard from
// for STALE_MS is dropped, so a host that stops (or crashes) leaves nothing drawn.

const STALE_MS = 500;

declare global {
  interface Window {
    xrTones?: {set(name: string, values: ArrayLike<number>): void};
  }
}

/**
 * Exposes `window.xrTones` and draws what arrives through `target`. Amplitude becomes
 * mark thickness over `rangeDb()`: full scale is full thickness, and anything `rangeDb`
 * below it or quieter is not drawn. Returns a cleanup function.
 */
export function installHostTones(target: ToneSource, rangeDb: () => number) {
  const instruments = new Map<string, {tones: Tone[]; at: number}>();
  const publish = () => target.setTones([...instruments.values()].flatMap(instrument => instrument.tones));

  window.xrTones = {
    set(name, values) {
      const range = Math.max(1, rangeDb());
      const tones: Tone[] = [];
      for (let i = 0; i + 1 < values.length; i += 2) {
        const frequency = Number(values[i]);
        const amplitude = Number(values[i + 1]);
        if (!(frequency > 0) || !(amplitude > 0)) continue;
        const level = 1 + 20 * Math.log10(Math.min(1, amplitude)) / range;
        if (level > 0) tones.push({frequency, level});
      }
      if (tones.length) instruments.set(String(name), {tones, at: performance.now()});
      else instruments.delete(String(name));
      publish();
    },
  };

  const timer = window.setInterval(() => {
    const now = performance.now();
    let dropped = false;
    for (const [name, instrument] of instruments) {
      if (now - instrument.at > STALE_MS) dropped = instruments.delete(name) || dropped;
    }
    if (dropped) publish();
  }, STALE_MS / 2);

  return () => {
    window.clearInterval(timer);
    delete window.xrTones;
    target.setTones([]);
  };
}
