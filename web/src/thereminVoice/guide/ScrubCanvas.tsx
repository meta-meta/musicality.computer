import {useRef, type Ref, type PointerEvent} from 'react';

type Props = {
  canvas: Ref<HTMLCanvasElement>;
  duration: number;
  position: () => number;
  seek: (time:number, finished:boolean) => void;
  begin?: () => void;
  /** CSS height; the voice page's guide keeps the default. */
  height?: string;
};

// Drag the score under the playhead. The label gutter is fixed, and eight seconds
// span the drawing area at every playback speed.
export function ScrubCanvas({canvas,duration,position,seek,begin,height='clamp(145px,23vh,240px)'}:Props) {
  const drag=useRef<{id:number; x:number; start:number; time:number}|undefined>(undefined);
  function move(e:PointerEvent<HTMLCanvasElement>) {
    const d=drag.current;
    if (!d || e.pointerId!==d.id) return;
    const width=Math.max(1,e.currentTarget.getBoundingClientRect().width-38);
    d.time=Math.max(0,Math.min(duration,d.start+(d.x-e.clientX)*8/width));
    seek(d.time,false);
  }
  function finish(e:PointerEvent<HTMLCanvasElement>) {
    const d=drag.current;
    if (!d || e.pointerId!==d.id) return;
    drag.current=undefined;
    seek(d.time,true);
  }
  return <canvas ref={canvas} aria-label="Scrolling pitch targets" title="Drag horizontally to scrub"
    style={{width:'100%',height,display:'block',touchAction:'none',cursor:'grab'}}
    onPointerDown={e=>{
      if (e.button!==0 || drag.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const start=position();
      drag.current={id:e.pointerId,x:e.clientX,start,time:start};
      begin?.();
    }}
    onPointerMove={move} onPointerUp={finish} onLostPointerCapture={finish} onPointerCancel={finish}/>;
}
