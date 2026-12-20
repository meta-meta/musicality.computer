import { CENTER, RADIUS, point } from './ringGeometry'

export function RateRing({handle, ticks, handleColor}: {
  handle: {x: number; y: number}
  ticks: {phase: number; major: boolean}[]
  /** Overrides the accent on the handle, to mark a value that means something more. */
  handleColor?: string
}) {
  return <>
    <circle cx={CENTER} cy={CENTER} r={RADIUS} className="frequency-ring-back"/>
    <circle cx={CENTER} cy={CENTER} r={RADIUS} className="frequency-ring"/>
    <path d="M 116 13 L 120 7 L 124 13 Z" className="rate-clock-notch"/>
    {ticks.map((tick, i) => {
      const inner = point(tick.phase, tick.major ? 77 : 82)
      const outer = point(tick.phase, 86)
      return <line key={i} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} className={tick.major ? 'frequency-tick-major' : 'frequency-tick'}/>
    })}
    <circle cx={handle.x} cy={handle.y} r="10" className="frequency-handle" style={handleColor ? {stroke: handleColor} : undefined}/>
    <circle cx={handle.x} cy={handle.y} r="3" className="frequency-handle-center" style={handleColor ? {fill: handleColor} : undefined}/>
  </>
}
