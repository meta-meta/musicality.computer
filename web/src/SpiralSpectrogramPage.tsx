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

function Group({title, children}: {title: string; children: ReactNode}) {
  return (
    <Stack gap={2} borderTopWidth="1px" pt={3}>
      <Heading as="h2" size="sm">{title}</Heading>
      {children}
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
    <Flex direction={{base: 'column', lg: 'row'}} h={{lg: '100vh'}} minH="100vh">
      {/* A controls-only page is just the settings column; the view is another page, on its own panel. */}
      <Box position="relative" display={CONTROLS_ONLY ? 'none' : undefined} flex="1" minW={0} h={settings.sidebar ? {base: '100vw', lg: 'full'} : '100vh'} maxH="100vh">
        {!settings.sidebar && !CONTROLS_ONLY && (
          <Button size="xs" variant="surface" position="absolute" top={12} right={3} zIndex={1} title="Show settings ( ] )" onClick={() => set('sidebar', true)}>
            Settings ]
          </Button>
        )}
        {!CONTROLS_ONLY && <SpiralVisualizer sources={sources} frozen={frozen} theme={theme} {...config}/>}
      </Box>

      <Stack id="spiral-settings" display={settings.sidebar || CONTROLS_ONLY ? 'flex' : 'none'} w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: '23rem'}} flexShrink={0} p={3} pt={12} gap={3} overflowY="auto" textAlign="left">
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

        <Stack gap={2}>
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
        </Stack>

        <Group title="Display">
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
            <>
              <Range label="Trail length" display={`${settings.trailSeconds.toFixed(1)} s`} min={2} max={30} step={0.1} value={settings.trailSeconds} onChange={value => set('trailSeconds', value)}/>
              <Switch size="sm" checked={settings.trailTowardViewer} onCheckedChange={event => set('trailTowardViewer', event.checked)}>
                Trail comes toward you
              </Switch>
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
              {settings.display === 'particles' && (
                <>
                  <Range label="Particle size" display={`${settings.particleSize.toFixed(2)}×`} min={0.2} max={4} step={0.01} value={settings.particleSize} onChange={value => set('particleSize', value)}/>
                  <Range label="Particle opacity" display={settings.particleOpacity.toFixed(3)} min={0.01} max={1} step={0.005} value={settings.particleOpacity} onChange={value => set('particleOpacity', value)}/>
                </>
              )}
              <Text fontSize="xs" color="fg.muted">
                {settings.display === 'particles'
                  ? `Up to ${count(trailCells)} particles, blended as light on the dark theme and as pigment on the light one.`
                  : `About ${count(trailCells * 4)} triangles.`}
                {' '}Smaller pitch steps and more time steps are finer but cost more to draw; changing either clears the trail.
              </Text>
              <HStack>
                {spaceMouseCanConnect && !spaceMouse && (
                  <Button size="xs" variant="outline" onClick={async () => setSpaceMouseError(await connectSpaceMouse())}>
                    Connect 3D mouse
                  </Button>
                )}
                <Text fontSize="xs" color="fg.muted">
                  {spaceMouse ? `3D mouse: ${spaceMouse}` : 'A SpaceNavigator can move the spiral or the camera.'}
                </Text>
                <Button size="xs" variant="outline" ml="auto" onClick={requestViewReset}>
                  Reset view
                </Button>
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
            </>
          )}
        </Group>

        <Group title="Focus">
          {!focusPluginAvailable && (
            <Text fontSize="xs" color="fg.muted">
              This build does not include the focus plugin, so the spiral shows the plain spectrum.
            </Text>
          )}
          {focusPluginAvailable && (<>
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
          </>)}
        </Group>

        <Group title="Level">
          <Range label="Sensitivity" display={`${settings.gainDb > 0 ? '+' : ''}${settings.gainDb.toFixed(1)} dB`} min={-20} max={70} step={0.1} value={settings.gainDb} onChange={value => set('gainDb', value)}/>
          <Range label="Dynamic range" display={`${settings.rangeDb.toFixed(1)} dB`} min={20} max={100} step={0.1} value={settings.rangeDb} onChange={value => set('rangeDb', value)}/>
          <Range label="Contrast" display={settings.contrast.toFixed(2)} min={0.5} max={4} step={0.01} value={settings.contrast} onChange={value => set('contrast', value)}/>
          <Range label="Line thickness" display={`${settings.thickness.toFixed(2)}×`} min={0.3} max={3} step={0.01} value={settings.thickness} onChange={value => set('thickness', value)}/>
          <Switch size="sm" checked={settings.aWeighting} onCheckedChange={event => set('aWeighting', event.checked)}>
            A-weighting (quieter lows, as heard)
          </Switch>
        </Group>

        <Group title="Reference and range">
          <ReferencePicker
            value={reference}
            a4={settings.a4}
            onChange={value => set('referenceHz', value)}
            onA4Change={setA4}
          />
          <Range label="A4" display={`${settings.a4.toFixed(1)} Hz`} min={MIN_A4} max={MAX_A4} step={0.1} value={settings.a4} onChange={setA4}/>
          <Range label="Octaves below 1:1" display={`from ${hz(low)}`} min={1} max={4} step={1} value={settings.octavesBelow} onChange={value => set('octavesBelow', value)}/>
          <Range label="Octaves shown" display={`to ${hz(low * 2 ** settings.octaves)}`} min={3} max={9} step={1} value={settings.octaves} onChange={value => set('octaves', value)}/>
          <Switch size="sm" checked={settings.counterclockwise} onCheckedChange={event => set('counterclockwise', event.checked)}>
            Pitch rises counterclockwise
          </Switch>
          <Choice
            label="Window"
            value={String(settings.fftSize)}
            onChange={value => set('fftSize', Number(value))}
            options={[2048, 4096, 8192, 16384].map(size => ({value: String(size), label: `${size} samples (~${Math.round(size / 48)} ms)`}))}
          />
          <Text fontSize="xs" color="fg.muted">
            1:1 is {hz(reference)}: 12-TET note {pitchLabel(referencePitchClass(settings), tonicMode)}{referenceCents ? ` ${referenceCents > 0 ? '+' : '−'}${Math.abs(referenceCents)}¢` : ''} with A4 at {settings.a4.toFixed(1)} Hz. Moving A4 moves 1:1 with it. A longer window separates close low partials but responds more slowly.
          </Text>
        </Group>

        <Group title="Landmarks">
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
          <Range label="Lightness per octave" display={settings.lightnessPerOctave.toFixed(3)} min={0} max={0.15} step={0.001} value={settings.lightnessPerOctave} onChange={value => set('lightnessPerOctave', value)}/>
        </Group>

        <Button size="xs" variant="ghost" alignSelf="flex-start" onClick={() => setSettings(defaultSettings)}>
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
