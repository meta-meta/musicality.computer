import type {CSSProperties} from 'react';
import './guide.css';

/** A slider in the section's colour, its track filled up to the value. */
export function Range({label,value,min,max,step,onChange}:{
  label:string; value:number; min:number; max:number; step:number; onChange:(value:number)=>void;
}) {
  const fill=100*(value-min)/(max-min);
  return <input className="guide-range" type="range" aria-label={label} min={min} max={max} step={step} value={value}
    style={{'--fill':fill+'%'} as CSSProperties} onChange={e=>onChange(e.target.valueAsNumber)}/>;
}
