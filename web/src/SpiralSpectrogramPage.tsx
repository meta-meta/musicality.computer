import {useCallback, useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Heading, HStack, Input, Link, Stack, Text, Textarea} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {SpiralSpectrogram} from './spiral/SpiralSpectrogram.tsx';
import type {SpiralStatus} from './spiral/SpiralSpectrogram.tsx';
import type {SourceKind} from './spiral/engine.ts';
import {
  defaultSettings,
  JI_PRESETS,
  jiLandmarks,
  loadSettings,
  minFrequency,
  MUSIC_TOLERANCE_HZ,
  referenceFrequency,
  saveSettings,
  TUNER_TOLERANCE_HZ,
} from './spiral/settings.ts';
import type {SpiralSettings, SpiralView, TetLabels} from './spiral/settings.ts';
import {pitchLabel} from './lumatone/leadSheet/labels.ts';
import {Slider} from './components/chakra-ui/slider.tsx';
import {Switch} from './components/chakra-ui/switch.tsx';
import {NativeSelectField, NativeSelectRoot} from './components/chakra-ui/native-select.tsx';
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

const hz = (value: number) => `${value.toFixed(value < 100 ? 1 : 0)} Hz`;

export default function SpiralSpectrogramPage() {
  useTitle('Spiral spectrogram · musicality.computer');
  const [settings, setSettings] = useState(loadSettings);
  const [source, setSource] = useState<SourceKind>('mic');
  const [running, setRunning] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [toneRatios, setToneRatios] = useState('1/1 5/4 3/2');
  const [toneAudible, setToneAudible] = useState(false);
  const [status, setStatus] = useState<SpiralStatus>('off');
  const [error, setError] = useState('');

  useEffect(() => saveSettings(settings), [settings]);

  const set = <K extends keyof SpiralSettings>(key: K, value: SpiralSettings[K]) =>
    setSettings(current => ({...current, [key]: value}));

  const onStatus = useCallback((next: SpiralStatus, message?: string) => {
    setStatus(next);
    if (message) {
      setError(message);
      setRunning(false);
    }
  }, []);

  const reference = referenceFrequency(settings);
  const low = minFrequency(settings);
  const tonicMode = settings.labels12 === 'none' ? 'jazz' : settings.labels12;
  const jiCount = jiLandmarks(settings.jiText).length;
  const jiPreset = JI_PRESETS.find(preset => preset.ratios === settings.jiText)?.name ?? 'Custom';

  return (
    <Flex direction={{base: 'column', lg: 'row'}} h={{lg: '100vh'}} minH="100vh">
      <Box flex="1" minW={0} h={{base: '100vw', lg: 'full'}} maxH="100vh">
        <SpiralSpectrogram
          settings={settings}
          source={source}
          running={running}
          frozen={frozen}
          toneRatios={toneRatios}
          toneAudible={toneAudible}
          onStatus={onStatus}
        />
      </Box>

      <Stack w={{base: 'full', lg: '23rem'}} flexShrink={0} p={3} pt={12} gap={3} overflowY="auto" textAlign="left">
        <Box>
          <Heading as="h1" size="md">Spiral spectrogram</Heading>
          <Text fontSize="xs" color="fg.muted">
            One turn per octave. Color is the interval from the 1:1 reference.{' '}
            <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
          </Text>
        </Box>

        <Stack gap={2}>
          <Choice
            label="Input"
            value={source}
            onChange={setSource}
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
                  onChange={event => setToneRatios(event.currentTarget.value)}
                />
              </Flex>
              <Switch size="sm" checked={toneAudible} onCheckedChange={event => setToneAudible(event.checked)}>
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
        </Stack>

        <Group title="Focus">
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
            display={`±${settings.toleranceHz.toFixed(settings.toleranceHz < 3 ? 2 : 1)} Hz`}
            min={-2}
            max={4.3}
            step={0.05}
            value={Math.log2(settings.toleranceHz)}
            onChange={value => set('toleranceHz', Number((2 ** value).toPrecision(3)))}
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
        </Group>

        <Group title="Level">
          <Range label="Sensitivity" display={`${settings.gainDb > 0 ? '+' : ''}${settings.gainDb} dB`} min={-20} max={70} step={1} value={settings.gainDb} onChange={value => set('gainDb', value)}/>
          <Range label="Dynamic range" display={`${settings.rangeDb} dB`} min={20} max={100} step={1} value={settings.rangeDb} onChange={value => set('rangeDb', value)}/>
          <Range label="Contrast" display={settings.contrast.toFixed(1)} min={0.5} max={4} step={0.1} value={settings.contrast} onChange={value => set('contrast', value)}/>
          <Range label="Line thickness" display={`${settings.thickness.toFixed(1)}×`} min={0.3} max={3} step={0.1} value={settings.thickness} onChange={value => set('thickness', value)}/>
          <Switch size="sm" checked={settings.aWeighting} onCheckedChange={event => set('aWeighting', event.checked)}>
            A-weighting (quieter lows, as heard)
          </Switch>
        </Group>

        <Group title="Reference and range">
          <Choice
            label="1:1 at"
            value={String(settings.tonic)}
            onChange={value => set('tonic', Number(value))}
            options={Array.from({length: 12}, (_, pc) => ({value: String(pc), label: `${pitchLabel(pc, tonicMode)}  (${hz(settings.a4 * 2 ** ((pc - 9) / 12))})`}))}
          />
          <Range label="A4" display={`${settings.a4.toFixed(1)} Hz`} min={415} max={466} step={0.5} value={settings.a4} onChange={value => set('a4', value)}/>
          <Range label="Octaves below 1:1" display={`from ${hz(low)}`} min={1} max={4} step={1} value={settings.octavesBelow} onChange={value => set('octavesBelow', value)}/>
          <Range label="Octaves shown" display={`to ${hz(low * 2 ** settings.octaves)}`} min={3} max={9} step={1} value={settings.octaves} onChange={value => set('octaves', value)}/>
          <Choice
            label="Window"
            value={String(settings.fftSize)}
            onChange={value => set('fftSize', Number(value))}
            options={[2048, 4096, 8192, 16384].map(size => ({value: String(size), label: `${size} samples (~${Math.round(size / 48)} ms)`}))}
          />
          <Text fontSize="xs" color="fg.muted">
            1:1 is {hz(reference)}. A longer window separates close low partials but responds more slowly.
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
          <Range label="Lightness per octave" display={settings.lightnessPerOctave.toFixed(2)} min={0} max={0.15} step={0.01} value={settings.lightnessPerOctave} onChange={value => set('lightnessPerOctave', value)}/>
        </Group>

        <Button size="xs" variant="ghost" alignSelf="flex-start" onClick={() => setSettings(defaultSettings)}>
          Reset settings
        </Button>

        <Text fontSize="xs" color="fg.muted" borderTopWidth="1px" pt={3}>
          The spiral layout and the phase-constancy focus follow T. Hélie and C. Picasso,{' '}
          <Link href="https://dafx.de/paper-archive/details/yc8lNyEfpn6l1_o-O-seNA" target="_blank" rel="noreferrer" textDecoration="underline">
            “The Snail: a real-time software application to visualize sounds”
          </Link>
          , Proc. DAFx-17, Edinburgh, 2017, pp. 443–450. This page is an independent implementation and is not affiliated with IRCAM.
        </Text>
      </Stack>
    </Flex>
  );
}
