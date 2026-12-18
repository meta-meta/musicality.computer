export const CENTER = 120
export const RADIUS = 93
export const point = (phase: number, radius = RADIUS) => ({ x: CENTER + Math.sin(phase * Math.PI * 2) * radius, y: CENTER - Math.cos(phase * Math.PI * 2) * radius })
