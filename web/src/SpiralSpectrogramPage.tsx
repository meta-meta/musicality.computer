import {useCallback, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Heading, HStack, Input, Link, Stack, Text, Textarea} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {SpiralVisualizer} from './visualizer/SpiralVisualizer.tsx';
import {connectSpaceMouse, requestViewReset, spaceMouseCanConnect, useSpaceMouseName} from './visualizer/spaceMouse.ts';
import {BINS_PER_OCTAVE} from './visualizer/audioSource.ts';
import type {SourceKind} from './visualizer/audioSource.ts';
import {jiLandmarks} from './visualizer/landmarks.ts';
import {useSpiralSources} from './spiral/useSpiralEngine.ts';
import type {SpiralStatus} from './spiral/useSpiralEngine.ts';
import {CONTROLS_ONLY, sendCommand, watchStatus} from './spiral/remote.ts';
import {focusPluginAvailable} from './spiral/focusPlugin.ts';
import {
  defaultSettings,
  JI_PRESETS,
  loadSettings,
  MAX_HARMONIC_LIMIT,
  minFrequency,
  MUSIC_TOLERANCE_HZ,
  referenceFrequency,
  referencePitchClass,
  saveSettings,
  TUNER_TOLERANCE_HZ,
  visualizerConfig,
  withA4,
} from './spiral/settings.ts';
import {ReferencePicker} from './spiral/ReferencePicker.tsx';
import type {SpaceMouseMode, SpiralDisplay, SpiralSettings, SpiralView, TetLabels} from './spiral/settings.ts';
import {pitchLabel} from './lumatone/leadSheet/labels.ts';
import {Slider} from './components/chakra-ui/slider.tsx';
import {Switch} from './components/chakra-ui/switch.tsx';
import {StepperInput} from './components/chakra-ui/stepper-input.tsx';
import {NativeSelectField, NativeSelectRoot} from './components/chakra-ui/native-select.tsx';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';
import {IoChevronDown, IoChevronForward} from 'react-icons/io5';
import {css, tonneggRgb} from './visualizer/color.ts';
import type {Theme} from './visualizer/frame.ts';

type RangeProps = {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
};

function Range({label, value, display, min, max, step, onChange}: RangeProps) {
  return (
    <Box>
      <Flex justifyContent="space-between" fontSize="sm">
        <Text>{label}</Text>
        <Text color="fg.muted">{display}</Text>
      </Flex>
      <Slider
        aria-label={[label]}
        size="sm"
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={event => onChange(event.value[0])}
      />
    </Box>
  );
}

type ChoiceProps<T extends string> = {
  label: string;
  value: T;
  options: {value: T; label: string}[];
  onChange: (value: T) => void;
};

function Choice<T extends string>({label, value, options, onChange}: ChoiceProps<T>) {
  // On a headset web panel a native select would open a system dialog that the panel
  // cannot show, so the controls-only panel lists the options as buttons.
  if (CONTROLS_ONLY) {
    return (
      <Stack gap={1} fontSize="sm">
        <Text>{label}</Text>
        <Flex wrap="wrap" gap={1} role="radiogroup" aria-label={label}>
          {options.map(option => (
            <Button
              key={option.value}
              size="xs"
              role="radio"
              aria-checked={option.value === value}
              variant={option.value === value ? 'solid' : 'outline'}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </Flex>
      </Stack>
    );
  }
  return (
    <Flex alignItems="center" justifyContent="space-between" gap={2} fontSize="sm">
      <Text flexShrink={0}>{label}</Text>
      <NativeSelectRoot size="sm" width="13rem">
        <NativeSelectField aria-label={label} value={value} onChange={event => onChange(event.currentTarget.value as T)}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </NativeSelectField>
      </NativeSelectRoot>
    </Flex>
  );
}

// The settings sections, in order. Each takes the Tonnegg colour of one step of a major scale on
// 1:1 (step is in twelfths of an octave), so the colours run down the column in the order they
// run round the spiral. The assignment is this page's own; Tonnegg colours name intervals, not menus.
const SECTIONS = [
  {id: 'source', emoji: '🎤', title: 'Source', step: 0},
  {id: 'reference', emoji: '🎯', title: 'Reference and range', step: 2},
  {id: 'view', emoji: '👁️', title: 'View', step: 4},
  {id: 'level', emoji: '🎚️', title: 'Level', step: 5},
  {id: 'landmarks', emoji: '📍', title: 'Landmarks', step: 7},
  {id: 'analysis', emoji: '🔬', title: 'Analysis', step: 9},
  {id: 'mouse3d', emoji: '🕹️', title: '3D mouse', step: 11},
] as const;
type SectionId = typeof SECTIONS[number]['id'];

// Heading lightness: lighter than the spiral's middle octave (0.5) on the dark theme and darker on
// the light one, so that every hue reads as text.
const SECTION_LIGHTNESS: Record<Theme, number> = {dark: 0.72, light: 0.45};
const sectionColor = (step: number, theme: Theme) => {
  const lightness = SECTION_LIGHTNESS[theme];
  return css(tonneggRgb(step / 12, 0, [lightness, lightness]));
};

type SectionProps = {
  id: SectionId;
  emoji: string;
  title: string;
  color: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
};

function Section({id, emoji, title, color, open, onToggle, children}: SectionProps) {
  return (
    <Stack gap={2} borderTopWidth="1px" pt={2}>
      <Heading as="h2" size="sm" color={color}>
        <Flex
          as="button"
          w="full"
          alignItems="center"
          gap={2}
          py={1}
          textAlign="left"
          cursor="pointer"
          aria-expanded={open}
          aria-controls={`spiral-section-${id}`}
          onClick={onToggle}
        >
          <span aria-hidden="true">{emoji}</span>
          <Box flex="1">{title}</Box>
          {open ? <IoChevronDown aria-hidden="true"/> : <IoChevronForward aria-hidden="true"/>}
        </Flex>
      </Heading>
      {open && (
        <Stack id={`spiral-section-${id}`} gap={2} pl={3} pb={1} borderLeftWidth="2px" borderLeftColor={color}>
          {children}
        </Stack>
      )}
    </Stack>
  );
}

const MIN_A4 = 415;
const MAX_A4 = 466;
const hz = (value: number) => `${value.toFixed(value < 100 ? 1 : 0)} Hz`;
const count = (value: number) => value >= 1e6 ? `${(value / 1e6).toFixed(1)} million` : `${Math.round(value / 1e3)} thousand`;

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export default function SpiralSpectrogramPage() {
  useTitle('Spiral spectrogram · musicality.computer');
  const [settings, setSettings] = useState(loadSettings);
  const [running, setRunning] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [status, setStatus] = useState<SpiralStatus>('off');
  const [error, setError] = useState('');
  const spaceMouse = useSpaceMouseName();
  const [spaceMouseError, setSpaceMouseError] = useState('');

  useEffect(() => saveSettings(settings), [settings]);

  const set = <K extends keyof SpiralSettings>(key: K, value: SpiralSettings[K]) =>
    setSettings(current => ({...current, [key]: value}));
  const {source, toneRatios, toneAudible} = settings;

  // "]" opens and closes the settings sidebar, except while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ']' || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      event.preventDefault();
      setSettings(current => ({...current, sidebar: !current.sidebar}));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onStatus = useCallback((next: SpiralStatus, message?: string) => {
    setStatus(next);
    if (message) {
      setError(message);
      setRunning(false);
    }
  }, []);

  // As a controls-only panel this page draws and listens to nothing itself: a view page
  // (/spiral/stereo?remote=1) follows the saved settings and these commands, and reports back.
  const {sources, focusLoaded, midiReady, midiInputCount} = useSpiralSources({settings, running: running && !CONTROLS_ONLY, frozen, onStatus});
  useEffect(() => {
    if (CONTROLS_ONLY) sendCommand({running, frozen});
  }, [running, frozen]);
  useEffect(() => CONTROLS_ONLY ? watchStatus(({status: next, error: message}) => onStatus(next, message || undefined)) : undefined, [onStatus]);
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  const openSections = settings.openSections.split(',');
  const section = (id: SectionId) => {
    const {emoji, title, step} = SECTIONS.find(candidate => candidate.id === id)!;
    return {
      id,
      emoji,
      title,
      color: sectionColor(step, theme),
      open: openSections.includes(id),
      onToggle: () => setSettings(current => {
        const open = current.openSections.split(',').filter(Boolean);
        return {...current, openSections: (open.includes(id) ? open.filter(other => other !== id) : [...open, id]).join(',')};
      }),
    };
  };
  const config = useMemo(() => visualizerConfig(settings, focusLoaded), [settings, focusLoaded]);

  const reference = referenceFrequency(settings);
  const low = minFrequency(settings);
  const tonicMode = settings.labels12 === 'none' ? 'jazz' : settings.labels12;
  // Retuning A4 carries the reference with it, so it stays the same note.
  const setA4 = (a4: number) => setSettings(current => withA4(current, Math.min(MAX_A4, Math.max(MIN_A4, a4))));
  const referenceMidi = 69 + 12 * Math.log2(reference / settings.a4);
  const referenceCents = Math.round((referenceMidi - Math.round(referenceMidi)) * 100);
  const jiCount = jiLandmarks(settings.jiText).length;
  const harmonicSpokes = Math.ceil(settings.harmonicLimit / 2);
  const jiPreset = JI_PRESETS.find(preset => preset.ratios === settings.jiText)?.name ?? 'Custom';
  const trailCells = Math.ceil(settings.octaves * BINS_PER_OCTAVE / Math.max(1, Math.round(settings.pitchStepCents * BINS_PER_OCTAVE / 1200))) * settings.timeSteps;

  return (
    // The app's colour-mode bar (56px tall, with a -40px bottom margin) leaves 16px above every
    // page, which made a page one window tall scroll. Adjoining negative margins collapse to the
    // larger one, so the margin here has to cover the bar's whole height to start at the top.
    // A controls-only page is one window tall at any width, so its settings column scrolls
    // rather than the page.
    <Flex direction={{base: 'column', lg: 'row'}} mt={-14} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh">
      {/* A controls-only page is just the settings column; the view is another page, on its own panel. */}
      <Box position="relative" display={CONTROLS_ONLY ? 'none' : undefined} flex="1" minW={0} h={settings.sidebar ? {base: '100vw', lg: 'full'} : '100vh'} maxH="100vh">
        {!settings.sidebar && !CONTROLS_ONLY && (
          <Button size="xs" variant="surface" position="absolute" top={16} right={3} zIndex={1} title="Show settings ( ] )" onClick={() => set('sidebar', true)}>
            Settings ]
          </Button>
        )}
        {!CONTROLS_ONLY && <SpiralVisualizer sources={sources} frozen={frozen} theme={theme} {...config}/>}
      </Box>

      <Stack id="spiral-settings" display={settings.sidebar || CONTROLS_ONLY ? 'flex' : 'none'} w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: '23rem'}} flexShrink={CONTROLS_ONLY ? 1 : 0} minH={0} p={3} pt={16} gap={3} overflowY="auto" textAlign="left">
        <Box>
          <Flex alignItems="center" justifyContent="space-between" gap={2}>
            <Heading as="h1" size="md">Spiral spectrogram</Heading>
            <Button size="xs" variant="outline" display={CONTROLS_ONLY ? 'none' : undefined} title="Hide settings ( ] )" aria-controls="spiral-settings" aria-expanded={settings.sidebar} onClick={() => set('sidebar', false)}>
              Hide ]
            </Button>
          </Flex>
          <Text fontSize="xs" color="fg.muted">
            One turn per octave. Color is the interval from the 1:1 reference.{' '}
            <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
          </Text>
        </Box>

        <Section {...section('source')}>
          <Choice
            label="Input"
            value={source}
            onChange={(value: SourceKind) => set('source', value)}
            options={[{value: 'mic', label: 'Microphone'}, {value: 'tone', label: 'Test tone'}]}
          />
          {source === 'tone' && (
            <>
              <Flex alignItems="center" justifyContent="space-between" gap={2} fontSize="sm">
                <Text flexShrink={0}>Tone ratios</Text>
                <Input
                  aria-label="Test tone ratios"
                  size="sm"
                  width="13rem"
                  value={toneRatios}
                  onChange={event => set('toneRatios', event.currentTarget.value)}
                />
              </Flex>
              <Switch size="sm" checked={toneAudible} onCheckedChange={event => set('toneAudible', event.checked)}>
                Hear the test tone
              </Switch>
            </>
          )}
          <HStack>
            <Button size="sm" colorPalette={running ? 'red' : 'green'} onClick={() => {
              setError('');
              setFrozen(false);
              setRunning(!running);
            }}>
              {running ? 'Stop' : 'Start'}
            </Button>
            <Button size="sm" variant="outline" disabled={status !== 'listening'} onClick={() => setFrozen(!frozen)}>
              {frozen ? 'Resume' : 'Freeze'}
            </Button>
            <Text fontSize="xs" color="fg.muted">
              {status === 'starting' ? 'Starting…' : status === 'listening' ? (frozen ? 'Frozen' : 'Listening') : 'Off'}
            </Text>
          </HStack>
          {error && <Text fontSize="sm" color="red.500" role="alert">{error}</Text>}
          <Switch size="sm" checked={settings.midi} onCheckedChange={event => set('midi', event.checked)}>
            Show MIDI notes
          </Switch>
          {settings.midi && (
            <>
              <Text fontSize="xs" color="fg.muted">
                {midiReady
                  ? `Held notes from ${midiInputCount} MIDI ${midiInputCount === 1 ? 'input' : 'inputs'} are drawn at their 12-TET pitch from A4, with pitch bend. They show without Start.`
                  : 'MIDI is not available in this browser, or access was not granted.'}
              </Text>
              <Range label="MIDI bend range" display={`±${settings.midiBendRange} semitones`} min={0} max={24} step={1} value={settings.midiBendRange} onChange={value => set('midiBendRange', value)}/>
            </>
          )}
        </Section>

        <Section {...section('reference')}>
          <ReferencePicker
            value={reference}
            a4={settings.a4}
            onChange={value => set('referenceHz', value)}
            onA4Change={setA4}
          />
          <Range label="A4" display={`${settings.a4.toFixed(1)} Hz`} min={MIN_A4} max={MAX_A4} step={0.1} value={settings.a4} onChange={setA4}/>
          <Text fontSize="xs" color="fg.muted">
            1:1 is {hz(reference)}: 12-TET note {pitchLabel(referencePitchClass(settings), tonicMode)}{referenceCents ? ` ${referenceCents > 0 ? '+' : '−'}${Math.abs(referenceCents)}¢` : ''} with A4 at {settings.a4.toFixed(1)} Hz. Moving A4 moves 1:1 with it.
          </Text>
          <Range label="Octaves below 1:1" display={`from ${hz(low)}`} min={1} max={4} step={1} value={settings.octavesBelow} onChange={value => set('octavesBelow', value)}/>
          <Range label="Octaves shown" display={`to ${hz(low * 2 ** settings.octaves)}`} min={3} max={9} step={1} value={settings.octaves} onChange={value => set('octaves', value)}/>
          <Switch size="sm" checked={settings.counterclockwise} onCheckedChange={event => set('counterclockwise', event.checked)}>
            Pitch rises counterclockwise
          </Switch>
        </Section>

        <Section {...section('view')}>
          <Choice<SpiralDisplay>
            label="View"
            value={settings.display}
            onChange={value => set('display', value)}
            options={[
              {value: 'flat', label: 'Flat spiral'},
              {value: 'trail', label: '3D trail, ribbons'},
              {value: 'particles', label: '3D trail, particles'},
            ]}
          />
          {settings.display !== 'flat' && (
            <Button size="xs" variant="outline" alignSelf="flex-start" onClick={requestViewReset}>
              Reset view
            </Button>
          )}
          {/* The camera is the web 3D view's; a controls-only panel drives views that set their own. */}
          {settings.display !== 'flat' && !CONTROLS_ONLY && (
            <Range label="Field of view" display={`${settings.cameraFov.toFixed(0)}°`} min={10} max={120} step={1} value={settings.cameraFov} onChange={value => set('cameraFov', value)}/>
          )}
          <Range label="Line thickness" display={`${settings.thickness.toFixed(2)}×`} min={0.3} max={3} step={0.01} value={settings.thickness} onChange={value => set('thickness', value)}/>
          <Range label="Lightness per octave" display={settings.lightnessPerOctave.toFixed(3)} min={0} max={0.15} step={0.001} value={settings.lightnessPerOctave} onChange={value => set('lightnessPerOctave', value)}/>
          {settings.display !== 'flat' && (
            <>
              <Heading as="h3" size="xs">Trail</Heading>
              <Range label="Trail length" display={`${settings.trailSeconds.toFixed(1)} s`} min={2} max={30} step={0.1} value={settings.trailSeconds} onChange={value => set('trailSeconds', value)}/>
              <Range
                label="Time to depth"
                display={`${settings.trailDepthPerSecond.toFixed(2)} radii/s (${(settings.trailDepthPerSecond * settings.trailSeconds).toFixed(1)} in all)`}
                min={0.02} max={2} step={0.01}
                value={settings.trailDepthPerSecond}
                onChange={value => set('trailDepthPerSecond', value)}
              />
              <Switch size="sm" checked={settings.trailTowardViewer} onCheckedChange={event => set('trailTowardViewer', event.checked)}>
                Trail comes toward you
              </Switch>
              <Heading as="h3" size="xs">Trail detail</Heading>
              <Range label="Pitch step" display={`${settings.pitchStepCents}¢`} min={2} max={24} step={2} value={settings.pitchStepCents} onChange={value => set('pitchStepCents', value)}/>
              <Range
                label="Time steps"
                display={`${settings.timeSteps} (${Math.round(1000 * settings.trailSeconds / settings.timeSteps)} ms each)`}
                min={30}
                max={480}
                step={1}
                value={settings.timeSteps}
                onChange={value => set('timeSteps', value)}
              />
              <Text fontSize="xs" color="fg.muted">
                {settings.display === 'particles'
                  ? `Up to ${count(trailCells)} particles, blended as light on the dark theme and as pigment on the light one.`
                  : `About ${count(trailCells * 4)} triangles.`}
                {' '}Smaller pitch steps and more time steps are finer but cost more to draw; changing either clears the trail.
              </Text>
              {settings.display === 'particles' && (
                <>
                  <Heading as="h3" size="xs">Particles</Heading>
                  <Range label="Particle size" display={`${settings.particleSize.toFixed(2)}×`} min={0.2} max={4} step={0.01} value={settings.particleSize} onChange={value => set('particleSize', value)}/>
                  <Range label="Particle opacity" display={settings.particleOpacity.toFixed(3)} min={0.01} max={1} step={0.005} value={settings.particleOpacity} onChange={value => set('particleOpacity', value)}/>
                </>
              )}
            </>
          )}
        </Section>

        <Section {...section('level')}>
          <Range label="Sensitivity" display={`${settings.gainDb > 0 ? '+' : ''}${settings.gainDb.toFixed(1)} dB`} min={-20} max={70} step={0.1} value={settings.gainDb} onChange={value => set('gainDb', value)}/>
          <Range label="Dynamic range" display={`${settings.rangeDb.toFixed(1)} dB`} min={20} max={100} step={0.1} value={settings.rangeDb} onChange={value => set('rangeDb', value)}/>
          <Range label="Contrast" display={settings.contrast.toFixed(2)} min={0.5} max={4} step={0.01} value={settings.contrast} onChange={value => set('contrast', value)}/>
          <Switch size="sm" checked={settings.aWeighting} onCheckedChange={event => set('aWeighting', event.checked)}>
            A-weighting (quieter lows, as heard)
          </Switch>
        </Section>

        <Section {...section('landmarks')}>
          <Switch size="sm" checked={settings.show12} onCheckedChange={event => set('show12', event.checked)}>
            12-TET
          </Switch>
          <Choice<TetLabels>
            label="12-TET labels"
            value={settings.labels12}
            onChange={value => set('labels12', value)}
            options={[{value: 'dozenal', label: 'Dozenal'}, {value: 'jazz', label: 'Jazz'}, {value: 'none', label: 'None'}]}
          />
          <Switch size="sm" checked={settings.showJi} onCheckedChange={event => set('showJi', event.checked)}>
            JI tuning system
          </Switch>
          <Choice
            label="JI system"
            value={jiPreset}
            onChange={value => {
              const preset = JI_PRESETS.find(candidate => candidate.name === value);
              if (preset) setSettings(current => ({...current, jiText: preset.ratios, showJi: true}));
            }}
            options={[...JI_PRESETS.map(preset => ({value: preset.name, label: preset.name})), ...(jiPreset === 'Custom' ? [{value: 'Custom', label: 'Custom'}] : [])]}
          />
          <Textarea
            aria-label="JI ratios"
            size="sm"
            rows={3}
            value={settings.jiText}
            onChange={event => set('jiText', event.currentTarget.value)}
          />
          <Text fontSize="xs" color="fg.muted">
            Ratios above 1:1, such as 3/2 or 7:4, separated by spaces. {jiCount} octave {jiCount === 1 ? 'class' : 'classes'} shown.
          </Text>
          <Switch size="sm" checked={settings.showHarmonics} onCheckedChange={event => set('showHarmonics', event.checked)}>
            Harmonic series of 1:1
          </Switch>
          <Flex alignItems="center" justifyContent="space-between" gap={2} fontSize="sm">
            <Text>Highest harmonic</Text>
            <StepperInput
              aria-label="Highest harmonic"
              min={1}
              max={MAX_HARMONIC_LIMIT}
              value={String(settings.harmonicLimit)}
              onValueChange={event => {
                if (Number.isFinite(event.valueAsNumber)) setSettings(current => ({...current, harmonicLimit: event.valueAsNumber, showHarmonics: true}));
              }}
            />
          </Flex>
          <Text fontSize="xs" color="fg.muted">
            Harmonics 1 to {settings.harmonicLimit} of {hz(reference)}. A harmonic and its octaves share a spoke (×3, ×6, ×12), so {harmonicSpokes} {harmonicSpokes === 1 ? 'spoke is' : 'spokes are'} shown, named by the odd harmonic.
          </Text>
          <Switch size="sm" checked={settings.harmonicsFollow} onCheckedChange={event => setSettings(current => ({...current, harmonicsFollow: event.checked, showHarmonics: event.checked || current.showHarmonics}))}>
            Harmonics follow the fundamental
          </Switch>
          <Text fontSize="xs" color="fg.muted">
            The spokes turn to the harmonic series of the note that is sounding, instead of staying on 1:1. The note is guessed from the strongest stack of harmonics on the spiral.
          </Text>
        </Section>

        <Section {...section('analysis')}>
          <Choice
            label="Window"
            value={String(settings.fftSize)}
            onChange={value => set('fftSize', Number(value))}
            options={[2048, 4096, 8192, 16384].map(size => ({value: String(size), label: `${size} samples (~${Math.round(size / 48)} ms)`}))}
          />
          <Text fontSize="xs" color="fg.muted">
            A longer window separates close low partials but responds more slowly.
          </Text>
          <Heading as="h3" size="xs">Focus</Heading>
          {!focusPluginAvailable && (
            <Text fontSize="xs" color="fg.muted">
              This build does not include the focus plugin, so the spiral shows the plain spectrum.
            </Text>
          )}
          {focusPluginAvailable && (
            <>
              <HStack>
                <Button size="xs" variant={settings.toleranceHz === TUNER_TOLERANCE_HZ ? 'solid' : 'outline'} onClick={() => set('toleranceHz', TUNER_TOLERANCE_HZ)}>
                  Tuner
                </Button>
                <Button size="xs" variant={settings.toleranceHz === MUSIC_TOLERANCE_HZ ? 'solid' : 'outline'} onClick={() => set('toleranceHz', MUSIC_TOLERANCE_HZ)}>
                  Music
                </Button>
              </HStack>
              <Range
                label="Tolerance"
                display={`±${settings.toleranceHz.toFixed(2)} Hz`}
                min={-2}
                max={4.3}
                step={0.005}
                value={Math.log2(settings.toleranceHz)}
                onChange={value => set('toleranceHz', Number((2 ** value).toPrecision(4)))}
              />
              <Text fontSize="xs" color="fg.muted">
                A partial shows only while its frequency holds steady within this tolerance. Narrow it to tune; widen it for vibrato and moving lines.
              </Text>
              <Choice<SpiralView>
                label="Show"
                value={settings.view}
                onChange={value => set('view', value)}
                options={[
                  {value: 'focused', label: 'Focused partials'},
                  {value: 'both', label: 'Focused, rest in grey'},
                  {value: 'magnitude', label: 'Plain spectrum'},
                ]}
              />
            </>
          )}
        </Section>

        {/* The 3D mouse moves the web 3D views, which a controls-only panel does not show. */}
        {!CONTROLS_ONLY && (
          <Section {...section('mouse3d')}>
            {settings.display === 'flat' && (
              <Text fontSize="xs" color="fg.muted">The 3D mouse moves the 3D views. Choose one under View.</Text>
            )}
            <HStack flexWrap="wrap">
              {spaceMouseCanConnect && !spaceMouse && (
                <Button size="xs" variant="outline" onClick={async () => setSpaceMouseError(await connectSpaceMouse())}>
                  Connect 3D mouse
                </Button>
              )}
              <Text fontSize="xs" color="fg.muted" flex="1" minW="8rem">
                {spaceMouse ? `3D mouse: ${spaceMouse}` : 'A SpaceNavigator can move the spiral or the camera.'}
              </Text>
            </HStack>
            {spaceMouseError && <Text fontSize="xs" color="red.500" role="alert">{spaceMouseError}</Text>}
            {spaceMouse && (
              <>
                <Choice<SpaceMouseMode>
                  label="3D mouse moves"
                  value={settings.spaceMouseMode}
                  onChange={value => set('spaceMouseMode', value)}
                  options={[{value: 'spiral', label: 'The spiral'}, {value: 'camera', label: 'The camera'}]}
                />
                <Range label="Inertia" display={settings.spaceMouseInertia ? `${settings.spaceMouseInertia.toFixed(2)} s` : 'off'} min={0} max={3} step={0.01} value={settings.spaceMouseInertia} onChange={value => set('spaceMouseInertia', value)}/>
                <Heading as="h3" size="xs">Move</Heading>
                <Range label="Speed" display={`${settings.spaceMouseMoveSpeed.toFixed(2)}×`} min={0.05} max={4} step={0.01} value={settings.spaceMouseMoveSpeed} onChange={value => set('spaceMouseMoveSpeed', value)}/>
                <Flex gap={3} wrap="wrap" alignItems="center" fontSize="sm">
                  <Text>Invert</Text>
                  <Switch size="sm" title="Left and right" checked={settings.spaceMouseInvertX} onCheckedChange={event => set('spaceMouseInvertX', event.checked)}>
                    X
                  </Switch>
                  <Switch size="sm" title="Up and down" checked={settings.spaceMouseInvertY} onCheckedChange={event => set('spaceMouseInvertY', event.checked)}>
                    Y
                  </Switch>
                  <Switch size="sm" title="In and out" checked={settings.spaceMouseInvertZ} onCheckedChange={event => set('spaceMouseInvertZ', event.checked)}>
                    Z
                  </Switch>
                </Flex>
                <Heading as="h3" size="xs">Rotate</Heading>
                <Range label="Speed" display={`${settings.spaceMouseRotateSpeed.toFixed(2)}×`} min={0.05} max={4} step={0.01} value={settings.spaceMouseRotateSpeed} onChange={value => set('spaceMouseRotateSpeed', value)}/>
                <Flex gap={3} wrap="wrap" alignItems="center" fontSize="sm">
                  <Text>Invert</Text>
                  <Switch size="sm" checked={settings.spaceMouseInvertTilt} onCheckedChange={event => set('spaceMouseInvertTilt', event.checked)}>
                    Tilt
                  </Switch>
                  <Switch size="sm" checked={settings.spaceMouseInvertRoll} onCheckedChange={event => set('spaceMouseInvertRoll', event.checked)}>
                    Roll
                  </Switch>
                  <Switch size="sm" checked={settings.spaceMouseInvertYaw} onCheckedChange={event => set('spaceMouseInvertYaw', event.checked)}>
                    Yaw
                  </Switch>
                </Flex>
              </>
            )}
          </Section>
        )}

        <Button size="xs" variant="ghost" alignSelf="flex-start" onClick={() => setSettings(current => ({...defaultSettings, openSections: current.openSections}))}>
          Reset settings
        </Button>

        <Text fontSize="xs" color="fg.muted" borderTopWidth="1px" pt={3}>
          The spiral layout{focusPluginAvailable ? ' and the phase-constancy focus follow' : ' follows'} T. Hélie and C. Picasso,{' '}
          <Link href="https://dafx.de/paper-archive/details/yc8lNyEfpn6l1_o-O-seNA" target="_blank" rel="noreferrer" textDecoration="underline">
            “The Snail: a real-time software application to visualize sounds”
          </Link>
          , Proc. DAFx-17, Edinburgh, 2017, pp. 443–450. This page is an independent implementation and is not affiliated with IRCAM.
        </Text>
      </Stack>
    </Flex>
  );
}
