import {useRef, useState} from 'react';
import {Button} from '@chakra-ui/react';
import {Dropdown} from './components/Dropdown';
import RatePicker from './components/ratePicker/RatePicker';
import {defaultPickerSettings} from './components/ratePicker/landmarks';
import {FlashCards} from './FlashCards';
import {EarTrainingCircle} from './EarTrainingCircle';
import {justIntonationIntervals} from './homeIntervals';
import {ChoiceDial} from './ChoiceDial';
import {noteName} from './lumatone/leadSheet/labels';
import {toSymbol} from './lumatone/util';
import {MIN_REFERENCE_HZ, MAX_REFERENCE_HZ} from './spiral/settings';
import {SpiralDial} from './thereminVoice/SpiralDial';
import {HertzDial} from './thereminVoice/HertzDial';
import {MappingHandles} from './thereminVoice/MacroMapping';
import {ID, PARAMS, midiToHz, hzToMidi, valuePerTurn, type VoiceParam} from './thereminVoice/params';
import {IntervalDial, StringInterval, TuningControl} from './sitarString/tuning';
import {DEFAULT_TUNING, fractionOf, octaveClass, RATIO_STYLES, type RatioStyle} from './sitarString/stringParts';
import {MAX_HZ, MIN_HZ, DEFAULT_DENSITY, DEFAULT_TENSION, TENSION_RANGE, DENSITY_RANGE, hzToLengthCm, WAVE_SPEED, PARAMS as stringParams} from './sitarString/params';
import {css, LIGHTNESS_RANGE, tonneggRgb} from './visualizer/color';
import {COLOR_REFERENCE_HZ} from './components/liveOutput/LiveOutput';
import {useColorMode} from './components/chakra-ui/color-mode';

const classes = Array.from({length: 12}, (_, i) => ({phase: i / 12, caption: String(toSymbol(i)), name: 'Pitch class ' + toSymbol(i)}));
const ratios = justIntonationIntervals.map(({point, labels}) => ({phase: point, caption: labels[1], name: labels.join(' · ')}));

export function Keys() {
  return <FlashCards renderPicker={choose => <ChoiceDial label="Tonic" choices={classes} choose={choose}/>}/>;
}

export function Intervals() {
  return <EarTrainingCircle intervals={justIntonationIntervals} renderPicker={(value, choose) =>
    <ChoiceDial label="Interval" choices={ratios} value={value} choose={choose}/>}/>;
}

export function Rate({mode}: {mode: 'home' | 'reference' | 'tempo'}) {
  const tempo = mode === 'tempo';
  const kind = tempo ? 'tempo' : 'frequency';
  const [label, initial, min, max] = ({
    home: ['Log knob', 1, 0.000001, 1000000],
    reference: ['1:1 reference', 440, MIN_REFERENCE_HZ, MAX_REFERENCE_HZ],
    tempo: ['Practice tempo', 2, 10 / 60, 420 / 60],
  } as const)[mode];
  const [hz, setHz] = useState<number>(initial);
  const [unit, setUnit] = useState<'Hz' | 'BPM'>(tempo ? 'BPM' : 'Hz');
  const [settings, setSettings] = useState(() => {
    const defaults = defaultPickerSettings(kind);
    if (mode === 'home') {
      defaults.reference = 'one-hz';
      defaults.landmarks = 'none';
    }
    return defaults;
  });
  return <RatePicker label={label} value={hz} min={min} max={max} settings={settings} kind={kind}
    unit={unit} onUnitChange={mode === 'reference' ? undefined : setUnit} onSettingsChange={setSettings} onChange={setHz} showPrecision={mode !== 'reference'}/>;
}

export function SitarInterval() {
  const [style, setStyle] = useState<RatioStyle>('ratio');
  const [tuning, setTuning] = useState(DEFAULT_TUNING);
  const [hz, setHz] = useState(330);
  const root = 220;
  const ratio = hz / root;
  const fraction = fractionOf(ratio);
  const {colorMode} = useColorMode();
  const color = (f: number) => css(tonneggRgb(Math.log2(f / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[colorMode === 'light' ? 'light' : 'dark']));
  const intervalColor = (r: number) => color(r * root);
  return <div className="sitar-string dg-tuning">
    <IntervalDial label="Interval from Sa" tuning={tuning} value={ratio} min={MIN_HZ / root} max={MAX_HZ / root}
      colorOf={intervalColor} onChange={([n, d]) => setHz(root * n / d)}/>
    <output>{hz.toFixed(2)} Hz</output>
    <div>{RATIO_STYLES.map(option => <Button key={option.id} size="xs" variant={style === option.id ? 'solid' : 'outline'}
      aria-pressed={style === option.id} onClick={() => setStyle(option.id)}>{option.label}</Button>)}</div>
    <StringInterval index={0} hz={hz} root={root} tuning={tuning} style={style} min={MIN_HZ} max={MAX_HZ} colorOf={color} onChange={setHz}/>
    <TuningControl tuning={tuning} inUse={new Set(fraction ? [octaveClass(fraction).join(':')] : [])} style={style} colorOf={intervalColor} onChange={setTuning}/>
  </div>;
}

function VoiceControl({param, range}: {param: VoiceParam; range: boolean}) {
  const [dozenal, setDozenal] = useState(false);
  const around = useRef<HTMLDivElement>(null);
  const {initial, min, max, path, kind, id} = param;
  const [value, setValue] = useState(initial);
  const [ends, setEnds] = useState({from: min + (max-min)*0.2, to: min + (max-min)*0.8});
  const hz = (n: number) => kind === 'midi' ? midiToHz(n) : n;
  const percent = id === ID.fadeStart || id === ID.fadeEnd;
  return <div ref={around} className="theremin-voice">
    {kind === 'linear' ? <SpiralDial label={path} value={value} min={min} max={max} initial={initial} perTurn={valuePerTurn(param)}
      unit={percent ? '% Nyquist' : undefined} format={percent ? n => String(Number((n * 100).toPrecision(4))) : undefined}
      parse={percent ? n => n / 100 : undefined} onChange={setValue}/> :
      <HertzDial label={path} min={hz(min)} max={hz(max)} value={hz(value)}
        valueDescription={kind === 'midi' ? 'MIDI ' + value.toFixed(1) + ' · ' + noteName(Math.round(value), dozenal ? 'dozenal' : 'jazz') : undefined}
        onChange={v => setValue(kind === 'midi' ? hzToMidi(v) : v)}/>}
    {kind === 'midi' && <Button size="xs" variant="outline" aria-pressed={dozenal} onClick={() => setDozenal(!dozenal)}>Dozenal labels {dozenal ? 'on' : 'off'}</Button>}
    {range && <>
      <MappingHandles around={around} param={param} mapping={{paramId: id, ...ends}} onChange={(from, to) => setEnds({from, to})}/>
      <output>From {+ends.from.toPrecision(4)} → {+ends.to.toPrecision(4)} {kind === 'hertz' ? 'Hz' : kind === 'midi' ? 'MIDI' : 'raw'}</output>
    </>}
  </div>;
}

export function Voice({kind}: {kind: 'linear' | 'hertz' | 'midi' | 'range' | 'fade'}) {
  const options = PARAMS.filter(p => !p.hidden && p.kind !== 'switch' && (kind === 'range' ||
    (p.id === ID.fadeStart || p.id === ID.fadeEnd ? kind === 'fade' : kind === p.kind)));
  const [id, setId] = useState(kind === 'range' ? ID.cutoff : options[0].id);
  return <>
    <Dropdown aria-label="Voice parameter" value={String(id)} onValueChange={v => setId(Number(v))}>
      {options.map(p => <option value={p.id} key={p.id}>{p.path}</option>)}
    </Dropdown>
    <VoiceControl key={id} param={PARAMS[id]} range={kind === 'range'}/>
  </>;
}

type Scale = {labels: string[]; min: number; max: number; initial: number; turn: number; unit: string; digits?: number; log?: boolean};

export function ScaleDial({labels, min, max, initial, turn, unit, digits = 2, log}: Scale) {
  const [label, setLabel] = useState(labels[0]);
  const [values, setValues] = useState<Record<string, number>>({});
  const coordinate = (n: number) => log ? Math.log2(n) : n;
  return <>
    {labels.length > 1 && <Dropdown aria-label="Parameter" value={label} onValueChange={setLabel}>
      {labels.map(name => <option key={name} value={name}>{name}</option>)}
    </Dropdown>}
    <SpiralDial key={label} label={label} value={values[label] ?? coordinate(initial)}
      min={coordinate(min)} max={coordinate(max)} initial={coordinate(initial)} perTurn={turn} unit={unit}
      format={v => (log ? 2 ** v : v).toFixed(unit === 'cm' && 2 ** v >= 1000 ? 0 : digits)} parse={log ? n => coordinate(Math.max(min, n)) : undefined}
      onChange={v => setValues({...values, [label]: v})}/>
  </>;
}

export function StringModel() {
  const options = stringParams.filter(p => p.kind === 'dial' && !['string/tension', 'string/density'].includes(p.path));
  const [param, setParam] = useState(options[0]);
  return <>
    <Dropdown aria-label="String parameter" value={param.path} onValueChange={v => setParam(options.find(p => p.path === v)!)}>
      {options.map(p => <option key={p.path} value={p.path}>{p.path}</option>)}
    </Dropdown>
    <ModelDial key={param.path} param={param}/>
  </>;
}

function ModelDial({param}: {param: typeof stringParams[number]}) {
  const [value, setValue] = useState(param.initial);
  return <SpiralDial label={param.name} min={param.min} max={param.max} value={value} initial={param.initial}
    perTurn={(param.max - param.min) / 4} detail={param.unit} onChange={setValue}/>;
}

export function Length() {
  return <ScaleDial labels={['String length']} min={hzToLengthCm(MAX_HZ, WAVE_SPEED)} max={hzToLengthCm(MIN_HZ, WAVE_SPEED)}
    initial={88} turn={1} unit="cm" log digits={1}/>;
}

export function Tension() {
  return <ScaleDial labels={['Tension']} min={TENSION_RANGE[0]} max={TENSION_RANGE[1]} initial={DEFAULT_TENSION} turn={30} unit="N" digits={1}/>;
}

export function Density() {
  return <ScaleDial labels={['Linear density']} min={DENSITY_RANGE[0]} max={DENSITY_RANGE[1]} initial={DEFAULT_DENSITY} turn={0.7} unit="g/m"/>;
}
