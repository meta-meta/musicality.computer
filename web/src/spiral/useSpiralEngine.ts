import {useEffect, useRef, useState} from 'react';
import {WebMidi} from 'webmidi';
import type {MessageEvent} from 'webmidi';
import {AudioSpectrumSource, BINS_PER_OCTAVE} from '../visualizer/audioSource.ts';
import type {AnalysisParams} from '../visualizer/audioSource.ts';
import type {FocusPlugin, VisualizerSource} from '../visualizer/frame.ts';
import {parseRatios} from '../visualizer/landmarks.ts';
import {MidiTones, ToneSource} from '../visualizer/toneSource.ts';
import {installHostTones} from '../visualizer/hostTones.ts';
import {focusPluginAvailable, loadFocusPlugin} from './focusPlugin.ts';
import {minFrequency, referenceFrequency} from './settings.ts';
import type {SpiralSettings} from './settings.ts';
import {useAppSelector} from '../redux/hooks.ts';
import {MidiStatus} from '../redux/midiReducer.ts';

export type SpiralStatus = 'off' | 'starting' | 'listening';

export type EngineOptions = {
  settings: SpiralSettings;
  running: boolean;
  frozen: boolean;
  onStatus: (status: SpiralStatus, error?: string) => void;
};

const params = (settings: SpiralSettings, focus?: FocusPlugin): AnalysisParams => ({
  fftSize: settings.fftSize,
  minFrequency: minFrequency(settings),
  octaves: settings.octaves,
  toleranceHz: settings.toleranceHz,
  focus,
});

const toneFrequencies = (settings: SpiralSettings) =>
  parseRatios(settings.toneRatios).map(ratio => referenceFrequency(settings) * ratio.numerator / ratio.denominator);

/**
 * The page's sources: one audio source (microphone or test tone) with the focus plugin
 * when this build has it, held MIDI notes, and tones pushed in by a host. Device handles stay out of React state.
 */
export function useSpiralSources({settings, running, frozen, onStatus}: EngineOptions) {
  const audio = useRef<AudioSpectrumSource>();
  if (!audio.current) audio.current = new AudioSpectrumSource(params(settings));
  const notes = useRef<ToneSource>();
  if (!notes.current) notes.current = new ToneSource();
  const sources = useRef<VisualizerSource[]>();
  // Tones a host pushes in through window.xrTones (MusicalityVR's theremin, on its web panel).
  const host = useRef<ToneSource>();
  if (!host.current) host.current = new ToneSource();
  if (!sources.current) sources.current = [audio.current, notes.current, host.current];
  const rangeDb = useRef(settings.rangeDb);
  rangeDb.current = settings.rangeDb;
  useEffect(() => installHostTones(host.current!, () => rangeDb.current), []);
  const statusCallback = useRef(onStatus);
  statusCallback.current = onStatus;

  const [focus, setFocus] = useState<FocusPlugin>();
  useEffect(() => {
    let cancelled = false;
    if (focusPluginAvailable) void loadFocusPlugin().then(plugin => !cancelled && setFocus(plugin), () => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    audio.current!.configure(params(settings, focus));
    const grid = {
      minFrequency: minFrequency(settings),
      binsPerOctave: BINS_PER_OCTAVE,
      binCount: settings.octaves * BINS_PER_OCTAVE + 1,
    };
    notes.current!.configure(grid);
    host.current!.configure(grid);
  }, [settings, focus]);

  useEffect(() => {
    audio.current!.setTone({frequencies: toneFrequencies(settings), audible: settings.toneAudible});
  }, [settings]);

  useEffect(() => {
    audio.current!.frozen = frozen;
  }, [frozen]);

  const {source} = settings;
  useEffect(() => {
    const current = audio.current!;
    if (!running) {
      statusCallback.current('off');
      return;
    }
    let cancelled = false;
    statusCallback.current('starting');
    current.onEnded = () => statusCallback.current('off', 'The audio input ended.');
    current.start(source).then(
      started => {
        if (started && !cancelled) statusCallback.current('listening');
      },
      (reason: Error) => {
        if (!cancelled) statusCallback.current('off', reason.message);
      },
    );
    return () => {
      cancelled = true;
      current.stop();
    };
  }, [running, source]);

  // Held notes from every MIDI input, as marks at their 12-TET frequencies from A4.
  const midiReady = useAppSelector(state => state.midi.midiStatus) === MidiStatus.Enabled;
  const midiInputs = useAppSelector(state => state.midi.inputs);
  const {midi, midiBendRange, a4} = settings;
  useEffect(() => {
    const target = notes.current!;
    target.setTones([]);
    if (!midi || !midiReady || !WebMidi.enabled) return;
    const tones = new MidiTones();
    tones.bendRange = midiBendRange;
    tones.frequencyOf = note => a4 * 2 ** ((note - 69) / 12);
    const listener = (event: MessageEvent) => {
      if (tones.handle(event.message.data)) target.setTones(tones.tones());
    };
    const inputs = [...WebMidi.inputs];
    inputs.forEach(input => input.addListener('midimessage', listener));
    return () => {
      inputs.forEach(input => input.removeListener('midimessage', listener));
      target.setTones([]);
    };
  }, [midi, midiReady, midiInputs, midiBendRange, a4]);

  return {sources: sources.current, focusLoaded: Boolean(focus), midiReady, midiInputCount: midiReady ? midiInputs.length : 0};
}
