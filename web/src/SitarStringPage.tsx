import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Grid, Heading, HStack, Link, Stack, Text} from '@chakra-ui/react';
import {Link as RouterLink} from 'react-router-dom';
import {IoChevronDown, IoChevronForward} from 'react-icons/io5';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Slider} from './components/chakra-ui/slider.tsx';
import {useColorMode} from './components/chakra-ui/color-mode.tsx';
import {useTitle} from './useTitle.tsx';
import {css, LIGHTNESS_RANGE, tonneggRgb} from './visualizer/color.ts';
import {noteName} from './lumatone/leadSheet/labels.ts';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {LiveScope, PlayPad} from './thereminVoice/views.tsx';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';
import './sitarString/sitarString.css';
import {clampValue, DEFAULT_DENSITY, DEFAULT_TENSION, defaultValues, DENSITY_RANGE, hzToLengthCm, hzToMidi, MAX_TENSION, midiToHz, MIN_TENSION, lengthCmToHz, loadValues, MAX_HZ, MIN_HZ, PARAM, saveValues, TENSION_RANGE, VARIANTS, WAVE_SPEED, waveSpeed} from './sitarString/params.ts';
import type {Values} from './sitarString/params.ts';
import {SitarEngine} from './sitarString/engine.ts';
import {BridgeView, COLOR_REFERENCE_HZ, LiveTimbreChip, Spectrogram} from './sitarString/views.tsx';
import {ColorModeButton} from './colorMode.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';

// A sitar string after S. Siddiq, "A Physical Model of the Nonlinear Sitar String", Archives of
// Acoustics 37(1), 73-79 (2012), written in Faust (src/dsp/sitarString.dsp) and run in the browser.
// Laid out like the theremin voice page: the left column plays and shows the sound, the right
// column holds the model's controls in signal order. What the paper leaves open, and how it was
// filled in, is recorded in musicality.meta/docs/sitar-string.md.

const PANEL_WIDTH = '640px';
const PAPER = 'https://doi.org/10.2478/v10168-012-0010-y';

type Stage = {id: string; emoji: string; title: string; step: number; about: string; paths: string[]; note?: string};

const STAGES: Stage[] = [
  {
    id: 'pluck', emoji: '🪕', title: '1 · Pluck', step: 0,
    about: 'The string is pulled into a triangle at the pluck position and let go. At one fifth of the string, an ideal string has no 5th, 10th or 15th partial (the Young-Helmholtz law); the paper shows the sitar, and the model with its bridge, break that rule.',
    paths: ['string/pluck amplitude', 'string/pluck position'],
    note: 'Pluck position is the fraction of the string\'s length from the bridge: 0.02 is beside the bridge, 0.98 beside the far end. An ideal string sounds the same at 0.2 and 0.8; with the bridge on, the two differ. Impetus is how far the string is pulled, in the unit the bridge\'s heights are measured in, so a harder pluck is not only louder: it wraps further round the bridge and buzzes more. The Pluck button and the top of the pad use the dial\'s value; lower on the pad is softer. Not from the paper, which sets the string\'s starting shape directly: here one period of that shape\'s travelling wave is fed into the loop, so a new pluck adds to a string that is still sounding.',
  },
  {
    id: 'waveguide', emoji: '➰', title: '2 · Waveguide', step: 2,
    about: 'Most of the string is a delay loop: two travelling waves, reflected with a change of sign at each end. A low-pass filter in the loop makes high partials die sooner. The paper names no filter; this is a two-point average.',
    paths: ['string/decay', 'string/damping'],
    note: 'Length, tension and density set the pitch together: frequency = √(tension ÷ density) ÷ (2 × length). The model sounds from 1 to 1500 Hz, so the length dial runs between the lengths that give those two pitches at the current tension and density, and one turn of it doubles the length. Below about 40 Hz the output filter that removes any steady push on the bridge also thins the lowest partials. Length works as a fret does, so half the length is an octave up, and turning any of the three slides a sounding note. Pressing the pad sets the length; dragging sideways on it while holding changes the tension to reach the pitch under the pointer, which the model smooths over about 20 ms. Tension and density also set how hard the string pulls on the bridge for the same movement, so a tighter or heavier string is louder, and how far apart the eight points over the bridge lie (' + (800 * WAVE_SPEED / 48000).toFixed(1) + ' cm in all for the default string), so the same bridge looks shorter to a faster string. The paper gives none of the three; the defaults put 146.83 Hz on 88 cm of 0.3 mm steel. Decay is the time the loop alone takes to fall 60 dB; the bridge takes more. Damping moves the filter from none (0) to an equal average of two samples (0.5).',
  },
  {
    id: 'dispersion', emoji: '🌈', title: '3 · Dispersion', step: 4,
    about: 'A stiff string carries high frequencies faster than low ones, so its partials are stretched sharp and its shape changes as it rings. The paper finds this as important as the bridge: without it, the model shows no moving formants. Eight first-order allpass filters in the loop delay low frequencies more than high.',
    paths: ['dispersion/allpass coefficient'],
    note: '0 is no dispersion. The same coefficient stretches high notes more than low ones: at 0.6 the 2nd partial is under 1 cent sharp at 220 Hz and 6 cents at 440 Hz. The cascade\'s delay has to fit in one period, so the coefficient is held back on high notes.',
  },
  {
    id: 'bridge', emoji: '🌉', title: '4 · Flat bridge', step: 7,
    about: 'The last eight samples of string before its fixed end are worked out point by point (the paper\'s Eq. 13). A point cannot pass below the bridge\'s curved surface: it is held on it, and the energy of that motion is lost. As the string wraps and unwraps, its sounding length changes within each cycle, which is the sitar\'s buzz.',
    paths: ['bridge/flat bridge', 'bridge/curvature', 'bridge/slope', 'bridge/thread height', 'bridge/thread position', 'bridge/stiffness Q', 'bridge/loss d', 'bridge/loss b'],
    note: 'The surface drops by slope × n + curvature × n² at point n, in the displacement unit of the pluck impetus; the paper gives no profile. With both at 0 the bridge is a plane the string rests on, and the note dies in under a second. The thread is the tanpura\'s jiva, also not from the paper: its height lifts the string\'s end off the surface, and its position is how far the surface\'s crown lies in front of it, in points of the default string, so the surface rises toward the string before it falls away. The string grazes the crown when the height is near curvature × position². Stiffness Q is Eq. 13\'s dispersion term, which is unstable as printed; the page slows this segment to keep it stable, which detunes the note, by about 12 cents at its largest. Loss d and b are the paper\'s values.',
  },
  {
    id: 'output', emoji: '🔊', title: '5 · Output', step: 9,
    about: 'The paper takes the force of the string on the bridge as the sound, with no body and no sympathetic strings. Here that is the pull at the fixed end plus the force of every point pressed on the bridge. The switch leaves the contact forces out.',
    paths: ['output/termination only'],
  },
];

// Pluck positions at simple fractions of the string, measured from the bridge. Plucking at p/q
// leaves an ideal string without partials q, 2q, 3q...; the second row is the same places counted
// from the far end, which sound the same on an ideal string and differ with the bridge on.
const PLUCK_RATIOS: [number, number][][] = [
  [[1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [1, 10], [1, 12], [1, 16]],
  [[2, 5], [3, 7], [2, 7], [2, 9], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]],
];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// The pad's pitch range is set by the player, within C-4 (1.02 Hz) to F♯6 (1480 Hz), about all the model plays.
const PAD_MIN_MIDI = -36;
const PAD_MAX_MIDI = 90;
const PAD_STOPS = 128;

const OPEN_KEY = 'sitarString.openSections.v1';
const PLAY_KEY = 'sitarString.play.v1';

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

type PlaySettings = {frequency: number; amplitude: number; level: number; repeat: boolean; tension: number; density: number; padLow: number; padHigh: number};
const DEFAULT_PLAY: PlaySettings = {frequency: 146.83, amplitude: 0.8, level: 0.5, repeat: false, tension: DEFAULT_TENSION, density: DEFAULT_DENSITY, padLow: 24, padHigh: PAD_MAX_MIDI};
const REPEAT_SECONDS = 2.5;

const Note = ({children}: {children: ReactNode}) => <Text fontSize="xs" color="fg.muted" lineHeight="1.5">{children}</Text>;
const midiDetail = (hz: number) => `${noteName(Math.round(hzToMidi(hz)), 'jazz')} · MIDI ${hzToMidi(hz).toFixed(1)}`;

// The string as the DSP takes it. A bend keeps the length and raises the tension, as pulling a string sideways does.
const stringOf = (settings: PlaySettings, ratio = 1) => ({
  length: waveSpeed(settings.tension, settings.density) / (2 * settings.frequency),
  tension: settings.tension * ratio * ratio,
  density: settings.density,
});

export default function SitarStringPage() {
  useTitle('Sitar string · musicality.computer');
  const [values, setValues] = useState<Values>(loadValues);
  const [open, setOpen] = useState<string[]>(() => readJson(OPEN_KEY, {list: STAGES.map(stage => stage.id)}).list);
  const [play, setPlay] = useState<PlaySettings>(() => readJson(PLAY_KEY, DEFAULT_PLAY));
  const [engine, setEngine] = useState<SitarEngine | null>(null);
  const [starting, setStarting] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [held, setHeld] = useState(false);
  /** Pitch ratio of a bend held on the pad: the tension is multiplied by its square while the pointer is down. */
  const [bend, setBend] = useState(1);
  const padLow = Math.min(PAD_MAX_MIDI - 12, Math.max(PAD_MIN_MIDI, play.padLow));
  const padHigh = Math.min(PAD_MAX_MIDI, Math.max(padLow + 12, play.padHigh));
  const theme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  const lightness = theme === 'light' ? 0.45 : 0.72;

  // The pad's pitch axis in full Tonnegg colors (hue by place in the octave, lighter by octave), in 128 steps; sitarString.css fades it out toward a soft pluck.
  const padHues = useMemo(() => {
    const stops = Array.from({length: PAD_STOPS + 1}, (_, i) =>
      `${css(tonneggRgb(Math.log2(midiToHz(padLow + (padHigh - padLow) * i / PAD_STOPS) / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]))} ${(100 * i / PAD_STOPS).toFixed(2)}%`);
    return `linear-gradient(to right, ${stops.join(', ')})`;
  }, [theme, padLow, padHigh]);

  useEffect(() => saveValues(values), [values]);
  useEffect(() => writeJson(OPEN_KEY, {list: open}), [open]);
  useEffect(() => writeJson(PLAY_KEY, play), [play]);

  const set = (path: string, value: number) => setValues(current => ({...current, [path]: clampValue(path, value)}));

  // ---- Browser audio ----
  const running = useRef<SitarEngine | null>(null);
  running.current = engine;
  useEffect(() => () => { void running.current?.close(); }, []);
  const startAudio = async () => {
    setStarting(true);
    setEngineError('');
    try {
      await running.current?.close();
      const next = await SitarEngine.create(values, stringOf(play));
      next.setLevel(play.level);
      setEngine(next);
      return next;
    } catch (error) {
      setEngine(null);
      setEngineError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setStarting(false);
    }
  };
  const stopAudio = useCallback(async () => {
    const current = running.current;
    setEngine(null);
    await current?.close();
  }, []);
  useEffect(() => engine?.setValues(values), [engine, values]);
  useEffect(() => engine?.setLevel(play.level), [engine, play.level]);
  const speed = waveSpeed(play.tension, play.density);
  const spacing = speed * bend / WAVE_SPEED;
  const sounding = Math.min(MAX_HZ, play.frequency * bend);
  useEffect(() => engine?.setString(stringOf(play, bend)), [engine, play.frequency, play.tension, play.density, bend]); // eslint-disable-line react-hooks/exhaustive-deps
  // The model has no state that recovers from a non-finite sample; start it again if one appears.
  const restart = useRef(startAudio);
  restart.current = startAudio;
  useEffect(() => {
    if (!engine) return;
    const timer = setInterval(() => {
      if (engine.outputFinite()) return;
      clearInterval(timer);
      void restart.current().then(() => setEngineError('The model\'s output went non-finite, so audio was restarted with the current settings.'));
    }, 500);
    return () => clearInterval(timer);
  }, [engine]);

  const latest = useRef(play);
  latest.current = play;
  const impetus = useRef(values['string/pluck amplitude']);
  impetus.current = values['string/pluck amplitude'];
  /** Strength is the share of the impetus dial: 1 from the Pluck button, the pad's height from the pad. */
  const pluck = (frequency = latest.current.frequency, strength = 1) => running.current?.pluck(stringOf({...latest.current, frequency}), impetus.current * strength);
  const setFrequency = (frequency: number) => {
    const hz = Math.min(MAX_HZ, Math.max(MIN_HZ, frequency));
    setPlay(current => ({...current, frequency: hz}));
  };
  /** A new tension or density keeps the string's length, so the pitch moves, as it does at a tuning peg. */
  const setString = (tension: number, density: number) => {
    const current = latest.current;
    const length = hzToLengthCm(current.frequency, waveSpeed(current.tension, current.density));
    const hz = Math.min(MAX_HZ, Math.max(MIN_HZ, lengthCmToHz(length, waveSpeed(tension, density))));
    setPlay(now => ({...now, tension, density, frequency: hz}));
  };
  useEffect(() => {
    if (!engine || !play.repeat) return;
    pluck();
    const timer = setInterval(() => pluck(), REPEAT_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [engine, play.repeat]);

  // The pad plucks where it is pressed. Dragging sideways while held changes the tension, not the
  // length, so that the string sounds the pitch under the pointer: tighter to the right, slacker to
  // the left. Letting go lets the string back to its own tension.
  const onPad = (frequency: number, amplitude: number, down: boolean) => {
    const hz = Math.min(MAX_HZ, Math.max(MIN_HZ, frequency));
    if (down && !held) {
      setBend(1);
      setPlay(current => ({...current, frequency: hz, amplitude}));
      pluck(hz, amplitude);
    } else if (down) {
      const base = latest.current;
      const highest = Math.min(MAX_HZ / base.frequency, Math.sqrt(MAX_TENSION / base.tension));
      const lowest = Math.max(MIN_HZ / base.frequency, Math.sqrt(MIN_TENSION / base.tension));
      setBend(Math.min(highest, Math.max(lowest, hz / base.frequency)));
    } else {
      setBend(1);
    }
    setHeld(down);
  };

  const variant = VARIANTS.find(v => (values['bridge/flat bridge'] >= 0.5 ? 1 : 0) === v.bridge && (values['dispersion/allpass coefficient'] > 0) === v.dispersion);
  const chooseVariant = (id: string) => {
    const next = VARIANTS.find(v => v.id === id)!;
    const dispersion = PARAM['dispersion/allpass coefficient'];
    setValues(current => ({
      ...current,
      'bridge/flat bridge': next.bridge,
      'dispersion/allpass coefficient': next.dispersion ? (current[dispersion.path] > 0 ? current[dispersion.path] : dispersion.initial) : 0,
      // Eq. 13's own dispersion term goes with the dispersion switch.
      'bridge/stiffness Q': next.dispersion ? current['bridge/stiffness Q'] : 0,
    }));
  };

  const section = (stage: Stage) => {
    const isOpen = open.includes(stage.id);
    const color = css(tonneggRgb(stage.step / 12, 0, [lightness, lightness]));
    const changed = stage.paths.filter(path => Math.abs(values[path] - PARAM[path].initial) > 1e-12).length;
    return (
      <Stack key={stage.id} gap={2} borderTopWidth="1px" pt={2}>
        <Heading as="h2" size="sm" color={color}>
          <Flex as="button" w="full" alignItems="center" gap={2} py={1} textAlign="left" cursor="pointer"
            aria-expanded={isOpen} aria-controls={`sitar-section-${stage.id}`}
            onClick={() => setOpen(current => current.includes(stage.id) ? current.filter(other => other !== stage.id) : [...current, stage.id])}>
            <span aria-hidden="true">{stage.emoji}</span>
            <Box flex="1">{stage.title}</Box>
            {!isOpen && changed > 0 && <Text as="span" fontSize="xs" fontWeight="normal" color="fg.muted">{changed} changed</Text>}
            {isOpen ? <IoChevronDown aria-hidden="true"/> : <IoChevronForward aria-hidden="true"/>}
          </Flex>
        </Heading>
        {isOpen && (
          <Stack id={`sitar-section-${stage.id}`} gap={3} pl={3} pb={1} borderLeftWidth="2px" borderLeftColor={color}>
            <Note>{stage.about}</Note>
            {stage.id === 'bridge' && <BridgeView values={values} probes={engine?.probes ?? null} spacing={spacing}/>}
            {stage.note && <Note>{stage.note}</Note>}
            <Grid className="theremin-grid" gap={3}>
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell">
                  {/* The dial turns in octaves (its value is log2 of the length), so the whole range fits and each turn doubles the string. */}
                  <SpiralDial label="string length, cm" value={Math.log2(hzToLengthCm(play.frequency, speed))} min={Math.log2(hzToLengthCm(MAX_HZ, speed))} max={Math.log2(hzToLengthCm(MIN_HZ, speed))} initial={Math.log2(88)}
                    perTurn={1} format={octaves => { const cm = 2 ** octaves; return cm >= 1000 ? cm.toFixed(0) : cm.toFixed(1); }} parse={cm => Math.log2(Math.max(0.1, cm))}
                    onChange={octaves => setFrequency(lengthCmToHz(2 ** octaves, speed))}/>
                </Box>
              )}
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell">
                  <SpiralDial label="tension, newtons" value={play.tension} min={TENSION_RANGE[0]} max={TENSION_RANGE[1]} initial={DEFAULT_TENSION}
                    perTurn={30} format={n => n.toFixed(1)} onChange={n => setString(Math.min(TENSION_RANGE[1], Math.max(TENSION_RANGE[0], n)), play.density)}/>
                </Box>
              )}
              {stage.id === 'waveguide' && (
                <Box className="theremin-cell">
                  <SpiralDial label="density, grams per metre" value={play.density} min={DENSITY_RANGE[0]} max={DENSITY_RANGE[1]} initial={DEFAULT_DENSITY}
                    perTurn={0.7} format={g => g.toFixed(2)} onChange={g => setString(play.tension, Math.min(DENSITY_RANGE[1], Math.max(DENSITY_RANGE[0], g)))}/>
                </Box>
              )}
              {stage.paths.map(path => {
                const param = PARAM[path];
                return param.kind === 'switch' ? (
                  <Box key={path} className="theremin-cell theremin-cell-wide theremin-switch">
                    <Switch size="sm" checked={values[path] >= 0.5} onCheckedChange={event => set(path, event.checked ? 1 : 0)}>{param.name}</Switch>
                  </Box>
                ) : (
                  <Box key={path} className="theremin-cell">
                    <SpiralDial label={param.name} value={values[path]} min={param.min} max={param.max} initial={param.initial}
                      perTurn={(param.max - param.min) / 4} detail={param.unit} onChange={value => set(path, value)}/>
                  </Box>
                );
              })}
            </Grid>
            {stage.id === 'pluck' && (
              <Stack gap={1}>
                <Note>Pluck position at simple fractions of the string from the bridge. At p/q an ideal string has no partial q, 2q, 3q and so on. The second row has the in-between places and the same nodes counted from the far end.</Note>
                {PLUCK_RATIOS.map((row, i) => (
                  <Flex key={i} role="group" aria-label="Pluck position presets" gap={1} wrap="wrap">
                    {row.map(([p, q]) => {
                      const active = Math.abs(values['string/pluck position'] - p / q) < 0.0006;
                      return (
                        <Button key={`${p}/${q}`} size="xs" minW="2.6rem" variant={active ? 'solid' : 'outline'} aria-pressed={active}
                          title={`${(p / q).toFixed(3)} of the string from the bridge: no ${ordinal(q)}, ${ordinal(2 * q)}, ${ordinal(3 * q)}… partial on an ideal string`}
                          onClick={() => set('string/pluck position', p / q)}>
                          {p}/{q}
                        </Button>
                      );
                    })}
                  </Flex>
                ))}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
    );
  };

  return (
    <Flex direction={{base: 'column', lg: 'row'}} h={CONTROLS_ONLY ? '100vh' : {lg: '100vh'}} minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice sitar-string" style={{'--pad-hues': padHues} as CSSProperties}>
      <Stack display={CONTROLS_ONLY ? 'none' : 'flex'} flex="1" minW={0} p={3} gap={3} overflowY={{lg: 'auto'}} borderRightWidth={{lg: '1px'}}>
        <Flex alignItems="flex-start" gap={2}>
          <Box flex="1">
            <Heading as="h1" size="md">Sitar string</Heading>
            <Text fontSize="xs" color="fg.muted">
              A physical model after{' '}
              <Link href={PAPER} target="_blank" rel="noreferrer" textDecoration="underline">Siddiq, “A Physical Model of the Nonlinear Sitar String” (2012)</Link>,
              written in Faust and run in this browser. One string, no body, no sympathetic strings.{' '}
              <Link asChild textDecoration="underline"><RouterLink to="/">Home</RouterLink></Link>
            </Text>
          </Box>
          <ColorModeButton/>
        </Flex>
        <Stack gap={2}>
          <HStack wrap="wrap" gap={2}>
            <Button size="sm" colorPalette={engine ? 'red' : 'green'} loading={starting} onClick={() => engine ? void stopAudio() : void startAudio()}>
              {engine ? 'Stop audio' : 'Start audio'}
            </Button>
            <Button size="sm" variant="outline" disabled={!engine} onClick={() => pluck()}>Pluck</Button>
            <Button size="sm" variant="outline" disabled={!engine}
              onPointerDown={() => engine?.mute(true)} onPointerUp={() => engine?.mute(false)} onPointerLeave={() => engine?.mute(false)}
              onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') engine?.mute(true); }} onKeyUp={() => engine?.mute(false)}>
              Mute (hold)
            </Button>
            <Switch size="sm" checked={play.repeat} onCheckedChange={event => setPlay(current => ({...current, repeat: event.checked}))}>Repeat every {REPEAT_SECONDS} s</Switch>
          </HStack>
          {engineError && <Text fontSize="sm" color="red.500" role="alert">{engineError}</Text>}
          <Note>Press the pad to pluck: pitch across, and up for a harder pluck, to the impetus dial's value at the top. Drag sideways while holding to change the tension: the string follows the pointer to the pitch under it, tighter to the right and slacker to the left, at the length it was plucked at. Letting go lets it back.{engine ? '' : ' Start audio first.'}</Note>
          <PlayPad frequency={sounding} gain={play.amplitude} sounding={held} markers={[]} onPlay={onPad} low={padLow} high={padHigh}/>
          <Flex alignItems="center" gap={2} fontSize="xs" color="fg.muted">
            <span>pad range</span>
            <Slider flex="1" size="sm" min={PAD_MIN_MIDI} max={PAD_MAX_MIDI} step={1} minStepsBetweenThumbs={12} value={[padLow, padHigh]} aria-label={['Lowest pad pitch', 'Highest pad pitch']}
              onValueChange={event => setPlay(current => ({...current, padLow: event.value[0], padHigh: event.value[1]}))}/>
            <span>{noteName(padLow, 'jazz')} to {noteName(padHigh, 'jazz')}</span>
          </Flex>
          <Flex gap={4} wrap="wrap" fontSize="xs" color="fg.muted">
            <span>{sounding.toFixed(1)} Hz · {midiDetail(sounding)}</span>
            {bend !== 1 && <span>bend {bend > 1 ? '+' : '−'}{Math.abs(1200 * Math.log2(bend)).toFixed(0)} cents · {(play.tension * bend * bend).toFixed(play.tension * bend * bend < 10 ? 2 : 1)} N</span>}
            <span>{hzToLengthCm(play.frequency, speed).toFixed(1)} cm</span>
            <span>impetus {values['string/pluck amplitude'].toFixed(2)}</span>
            <Flex alignItems="center" gap={2} minW="12rem">
              <span>output level</span>
              <Slider flex="1" size="sm" min={0} max={1} step={0.01} value={[play.level]} aria-label={['Output level']}
                onValueChange={event => setPlay(current => ({...current, level: event.value[0]}))}/>
            </Flex>
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">The paper's four models</Text>
          <Note>The paper compares these in its Fig. 9 to 11. Each button sets the bridge switch and the dispersion; the other controls stay as they are.</Note>
          <Flex role="radiogroup" aria-label="Model" gap={1} wrap="wrap">
            {VARIANTS.map(v => (
              <Button key={v.id} size="xs" role="radio" aria-checked={variant?.id === v.id} variant={variant?.id === v.id ? 'solid' : 'outline'} onClick={() => chooseVariant(v.id)}>
                {v.label}
              </Button>
            ))}
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Timbre chip</Text>
          <Flex gap={3} alignItems="center">
            <LiveTimbreChip analyser={engine?.analyser ?? null} frequency={sounding}/>
            <Note>The first 32 partials of the sounding note on a spiral of octaves, as on the theremin voice page, but measured from the browser's output: each arc is brighter the stronger that partial is against the strongest one. Octaves of a partial lie on one spoke. Plucked at one fifth, an ideal string leaves the 5th, 10th and 15th dark; the bridge lights them. Stretched partials are looked for within 2% of their harmonic place, and notes below about 70 Hz are too low for this picture to separate.</Note>
          </Flex>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Spectrogram</Text>
          <Note>The browser's output, 0 to 8 kHz, in Tonnegg colors as the pad is: hue by place in the octave with C red, lighter with each octave up. The paper's Fig. 1 shows bands of strong partials that fall in frequency as a sitar note rings, and its Fig. 9 shows them in the model only when dispersion and the bridge are both on.</Note>
          <Spectrogram analyser={engine?.analyser ?? null}/>
        </Stack>
        <Stack gap={1}>
          <Text fontSize="sm" fontWeight="semibold">Waveform</Text>
          <LiveScope analyser={engine?.analyser ?? null} frequency={sounding}/>
        </Stack>
      </Stack>

      <Stack w={CONTROLS_ONLY ? 'full' : {base: 'full', lg: PANEL_WIDTH}} flex={CONTROLS_ONLY ? 1 : undefined} flexShrink={0} minH={0} p={3} gap={3} overflowY={CONTROLS_ONLY ? 'auto' : {lg: 'auto'}}>
        <Box>
          <Heading as="h2" size="md">Model</Heading>
          <Text fontSize="xs" color="fg.muted">
            The string in signal order. Double-click a dial to reset it; click its number to type one.
          </Text>
        </Box>
        {STAGES.map(section)}
        <Box borderTopWidth="1px" pt={2}>
          <Button size="sm" variant="ghost" onClick={() => setValues(defaultValues())}>Reset all dials</Button>
        </Box>
      </Stack>
    </Flex>
  );
}
