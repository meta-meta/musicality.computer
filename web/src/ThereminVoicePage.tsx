import {Guide} from './thereminVoice/guide/Guide.tsx';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Grid, Heading, HStack, Link, Stack, Text} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {IoChevronDown, IoChevronForward} from 'react-icons/io5';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Slider} from './components/chakra-ui/slider.tsx';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';
import {css, tonneggRgb} from './visualizer/color.ts';
import type {Theme} from './visualizer/frame.ts';
import {useDozenalLabels} from './thereminVoice/guide/useDozenalLabels.ts';
import {noteName} from './lumatone/leadSheet/labels.ts';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {HertzDial} from './thereminVoice/HertzDial.tsx';
import './thereminVoice/thereminVoice.css';
import {
  clampValue,
  defaultValues,
  hzToMidi,
  loadValues,
  midiToHz,
  nameOf,
  paramById,
  runtimeValues,
  saveValues,
  SHAPE_MIX_FADE_ID,
  valuePerTurn,
  ID,
  OVERSAMPLING_KEY,
} from './thereminVoice/params.ts';
import type {Values, VoiceParam} from './thereminVoice/params.ts';
import {cycle, effectiveMix, harmonicCutoff, hzToPitch, nyquistFadeBounds, partials, peakOf, rectify, waveshape} from './thereminVoice/model.ts';
import type {Voice} from './thereminVoice/model.ts';
import {OutputViews, SPECTROGRAM_TOPS} from './components/liveOutput/LiveOutput.tsx';
import {BankLegend, CyclePlot, LiveScope, PartialBars, PlayPad, ResponsePlot, TimbreChip, TransferPlot} from './thereminVoice/views.tsx';
import type {SweepBox} from './thereminVoice/views.tsx';
import {systemSampleRate, VoiceEngine} from './thereminVoice/engine.ts';
import {ColorModeButton} from './colorMode.tsx';
import {PresetsPanel} from './thereminVoice/PresetsPanel.tsx';
import {MacroKnobs} from './thereminVoice/MacroKnobs.tsx';
import {MacroContext, MappingCell} from './thereminVoice/MacroMapping.tsx';
import type {MacroEditing} from './thereminVoice/MacroMapping.tsx';
import {defaultMapping, loadMacros, macroValues, saveMacros} from './thereminVoice/macros.ts';
import type {Macro} from './thereminVoice/macros.ts';
import {CONTROLS_ONLY} from './spiral/remote.ts';
import {MENU_PATH} from './thereminMenu/headset.ts';

// The headset's controls panel in MusicalityVR's XR-Platform scene is 640 × 1188 pixels
// (SpatialWebViewWindow.pixelResolution on fishnet-multiplayer-2026), so the right column is that wide.
const PANEL_WIDTH = '640px';

// The development theremin's Faust voice (thereminSquareOctFifth), laid out in signal order: each
// stage's controls sit beside a picture of what that stage does to a steady note at the play pad's
// pitch and volume. The page can also run the compiled DSP in the browser. The knob values are saved
// in localStorage in DevelopmentTheremin's settings format, for the headset to read; named presets
// are JSON files on the headset (thereminVoice/presets.ts); the play settings are the page's own. Stage descriptions follow FaustDsp/Theremin.md in MusicalityVR.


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
      {title: 'Pitch rolloff', ids: [ID.rolloffAmount, ID.rolloffStart, ID.rolloffEnd, ID.minHarmonics, ID.sharpness], note: 'Between the start and end notes a soft cutoff moves from harmonic 32 toward "min harmonics", by the amount set; a partial at the cutoff gets half its level, and sharpness sets how fast its neighbours fall away. At amount 0 the cutoff stays at harmonic 32, which still halves partial 32. The same start and end notes also set where the shaper\'s mix fade with pitch (stage 3) runs.'},
      {title: 'Nyquist fade', ids: [ID.fadeStart, ID.fadeEnd], note: 'Fades each oscillator as its frequency approaches Nyquist, half the sample rate: full level below the start, silent above the end, a straight line between, even for the fundamental. Both are set as a percentage of Nyquist, so the frequencies (shown under each dial at this page\'s rate) move with the sample rate: by default 75% and 98%, 18–23.52 kHz at 48 kHz. Start stays below end here; the DSP would take crossed values as the fade between them.'},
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
    groups: [{ids: [ID.drive, ID.bias, ID.mix, SHAPE_MIX_FADE_ID], note: 'Mix fade with pitch turns the mix down as the played note rises, using the pitch rolloff start and end notes (stage 1): the full mix at or below the start note, the mix × (1 − fade) at or above the end note, and a straight line in semitones between. At 0 the mix is the same at every pitch. Unity sends this mix, not Faust, so moving the rolloff notes moves this fade too.'}],
  },
  {
    id: 'tone', emoji: '🎛️', title: '4 · Tilt and low-pass', step: 7,
    about: 'A fourth-order spectral tilt across the band from tilt low to tilt high, then a two-pole low-pass. Unity holds tilt high below 40% of the output sample rate (19.2 kHz at the Quest\'s 48 kHz), because the tilt filter turns non-finite once tilt high passes Nyquist.',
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

type PlaySettings = {frequency: number; gain: number; level: number; hold: boolean; loop: boolean; swell: boolean; box: SweepBox};
// The sweep box starts at C2–C6, gain 0 to 0.5 (the swell's old range: the pad's default gain to silence).
const DEFAULT_BOX: SweepBox = {low: 36, high: 84, bottom: 0, top: 0.5};
const DEFAULT_PLAY: PlaySettings = {frequency: 110, gain: 0.5, level: 0.25, hold: false, loop: false, swell: false, box: DEFAULT_BOX};
const isBox = (box: unknown): box is SweepBox => !!box && typeof box === 'object' &&
  (['low', 'high', 'bottom', 'top'] as const).every(key => Number.isFinite((box as Record<string, unknown>)[key]));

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

const midiDetail = (midi: number, dozenal:boolean) => `MIDI ${midi.toFixed(1)} · ${noteName(Math.round(midi), dozenal?'dozenal':'jazz')}`;

function Control({param, value, onChange}: {param: VoiceParam; value: number; onChange: (value: number) => void}) {
  const [dozenal]=useDozenalLabels();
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
        valueDescription={midiDetail(value,dozenal)} onChange={hertz => onChange(hzToMidi(hertz))}/>;
    default:
      return <SpiralDial label={label} value={value} min={param.min} max={param.max} initial={param.initial} perTurn={valuePerTurn(param)} onChange={onChange}/>;
  }
}

// The Nyquist fade's start and end stay at least this far apart (as fractions of Nyquist) when
// turned here. The DSP would take crossed values as the fade between them, the two swapped.
const FADE_GAP = 0.01;

/**
 * The Nyquist fade's start or end: shown as a percentage of Nyquist, and stopped just short of the
 * other end of the fade.
 */
function NyquistFadeDial({param, values, onChange}: {param: VoiceParam; values: Values; onChange: (value: number) => void}) {
  const value = values[param.id];
  const isStart = param.id === ID.fadeStart;
  return (
    <SpiralDial label={nameOf(param)} value={value} min={param.min} max={param.max} initial={param.initial} perTurn={valuePerTurn(param)}
      format={v => String(Number((v * 100).toPrecision(4)))} parse={shown => shown / 100} unit="% Nyquist"
      onChange={next => onChange(isStart ? Math.min(next, values[ID.fadeEnd] - FADE_GAP) : Math.max(next, values[ID.fadeStart] + FADE_GAP))}/>
  );
}

function Controls({ids, values, set}: {ids: number[]; values: Values; set: (id: number, value: number) => void}) {
  return (
    <Grid className="theremin-grid" gap={3}>
      {ids.map(id => {
        const param = paramById(id);
        return (
          <MappingCell key={id} param={param} className={param.kind === 'switch' ? 'theremin-cell theremin-cell-wide' : 'theremin-cell'}>
            {id === ID.fadeStart || id === ID.fadeEnd
              ? <NyquistFadeDial param={param} values={values} onChange={value => set(id, value)}/>
              : <Control param={param} value={values[id]} onChange={value => set(id, value)}/>}
          </MappingCell>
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
  const [dozenal]=useDozenalLabels();
  useTitle('Theremin voice · musicality.computer');
  const [values, setValues] = useState(loadValues);
  const [open, setOpen] = useState<string[]>(() => readJson(OPEN_KEY, {list: ['bank', 'rectify', 'shape', 'tone', 'output']}).list);
  const [play, setPlay] = useState<PlaySettings>(() => {
    const stored = readJson(PLAY_KEY, DEFAULT_PLAY);
    return isBox(stored.box) ? stored : {...stored, box: DEFAULT_BOX};
  });
  const [drawingBox, setDrawingBox] = useState(false);
  const [engine, setEngine] = useState<VoiceEngine | null>(null);
  const [oversampled, setOversampled] = useState(() => {
    try { return JSON.parse(localStorage.getItem(OVERSAMPLING_KEY) ?? 'true') !== false; } catch { return true; }
  });
  useEffect(() => writeJson(OVERSAMPLING_KEY, oversampled), [oversampled]);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [sounding, setSounding] = useState(false);
  const sweep = useRef(0);
  const [sweeping, setSweeping] = useState(false);
  // The voice's gain: the volume antenna's input, before the shaper. The web-only output level is separate.
  const gain = play.gain;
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

  // ---- Macro knobs (browser only) ----
  const [macros, setMacros] = useState<Macro[]>(loadMacros);
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null);
  useEffect(() => saveMacros(macros), [macros]);
  // A macro sets its parameters whenever it turns or one of its mappings changes.
  const applyMacro = (macro: Macro) => setValues(current => ({...current, ...macroValues(macro)}));
  const changeMacro = (id: string, change: (macro: Macro) => Macro) => {
    const next = macros.map(macro => macro.id === id ? change(macro) : macro);
    setMacros(next);
    const changed = next.find(macro => macro.id === id);
    if (changed) applyMacro(changed);
  };
  // On the headset the theremin's timbre, reverb and third knobs turn the first three macros.
  useEffect(() => {
    const onKnob = (event: Event) => {
      const {index, value} = (event as CustomEvent<{index: number; value: number}>).detail ?? {};
      if (!Number.isInteger(index) || !Number.isFinite(value)) return;
      const turned = Math.min(1, Math.max(0, value));
      setMacros(current => {
        const macro = current[index];
        if (!macro || macro.value === turned) return current;
        const next = {...macro, value: turned};
        setValues(values => ({...values, ...macroValues(next)}));
        return current.map(other => other === macro ? next : other);
      });
    };
    window.addEventListener('thereminKnob', onKnob);
    return () => window.removeEventListener('thereminKnob', onKnob);
  }, []);
  const selectedMacro = macros.find(macro => macro.id === selectedMacroId) ?? null;
  const macroEditing: MacroEditing = {
    macros,
    selected: selectedMacro,
    map: param => selectedMacro && changeMacro(selectedMacro.id, macro =>
      ({...macro, mappings: [...macro.mappings, defaultMapping(param, values[param.id])]})),
    setRange: (paramId, from, to) => selectedMacro && changeMacro(selectedMacro.id, macro =>
      ({...macro, mappings: macro.mappings.map(mapping => mapping.paramId === paramId ? {paramId, from, to} : mapping)})),
    unmap: paramId => selectedMacro && setMacros(macros.map(macro => macro.id === selectedMacro.id
      ? {...macro, mappings: macro.mappings.filter(mapping => mapping.paramId !== paramId)} : macro)),
  };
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
    const current = running.current;
    setEngine(null);
    setSounding(false);
    await current?.close();
  }, []);
  const startAudio = async () => {
    setStarting(true);
    setEngineError('');
    try {
      await running.current?.close();
      const next = await VoiceEngine.create(rate => runtimeValues(values, rate), play.frequency, play.hold ? play.gain : 0, oversampled);
      next.setLevel(play.level);
      setEngine(next);
    } catch (error) {
      setEngine(null);
      setEngineError(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  };
  const [systemRate] = useState(systemSampleRate);
  const sampleRate = engine?.context.sampleRate ?? systemRate;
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
  const runtime = useMemo(() => runtimeValues(values, sampleRate), [values, sampleRate]);
  useEffect(() => engine?.setValues(runtime), [engine, runtime]);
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

  // ---- What each stage does to the current note ----
  const voice: Voice = {values: runtime, frequency: play.frequency, gain, sampleRate};
  const partialList = useMemo(() => partials(voice), [runtime, play.frequency, sampleRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const stages = useMemo(() => cycle(voice), [runtime, play.frequency, gain, sampleRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const pitch = hzToPitch(play.frequency);
  const cutoff = harmonicCutoff(pitch, runtime);
  const fade = nyquistFadeBounds(sampleRate, runtime);
  const mix = effectiveMix(runtime, play.frequency);
  const colors = {in: 'var(--chakra-colors-fg-muted)', out: 'var(--chakra-colors-cyan-400)'};

  const stageVisual = (id: string) => {
    switch (id) {
      case 'bank':
        return (
          <Stack gap={2}>
            <Flex gap={3} wrap="wrap" alignItems="center" className="partials-view">
              <TimbreChip partials={partialList} numbers/>
              <Box flex="1" minW="16rem"><PartialBars partials={partialList} sampleRate={sampleRate}/></Box>
            </Flex>
            <Collapsible>
              <BankLegend>
                At {play.frequency.toFixed(1)} Hz ({midiDetail(pitch,dozenal)}) the rolloff cutoff is harmonic {cutoff.toFixed(2)}; the Nyquist fade runs {Math.round(fade.start)}–{Math.round(fade.end)} Hz.
              </BankLegend>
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

  // Where the DSP's pitch rolloff starts and ends, for reference; the sweep box is separate.
  const markers = [{midi: values[ID.rolloffStart], label: 'rolloff start'}, {midi: values[ID.rolloffEnd], label: 'rolloff end'}];

  return (
    // As on the spiral page: the left column is the web page's own (here, the browser audition) and
    // the right column is what the headset's controls panel shows (/theremin/voice?panel=controls).
    // Each column scrolls on its own. The site's theme bar is not drawn here; its button sits in the
    // audition header, so the headset panel (?panel=controls) has none and keeps the last theme chosen.
    <MacroContext.Provider value={macroEditing}>
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice">
      <Stack display={CONTROLS_ONLY ? 'none' : 'flex'} flex="1" minW={0} p={3} pt={3} gap={3} overflowY={{lg: 'auto'}} borderRightWidth={{lg: '1px'}}>
        <Flex alignItems="flex-start" gap={2}>
          <Box flex="1">
            <Heading as="h2" size="md">Browser audition</Heading>
            <Text fontSize="xs" color="fg.muted">Web only, not part of the headset panel on the right.</Text>
          </Box>
          <Button asChild variant="outline" size="xs"><RouterLink to="/theremin/performance">Performance page</RouterLink></Button>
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

      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} pt={3} gap={3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}} ref={panelRef}
        // Without this the browser shifts the scroll when the pinned block folds, unpinning it again.
        css={{overflowAnchor: 'none'}}>
      <Box>
        <Flex alignItems="center" gap={2}>
          <Heading as="h1" size="md" flex="1">Theremin voice</Heading>
          {CONTROLS_ONLY && <Button size="xs" variant="outline" onClick={() => window.location.assign(MENU_PATH)}>Menu</Button>}
        </Flex>
        <Text fontSize="xs" color="fg.muted">
          The development theremin's Faust voice (thereminSquareOctFifth), stage by stage in signal order. Pictures show a steady note at the browser audition's pitch and volume. Double-click a spiral dial to reset it.{' '}
          <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
        </Text>
      </Box>

      <PresetsPanel values={values} macros={macros} onLoad={setValues} onLoadMacros={setMacros}
        onReset={() => setValues(defaultValues())} inHeadset={CONTROLS_ONLY}/>

      <Section {...section('macros', '🎛️', 'Macro knobs', 3)}
        summary={macros.length ? `${macros.length} macro${macros.length === 1 ? '' : 's'}` : undefined}>
        <MacroKnobs macros={macros} selectedId={selectedMacroId} onSelect={setSelectedMacroId} onChange={setMacros}
          onTurn={(id, value) => changeMacro(id, macro => ({...macro, value}))}/>
      </Section>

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
              {stage.id === 'rectify' && (
                <Stack gap={1}>
                  <Switch size="sm" checked={oversampled} onCheckedChange={event => setOversampled(event.checked)}>2× oversampling</Switch>
                  <Note>Runs rectify and waveshape at twice the sample rate, on the sum now and half a sample later, then filters back down, so less of what they add above Nyquist folds back as aliasing. Off runs a second build of the voice without it, which skips the half-sample oscillator bank: about a quarter less CPU for the voice. It is not saved in presets; the browser and the headset each switch build, and the switch can click.</Note>
                </Stack>
              )}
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

      </Stack>
    </Flex>
    </MacroContext.Provider>
  );
}
