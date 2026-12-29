import {useEffect, useRef, useState} from 'react';
import {Button, HStack, parseColor} from '@chakra-ui/react';
import {LuRotateCcw} from 'react-icons/lu';
import {
  ColorPickerArea, ColorPickerChannelSlider, ColorPickerContent, ColorPickerControl, ColorPickerInput, ColorPickerRoot,
  ColorPickerSwatchGroup, ColorPickerSwatchTrigger, ColorPickerTrigger,
} from '../components/chakra-ui/color-picker.tsx';
import {notify} from './usePresetList.ts';
import {SettingRow} from './SettingRow.tsx';
import type {MenuClient} from './headset.ts';

// The colour of one part of the theremin: its case (ThereminChassisColor) or an antenna's highlight
// (ThereminAntennas). Kept on the headset, which also names the standard colour.

/** Dark, as the case's lighting and bright edges are added on the headset. */
export const CASE_SWATCHES = ['#5c0f1e', '#7a3a0a', '#5e4a08', '#12482a', '#0b4a52', '#12306e', '#40186e', '#6b1450', '#8a8a92', '#101014'];
/** Bright, as an antenna's highlight is light. */
export const LIGHT_SWATCHES = ['#ff3b30', '#ff8c1a', '#ffd60a', '#4cd964', '#12c4ca', '#2f7bff', '#8f4dff', '#c40c92', '#ff7ab8', '#ffffff'];
const SETTLE_MS = 600;

export function ThereminColor({client, part = '', label, detail, swatches, color, standard}: {
  client: MenuClient; /** Whose colour, as 'setColor' names it. */ part?: '' | 'pitchAntenna' | 'volumeAntenna';
  label: string; detail: string; swatches: string[]; /** As the headset last said. */ color: string; standard: string;
}) {
  const [shown, setShown] = useState(color);
  // One request at a time, carrying the latest colour, as the range dials do: a drag sends many.
  const wanted = useRef<string | null>(null);
  const sending = useRef(false);
  const changed = useRef(0);
  useEffect(() => {
    // Not while it is being chosen here: the answer may be to an older colour.
    if (!sending.current && Date.now() - changed.current > SETTLE_MS) setShown(color);
  }, [color]);

  const send = () => {
    if (sending.current || wanted.current === null) return;
    const next = wanted.current;
    wanted.current = null;
    sending.current = true;
    client.send({op: 'setColor', name: part, color: next})
      .catch(problem => {
        notify(problem instanceof Error ? problem.message : String(problem), 'error');
        if (wanted.current === null) setShown(color);
      })
      .finally(() => {
        sending.current = false;
        send();
      });
  };
  const choose = (next: string) => {
    if (next === shown) return;
    setShown(next);
    changed.current = Date.now();
    // The standard colour is sent as none, so a later change to it is followed.
    wanted.current = next === standard ? '' : next;
    send();
  };

  return (
    <SettingRow label={label} detail={detail}>
      {shown !== standard && <Button size="xs" variant="ghost" onClick={() => choose(standard)}><LuRotateCcw/> Reset</Button>}
      <ColorPickerRoot size="sm" format="hsba" value={parseColor(shown)} onValueChange={event => choose(event.value.toString('hex').toLowerCase())}
        positioning={{placement: 'top-end'}}>
        <ColorPickerControl><ColorPickerTrigger aria-label={label}/></ColorPickerControl>
        <ColorPickerContent>
          <ColorPickerArea/>
          <ColorPickerChannelSlider channel="hue"/>
          <HStack><ColorPickerInput aria-label="Hex color"/></HStack>
          <ColorPickerSwatchGroup>
            {[standard, ...swatches.filter(value => value !== standard)].map(value => <ColorPickerSwatchTrigger key={value} value={value} swatchSize="5"/>)}
          </ColorPickerSwatchGroup>
        </ColorPickerContent>
      </ColorPickerRoot>
    </SettingRow>
  );
}
