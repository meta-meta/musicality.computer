import {useState} from 'react';
import {Box, Button, Flex, Input, Stack, Text} from '@chakra-ui/react';
import {SpiralDial} from './SpiralDial.tsx';
import {macroName, newMacro} from './macros.ts';
import type {Macro} from './macros.ts';

/**
 * The theremin knobs that turn the first macros on the headset (Unity's ThereminVoiceMacros). Each
 * knob shows only while its macro exists; the third sits beside the reverb knob.
 */
const HEADSET_KNOBS = ['Timbre', 'Reverb', 'Third'];

type Props = {
  macros: Macro[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (macros: Macro[]) => void;
  /** The macro was turned: the page sets the parameters it maps. */
  onTurn: (id: string, value: number) => void;
};

/**
 * The browser audition's macro knobs, each 0 to 1 on the same spiral dial as the voice's controls.
 * Choosing "Edit mappings" on one puts its mapping controls on every parameter in the panel.
 */
export function MacroKnobs({macros, selectedId, onSelect, onChange, onTurn}: Props) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const update = (id: string, change: Partial<Macro>) => onChange(macros.map(macro => macro.id === id ? {...macro, ...change} : macro));

  return (
    <Stack gap={2}>
      <Text fontSize="xs" color="fg.muted">
        On the headset the theremin's timbre knob turns the first macro, its reverb knob the second, and a third knob beside
        reverb the third. A knob shows only while its macro exists, and is labelled with the macro's name; with no name it
        keeps its own. Each macro turns 0 to 1 and sets every parameter mapped
        to it, from its 0 handle to its 1 handle; changing a parameter by hand does not move the macro. Edit mappings shows
        "+ map" under each control in the panel, and the 0 and 1 handles on the dials already mapped. Frequencies move in
        equal ratios; a switch flips halfway.
      </Text>
      <Flex gap={3} wrap="wrap" alignItems="flex-start">
        {macros.map((macro, index) => {
          const selected = macro.id === selectedId;
          const knob = HEADSET_KNOBS[index];
          return (
            <Stack key={macro.id} gap={1} p={2} w="190px" borderWidth="1px" borderRadius="md"
              borderColor={selected ? 'purple.400' : undefined} className={`macro-knob ${selected ? 'selected' : ''}`}>
              <Text fontSize="2xs" color="fg.muted" textTransform="uppercase" letterSpacing="wider">
                {knob ? `${knob} knob label` : 'Not on a headset knob'}
              </Text>
              <Input size="xs" value={macro.name} aria-label={knob ? `${knob} knob label` : 'Macro name'} maxLength={24}
                placeholder={knob?.toLowerCase() ?? 'name'}
                onChange={event => update(macro.id, {name: event.currentTarget.value})}/>
              <Box className="theremin-cell">
                <SpiralDial label={`${macro.mappings.length} ${macro.mappings.length === 1 ? 'parameter' : 'parameters'}`} value={macro.value}
                  min={0} max={1} perTurn={1} initial={0} format={value => value.toFixed(2)} onChange={value => onTurn(macro.id, value)}/>
              </Box>
              <Button size="xs" variant={selected ? 'solid' : 'outline'} colorPalette="purple" onClick={() => onSelect(selected ? null : macro.id)}>
                {selected ? 'Done mapping' : 'Edit mappings'}
              </Button>
              <Button size="xs" variant={deleting === macro.id ? 'solid' : 'ghost'} colorPalette={deleting === macro.id ? 'red' : undefined}
                onClick={() => {
                  if (deleting !== macro.id) return setDeleting(macro.id);
                  setDeleting(null);
                  if (selected) onSelect(null);
                  onChange(macros.filter(other => other.id !== macro.id));
                }}
                onBlur={() => setDeleting(current => current === macro.id ? null : current)}>
                {deleting === macro.id ? `Delete ${macroName(macro)}?` : 'Delete'}
              </Button>
            </Stack>
          );
        })}
        <Button size="sm" variant="outline" alignSelf="center" onClick={() => {
          const macro = newMacro(macros);
          onChange([...macros, macro]);
          onSelect(macro.id);
        }}>+ Add macro knob</Button>
      </Flex>
    </Stack>
  );
}
