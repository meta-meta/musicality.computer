import {createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';
import {Box, Flex, Grid, Link, Stack, Text} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import type {IconType} from 'react-icons';
import {LuAudioLines, LuAudioWaveform, LuLibrary, LuFilter, LuFlame, LuFlipVertical2, LuSlidersHorizontal, LuVolume2} from 'react-icons/lu';
import {Switch} from './components/chakra-ui/switch.tsx';
import {useTitle} from './useTitle.tsx';
import {useDozenalLabels} from './thereminVoice/guide/useDozenalLabels.ts';
import {SpiralDial} from 'spiral-slider-dials';
import {HertzDial} from 'spiral-slider-dials';
import 'spiral-slider-dials/styles.css';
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
import {BankLegend} from './thereminVoice/views.tsx';
import {BankNumbers, BankPicture, OutputPicture, RectifyPicture, ShapePicture, StagesProvider, TonePicture} from './thereminVoice/pictures.tsx';
import {Audition} from './thereminVoice/Audition.tsx';
import {Note} from './thereminVoice/Note.tsx';
import {DEFAULT_BOX, DEFAULT_PLAY, isBox, midiDetail} from './thereminVoice/play.ts';
import type {PlaySettings} from './thereminVoice/play.ts';
import {systemSampleRate} from './thereminVoice/engine.ts';
import type {VoiceEngine} from './thereminVoice/engine.ts';
import {usePlayedNote} from './thereminVoice/usePlayedNote.ts';
import {PresetsPanel} from './thereminVoice/PresetsPanel.tsx';
import {MacroKnobs} from './thereminVoice/MacroKnobs.tsx';
import {MacroContext, MappingCell} from './thereminVoice/MacroMapping.tsx';
import type {MacroEditing} from './thereminVoice/MacroMapping.tsx';
import {defaultMapping, followKnobs, loadMacros, macroValues, positionsOf, readKnobs, rememberKnobs, saveMacros} from './thereminVoice/macros.ts';
import type {Macro} from './thereminVoice/macros.ts';
import {CONTROLS_ONLY} from './spiral/remote.ts';
import {MENU_PATH} from './thereminMenu/headset.ts';
import {EditorHeader, MenuSection} from './thereminMenu/MenuChrome.tsx';
import {VOICE_SHADE, sectionColors} from './thereminMenu/menuStyle.ts';
import {Toaster} from './components/chakra-ui/toaster.tsx';

// The headset's panel is 640 × 828 CSS pixels (MusicalityVR's DevelopmentTheremin.panelResolution), so the
// right column is that wide.
const PANEL_WIDTH = '640px';

// The development theremin's Faust voice (thereminSquareOctFifth), laid out in signal order: each
// stage's controls sit beside a picture of what that stage does to a steady note at the play pad's
// pitch and volume or, in the headset's panel, at the pitch the theremin last played. The page can also run the compiled DSP in the browser. The knob values are saved
// in localStorage in DevelopmentTheremin's settings format, for the headset to read; named presets
// are JSON files on the headset (thereminVoice/presets.ts); the play settings are the page's own. Stage descriptions follow FaustDsp/Theremin.md in MusicalityVR.


type Stage = {
  id: string;
  icon: IconType;
  title: string;
  about: string;
  groups: {title?: string; ids: number[]; note?: string}[];
};

const STAGES: Stage[] = [
  {
    id: 'bank', icon: LuAudioWaveform, title: '1 · Oscillator bank',
    about: '32 sine partials at whole-number multiples of the played frequency, summed to mono. Each is weighted by the pulse-wave coefficient for the duty cycle, then by the pitch rolloff and the Nyquist fade.',
    groups: [
      {title: 'Pulse', ids: [ID.duty, ID.absolute], note: 'At 25% duty every fourth harmonic vanishes; at 50%, every even one (a square wave). Absolute amplitudes drops the coefficients\' signs: same magnitudes, partials that were inverted now in phase.'},
      {title: 'Duty tracking', ids: [ID.dutyKnee, ID.dutyFloor], note: 'Below the knee the duty cycle narrows with pitch, halving each octave down, as a pulse of fixed width in time would: the first notch in the spectrum then stays near knee ÷ duty cycle (1.6 kHz for 400 Hz at 25%), like a fixed resonance, instead of moving with the note. Above the knee the duty cycle is the one set above. The floor is the narrowest it gets, and it is never wider than the duty cycle set. This is a guess at how the RCA theremin\'s tone narrows in the low register, not a measurement of one. At the lowest knee, 20 Hz, nothing you can hear is changed.'},
      {title: 'Phase', ids: [ID.dispersion, ID.oddOffset, ID.evenOffset], note: 'Dispersion delays higher partials more, along a quadratic curve. Odd offset turns harmonics 1, 3, 5…, the fundamental included; even offset turns 2, 4, 6…. Each is in radians of the fundamental\'s cycle and harmonic n gets n × the offset, so each family shifts in time as a unit: equal offsets move the whole wave and change nothing heard; the difference between them moves one family against the other. At 50% duty there is no even family. None of these changes the spectrum\'s magnitudes, but they move where peaks line up, which matters once the sum is rectified or saturated.'},
      {title: 'Pitch rolloff', ids: [ID.rolloffAmount, ID.rolloffStart, ID.rolloffEnd, ID.minHarmonics, ID.sharpness], note: 'Between the start and end notes a soft cutoff moves from harmonic 32 toward "min harmonics", by the amount set; a partial at the cutoff gets half its level, and sharpness sets how fast its neighbours fall away. At amount 0 the cutoff stays at harmonic 32, which still halves partial 32. The same start and end notes also set where the shaper\'s mix fade with pitch (stage 3) runs.'},
      {title: 'Nyquist fade', ids: [ID.fadeStart, ID.fadeEnd], note: 'Fades each oscillator as its frequency approaches Nyquist, half the sample rate: full level below the start, silent above the end, a straight line between, even for the fundamental. Both are set as a percentage of Nyquist, so the frequencies (shown under each dial at this page\'s rate) move with the sample rate: by default 75% and 98%, 18–23.52 kHz at 48 kHz. Start stays below end here; the DSP would take crossed values as the fade between them.'},
    ],
  },
  {
    id: 'rectify', icon: LuFlipVertical2, title: '2 · Rectify',
    about: 'Blends the sum toward a rounded absolute value, folding the negative half up; this can bring out the octave. Softness rounds the bend at zero. It has its own blend and stays active when the shaper\'s mix is 0.',
    groups: [{ids: [ID.rectification, ID.softness]}],
  },
  {
    id: 'shape', icon: LuFlame, title: '3 · Waveshape',
    about: 'A dry path and a saturated one, tanh(drive·(x + bias)) − tanh(drive·bias), blended by mix. Drive sets how hard peaks saturate, bias makes the halves differ. Antenna gain comes before this stage, so the volume hand changes tone as well as level.',
    groups: [{ids: [ID.drive, ID.bias, ID.mix, SHAPE_MIX_FADE_ID], note: 'Mix fade with pitch turns the mix down as the played note rises, using the pitch rolloff start and end notes (stage 1): the full mix at or below the start note, the mix × (1 − fade) at or above the end note, and a straight line in semitones between. At 0 the mix is the same at every pitch. Unity sends this mix, not Faust, so moving the rolloff notes moves this fade too.'}],
  },
  {
    id: 'tone', icon: LuFilter, title: '4 · Tilt and low-pass',
    about: 'A fourth-order spectral tilt across the band from tilt low to tilt high, then a two-pole low-pass. Unity holds tilt high below 40% of the output sample rate (19.2 kHz at the Quest\'s 48 kHz), because the tilt filter turns non-finite once tilt high passes Nyquist.',
    groups: [{ids: [ID.tilt, ID.tiltLow, ID.tiltHigh, ID.cutoff]}],
  },
];

const OPEN_KEY = 'thereminVoice.openSections.v2';
const PLAY_KEY = 'thereminVoice.play.v1';
// As the menu that opens it: the Sound tab's colour (the menu's Voice presets sit there), a shade per
// section in signal order.
const PALETTE = 'cyan';
// The wordmark in the colour of the menu's Voice presets.
const VOICE_ACCENT = sectionColors(VOICE_SHADE.palette, VOICE_SHADE.index, VOICE_SHADE.count).accent;
const VOICE_WORDMARK = {title: 'Voice Editor', accent: VOICE_ACCENT} as const;
const SECTION_ORDER = ['presets', 'macros', 'bank', 'rectify', 'shape', 'tone', 'output'];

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
function NyquistFadeDial({param, value, other, onChange}: {param: VoiceParam; value: number; other: number; onChange: (value: number) => void}) {
  const isStart = param.id === ID.fadeStart;
  return (
    <SpiralDial label={nameOf(param)} value={value} min={param.min} max={param.max} initial={param.initial} perTurn={valuePerTurn(param)}
      format={v => String(Number((v * 100).toPrecision(4)))} parse={shown => shown / 100} unit="% Nyquist"
      onChange={next => onChange(isStart ? Math.min(next, other - FADE_GAP) : Math.max(next, other + FADE_GAP))}/>
  );
}

// The page is built so that a dial's turn redraws that dial and the pictures it changes, and nothing
// else: the settings reach the dials through this context and the pictures through StagesProvider, so
// the sections around them, which are memoized, are left alone. What is passed to a section must
// therefore stay the same object between renders.
const ValuesContext = createContext<Values>({});
type Set = (id: number, value: number) => void;

const Cell = memo(function Cell({id, value, other, set}: {id: number; value: number; other: number; set: Set}) {
  const param = paramById(id);
  return (
    <MappingCell param={param} className={param.kind === 'switch' ? 'theremin-cell theremin-cell-wide' : 'theremin-cell'}>
      {id === ID.fadeStart || id === ID.fadeEnd
        ? <NyquistFadeDial param={param} value={value} other={other} onChange={next => set(id, next)}/>
        : <Control param={param} value={value} onChange={next => set(id, next)}/>}
    </MappingCell>
  );
});

function Controls({ids, set}: {ids: number[]; set: Set}) {
  const values = useContext(ValuesContext);
  return ids.map(id => <Cell key={id} id={id} value={values[id]} set={set}
    other={id === ID.fadeStart ? values[ID.fadeEnd] : id === ID.fadeEnd ? values[ID.fadeStart] : 0}/>);
}

/** Text that folds away (height and opacity) while the oscillator bank is pinned. */
const Collapsible = ({children}: {children: ReactNode}) => <div className="collapsible"><div>{children}</div></div>;

const changedCount = (values: Values, ids: number[]) =>
  ids.filter(id => Math.abs(values[id] - paramById(id).initial) > 1e-9).length;

// ---- Sections ----

type SectionState = {open: boolean; onOpenChange: (id: string, open: boolean) => void};
const sectionLook = (id: string, title: string, icon: IconType) =>
  ({id, title, icon, palette: PALETTE, index: SECTION_ORDER.indexOf(id), count: SECTION_ORDER.length});

const Header = memo(function Header() {
  return (
    <EditorHeader title="Voice Editor" icon={LuAudioLines} palette={PALETTE} wordmark={VOICE_WORDMARK}
      onMenu={CONTROLS_ONLY ? () => window.location.assign(MENU_PATH) : undefined}
      detail={<>
        The development theremin's Faust voice (thereminSquareOctFifth), stage by stage in signal order. Pictures show {CONTROLS_ONLY
          ? 'the note you play, or the last one, held at a fixed volume'
          : 'a steady note at the browser audition\'s pitch and volume'}. Double-click a spiral dial to reset it.{' '}
        <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
      </>}/>
  );
});

type PresetsProps = {macros: Macro[]; onLoad: (values: Values) => void; onLoadMacros: (macros: Macro[]) => void; onReset: () => void};
const Presets = (props: PresetsProps) => <PresetsPanel {...props} values={useContext(ValuesContext)} inHeadset={CONTROLS_ONLY}/>;
const PresetsSection = memo(function PresetsSection({open, onOpenChange, ...presets}: SectionState & PresetsProps) {
  return <MenuSection {...sectionLook('presets', 'Presets', LuLibrary)} open={open} onOpenChange={onOpenChange}><Presets {...presets}/></MenuSection>;
});

const MacrosSection = memo(function MacrosSection({open, onOpenChange, macros, ...knobs}: SectionState & Parameters<typeof MacroKnobs>[0]) {
  return (
    <MenuSection {...sectionLook('macros', 'Macro knobs', LuSlidersHorizontal)} open={open} onOpenChange={onOpenChange}
      summary={macros.length ? `${macros.length} macro${macros.length === 1 ? '' : 's'}` : undefined}>
      <MacroKnobs macros={macros} {...knobs}/>
    </MenuSection>
  );
});

function BankNote() {
  const [dozenal]=useDozenalLabels();
  return <BankNumbers describe={midi => midiDetail(midi,dozenal)}/>;
}

const StageSection = memo(function StageSection({stage, open, onOpenChange, changed, set, stuck = false, sentinelRef, oversampled, setOversampled}: SectionState & {
  stage: Stage;
  /** How many of its settings are not at their default. */
  changed: number;
  set: Set;
  /** The oscillator bank's: whether its pictures are pinned, and the marker that tells. */
  stuck?: boolean; sentinelRef?: RefObject<HTMLDivElement>;
  /** The rectifier's. */
  oversampled?: boolean; setOversampled?: (on: boolean) => void;
}) {
  const groups = stage.groups.map((group, i) => (
    <Stack key={i} gap={1}>
      {group.title && <Text fontSize="sm" fontWeight="semibold">{group.title}</Text>}
      {group.note && <Note>{group.note}</Note>}
      <Grid className="theremin-grid" gap={3}><Controls ids={group.ids} set={set}/></Grid>
    </Stack>
  ));
  const section = {...sectionLook(stage.id, stage.title, stage.icon), open, onOpenChange, summary: changed ? `${changed} changed` : undefined};
  if (stage.id === 'bank') {
    // The bank's pictures stay pinned at the top of the panel while its own knobs scroll under
    // them and leave with them; the copy above them scrolls away as usual.
    return (
      <MenuSection {...section}>
        <Note>{stage.about}</Note>
        <BankLegend><BankNote/></BankLegend>
        <Box ref={sentinelRef} h="1px" aria-hidden="true"/>
        <Box className={`bank-sticky ${stuck ? 'stuck' : ''}`} position="sticky" top={CONTROLS_ONLY ? -3 : {base: 0, lg: -3}} zIndex={1}
          bg="bg.subtle" mx={-3} px={3} pt={1} pb={2} borderBottomWidth={stuck ? '1px' : 0} boxShadow={stuck ? 'md' : undefined}>
          <BankPicture/>
        </Box>
        <Stack id="theremin-section-bank" gap={3}>{groups}</Stack>
      </MenuSection>
    );
  }
  return (
    <MenuSection {...section}>
      <Stack gap={3}>
        <Note>{stage.about}</Note>
        {stage.id === 'rectify' && <RectifyPicture/>}
        {stage.id === 'shape' && <ShapePicture/>}
        {stage.id === 'tone' && <TonePicture/>}
        {stage.id === 'rectify' && (
          <Stack gap={1}>
            <Switch size="sm" checked={oversampled} onCheckedChange={event => setOversampled?.(event.checked)}>2× oversampling</Switch>
            <Note>Runs rectify and waveshape at twice the sample rate, on the sum now and half a sample later, then filters back down, so less of what they add above Nyquist folds back as aliasing. Off runs a second build of the voice without it, which skips the half-sample oscillator bank: about a quarter less CPU for the voice. It is not saved in presets; the browser and the headset each switch build, and the switch can click.</Note>
          </Stack>
        )}
        {groups}
      </Stack>
    </MenuSection>
  );
});

const OutputSection = memo(function OutputSection({open, onOpenChange, stuck, noteRef}: SectionState & {stuck: boolean; noteRef: RefObject<HTMLDivElement>}) {
  return (
    <Box className={`output-pin ${stuck ? 'stuck' : ''}`} position="sticky" bottom={-3} zIndex={1} bg="bg" mx={-3} px={3} pb={3}
      boxShadow={stuck ? '0 -4px 12px rgba(0,0,0,0.25)' : undefined}>
      <MenuSection {...sectionLook('output', '5 · Output', LuVolume2)} open={open} onOpenChange={onOpenChange}>
        <Stack gap={2}>
          <Collapsible><Box ref={noteRef}><Note>The computed steady state. The tone stage applies to the harmonics below Nyquist only, so this leaves out the aliasing the rectifier and shaper cause in the real DSP. In the headset the mono signal goes on to Unity's spatialized speaker.</Note></Box></Collapsible>
          <OutputPicture/>
        </Stack>
      </MenuSection>
    </Box>
  );
});

export default function ThereminVoicePage() {
  useTitle('Theremin voice · musicality.computer');
  const [values, setValues] = useState(() => ({...loadValues(), ...followKnobs(loadMacros(), readKnobs()).values}));
  // Presets became a section on 2026-12-20: open where the stored list predates it, as it was always shown.
  const [open, setOpen] = useState<string[]>(() => {
    const stored = readJson(OPEN_KEY, {list: ['presets', 'bank', 'rectify', 'shape', 'tone', 'output'], presets: false});
    return stored.presets || stored.list.includes('presets') ? stored.list : [...stored.list, 'presets'];
  });
  const [play, setPlay] = useState<PlaySettings>(() => {
    const stored = readJson(PLAY_KEY, DEFAULT_PLAY);
    return isBox(stored.box) ? stored : {...stored, box: DEFAULT_BOX};
  });
  const [engine, setEngine] = useState<VoiceEngine | null>(null);
  const [oversampled, setOversampled] = useState(() => {
    try { return JSON.parse(localStorage.getItem(OVERSAMPLING_KEY) ?? 'true') !== false; } catch { return true; }
  });
  useEffect(() => writeJson(OVERSAMPLING_KEY, oversampled), [oversampled]);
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
  useEffect(() => writeJson(OPEN_KEY, {list: open, presets: true}), [open]);
  useEffect(() => writeJson(PLAY_KEY, play), [play]);

  const set = useCallback((id: number, value: number) => setValues(current => ({...current, [id]: clampValue(id, value)})), []);

  // ---- Macro knobs ----
  const [macros, setMacros] = useState<Macro[]>(() => followKnobs(loadMacros(), readKnobs()).macros);
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null);
  const [firstMacros] = useState(macros);
  useEffect(() => {
    saveMacros(macros);
    // Not as first read: a knob may have been turned since they were stored.
    if (macros !== firstMacros) rememberKnobs(positionsOf(macros));
  }, [macros, firstMacros]);
  // What the callbacks below read, so that they stay the same functions as the settings change.
  const latest = useRef({values, macros});
  latest.current = {values, macros};
  // A macro sets its parameters whenever it turns or one of its mappings changes.
  const changeMacro = useCallback((id: string, change: (macro: Macro) => Macro) => {
    const next = latest.current.macros.map(macro => macro.id === id ? change(macro) : macro);
    latest.current = {...latest.current, macros: next};
    setMacros(next);
    const changed = next.find(macro => macro.id === id);
    if (changed) setValues(current => ({...current, ...macroValues(changed)}));
  }, []);
  const turnMacro = useCallback((id: string, value: number) => changeMacro(id, macro => ({...macro, value})), [changeMacro]);
  // On the headset the theremin's timbre, reverb and third knobs turn the first three macros.
  useEffect(() => {
    const onKnob = (event: Event) => {
      const {index, value} = (event as CustomEvent<{index: number; value: number}>).detail ?? {};
      if (!Number.isInteger(index) || !Number.isFinite(value)) return;
      const turned = Math.min(1, Math.max(0, value));
      rememberKnobs(Array.from({length: index + 1}, (_, i) => i === index ? turned : undefined));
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
  // The dials show what is mapped, not how far a macro is turned: turning one leaves this as it was.
  const mappings = JSON.stringify(macros.map(({id, name, mappings}) => [id, name, mappings]));
  const mapped = useMemo(() => macros, [mappings]); // eslint-disable-line react-hooks/exhaustive-deps
  const macroEditing = useMemo((): MacroEditing => {
    const selected = mapped.find(macro => macro.id === selectedMacroId) ?? null;
    return {
      macros: mapped,
      selected,
      map: param => selected && changeMacro(selected.id, macro =>
        ({...macro, mappings: [...macro.mappings, defaultMapping(param, latest.current.values[param.id])]})),
      setRange: (paramId, from, to) => selected && changeMacro(selected.id, macro =>
        ({...macro, mappings: macro.mappings.map(mapping => mapping.paramId === paramId ? {paramId, from, to} : mapping)})),
      unmap: paramId => selected && setMacros(current => current.map(macro => macro.id === selected.id
        ? {...macro, mappings: macro.mappings.filter(mapping => mapping.paramId !== paramId)} : macro)),
    };
  }, [mapped, selectedMacroId, changeMacro]);
  const onOpenChange = useCallback((id: string, isOpen: boolean) =>
    setOpen(current => isOpen ? [...current.filter(other => other !== id), id] : current.filter(other => other !== id)), []);
  const resetValues = useCallback(() => setValues(defaultValues()), []);

  const [systemRate] = useState(systemSampleRate);
  const sampleRate = engine?.context.sampleRate ?? systemRate;
  const runtime = useMemo(() => runtimeValues(values, sampleRate), [values, sampleRate]);
  useEffect(() => engine?.setValues(runtime), [engine, runtime]);
  const runtimeAt = useCallback((rate: number) => runtimeValues(latest.current.values, rate), []);
  // The headset's panel shows the note the theremin plays; elsewhere, the audition's.
  const played = usePlayedNote(CONTROLS_ONLY);
  return (
    // As on the spiral page: the left column is the web page's own (here, the browser audition) and
    // the right column is what the headset's controls panel shows (/theremin/voice?panel=controls).
    // Each column scrolls on its own. The site's theme bar is not drawn here; its button sits in the
    // audition header, so the headset panel (?panel=controls) has none and keeps the last theme chosen.
    <MacroContext.Provider value={macroEditing}>
    <ValuesContext.Provider value={values}>
    <StagesProvider values={runtime} frequency={played ?? play.frequency} gain={play.gain} sampleRate={sampleRate}>
    <Toaster/>
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice">
      {!CONTROLS_ONLY && <Audition engine={engine} setEngine={setEngine} runtimeAt={runtimeAt} sampleRate={sampleRate} oversampled={oversampled}
        rolloffStart={values[ID.rolloffStart]} rolloffEnd={values[ID.rolloffEnd]} play={play} setPlay={setPlay}/>}
      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} pt={3} gap={3}
        // On its own (the headset's panel), the menu's 720 px column, centred by padding so the panel
        // still scrolls at the window's edge.
        px={CONTROLS_ONLY ? 'max(var(--chakra-spacing-3), calc((100% - 720px) / 2))' : 3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}} ref={panelRef}
        // Without this the browser shifts the scroll when the pinned block folds, unpinning it again.
        css={{overflowAnchor: 'none'}}>
      <Header/>
      <PresetsSection open={open.includes('presets')} onOpenChange={onOpenChange} macros={macros} onLoad={setValues} onLoadMacros={setMacros} onReset={resetValues}/>
      <MacrosSection open={open.includes('macros')} onOpenChange={onOpenChange} macros={macros} selectedId={selectedMacroId}
        onSelect={setSelectedMacroId} onChange={setMacros} onTurn={turnMacro}/>
      {STAGES.map(stage => (
        <StageSection key={stage.id} stage={stage} open={open.includes(stage.id)} onOpenChange={onOpenChange}
          changed={changedCount(values, stage.groups.flatMap(group => group.ids))} set={set}
          {...(stage.id === 'bank' && {stuck, sentinelRef})} {...(stage.id === 'rectify' && {oversampled, setOversampled})}/>
      ))}
      {/* Pinned to the bottom of the panel while the stages above it scroll, so the result of each
          change stays in view; it settles into its own place once scrolled to. */}
      <OutputSection open={open.includes('output')} onOpenChange={onOpenChange} stuck={outputStuck} noteRef={outputNoteRef}/>
      <Box ref={outputEndRef} h="1px" mt={-3} aria-hidden="true"/>

      </Stack>
    </Flex>
    </StagesProvider>
    </ValuesContext.Provider>
    </MacroContext.Provider>
  );
}
