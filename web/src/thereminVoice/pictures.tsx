import {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Box, Flex, Stack, Text} from '@chakra-ui/react';
import {bankCycle, effectiveMix, harmonicCutoff, hzToPitch, nyquistFadeBounds, partials, peakOf, rectify, STAGE_IDS, toneCycle, waveshape} from './model.ts';
import type {Partial} from './model.ts';
import type {Values} from './params.ts';
import {ID, SHAPE_MIX_FADE_ID} from './params.ts';
import {CyclePlot, PartialBars, ResponsePlot, TimbreChip, TransferPlot} from './views.tsx';

// The voice editor's pictures. They read the note and the settings from a context rather than as
// props, so a dial's turn redraws the pictures it changes and not the sections and dials around them.
// Each stage is computed again only when a setting it uses, or the stage before it, has changed.

type Stages = {
  frequency: number;
  sampleRate: number;
  partials: Partial[];
  bank: Float64Array;
  rectified: Float64Array;
  shaped: Float64Array;
  output: Float64Array;
  mix: number;
  /** The settings as each stage last changed them: only that stage's own are current. */
  bankValues: Values;
  rectifyValues: Values;
  shapeValues: Values;
  toneValues: Values;
};

const StagesContext = createContext<Stages | null>(null);
const useStages = () => useContext(StagesContext)!;

/** The same object for as long as the settings a stage uses stay the same. */
const useStageValues = (values: Values, ids: readonly number[]) =>
  useMemo(() => values, ids.map(id => values[id])); // eslint-disable-line react-hooks/exhaustive-deps

/** What each stage does to a steady note, for the pictures inside. */
export function StagesProvider({values, frequency, gain, sampleRate, children}: {
  /** As the voice runs with them (runtimeValues). */
  values: Values; frequency: number; gain: number; sampleRate: number; children: ReactNode;
}) {
  const bankValues = useStageValues(values, STAGE_IDS.bank);
  const rectifyValues = useStageValues(values, STAGE_IDS.rectify);
  const shapeValues = useStageValues(values, STAGE_IDS.shape);
  const toneValues = useStageValues(values, STAGE_IDS.tone);
  const list = useMemo(() => partials({values: bankValues, frequency, gain: 1, sampleRate}), [bankValues, frequency, sampleRate]);
  const bank = useMemo(() => bankCycle(list, gain), [list, gain]);
  const rectified = useMemo(() => bank.map(x => rectify(x, rectifyValues)), [bank, rectifyValues]);
  const mix = effectiveMix(shapeValues, frequency);
  const shaped = useMemo(() => rectified.map(x => waveshape(x, shapeValues, mix)), [rectified, shapeValues, mix]);
  const output = useMemo(() => toneCycle(shaped, toneValues, frequency, sampleRate), [shaped, toneValues, frequency, sampleRate]);
  const stages = useMemo(() => ({frequency, sampleRate, partials: list, bank, rectified, shaped, output, mix, bankValues, rectifyValues, shapeValues, toneValues}),
    [frequency, sampleRate, list, bank, rectified, shaped, output, mix, bankValues, rectifyValues, shapeValues, toneValues]);
  return <StagesContext.Provider value={stages}>{children}</StagesContext.Provider>;
}

/**
 * Its children, redrawn only while on screen: a picture in a folded section or scrolled away keeps
 * what it last showed, and catches up as it comes into view.
 */
function WhileShown({children}: {children: ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => setShown(entries[entries.length - 1].isIntersecting));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const last = useRef(children);
  if (shown) last.current = children;
  return <div ref={ref}>{last.current}</div>;
}

const IN = 'var(--chakra-colors-fg-muted)', OUT = 'var(--chakra-colors-cyan-400)';

/** Only the pictures: the page puts the legend above them, so it scrolls away while they pin. */
export function BankPicture() {
  const {partials: list, bank, sampleRate} = useStages();
  return <WhileShown>{useMemo(() => (
    <Stack gap={1}>
      <Flex gap={3} wrap="wrap" alignItems="center" className="partials-view">
        <TimbreChip partials={list} numbers/>
        <Box flex="1" minW="16rem"><PartialBars partials={list} sampleRate={sampleRate}/></Box>
      </Flex>
      <CyclePlot wide periods={4} traces={[{samples: bank, color: OUT, label: 'sum of partials × gain'}]}/>
    </Stack>
  ), [list, bank, sampleRate])}</WhileShown>;
}

/** Where the rolloff and the fade sit at the note shown, for the legend. */
export function BankNumbers({describe}: {describe: (midi: number) => string}) {
  const {frequency, sampleRate, bankValues} = useStages();
  const pitch = hzToPitch(frequency), fade = nyquistFadeBounds(sampleRate, bankValues);
  return <>At {frequency.toFixed(1)} Hz ({describe(pitch)}) the rolloff cutoff is harmonic {harmonicCutoff(pitch, bankValues).toFixed(2)}; the Nyquist fade runs {Math.round(fade.start)}–{Math.round(fade.end)} Hz.</>;
}

export function RectifyPicture() {
  const {bank, rectified, rectifyValues} = useStages();
  return <WhileShown>{useMemo(() => (
    <Flex gap={3} wrap="wrap" alignItems="flex-start">
      <TransferPlot label="rectify" curve={x => rectify(x, rectifyValues)} inputPeak={peakOf(bank)}/>
      <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: bank, color: IN, label: 'in', faint: true}, {samples: rectified, color: OUT, label: 'rectified'}]}/></Box>
    </Flex>
  ), [bank, rectified, rectifyValues])}</WhileShown>;
}

export function ShapePicture() {
  const {rectified, shaped, shapeValues, mix} = useStages();
  return <WhileShown>{useMemo(() => (
    <Stack gap={1}>
      <Flex gap={3} wrap="wrap" alignItems="flex-start">
        <TransferPlot label={`waveshape at mix ${mix.toFixed(2)}`} curve={x => waveshape(x, shapeValues, mix)} inputPeak={peakOf(rectified)}/>
        <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: rectified, color: IN, label: 'in', faint: true}, {samples: shaped, color: OUT, label: 'shaped'}]}/></Box>
      </Flex>
      <Text fontSize="xs" color="fg.muted" lineHeight="1.5">At this note Unity sends mix {mix.toFixed(3)} (base {shapeValues[ID.mix].toFixed(2)}, fade {shapeValues[SHAPE_MIX_FADE_ID].toFixed(2)}).</Text>
    </Stack>
  ), [rectified, shaped, shapeValues, mix])}</WhileShown>;
}

export function TonePicture() {
  const {shaped, output, toneValues, sampleRate, frequency} = useStages();
  return <WhileShown>{useMemo(() => (
    <Flex gap={3} wrap="wrap" alignItems="flex-start">
      <Box flex="1" minW="16rem"><ResponsePlot values={toneValues} sampleRate={sampleRate} fundamental={frequency}/></Box>
      <Box flex="1" minW="16rem"><CyclePlot traces={[{samples: shaped, color: IN, label: 'in', faint: true}, {samples: output, color: OUT, label: 'filtered'}]}/></Box>
    </Flex>
  ), [shaped, output, toneValues, sampleRate, frequency])}</WhileShown>;
}

export function OutputPicture() {
  const {output} = useStages();
  return <WhileShown>{useMemo(() => <CyclePlot traces={[{samples: output, color: OUT, label: 'computed output'}]}/>, [output])}</WhileShown>;
}
