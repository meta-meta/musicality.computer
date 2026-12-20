import {useEffect, useRef, useState} from 'react';
import {RateRing} from './components/ratePicker/RateRing';
import {point} from './components/ratePicker/ringGeometry';
import {turnDelta} from './components/ratePicker/frequency';
import {Dropdown} from './components/Dropdown';

type Choice = {phase: number; caption: string; name: string};

/**
 * highlight: a choice whose handle is drawn in highlightColor while it is shown, as while dragging over it.
 * onPreview: the choice shown while dragging or stepping with the keys, before it is chosen; null after.
 */
export function ChoiceDial({choices, label, choose, value, highlight, highlightColor, onPreview}: {
  choices: Choice[]; label: string; choose: (index: number) => void; value?: number;
  highlight?: number; highlightColor?: string; onPreview?: (index: number | null) => void;
}) {
  const [last, setLast] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  useEffect(() => { previewRef.current?.(preview); }, [preview]);
  const index = preview ?? value ?? last;
  const current = choices[index];
  function nearest(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const phase = Math.atan2(e.clientX - rect.left - rect.width / 2, rect.top + rect.height / 2 - e.clientY) / (2 * Math.PI);
    const distance = (i: number) => Math.abs(turnDelta(choices[i].phase, phase));
    return choices.reduce((best, _, i) => distance(i) < distance(best) ? i : best, 0);
  }
  function commit(i: number) {
    setPreview(null);
    setLast(i);
    choose(i);
  }
  const numbered = choices.length === 12;
  return <div className="dg-choice">
    <div className="frequency-dial-container">
      <svg className="frequency-dial" viewBox="0 0 240 240" tabIndex={0} role="slider"
        aria-label={label} aria-valuemin={0} aria-valuemax={choices.length - 1}
        aria-valuenow={index} aria-valuetext={current.name}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          setPreview(nearest(e));
        }}
        onPointerMove={e => {if (e.currentTarget.hasPointerCapture(e.pointerId)) setPreview(nearest(e));}}
        onLostPointerCapture={() => setPreview(null)}
        onPointerUp={e => {if (e.currentTarget.hasPointerCapture(e.pointerId)) commit(nearest(e));}}
        onKeyDown={e => {
          const n = choices.length;
          const step: Record<string, number> = {ArrowRight: 1, ArrowUp: 1, ArrowDown: -1, ArrowLeft: -1, Home: -index, End: n - index - 1};
          if (e.key in step) setPreview((index + step[e.key] + n) % n);
          else if (e.key === 'Enter' || e.key === ' ') commit(index);
          else if (e.key === 'Escape') setPreview(null);
          else return;
          e.preventDefault();
        }}>
        <RateRing handle={point(current.phase)} ticks={choices.map(({phase}) => ({phase, major: true}))}
          handleColor={index === highlight ? highlightColor : undefined}/>
        {numbered && choices.map(({caption, phase}) => <text key={caption} {...point(phase, 64)}
          textAnchor="middle" dominantBaseline="central" fontSize="12" fill="currentColor">{caption}</text>)}
        <text x="120" y="120" dominantBaseline="central" textAnchor="middle" fontSize="26" fill="currentColor">{current.caption}</text>
      </svg>
    </div>
    {!numbered && <Dropdown aria-label="Choose an interval" value={String(index)} onValueChange={v => commit(Number(v))}>
      {choices.map(({name}, i) => <option key={name} value={i}>{name}</option>)}
    </Dropdown>}
  </div>;
}
