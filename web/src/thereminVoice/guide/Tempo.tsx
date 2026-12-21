import {Button, Flex} from '@chakra-ui/react';
import {PracticeTempoInput} from '../../lumatone/practice/PracticeTempoInput.tsx';
import {SPEED_MIN,SPEED_MAX} from './performance.ts';

/**
 * Tempo in quarter notes per minute, on the shared tempo dial in its plain form (the piece's tempo at 12 o'clock). A piece keeps its own rubato; the choice
 * scales its whole tempo map, so `base` (the piece's average tempo) is speed 1.
 */
export function Tempo({base,speed,onChange,disabled=false}:{base:number; speed:number; onChange:(speed:number)=>void; disabled?:boolean}) {
  const original=Number(base.toFixed(1));
  return <Flex as="span" align="center" gap={1} display="inline-flex">
    Tempo
    <PracticeTempoInput label="Guide tempo" bpm={Number((base*speed).toFixed(1))} disabled={disabled}
      min={Math.ceil(base*SPEED_MIN)} max={Math.floor(base*SPEED_MAX)} plain={original}
      onChange={bpm=>onChange(bpm===original?1:Math.max(SPEED_MIN,Math.min(SPEED_MAX,bpm/base)))}/>
    BPM · {speed===1?'1×':speed.toFixed(2)+'×'}
    {speed!==1 && <Button size="xs" variant="ghost" disabled={disabled} onClick={()=>onChange(1)}>Piece tempo {original}</Button>}
  </Flex>;
}
