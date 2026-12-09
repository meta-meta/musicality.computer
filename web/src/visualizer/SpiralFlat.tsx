import {useEffect, useRef} from 'react';
import {computeThickness, describeHz, drawGuides, emptyFrames, followFundamental, followTurn, guidesKey, HALF_RING, INNER, MARGIN, minFrequency, newFollower, PALETTE, readFrames, weightsDb} from './display.ts';
import type {Frames} from './display.ts';
import {css} from './color.ts';
import type {ColorFunction, SpiralVisualizerProps} from './frame.ts';

const COLOR_STRIDE = 4; // bins per color table entry

type Geometry = {
  key: string;
  color: ColorFunction;
  count: number;
  sin: Float32Array;
  cos: Float32Array;
  radius: Float32Array;
  weightDb: Float32Array;
  rgb: Uint8Array;
  fill: string[];
  thickness: Float32Array;
  focus: Float32Array;
};

/**
 * The flat spiral: one turn per octave, low frequencies at the centre, the reference
 * at twelve o'clock, rising clockwise. Mark thickness and brightness follow level;
 * color is a function of each frequency's distance above the reference.
 */
export function SpiralFlat(props: SpiralVisualizerProps) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;
  const {theme} = props;

  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext('2d')!;
    const guides = document.createElement('canvas');
    const scratch = emptyFrames();
    const follower = newFollower();
    let drawnGuides = '';
    let geometry: Geometry | undefined;
    let size = 0;
    let frame = 0;
    let lastReadout = 0;

    const resize = () => {
      const box = container.current!.getBoundingClientRect();
      const next = Math.max(160, Math.floor(Math.min(box.width, box.height)));
      const ratio = window.devicePixelRatio || 1;
      element.style.width = element.style.height = `${next}px`;
      element.width = element.height = guides.width = guides.height = Math.round(next * ratio);
      size = element.width;
      drawnGuides = '';
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container.current!);
    resize();

    const scale = () => size / parseFloat(element.style.width);
    const outerRadius = () => size / 2 - MARGIN * scale();

    const buildGeometry = (p: SpiralVisualizerProps, frames: Frames, key: string): Geometry => {
      const count = frames.binCount;
      // Where the source's grid starts within the visualizer's range, in octaves.
      const offset = Math.log2(frames.minFrequency / minFrequency(p.range));
      const sin = new Float32Array(count);
      const cos = new Float32Array(count);
      const radius = new Float32Array(count);
      for (let k = 0; k < count; k++) {
        const octave = offset + k / frames.binsPerOctave;
        sin[k] = (p.counterclockwise ? -1 : 1) * Math.sin(2 * Math.PI * octave);
        cos[k] = Math.cos(2 * Math.PI * octave);
        radius[k] = outerRadius() * (INNER + (1 - INNER) * octave / p.range.octaves);
      }
      const colors = Math.ceil(count / COLOR_STRIDE);
      const rgb = new Uint8Array(colors * 3);
      const fill: string[] = [];
      for (let c = 0; c < colors; c++) {
        const color = p.color(offset + c * COLOR_STRIDE / frames.binsPerOctave - p.range.octavesBelow, p.theme);
        rgb.set(color, c * 3);
        fill.push(css(color));
      }
      return {
        key, color: p.color, count, sin, cos, radius, weightDb: weightsDb(frames, p.level.aWeighting), rgb, fill,
        thickness: new Float32Array(count), focus: new Float32Array(count),
      };
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const p = live.current;
      // Following sets are drawn where the last frame's sound put them.
      const follow = followTurn(follower, p.landmarks);
      const key = `${guidesKey(p.range, p.landmarks, p.theme, p.counterclockwise, follow)}|${size}`;
      if (key !== drawnGuides) {
        drawGuides(guides.getContext('2d')!, size, scale(), p.range, p.landmarks, p.theme, false, p.counterclockwise, follow);
        drawnGuides = key;
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.drawImage(guides, 0, 0);

      const frames = readFrames(p.sources, scratch);
      if (!frames) {
        if (readout.current) readout.current.textContent = '';
        return;
      }
      const geometryKey = JSON.stringify([key, p.range, frames.minFrequency, frames.binsPerOctave, frames.binCount, p.level.aWeighting]);
      if (geometry?.key !== geometryKey || geometry.color !== p.color) geometry = buildGeometry(p, frames, geometryKey);
      const {count, sin, cos, radius, weightDb, rgb, fill, thickness, focus} = geometry;
      const centre = size / 2;
      const ring = outerRadius() * (1 - INNER) / p.range.octaves;
      const half = ring * HALF_RING * p.level.thickness;
      const both = p.level.show === 'both';
      const {alphaFloor, grey: greyLevel} = PALETTE[p.theme];

      const peak = computeThickness(frames, p.level, weightDb, thickness, focus);
      if (!p.frozen && p.landmarks.some(set => set.follows)) followFundamental(follower, thickness, frames, p.range, now);

      for (let k = 0; k < count - 1; k++) {
        const t0 = thickness[k];
        const t1 = thickness[k + 1];
        if (t0 < 0.012 && t1 < 0.012) continue;
        const brightness = Math.max(t0, t1);
        if (both) {
          // Paper, figure 4: saturation shows focus; grey is energy the focus rejects.
          const c = focus[k];
          const o = (k / COLOR_STRIDE | 0) * 3;
          const grey = greyLevel * (1 - c);
          context.fillStyle = `rgb(${rgb[o] * c + grey | 0},${rgb[o + 1] * c + grey | 0},${rgb[o + 2] * c + grey | 0})`;
          context.globalAlpha = (0.2 + 0.8 * brightness) * (0.45 + 0.55 * c);
        } else {
          context.fillStyle = fill[k / COLOR_STRIDE | 0];
          context.globalAlpha = alphaFloor + (1 - alphaFloor) * brightness;
        }
        const h0 = t0 * half;
        const h1 = t1 * half;
        context.beginPath();
        context.moveTo(centre + (radius[k] - h0) * sin[k], centre - (radius[k] - h0) * cos[k]);
        context.lineTo(centre + (radius[k] + h0) * sin[k], centre - (radius[k] + h0) * cos[k]);
        context.lineTo(centre + (radius[k + 1] + h1) * sin[k + 1], centre - (radius[k + 1] + h1) * cos[k + 1]);
        context.lineTo(centre + (radius[k + 1] - h1) * sin[k + 1], centre - (radius[k + 1] - h1) * cos[k + 1]);
        context.fill();
      }
      context.globalAlpha = 1;

      if (readout.current && now - lastReadout > 120 && !p.frozen) {
        lastReadout = now;
        const frequency = frames.minFrequency * 2 ** (peak / frames.binsPerOctave);
        readout.current.textContent = peak < 0 ? '' : (p.describe ?? describeHz)(frequency);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={container} style={{position: 'relative', width: '100%', height: '100%', minHeight: 320, background: PALETTE[theme].background, overflow: 'hidden'}}>
      {/* Out of flow, so the canvas never props its own container open. */}
      <canvas ref={canvas} aria-label="Spiral spectrogram" style={{position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)'}}/>
      <div
        ref={readout}
        aria-label="Strongest focused tone"
        style={{position: 'absolute', left: 12, top: 8, color: PALETTE[theme].readout, fontSize: 14, pointerEvents: 'none', whiteSpace: 'pre'}}
      />
    </div>
  );
}
