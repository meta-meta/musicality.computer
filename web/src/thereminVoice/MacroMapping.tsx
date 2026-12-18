import {createContext, useContext, useRef} from 'react';
import type {ReactNode} from 'react';
import {Box, Button, Flex, Text} from '@chakra-ui/react';
import {ratePhase} from '../components/ratePicker/landmarks.ts';
import {midiToHz, valuePerTurn} from './params.ts';
import type {VoiceParam} from './params.ts';
import {spiralGeometry} from './spiralGeometry.ts';
import {RangeHandles} from './RangeHandles.tsx';
import {usePickerSettings} from './pickerSettings.ts';
import type {Macro, MacroMapping} from './macros.ts';
import {macroName} from './macros.ts';

/** What the parameter cells need from the page's macros. */
export type MacroEditing = {
  macros: Macro[];
  /** The macro being edited, whose mappings get handles; null when none is. */
  selected: Macro | null;
  map: (param: VoiceParam) => void;
  setRange: (paramId: number, from: number, to: number) => void;
  unmap: (paramId: number) => void;
};

export const MacroContext = createContext<MacroEditing | null>(null);

const formatValue = (param: VoiceParam, value: number) => {
  if (param.kind === 'switch') return value >= 0.5 ? 'on' : 'off';
  if (param.kind === 'hertz') return `${Number(value.toPrecision(4))} Hz`;
  if (param.kind === 'midi') return `MIDI ${value.toFixed(1)}`;
  return String(Number(value.toPrecision(3)));
};

const CENTER = 120;
// The rate picker's ring is at radius 93 with ticks inside it; the band winds from just inside the
// ring at 0 to just outside it at 1, so the two ends stay apart even an octave apart.
const BAND_FROM = 82;
const BAND_TO = 104;
const ringPoint = (phase: number, radius: number) =>
  ({x: CENTER + Math.sin(phase * 2 * Math.PI) * radius, y: CENTER - Math.cos(phase * 2 * Math.PI) * radius});

/** Range handles for one mapping, placed in the geometry of the parameter's dial. */
export function MappingHandles({around, param, mapping, onChange}: {
  around: React.RefObject<HTMLElement | null>; param: VoiceParam; mapping: MacroMapping; onChange: (from: number, to: number) => void;
}) {
  const [picker] = usePickerSettings();
  const clamp = (value: number) => Math.min(param.max, Math.max(param.min, value));
  const format = (value: number) => formatValue(param, value);

  if (param.kind === 'hertz' || param.kind === 'midi') {
    // The rate picker: one turn per octave, angle from its 12 o'clock reference.
    const hz = (value: number) => param.kind === 'midi' ? midiToHz(value) : value;
    const octaves = Math.log2(hz(mapping.to) / hz(mapping.from));
    const start = ratePhase(hz(mapping.from), picker);
    const steps = Math.max(8, Math.ceil(Math.abs(octaves) * 96));
    let band = '';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const {x, y} = ringPoint(start + octaves * t, BAND_FROM + (BAND_TO - BAND_FROM) * t);
      band += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    return (
      <RangeHandles around={around} label={param.path} from={mapping.from} to={mapping.to} band={band} format={format} onChange={onChange}
        position={(value, end) => ringPoint(ratePhase(hz(value), picker), end === 0 ? BAND_FROM : BAND_TO)}
        turn={(value, turns) => clamp(param.kind === 'midi' ? value + 12 * turns : value * 2 ** turns)}/>
    );
  }

  const perTurn = valuePerTurn(param);
  const {at, pathBetween} = spiralGeometry(param.min, param.max, perTurn);
  return (
    <RangeHandles around={around} label={param.path} from={mapping.from} to={mapping.to} band={pathBetween(mapping.from, mapping.to)}
      format={format} onChange={onChange} position={value => at(value)} turn={(value, turns) => clamp(value + turns * perTurn)}/>
  );
}

/**
 * A parameter's cell. With a macro selected, the cell offers to map the parameter to it or, once
 * mapped, shows the 0 and 1 handles on the dial and a line with the two ends and a way to unmap.
 * Parameters mapped to other macros say which.
 */
export function MappingCell({param, className, children}: {param: VoiceParam; className: string; children: ReactNode}) {
  const editing = useContext(MacroContext);
  const cellRef = useRef<HTMLDivElement>(null);
  const selected = editing?.selected ?? null;
  const mapping = selected?.mappings.find(entry => entry.paramId === param.id);
  const others = editing?.macros.filter(macro => macro !== selected && macro.mappings.some(entry => entry.paramId === param.id)) ?? [];

  return (
    <Box ref={cellRef} className={`${className} ${mapping ? 'macro-mapped' : ''}`}>
      {children}
      {mapping && param.kind !== 'switch' && (
        <MappingHandles around={cellRef} param={param} mapping={mapping} onChange={(from, to) => editing!.setRange(param.id, from, to)}/>
      )}
      {selected && (
        <Flex className="macro-bar" gap={1} wrap="wrap" alignItems="center" justifyContent="center" fontSize="xs">
          {!mapping && <Button size="2xs" variant="outline" onClick={() => editing!.map(param)}>+ map to {macroName(selected)}</Button>}
          {mapping && param.kind === 'switch' && ([0, 1] as const).map(end => {
            const value = end === 0 ? mapping.from : mapping.to;
            return (
              <Button key={end} size="2xs" variant={value >= 0.5 ? 'solid' : 'outline'} colorPalette="purple"
                onClick={() => editing!.setRange(param.id, end === 0 ? 1 - value : mapping.from, end === 1 ? 1 - value : mapping.to)}>
                at {end}: {value >= 0.5 ? 'on' : 'off'}
              </Button>
            );
          })}
          {mapping && param.kind !== 'switch' && (
            <Text as="span" fontFamily="mono" color="purple.400">0 → {formatValue(param, mapping.from)} · 1 → {formatValue(param, mapping.to)}</Text>
          )}
          {mapping && <Button size="2xs" variant="ghost" onClick={() => editing!.unmap(param.id)}>unmap</Button>}
        </Flex>
      )}
      {others.length > 0 && (
        <Text className="macro-bar" fontSize="2xs" color="fg.muted" textAlign="center">mapped to {others.map(macroName).join(', ')}</Text>
      )}
    </Box>
  );
}
