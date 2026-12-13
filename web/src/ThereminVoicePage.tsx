import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Grid, Heading, HStack, Link, Stack, Text, Textarea} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {IoChevronDown, IoChevronForward} from 'react-icons/io5';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Slider} from './components/chakra-ui/slider.tsx';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';
import {css, tonneggRgb} from './visualizer/color.ts';
import type {Theme} from './visualizer/frame.ts';
import {noteName} from './lumatone/leadSheet/labels.ts';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {HertzDial} from './thereminVoice/HertzDial.tsx';
import './thereminVoice/thereminVoice.css';
import {
  clampValue,
  defaultValues,
  fromSettings,
  hzToMidi,
  loadValues,
  midiToHz,
  nameOf,
  PARAMS,
  runtimeValues,
  saveValues,
  sendCommand,
  SHAPE_MIX_FADE,
  SHAPE_MIX_FADE_ID,
  toSettings,
  valuePerTurn,
  ID,
} from './thereminVoice/params.ts';
import type {Audition, Values, VoiceParam} from './thereminVoice/params.ts';
import {cycle, effectiveMix, harmonicCutoff, hzToPitch, nyquistFadeBounds, partials, peakOf, rectify, waveshape} from './thereminVoice/model.ts';
import type {Voice} from './thereminVoice/model.ts';
import {CyclePlot, LiveScope, PartialBars, PlayPad, ResponsePlot, TimbreChip, TransferPlot} from './thereminVoice/views.tsx';
import {VoiceEngine} from './thereminVoice/engine.ts';
import {ColorModeButton} from './colorMode.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';

// The headset's controls panel in MusicalityVR's XR-Platform scene is 640 × 1188 pixels
// (SpatialWebViewWindow.pixelResolution on fishnet-multiplayer-2026), so the right column is that wide.
const PANEL_WIDTH = '640px';

// The development theremin's Faust voice (thereminSquareOctFifth), laid out in signal order: each
// stage's controls sit beside a picture of what that stage does to a steady note at the play pad's
// pitch and volume. The page can also run the compiled DSP in the browser. The knob values are saved
// in localStorage in DevelopmentTheremin's snapshot format, for the headset to read; the play
// settings are the page's own. Stage descriptions follow FaustDsp/Theremin.md in MusicalityVR.

const paramById = (id: number) => id === SHAPE_MIX_FADE_ID ? SHAPE_MIX_FADE : PARAMS[id];

type Stage = {
  id: string;
  emoji: string;
  title: string;
  step: number;
  about: string;
  groups: {title?: string; ids: number[]; note?: string}[];
};

const STAGES: Stage[] = [
  {
    id: 'bank', emoji: '🎼', title: '1 · Oscillator bank', step: 0,
    about: '32 sine partials at whole-number multiples of the played frequency, summed to mono. Each is weighted by the pulse-wave coefficient for the duty cycle, then by the pitch rolloff and the Nyquist fade.',
    groups: [
      {title: 'Pulse', ids: [ID.duty, ID.absolute], note: 'At 25% duty every fourth harmonic vanishes; at 50%, every even one (a square wave). Absolute amplitudes drops the coefficients\' signs: same magnitudes, partials that were inverted now in phase.'},
      {title: 'Phase', ids: [ID.dispersion, ID.oddOffset, ID.evenOffset], note: 'Dispersion delays higher partials more, along a quadratic curve. Odd offset turns harmonics 1, 3, 5…, the fundamental included; even offset turns 2, 4, 6…. Each is in radians of the fundamental\'s cycle and harmonic n gets n × the offset, so each family shifts in time as a unit: equal offsets move the whole wave and change nothing heard; the difference between them moves one family against the other. At 50% duty there is no even family. None of these changes the spectrum\'s magnitudes, but they move where peaks line up, which matters once the sum is rectified or saturated.'},
      {title: 'Pitch rolloff', ids: [ID.rolloffAmount, ID.rolloffStart, ID.rolloffEnd, ID.minHarmonics, ID.sharpness], note: 'Between the start and end notes a soft cutoff moves from harmonic 32 toward "min harmonics", by the amount set; a partial at the cutoff gets half its level, and sharpness sets how fast its neighbours fall away. The same start and end notes bound the shaper\'s mix fade.'},
      {title: 'Nyquist fade', ids: [ID.fadeStart, ID.fadeEnd], note: 'Fades each oscillator as its frequency approaches half the sample rate, even the fundamental: 9–11.76 kHz at 24 kHz, 18–23.52 kHz at 48 kHz with the defaults.'},
    ],
  },
  {
    id: 'rectify', emoji: '🪞', title: '2 · Rectify', step: 2,
    about: 'Blends the sum toward a rounded absolute value, folding the negative half up; this can bring out the octave. Softness rounds the bend at zero. It has its own blend and stays active when the shaper\'s mix is 0.',
    groups: [{ids: [ID.rectification, ID.softness]}],
  },
  {
    id: 'shape', emoji: '🔥', title: '3 · Waveshape', step: 4,
    about: 'A dry path and a saturated one, tanh(drive·(x + bias)) − tanh(drive·bias), blended by mix. Drive sets how hard peaks saturate, bias makes the halves differ. Antenna gain comes before this stage, so the volume hand changes tone as well as level.',
    groups: [{ids: [ID.drive, ID.bias, ID.mix, SHAPE_MIX_FADE_ID], note: 'Unity, not Faust, sends the mix: base × (1 − fade × progress), where progress runs 0 to 1 between the pitch rolloff start and end notes. With fade 0 the base mix holds everywhere.'}],
  },
  {
    id: 'tone', emoji: '🎛️', title: '4 · Tilt and low-pass', step: 7,
    about: 'A fourth-order spectral tilt across the band from tilt low to tilt high, then a two-pole low-pass. Unity holds tilt high below 40% of the output sample rate: at 16 kHz the tilt produced non-finite samples at 24 kHz.',
    groups: [{ids: [ID.tilt, ID.tiltLow, ID.tiltHigh, ID.cutoff]}],
  },
];

const OPEN_KEY = 'thereminVoice.openSections.v2';
const PLAY_KEY = 'thereminVoice.play.v1';
const SECTION_LIGHTNESS: Record<Theme, number> = {dark: 0.72, light: 0.45};
const sectionColor = (step: number, theme: Theme) => {
  const lightness = SECTION_LIGHTNESS[theme];
  return css(tonneggRgb(step / 12, 0, [lightness, lightness]));
};

function readJson<T extends object>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' ? {...fallback, ...value} : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* applies for this visit */ }
};

type PlaySettings = {frequency: number; gain: number; sampleRate: number; level: number; hold: boolean; loop: boolean; swell: boolean};
const DEFAULT_PLAY: PlaySettings = {frequency: 110, gain: 0.5, sampleRate: 48000, level: 0.25, hold: false, loop: false, swell: false};

type SectionProps = {id: string; emoji: string; title: string; color: string; open: boolean; onToggle: () => void; summary?: string; children?: ReactNode};

function Section({id, emoji, title, color, open, onToggle, summary, children}: SectionProps) {
  return (
    <Stack gap={2} borderTopWidth="1px" pt={2}>
      <Heading as="h2" size="sm" color={color}>
        <Flex as="button" w="full" alignItems="center" gap={2} py={1} textAlign="left" cursor="pointer"
          aria-expanded={open} aria-controls={`theremin-section-${id}`} onClick={onToggle}>
          <span aria-hidden="true">{emoji}</span>
          <Box flex="1">{title}</Box>
          {!open && summary && <Text as="span" fontSize="xs" fontWeight="normal" color="fg.muted">{summary}</Text>}
          {open ? <IoChevronDown aria-hidden="true"/> : <IoChevronForward aria-hidden="true"/>}
        </Flex>
      </Heading>
      {open && (
        <Box id={`theremin-section-${id}`} pl={3} pb={1} borderLeftWidth="2px" borderLeftColor={color}>
          {children}
        </Box>
      )}
    </Stack>
  );
}

const midiDetail = (midi: number) => `MIDI ${midi.toFixed(1)} · ${noteName(Math.round(midi), 'jazz')}`;

function Control({param, value, onChange}: {param: VoiceParam; value: number; onChange: (value: number) => void}) {
  const label = nameOf(param);
  switch (param.kind) {
    case 'switch':
      return (
        <Box className="theremin-switch">
          <Switch size="sm" checked={value >= 0.5} onCheckedChange={event => onChange(event.checked ? 1 : 0)}>{label}</Switch>
        </Box>
      );
    case 'hertz':
      return <HertzDial label={label} value={value} min={param.min} max={param.max} valueDescription={param.note} onChange={onChange}/>;
    case 'midi':
      // Stored as a MIDI note number, as the DSP takes it; turned on the pitch dial at A4 = 440 Hz.
      return <HertzDial label={label} value={Number(midiToHz(value).toFixed(2))} min={midiToHz(param.min)} max={midiToHz(param.max)}
        valueDescription={midiDetail(value)} onChange={hertz => onChange(hzToMidi(hertz))}/>;
    default:
      return <SpiralDial label={label} value={value} min={param.min} max={param.max} initial={param.initial} perTurn={valuePerTurn(param)} onChange={onChange}/>;
  }
}

function Controls({ids, values, set}: {ids: number[]; values: Values; set: (id: number, value: number) => void}) {
  return (
    <Grid className="theremin-grid" gap={3}>
      {ids.map(id => {
        const param = paramById(id);
        return (
          <Box key={id} className={param.kind === 'switch' ? 'theremin-cell theremin-cell-wide' : 'theremin-cell'}>
            <Control param={param} value={values[id]} onChange={value => set(id, value)}/>
          </Box>
        );
      })}
    </Grid>
  );
}

const Note = ({children}: {children: ReactNode}) => <Text fontSize="xs" color="fg.muted" lineHeight="1.5">{children}</Text>;

/** Text that folds away (height and opacity) while the oscillator bank is pinned. */
const Collapsible = ({children}: {children: ReactNode}) => <div className="collapsible"><div>{children}</div></div>;

const changedCount = (values: Values, ids: number[]) =>
  ids.filter(id => Math.abs(values[id] - paramById(id).initial) > 1e-9).length;

export default function ThereminVoicePage() {
  useTitle('Theremin voice · musicality.computer');
  const [values, setValues] = useState(loadValues);
  const [open, setOpen] = useState<string[]>(() => readJson(OPEN_KEY, {list: ['bank', 'rectify', 'shape', 'tone', 'output']}).list);
  const [play, setPlay] = useState<PlaySettings>(() => readJson(PLAY_KEY, DEFAULT_PLAY));
  const [engine, setEngine] = useState<VoiceEngine | null>(null);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [sounding, setSounding] = useState(false);
  const [audition, setAudition] = useState<Audition>('off');
  const [snapshotText, setSnapshotText] = useState('');
  const [snapshotError, setSnapshotError] = useState('');
  const sweep = useRef(0);
  const [sweeping, setSweeping] = useState(false);
  // While a sweep runs with Swell on, the voice's gain (the volume antenna's input, before the shaper)
  // is the pad's gain scaled by this envelope; 1 otherwise. The web-only output level is not touched.
  const [envelope, setEnvelope] = useState(1);
  const gain = play.gain * envelope;
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';

  // Pinned when a marker just above the bank has scrolled out of the panel column, or out of the
  // window when the columns stack and the page itself scrolls.
  const panelRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  // The Output section is pinned to the bottom of the panel until it scrolls into its own place; a
  // marker just after it tells when it is pinned, and its note folds away while it is.
  const outputEndRef = useRef<HTMLDivElement>(null);
  const outputNoteRef = useRef<HTMLDivElement>(null);
  const [outputStuck, setOutputStuck] = useState(false);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    // Measured on scroll rather than with an IntersectionObserver so the two thresholds can differ:
    // it pins once the marker is 24 px above the top and unpins only when the marker is back in
    // view, so the block folding (which shortens the page) cannot flip the state back and forth.
    const update = () => {
      const sentinel = sentinelRef.current;
      if (!sentinel) return setStuck(false);
      const scrolls = ['auto', 'scroll'].includes(getComputedStyle(panel).overflowY);
      const top = scrolls ? panel.getBoundingClientRect().top : 0;
      const y = sentinel.getBoundingClientRect().top - top;
      setStuck(current => current ? y < 0 : y < -24);
      const end = outputEndRef.current;
      if (!end) return setOutputStuck(false);
      const bottom = scrolls ? panel.getBoundingClientRect().bottom : window.innerHeight;
      const below = end.getBoundingClientRect().top - bottom;
      // Folding the note moves the marker up by the note's height, so unpin only once the unfolded
      // section would fit: otherwise unfolding would push it below the edge and pin it again.
      const folded = outputNoteRef.current?.scrollHeight ?? 0;
      setOutputStuck(current => current ? below > -folded : below > 4);
    };
    update();
    panel.addEventListener('scroll', update, {passive: true});
    window.addEventListener('scroll', update, {passive: true});
    window.addEventListener('resize', update);
    return () => {
      panel.removeEventListener('scroll', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  useEffect(() => saveValues(values), [values]);
  useEffect(() => writeJson(OPEN_KEY, {list: open}), [open]);
  useEffect(() => writeJson(PLAY_KEY, play), [play]);

  const set = (id: number, value: number) => setValues(current => ({...current, [id]: clampValue(id, value)}));
  const section = (id: string, emoji: string, title: string, step: number) => ({
    id, emoji, title,
    color: sectionColor(step, theme),
    open: open.includes(id),
    onToggle: () => setOpen(current => current.includes(id) ? current.filter(other => other !== id) : [...current, id]),
  });

  // ---- Browser audio ----
  const running = useRef<VoiceEngine | null>(null);
  running.current = engine;
  useEffect(() => () => { void running.current?.close(); }, []);
  const stopAudio = useCallback(async () => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    setEnvelope(1);
    const current = running.current;
    setEngine(null);
    setSounding(false);
    await current?.close();
  }, []);
  const startAudio = async (sampleRate = play.sampleRate) => {
    setStarting(true);
    setEngineError('');
    try {
      await running.current?.close();
      const next = await VoiceEngine.create(sampleRate, runtimeValues(values, sampleRate), play.frequency, play.hold ? play.gain : 0);
      next.setLevel(play.level);
      setEngine(next);
    } catch (error) {
      setEngine(null);
      setEngineError(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  };
  const sampleRate = engine?.context.sampleRate ?? play.sampleRate;
  // A non-finite sample poisons the filters' state for good; start a fresh DSP with the current values.
  const restart = useRef(startAudio);
  restart.current = startAudio;
  useEffect(() => {
    if (!engine) return;
    const timer = setInterval(() => {
      if (engine.outputFinite()) return;
      clearInterval(timer);
      void restart.current(engine.context.sampleRate).then(() =>
        setEngineError('The DSP\'s output went non-finite, so audio was restarted with the current settings.'));
    }, 500);
    return () => clearInterval(timer);
  }, [engine]);
  const runtime = useMemo(() => runtimeValues(values, sampleRate), [values, sampleRate]);
  useEffect(() => engine?.setValues(runtime), [engine, runtime]);
  useEffect(() => engine?.setLevel(play.level), [engine, play.level]);
  useEffect(() => engine?.play(play.frequency, sounding || play.hold ? gain : 0), [engine, play.frequency, gain, sounding, play.hold]);

  const onPad = (frequency: number, gain: number, held: boolean) => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    setEnvelope(1);
    setPlay(current => ({...current, frequency, gain}));
    setSounding(held);
  };
  // The sweep reads the rolloff range and the loop switch every frame, so either can change mid-sweep.
  // Looping, it runs start → end → start … (a triangle, 6 s each way) until the loop is switched off,
  // when it finishes the leg it is on, or until it is stopped or the pad is touched.
  // With Swell on, the voice's gain also falls and rises between the pad's gain and silence, a triangle
  // on its own 2.6 s period, so the swells drift against the 6 s pitch legs and land on different notes.
  const sweepRange = useRef({from: 0, to: 0, loop: false, swell: false});
  sweepRange.current = {from: values[ID.rolloffStart], to: values[ID.rolloffEnd], loop: play.loop, swell: play.swell};
  const stopSweep = () => {
    cancelAnimationFrame(sweep.current);
    setSweeping(false);
    setEnvelope(1);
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
      const {from, to, loop, swell} = sweepRange.current;
      const t = Math.min(1, (performance.now() - began) / (seconds * 1000));
      const position = backward ? 1 - t : t;
      setPlay(current => ({...current, frequency: midiToHz(from + (to - from) * position)}));
      // Starts at full gain and falls first, so a sweep begins audibly.
      const phase = ((performance.now() - start) / (swellSeconds * 1000)) % 1;
      setEnvelope(swell ? Math.abs(1 - 2 * phase) : 1);
      if (t < 1) sweep.current = requestAnimationFrame(step);
      else if (loop) {
        began += seconds * 1000;
        backward = !backward;
        sweep.current = requestAnimationFrame(step);
      } else stopSweep();
    };
    sweep.current = requestAnimationFrame(step);
  };

  // ---- What each stage does to the current note ----
  const voice: Voice = {values: runtime, frequency: play.frequency, gain, sampleRate};
  const partialList = useMemo(() => partials(voice), [runtime, play.frequency, sampleRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const stages = useMemo(() => cycle(voice), [runtime, play.frequency, gain, sampleRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const pitch = hzToPitch(play.frequency);
  const cutoff = harmonicCutoff(pitch, runtime);
  const fade = nyquistFadeBounds(sampleRate, runtime);
  const mix = effectiveMix(runtime, play.frequency);
  const colors = {in: 'var(--chakra-colors-fg-muted)', out: 'var(--chakra-colors-cyan-400)'};

  const press = (next: Audition) => {
    const value = audition === next ? 'off' : next;
    setAudition(value);
    sendCommand(value);
  };

  const stageVisual = (id: string) => {
    switch (id) {
      case 'bank':
        return (
          <Stack gap={2}>
            <Flex gap={3} wrap="wrap" alignItems="center" className="partials-view">
              <TimbreChip partials={partialList}/>
              <Box flex="1" minW="16rem"><PartialBars partials={partialList} sampleRate={sampleRate}/></Box>
            </Flex>
            <Collapsible>
            <Note>
              Bars: level in dB against the fundamental; faint, the pulse coefficient alone; solid, after rolloff and Nyquist fade; dashed line, those two fades together.
              Below: each partial's phase against a cosine, which peaks at the start of the cycle; ±180° is inverted, and dot size follows level. Dispersion draws a curve here; an odd or even offset draws a slope across that family's dots (n × offset, wrapping at ±180°); and a negative pulse coefficient sits at ±180° unless absolute amplitudes is on. Chip as in MusicalityVR's SpiralTimbreViz: one turn per octave, opacity by level.
              At {play.frequency.toFixed(1)} Hz ({midiDetail(pitch)}) the rolloff cutoff is harmonic {cutoff.toFixed(2)}; the Nyquist fade runs {Math.round(fade.start)}–{Math.round(fade.end)} Hz.
            </Note>
            </Collapsible>
            <CyclePlot traces={[{samples: stages.bank, color: colors.out, label: 'sum of partials × gain'}]}/>
          </Stack>
        );
      case 'rectify':
        return (
          <Flex gap={3} wrap="wrap" alignItems="flex-start">
            <TransferPlot label="rectify" curve={x => rectify(x, runtime)} inputPeak={peakOf(stages.bank)}/>
            <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: stages.bank, color: colors.in, label: 'in', faint: true}, {samples: stages.rectified, color: colors.out, label: 'rectified'}]}/></Box>
          </Flex>
        );
      case 'shape':
        return (
          <Stack gap={1}>
            <Flex gap={3} wrap="wrap" alignItems="flex-start">
              <TransferPlot label={`waveshape at mix ${mix.toFixed(2)}`} curve={x => waveshape(x, runtime, mix)} inputPeak={peakOf(stages.rectified)}/>
              <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: stages.rectified, color: colors.in, label: 'in', faint: true}, {samples: stages.shaped, color: colors.out, label: 'shaped'}]}/></Box>
            </Flex>
            <Note>At this note Unity sends mix {mix.toFixed(3)} (base {values[ID.mix].toFixed(2)}, fade {values[SHAPE_MIX_FADE_ID].toFixed(2)}).</Note>
          </Stack>
        );
      case 'tone':
        return (
          <Flex gap={3} wrap="wrap" alignItems="flex-start">
            <Box flex="1" minW="16rem"><ResponsePlot values={runtime} sampleRate={sampleRate} fundamental={play.frequency}/></Box>
            <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: stages.shaped, color: colors.in, label: 'in', faint: true}, {samples: stages.output, color: colors.out, label: 'filtered'}]}/></Box>
          </Flex>
        );
      default:
        return null;
    }
  };

  const markers = [{midi: values[ID.rolloffStart], label: 'start'}, {midi: values[ID.rolloffEnd], label: 'end'}];

  return (
    // As on the spiral page: the left column is the web page's own (here, the browser audition) and
    // the right column is what the headset's controls panel shows (/theremin/voice?panel=controls).
    // Each column scrolls on its own. The site's theme bar is not drawn here; its button sits in the
    // audition header, so the headset panel (?panel=controls) has none and keeps the last theme chosen.
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice">
      <Stack display={CONTROLS_ONLY ? 'none' : 'flex'} flex="1" minW={0} p={3} pt={3} gap={3} overflowY={{lg: 'auto'}} borderRightWidth={{lg: '1px'}}>
        <Flex alignItems="flex-start" gap={2}>
          <Box flex="1">
            <Heading as="h2" size="md">Browser audition</Heading>
            <Text fontSize="xs" color="fg.muted">Web only, not part of the headset panel on the right.</Text>
          </Box>
          <ColorModeButton/>
        </Flex>
        <Stack gap={2}>
            <Note>Web only: runs the same DSP, compiled to WebAssembly, in this browser. The pad stands in for the antennas: pitch across, volume up. Hold to sound. The headset's audio is separate.</Note>
            <HStack wrap="wrap" gap={2}>
              <Button size="sm" colorPalette={engine ? 'red' : 'green'} loading={starting} onClick={() => engine ? void stopAudio() : void startAudio()}>
                {engine ? 'Stop audio' : 'Start audio'}
              </Button>
              <Flex role="radiogroup" aria-label="Sample rate" gap={1}>
                {[24000, 48000].map(rate => (
                  <Button key={rate} size="xs" role="radio" aria-checked={play.sampleRate === rate} variant={play.sampleRate === rate ? 'solid' : 'outline'}
                    onClick={() => { setPlay(current => ({...current, sampleRate: rate})); if (engine) void startAudio(rate); }}>
                    {rate / 1000} kHz
                  </Button>
                ))}
              </Flex>
              <Button size="xs" variant={sweeping ? 'solid' : 'outline'} onClick={sweeping ? stopSweep : runSweep}>
                {sweeping ? 'Stop sweep' : play.loop ? 'Sweep start ⇄ end' : 'Sweep start → end'}
              </Button>
              <Switch size="sm" checked={play.loop} onCheckedChange={event => setPlay(current => ({...current, loop: event.checked}))}>Loop</Switch>
              <Switch size="sm" checked={play.swell} onCheckedChange={event => setPlay(current => ({...current, swell: event.checked}))}>Swell</Switch>
              <Switch size="sm" checked={play.hold} onCheckedChange={event => setPlay(current => ({...current, hold: event.checked}))}>Hold</Switch>
            </HStack>
            {engineError && <Text fontSize="sm" color="red.500" role="alert">{engineError}</Text>}
            <PlayPad frequency={play.frequency} gain={gain} sounding={sounding || play.hold} markers={markers} onPlay={onPad}/>
            <Flex gap={4} wrap="wrap" fontSize="xs" color="fg.muted">
              <span>{play.frequency.toFixed(1)} Hz · {midiDetail(pitch)}</span>
              <span>gain {gain.toFixed(2)}{sweeping && play.swell ? ` of ${play.gain.toFixed(2)}` : ''}</span>
              <Flex alignItems="center" gap={2} minW="12rem">
                <span>output level</span>
                <Slider flex="1" size="sm" min={0} max={1} step={0.01} value={[play.level]} aria-label={['Output level']}
                  onValueChange={event => setPlay(current => ({...current, level: event.value[0]}))}/>
              </Flex>
            </Flex>
            <Note>24 kHz is the output rate the development theremin's notes give for the Quest. The browser may resample to the sound card; the DSP runs at the rate chosen here.</Note>
          </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Live output</Text>
          <Note>The browser's actual output, triggered on a rising zero crossing{engine ? '' : ' (start audio to see it)'}. It includes the aliasing the rectifier and shaper cause, which the computed pictures leave out.</Note>
          <LiveScope analyser={engine?.analyser ?? null} frequency={play.frequency}/>
        </Stack>
      </Stack>

      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} pt={3} gap={3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}} ref={panelRef}
        // Without this the browser shifts the scroll when the pinned block folds, unpinning it again.
        css={{overflowAnchor: 'none'}}>
      <Box>
        <Heading as="h1" size="md">Theremin voice</Heading>
        <Text fontSize="xs" color="fg.muted">
          The development theremin's Faust voice (thereminSquareOctFifth), stage by stage in signal order. Pictures show a steady note at the browser audition's pitch and volume. Double-click a spiral dial to reset it.{' '}
          <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
        </Text>
      </Box>

      {STAGES.map(stage => {
        const ids = stage.groups.flatMap(group => group.ids);
        const changed = changedCount(values, ids);
        const groups = stage.groups.map((group, i) => (
          <Stack key={i} gap={1}>
            {group.title && <Text fontSize="sm" fontWeight="semibold">{group.title}</Text>}
            {group.note && <Note>{group.note}</Note>}
            <Controls ids={group.ids} values={values} set={set}/>
          </Stack>
        ));
        if (stage.id === 'bank') {
          // The bank's pictures stay pinned at the top of the panel while its own knobs scroll under
          // them, and its copy folds away once pinned.
          const {color, open: isOpen, onToggle} = section(stage.id, stage.emoji, stage.title, stage.step);
          return (
            // The wrapper bounds the sticky block: it stays pinned while the bank's own controls scroll
            // under it and leaves with them, so later stages scroll normally.
            <Box key={stage.id}>
              <Box ref={sentinelRef} h="1px" aria-hidden="true"/>
              <Box className={`bank-sticky ${stuck ? 'stuck' : ''}`} position="sticky" top={CONTROLS_ONLY ? -3 : {base: 0, lg: -3}} zIndex={1} bg="bg" mx={-3} px={3} pb={2}
                borderTopWidth="1px" borderBottomWidth={stuck ? '1px' : 0} boxShadow={stuck ? 'md' : undefined}>
                <Heading as="h2" size="sm" color={color} pt={2}>
                  <Flex as="button" w="full" alignItems="center" gap={2} py={1} textAlign="left" cursor="pointer"
                    aria-expanded={isOpen} aria-controls="theremin-section-bank" onClick={onToggle}>
                    <span aria-hidden="true">{stage.emoji}</span>
                    <Box flex="1">{stage.title}</Box>
                    {!isOpen && changed > 0 && <Text as="span" fontSize="xs" fontWeight="normal" color="fg.muted">{changed} changed</Text>}
                    {isOpen ? <IoChevronDown aria-hidden="true"/> : <IoChevronForward aria-hidden="true"/>}
                  </Flex>
                </Heading>
                {isOpen && (
                  <Stack gap={2} pl={3} borderLeftWidth="2px" borderLeftColor={color}>
                    <Collapsible><Note>{stage.about}</Note></Collapsible>
                    {stageVisual(stage.id)}
                  </Stack>
                )}
              </Box>
              {isOpen && (
                <Stack id="theremin-section-bank" gap={3} pl={3} ml={0} borderLeftWidth="2px" borderLeftColor={color}>
                  {groups}
                </Stack>
              )}
            </Box>
          );
        }
        return (
          <Section key={stage.id} {...section(stage.id, stage.emoji, stage.title, stage.step)} summary={changed ? `${changed} changed` : undefined}>
            <Stack gap={3}>
              <Note>{stage.about}</Note>
              {stageVisual(stage.id)}
              {groups}
            </Stack>
          </Section>
        );
      })}

      {/* Pinned to the bottom of the panel while the stages above it scroll, so the result of each
          change stays in view; it settles into its own place once scrolled to. */}
      <Box className={`output-pin ${outputStuck ? 'stuck' : ''}`} position="sticky" bottom={-3} zIndex={1} bg="bg" mx={-3} px={3} pb={3}
        boxShadow={outputStuck ? '0 -4px 12px rgba(0,0,0,0.25)' : undefined}>
        <Section {...section('output', '🔊', '5 · Output', 9)}>
          <Stack gap={2}>
            <Collapsible><Box ref={outputNoteRef}><Note>The computed steady state. The tone stage applies to the harmonics below Nyquist only, so this leaves out the aliasing the rectifier and shaper cause in the real DSP. In the headset the mono signal goes on to Unity's spatialized speaker.</Note></Box></Collapsible>
            <CyclePlot traces={[{samples: stages.output, color: colors.out, label: 'computed output'}]}/>
          </Stack>
        </Section>
      </Box>
      <Box ref={outputEndRef} h="1px" mt={-3} aria-hidden="true"/>

      <Section {...section('headset', '🥽', 'Headset', 6)}>
        <Stack gap={2}>
          <Note>DevelopmentTheremin's 440 Hz tests, sent for the headset to read. Nothing in Unity reads these yet.</Note>
          <HStack wrap="wrap" gap={2}>
            <Button size="sm" variant={audition === 'faust' ? 'solid' : 'outline'} colorPalette={audition === 'faust' ? 'red' : undefined} onClick={() => press('faust')}>
              {audition === 'faust' ? 'Stop tone' : 'Test 440 Hz'}
            </Button>
            <Button size="sm" variant={audition === 'unity' ? 'solid' : 'outline'} colorPalette={audition === 'unity' ? 'red' : undefined} onClick={() => press('unity')}>
              {audition === 'unity' ? 'Stop sine' : 'Unity sine 440 Hz'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setValues(defaultValues())}>Reset all knobs</Button>
          </HStack>
        </Stack>
      </Section>

      <Section {...section('snapshot', '💾', 'Snapshot', 1)}>
        <Stack gap={2}>
          <Note>The same JSON as the headset's SAVE SNAPSHOT files. Paste one here to load it.</Note>
          <HStack>
            <Button size="xs" variant="outline" onClick={() => { setSnapshotText(JSON.stringify(toSettings(values), null, 2)); setSnapshotError(''); }}>Show current</Button>
            <Button size="xs" variant="outline" disabled={!snapshotText.trim()} onClick={() => {
              try {
                const parsed = JSON.parse(snapshotText);
                if (parsed?.dsp !== 'thereminSquareOctFifth') throw new Error('Not a thereminSquareOctFifth snapshot.');
                setValues(fromSettings(parsed));
                setSnapshotError('');
              } catch (error) {
                setSnapshotError(error instanceof Error ? error.message : String(error));
              }
            }}>Load pasted</Button>
          </HStack>
          <Textarea size="xs" fontFamily="mono" rows={8} value={snapshotText} onChange={event => setSnapshotText(event.currentTarget.value)}/>
          {snapshotError && <Text fontSize="xs" color="red.500" role="alert">{snapshotError}</Text>}
        </Stack>
      </Section>
      </Stack>
    </Flex>
  );
}
