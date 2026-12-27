import {memo, useCallback, useEffect, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Box, Button, Flex, Heading, HStack, Stack, Text} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {Switch} from '../components/chakra-ui/switch.tsx';
import {Slider} from '../components/chakra-ui/slider.tsx';
import {useColorMode} from '../components/chakra-ui/color-mode.tsx';
import {Guide} from './guide/Guide.tsx';
import {useDozenalLabels} from './guide/useDozenalLabels.ts';
import {noteName} from '../lumatone/leadSheet/labels.ts';
import {ColorModeButton} from '../colorMode.tsx';
import {OutputViews, SPECTROGRAM_TOPS} from '../components/liveOutput/LiveOutput.tsx';
import {VoiceEngine} from './engine.ts';
import {hzToPitch} from './model.ts';
import {Note} from './Note.tsx';
import {midiToHz} from './params.ts';
import type {Values} from './params.ts';
import {DEFAULT_BOX, midiDetail} from './play.ts';
import type {PlaySettings} from './play.ts';
import {LiveScope, PlayPad} from './views.tsx';

/**
 * The voice editor's browser audition: the compiled DSP run in this browser, the pad that plays it and
 * pictures of its output. The headset's panel has none of it, since the theremin is played there.
 */
export const Audition = memo(function Audition({engine, setEngine, runtimeAt, sampleRate, oversampled, rolloffStart, rolloffEnd, play, setPlay}: {
  engine: VoiceEngine | null; setEngine: (engine: VoiceEngine | null) => void;
  /** The voice's settings now, as it runs with them at a sample rate. */
  runtimeAt: (sampleRate: number) => Values;
  sampleRate: number; oversampled: boolean;
  /** MIDI notes, marked on the pad. */
  rolloffStart: number; rolloffEnd: number;
  play: PlaySettings; setPlay: Dispatch<SetStateAction<PlaySettings>>;
}) {
  const [dozenal]=useDozenalLabels();
  const [drawingBox, setDrawingBox] = useState(false);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [sounding, setSounding] = useState(false);
  const sweep = useRef(0);
  const [sweeping, setSweeping] = useState(false);
  // The voice's gain: the volume antenna's input, before the shaper. The web-only output level is separate.
  const gain = play.gain;
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';

  // ---- Browser audio ----
  const running = useRef<VoiceEngine | null>(null);
  running.current = engine;
  useEffect(() => () => { void running.current?.close(); }, []);
  const stopAudio = useCallback(async () => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    const current = running.current;
    setEngine(null);
    setSounding(false);
    await current?.close();
  }, [setEngine]);
  const startAudio = async () => {
    setStarting(true);
    setEngineError('');
    try {
      await running.current?.close();
      const next = await VoiceEngine.create(runtimeAt, play.frequency, play.hold ? play.gain : 0, oversampled);
      next.setLevel(play.level);
      setEngine(next);
    } catch (error) {
      setEngine(null);
      setEngineError(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  };
  // A non-finite sample poisons the filters' state for good; start a fresh DSP with the current values.
  const restart = useRef(startAudio);
  restart.current = startAudio;
  useEffect(() => {
    if (!engine) return;
    const timer = setInterval(() => {
      if (engine.outputFinite()) return;
      clearInterval(timer);
      void restart.current().then(() =>
        setEngineError('The DSP\'s output went non-finite, so audio was restarted with the current settings.'));
    }, 500);
    return () => clearInterval(timer);
  }, [engine]);
  useEffect(() => engine?.setLevel(play.level), [engine, play.level]);
  useEffect(() => {
    engine?.setOversampled(oversampled).catch(error => setEngineError(error instanceof Error ? error.message : String(error)));
  }, [engine, oversampled]);
  useEffect(() => engine?.play(play.frequency, sounding || play.hold ? gain : 0), [engine, play.frequency, gain, sounding, play.hold]);

  const onPad = (frequency: number, gain: number, held: boolean) => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    setPlay(current => ({...current, frequency, gain}));
    setSounding(held);
  };
  // The sweep runs across the pad's sweep box, which is the audition's own and has nothing to do with
  // the DSP's pitch rolloff. It reads the box and the switches every frame, so any can change
  // mid-sweep. Looping, it runs left → right → left … (a triangle, 6 s each way) until the loop is
  // switched off, when it finishes the leg it is on, or until it is stopped or the pad is played.
  // The gain holds at the box's top; with Swell on it falls and rises between the box's top and
  // bottom, a triangle on its own 2.6 s period, so the swells drift against the 6 s pitch legs and
  // land on different notes.
  const sweepRange = useRef({box: DEFAULT_BOX, loop: false, swell: false});
  sweepRange.current = {box: play.box, loop: play.loop, swell: play.swell};
  const stopSweep = () => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    setSounding(false);
  };
  const runSweep = () => {
    cancelAnimationFrame(sweep.current);
    const seconds = 6;
    const swellSeconds = 2.6, start = performance.now();
    let began = start, backward = false;
    setSounding(true);
    setSweeping(true);
    const step = () => {
      const {box, loop, swell} = sweepRange.current;
      const t = Math.min(1, (performance.now() - began) / (seconds * 1000));
      const position = backward ? 1 - t : t;
      // Starts at the top and falls first, so a sweep begins audibly.
      const phase = ((performance.now() - start) / (swellSeconds * 1000)) % 1;
      const level = swell ? Math.abs(1 - 2 * phase) : 1;
      setPlay(current => ({...current, frequency: midiToHz(box.low + (box.high - box.low) * position), gain: box.bottom + (box.top - box.bottom) * level}));
      if (t < 1) sweep.current = requestAnimationFrame(step);
      else if (loop) {
        began += seconds * 1000;
        backward = !backward;
        sweep.current = requestAnimationFrame(step);
      } else stopSweep();
    };
    sweep.current = requestAnimationFrame(step);
  };

  const pitch = hzToPitch(play.frequency);
  // Where the DSP's pitch rolloff starts and ends, for reference; the sweep box is separate.
  const markers = [{midi: rolloffStart, label: 'rolloff start'}, {midi: rolloffEnd, label: 'rolloff end'}];

  return (
    <Stack flex="1" minW={0} p={3} pt={3} gap={3} overflowY={{lg: 'auto'}} borderRightWidth={{lg: '1px'}}>
      <Flex alignItems="flex-start" gap={2}>
        <Box flex="1">
          <Heading as="h2" size="md">Browser audition</Heading>
          <Text fontSize="xs" color="fg.muted">Web only, not part of the headset panel on the right.</Text>
        </Box>
        <Button asChild variant="outline" size="xs"><RouterLink to="/theremin/performance">Melody guide</RouterLink></Button>
        <ColorModeButton/>
      </Flex>
      <Stack gap={2}>
          <Note>Web only: runs the same DSP, compiled to WebAssembly, in this browser. The pad stands in for the antennas: pitch across, volume up. Hold to sound. The dashed box is the sweep's: draw a new one with Draw box, or drag its edges. The headset's audio is separate.</Note>
          <HStack wrap="wrap" gap={2}>
            <Button size="sm" colorPalette={engine ? 'red' : 'green'} loading={starting} onClick={() => engine ? void stopAudio() : void startAudio()}>
              {engine ? 'Stop audio' : 'Start audio'}
            </Button>
            <Button size="xs" variant={sweeping ? 'solid' : 'outline'} onClick={sweeping ? stopSweep : runSweep}>
              {sweeping ? 'Stop sweep' : play.loop ? 'Sweep the box ⇄' : 'Sweep the box →'}
            </Button>
            <Button size="xs" variant={drawingBox ? 'solid' : 'outline'} colorPalette={drawingBox ? 'cyan' : undefined}
              onClick={() => setDrawingBox(on => !on)}>
              {drawingBox ? 'Drag on the pad…' : 'Draw box'}
            </Button>
            <Switch size="sm" checked={play.loop} onCheckedChange={event => setPlay(current => ({...current, loop: event.checked}))}>Loop</Switch>
            <Switch size="sm" checked={play.swell} onCheckedChange={event => setPlay(current => ({...current, swell: event.checked}))}>Swell</Switch>
            <Switch size="sm" checked={play.hold} onCheckedChange={event => setPlay(current => ({...current, hold: event.checked}))}>Hold</Switch>
          </HStack>
          {engineError && <Text fontSize="sm" color="red.500" role="alert">{engineError}</Text>}
          <Guide engine={engine}>
          <PlayPad frequency={play.frequency} gain={gain} sounding={sounding || play.hold} markers={markers} onPlay={onPad}
            box={play.box} onBox={box => setPlay(current => ({...current, box}))} drawing={drawingBox} onDrawn={() => setDrawingBox(false)}/>
          </Guide>
          <Flex gap={4} wrap="wrap" fontSize="xs" color="fg.muted">
            <span>{play.frequency.toFixed(1)} Hz · {midiDetail(pitch,dozenal)}</span>
            <span>gain {gain.toFixed(2)}</span>
            <span>sweep box {noteName(Math.round(play.box.low), dozenal?'dozenal':'jazz')} – {noteName(Math.round(play.box.high), dozenal?'dozenal':'jazz')}, gain {play.box.bottom.toFixed(2)} – {play.box.top.toFixed(2)}</span>
            <Flex alignItems="center" gap={2} minW="12rem">
              <span>output level</span>
              <Slider flex="1" size="sm" min={0} max={1} step={0.01} value={[play.level]} aria-label={['Output level']}
                onValueChange={event => setPlay(current => ({...current, level: event.value[0]}))}/>
            </Flex>
          </Flex>
          <Note>The DSP runs at this system's audio rate, {(sampleRate / 1000).toFixed(1)} kHz; the pictures use the same rate. The theremin asks Unity for 48 kHz on the Quest, so a 48 kHz system hears the same Nyquist fade and tilt-high cap.</Note>
        </Stack>
      <Stack gap={1}>
        <Text fontSize="sm" fontWeight="semibold">Live output</Text>
        <Note>The browser's actual output{engine ? '' : ' (start audio to see it)'}: a spectrogram, newest at the right, and the waveform, triggered on a rising zero crossing. Both include the aliasing the rectifier and shaper still cause, with or without 2× oversampling (stage 2), which the computed pictures leave out; on the spectrogram it shows as lines that do not follow the note, falling while a sweep rises. Each has a row of controls as on the sitar page, kept in this browser; changing a spectrogram control clears its history.</Note>
        <OutputViews analyser={engine?.analyser ?? null} theme={theme} storageKey="thereminVoice.output.v1"
          tops={[...new Set([...SPECTROGRAM_TOPS, sampleRate / 2])]}
          scope={view => <LiveScope analyser={engine?.analyser ?? null} frequency={play.frequency} {...view}/>}/>
      </Stack>
    </Stack>
  );
});
