// The spiral dial's geometry in its 240 × 240 view box (SpiralDial.tsx).

const CENTER = 120;
export const INNER = 44;
const OUTER = 100;

/**
 * The spiral in the dial's 240 × 240 view box: where a value sits, and a path along the spiral
 * between two values. Shared with the macro range handles, which are drawn over the dial.
 */
export function spiralGeometry(min: number, max: number, perTurn: number) {
  const at = (v: number) => {
    const radius = INNER + (OUTER - INNER) * (v - min) / (max - min);
    const angle = 2 * Math.PI * (v / perTurn);
    return {x: CENTER + Math.sin(angle) * radius, y: CENTER - Math.cos(angle) * radius};
  };
  const pathBetween = (from: number, to: number) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / perTurn * 96));
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const {x, y} = at(from + (to - from) * i / steps);
      d += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    return d;
  };
  return {at, pathBetween};
}
