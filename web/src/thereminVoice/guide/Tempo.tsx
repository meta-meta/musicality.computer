import {Flex, IconButton, Text} from '@chakra-ui/react';
import {LuRotateCcw} from 'react-icons/lu';
import {PracticeTempoInput} from '../../lumatone/practice/PracticeTempoInput.tsx';
import {SPEED_MIN,SPEED_MAX} from './performance.ts';

/**
 * Tempo in quarter notes per minute, on the shared tempo dial in its plain form (the piece's tempo at 12 o'clock). A piece keeps its own rubato; the choice
 * scales its whole tempo map, so `base` (the piece's average tempo) is speed 1.
 */
export function Tempo({base,speed,onChange,disabled=false}:{base:number; speed:number; onChange:(speed:number)=>void; disabled?:boolean}) {
  const original=Number(base.toFixed(1));
  return <Flex as="span" align="center" gap={2} display="inline-flex">
    Tempo
    <PracticeTempoInput label="Guide tempo" bpm={Number((base*speed).toFixed(1))} disabled={disabled} unit="BPM"
      min={Math.ceil(base*SPEED_MIN)} max={Math.floor(base*SPEED_MAX)} plain={original}
      onChange={bpm=>onChange(bpm===original?1:Math.max(SPEED_MIN,Math.min(SPEED_MAX,bpm/base)))}/>
    <Text as="span" color="fg.muted">({Number(speed.toFixed(2))}× piece tempo)</Text>
    {speed!==1 && <IconButton size="xs" variant="ghost" aria-label={`Back to the piece's tempo, ${original} BPM`}
      title={`Back to the piece's tempo, ${original} BPM`} disabled={disabled} onClick={()=>onChange(1)}><LuRotateCcw/></IconButton>}
  </Flex>;
}
