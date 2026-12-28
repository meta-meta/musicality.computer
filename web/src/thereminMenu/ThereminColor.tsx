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

// The colour of the theremin's case. Kept on the headset (ThereminChassisColor), which also names the
// standard colour; the case's lighting and bright edges are added there, so it looks lighter than its swatch.

const SWATCHES = ['#5c0f1e', '#7a3a0a', '#5e4a08', '#12482a', '#0b4a52', '#12306e', '#40186e', '#6b1450', '#8a8a92', '#101014'];
const SETTLE_MS = 600;

export function ThereminColor({client, color, standard}: {client: MenuClient; /** As the headset last said. */ color: string; standard: string}) {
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
    client.send({op: 'setColor', color: next})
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
    <SettingRow label="Theremin color" detail="The color of the theremin's case. Lit in your room, it looks lighter than the swatch.">
      {shown !== standard && <Button size="xs" variant="ghost" onClick={() => choose(standard)}><LuRotateCcw/> Reset</Button>}
      <ColorPickerRoot size="sm" format="hsba" value={parseColor(shown)} onValueChange={event => choose(event.value.toString('hex').toLowerCase())}
        positioning={{placement: 'top-end'}}>
        <ColorPickerControl><ColorPickerTrigger aria-label="Theremin color"/></ColorPickerControl>
        <ColorPickerContent>
          <ColorPickerArea/>
          <ColorPickerChannelSlider channel="hue"/>
          <HStack><ColorPickerInput aria-label="Hex color"/></HStack>
          <ColorPickerSwatchGroup>
            {[standard, ...SWATCHES].map(value => <ColorPickerSwatchTrigger key={value} value={value} swatchSize="5"/>)}
          </ColorPickerSwatchGroup>
        </ColorPickerContent>
      </ColorPickerRoot>
    </SettingRow>
  );
}
