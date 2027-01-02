import {Flex} from '@chakra-ui/react';
import {PopoverBody,PopoverContent,PopoverRoot,PopoverTrigger} from '../../components/chakra-ui/popover.tsx';
import {dialButtonStyle} from '../../lumatone/practice/PracticeTempoInput.tsx';
import {SpiralDial} from 'spiral-slider-dials';
import {TRANSPOSE_MAX} from './performance.ts';

// A plain hyphen for minus: the dial's number field starts from this text and must read it back.
const signed=(semitones:number)=>(semitones>0?'+':'')+semitones;

/** Transposition in semitones, on a dial opened from a button as the tempo's is: an octave a turn, the piece's own key at 12 o'clock. */
export function Transpose({shift,onChange,disabled=false}:{shift:number; onChange:(shift:number)=>void; disabled?:boolean}) {
  return <Flex as="span" align="center" gap={2} display="inline-flex">
    Transpose
    <PopoverRoot lazyMount unmountOnExit positioning={{placement:'bottom-start'}}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} style={dialButtonStyle(disabled)}
          aria-label={`Transpose: ${signed(shift)} semitones. Open transpose dial`}>
          {signed(shift)}<span style={{marginLeft:8,color:'var(--chakra-colors-fg-muted)'}}>st</span>
        </button>
      </PopoverTrigger>
      <PopoverContent width="300px" maxWidth="calc(100vw - 16px)">
        <PopoverBody className="rate-picker-scope">
          <SpiralDial label="Transpose" value={shift} min={-TRANSPOSE_MAX} max={TRANSPOSE_MAX} perTurn={12} step={1} initial={0}
            unit="semitones" format={signed} onChange={v=>onChange(v || 0)}/>
        </PopoverBody>
      </PopoverContent>
    </PopoverRoot>
  </Flex>;
}
