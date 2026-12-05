import {useEffect, useRef} from 'react';
import {Box} from '@chakra-ui/react';
import {aWeightingDb} from './analyzer.ts';
import {BINS_PER_OCTAVE, SpiralEngine} from './engine.ts';
import type {SourceKind} from './engine.ts';
import {css, jiLandmarks, LIGHTNESS_RANGE, minFrequency, parseRatios, referenceFrequency, tetLandmarks, tonneggRgb} from './settings.ts';
import type {CanvasTheme, Landmark, SpiralSettings} from './settings.ts';
import {useColorMode} from '../components/chakra-ui/color-mode.tsx';
import {noteName} from '../lumatone/leadSheet/labels.ts';

export type SpiralStatus = 'off' | 'starting' | 'listening';

type Props = {
  settings: SpiralSettings;
  source: SourceKind;
  running: boolean;
  frozen: boolean;
  /** Ratios above the reference for the built-in test tone, e.g. "1/1 5/4 3/2". */
  toneRatios: string;
  toneAudible: boolean;
  onStatus: (status: SpiralStatus, error?: string) => void;
};

const FONT = `'Jetbrains Mono', monospace`;
const INNER = 0.1; // radius of the lowest frequency, as a fraction of the outer radius
const COLOR_STRIDE = 4; // bins per color table entry (8 cents)
const MARGIN = 58; // CSS pixels around the spiral for landmark labels

// Canvas colors per theme. Marks are drawn with alpha over the background, so quiet
// partials fade toward it in either theme.
const PALETTE: Record<CanvasTheme, {background: string; track: string; grey: number; readout: string}> = {
  dark: {background: '#08080a', track: 'rgba(255,255,255,0.09)', grey: 110, readout: 'rgba(255,255,255,0.92)'},
  light: {background: '#fafafa', track: 'rgba(0,0,0,0.12)', grey: 140, readout: 'rgba(0,0,0,0.87)'},
};

type Geometry = {
  key: string;
  count: number;
  sin: Float32Array;
  cos: Float32Array;
  radius: Float32Array;
  weightDb: Float32Array;
  rgb: Uint8Array;
  fill: string[];
  thickness: Float32Array;
};

const params = (settings: SpiralSettings) => ({
  fftSize: settings.fftSize,
  minFrequency: minFrequency(settings),
  octaves: settings.octaves,
  toleranceHz: settings.toleranceHz,
});

const toneFrequencies = (settings: SpiralSettings, ratios: string) =>
  parseRatios(ratios).map(ratio => referenceFrequency(settings) * ratio.numerator / ratio.denominator);

const signedCents = (cents: number) => `${cents >= 0 ? '+' : '−'}${Math.abs(cents).toFixed(0)}¢`;

/**
 * A live spiral spectrogram: one turn per octave, low frequencies at the centre, the
 * reference at twelve o'clock, rising clockwise. Line thickness and brightness follow
 * level; color is the Tonnegg interval color of each frequency against the reference.
 */
export function SpiralSpectrogram({settings, source, running, frozen, toneRatios, toneAudible, onStatus}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const engine = useRef<SpiralEngine>();
  const theme: CanvasTheme = useColorMode().colorMode === 'light' ? 'light' : 'dark';
  const live = useRef({settings, frozen, theme});
  live.current = {settings, frozen, theme};
  const statusCallback = useRef(onStatus);
  statusCallback.current = onStatus;

  if (!engine.current) engine.current = new SpiralEngine(params(settings));

  useEffect(() => {
    engine.current!.configure(params(settings));
  }, [settings]);

  useEffect(() => {
    engine.current!.setTone({frequencies: toneFrequencies(settings, toneRatios), audible: toneAudible});
  }, [settings, toneRatios, toneAudible]);

  useEffect(() => {
    engine.current!.frozen = frozen;
  }, [frozen]);

  useEffect(() => {
    const current = engine.current!;
    if (!running) {
      statusCallback.current('off');
      return;
    }
    let cancelled = false;
    statusCallback.current('starting');
    current.onEnded = () => statusCallback.current('off', 'The audio input ended.');
    current.start(source).then(
      started => {
        if (started && !cancelled) statusCallback.current('listening');
      },
      (reason: Error) => {
        if (!cancelled) statusCallback.current('off', reason.message);
      },
    );
    return () => {
      cancelled = true;
      current.stop();
    };
  }, [running, source]);

  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext('2d')!;
    const guides = document.createElement('canvas');
    let guidesKey = '';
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
      guidesKey = '';
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container.current!);
    resize();

    const scale = () => size / parseFloat(element.style.width);
    const outerRadius = () => size / 2 - MARGIN * scale();
    const radiusAt = (octave: number, octaves: number) => outerRadius() * (INNER + (1 - INNER) * octave / octaves);

    const drawGuides = (s: SpiralSettings, theme: CanvasTheme) => {
      const g = guides.getContext('2d')!;
      const px = scale();
      const centre = size / 2;
      const outer = outerRadius();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = PALETTE[theme].background;
      g.fillRect(0, 0, size, size);

      // The spiral track itself.
      g.beginPath();
      for (let i = 0; i <= s.octaves * 120; i++) {
        const octave = i / 120;
        const angle = 2 * Math.PI * octave;
        const r = radiusAt(octave, s.octaves);
        g.lineTo(centre + r * Math.sin(angle), centre - r * Math.cos(angle));
      }
      g.strokeStyle = PALETTE[theme].track;
      g.lineWidth = px;
      g.stroke();

      const spokes = (landmarks: Landmark[], alpha: number, labelRadius: number, fontPx: number, tick: number) => {
        g.font = `${fontPx * px}px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const landmark of landmarks) {
          const angle = 2 * Math.PI * landmark.turn;
          const dx = Math.sin(angle);
          const dy = -Math.cos(angle);
          g.strokeStyle = css(tonneggRgb(landmark.turn, 0, theme === 'light' ? [0.45, 0.45] : [0.5, 0.5]));
          g.globalAlpha = alpha;
          g.lineWidth = px;
          g.beginPath();
          g.moveTo(centre + outer * INNER * 0.5 * dx, centre + outer * INNER * 0.5 * dy);
          g.lineTo(centre + (outer + tick * px) * dx, centre + (outer + tick * px) * dy);
          g.stroke();
          g.globalAlpha = 1;
          if (landmark.label) {
            g.fillStyle = css(tonneggRgb(landmark.turn, 0, theme === 'light' ? [0.4, 0.4] : [0.72, 0.72]));
            g.fillText(landmark.label, centre + (outer + labelRadius * px) * dx, centre + (outer + labelRadius * px) * dy);
          }
        }
      };
      const strength = theme === 'light' ? 1.4 : 1;
      if (s.show12) spokes(tetLandmarks(s), (s.showJi ? 0.22 : 0.4) * strength, 15, 14, 5);
      if (s.showJi) spokes(jiLandmarks(s.jiText), 0.6 * strength, s.show12 ? 40 : 20, 11, s.show12 ? 26 : 6);
    };

    const buildGeometry = (s: SpiralSettings, theme: CanvasTheme, count: number, key: string): Geometry => {
      const sin = new Float32Array(count);
      const cos = new Float32Array(count);
      const radius = new Float32Array(count);
      const weightDb = new Float32Array(count);
      const low = minFrequency(s);
      for (let k = 0; k < count; k++) {
        const octave = k / BINS_PER_OCTAVE;
        sin[k] = Math.sin(2 * Math.PI * octave);
        cos[k] = Math.cos(2 * Math.PI * octave);
        radius[k] = radiusAt(octave, s.octaves);
        weightDb[k] = s.aWeighting ? aWeightingDb(low * 2 ** octave) : 0;
      }
      const colors = Math.ceil(count / COLOR_STRIDE);
      const rgb = new Uint8Array(colors * 3);
      const fill: string[] = [];
      for (let c = 0; c < colors; c++) {
        const color = tonneggRgb(c * COLOR_STRIDE / BINS_PER_OCTAVE - s.octavesBelow, s.lightnessPerOctave, LIGHTNESS_RANGE[theme]);
        rgb.set(color, c * 3);
        fill.push(css(color));
      }
      return {key, count, sin, cos, radius, weightDb, rgb, fill, thickness: new Float32Array(count)};
    };

    const describe = (s: SpiralSettings, frequency: number) => {
      const reference = referenceFrequency(s);
      const midi = 69 + 12 * Math.log2(frequency / s.a4);
      const note = Math.round(midi);
      const parts = [
        `${frequency.toFixed(frequency < 1000 ? 1 : 0)} Hz`,
        `${noteName(note, s.labels12 === 'none' ? 'jazz' : s.labels12)} ${signedCents((midi - note) * 100)}`,
      ];
      if (s.showJi) {
        const turn = Math.log2(frequency / reference);
        let best: Landmark | undefined;
        let bestCents = Infinity;
        for (const landmark of jiLandmarks(s.jiText)) {
          const difference = turn - landmark.turn;
          const cents = (difference - Math.round(difference)) * 1200;
          if (Math.abs(cents) < Math.abs(bestCents)) {
            best = landmark;
            bestCents = cents;
          }
        }
        if (best) parts.push(`${best.label} ${signedCents(bestCents)}`);
      }
      return parts.join('  ·  ');
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const {settings: s, theme} = live.current;
      const key = JSON.stringify([theme, s.a4, s.tonic, s.octavesBelow, s.octaves, s.show12, s.labels12, s.showJi, s.jiText, size]);
      if (key !== guidesKey) {
        drawGuides(s, theme);
        guidesKey = key;
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.drawImage(guides, 0, 0);

      const analyzer = engine.current!.analyzer;
      if (!analyzer) {
        if (readout.current) readout.current.textContent = '';
        return;
      }
      const geometryKey = JSON.stringify([key, analyzer.binCount, s.aWeighting, s.lightnessPerOctave]);
      if (geometry?.key !== geometryKey) geometry = buildGeometry(s, theme, analyzer.binCount, geometryKey);
      const {count, sin, cos, radius, weightDb, rgb, fill, thickness} = geometry;
      const {magnitude, constancy} = analyzer;
      const centre = size / 2;
      const ring = outerRadius() * (1 - INNER) / s.octaves;
      const half = ring * 0.47 * s.thickness;
      const focused = s.view === 'focused';
      const both = s.view === 'both';

      let peak = -1;
      let peakValue = 0.2;
      for (let k = 0; k < count; k++) {
        const db = 20 * Math.log10(magnitude[k] + 1e-12) + s.gainDb + weightDb[k];
        let level = (db + s.rangeDb) / s.rangeDb;
        if (level <= 0) {
          thickness[k] = 0;
          continue;
        }
        if (level > 1) level = 1;
        const shaped = s.contrast === 1 ? level : Math.pow(level, s.contrast);
        thickness[k] = focused ? shaped * constancy[k] : shaped;
        const value = shaped * constancy[k];
        if (value > peakValue) {
          peakValue = value;
          peak = k;
        }
      }

      for (let k = 0; k < count - 1; k++) {
        const t0 = thickness[k];
        const t1 = thickness[k + 1];
        if (t0 < 0.012 && t1 < 0.012) continue;
        const brightness = Math.max(t0, t1);
        if (both) {
          // Paper, figure 4: saturation shows phase constancy; grey is energy the focus rejects.
          const c = constancy[k];
          const o = (k / COLOR_STRIDE | 0) * 3;
          const grey = PALETTE[theme].grey * (1 - c);
          context.fillStyle = `rgb(${rgb[o] * c + grey | 0},${rgb[o + 1] * c + grey | 0},${rgb[o + 2] * c + grey | 0})`;
          context.globalAlpha = (0.2 + 0.8 * brightness) * (0.45 + 0.55 * c);
        } else {
          context.fillStyle = fill[k / COLOR_STRIDE | 0];
          // Over a light background, low alpha reads as pale, so start higher.
          context.globalAlpha = theme === 'light' ? 0.5 + 0.5 * brightness : 0.25 + 0.75 * brightness;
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

      if (readout.current && now - lastReadout > 120 && !live.current.frozen) {
        lastReadout = now;
        readout.current.textContent = peak < 0 ? '' : describe(s, analyzer.frequencies[peak]);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <Box ref={container} position="relative" w="full" h="full" minH="320px" bg={PALETTE[theme].background} overflow="hidden">
      {/* Out of flow, so the canvas never props its own container open. */}
      <canvas ref={canvas} aria-label="Spiral spectrogram" style={{position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)'}}/>
      <Box
        ref={readout}
        aria-label="Strongest focused partial"
        position="absolute"
        left={3}
        top={2}
        color={PALETTE[theme].readout}
        fontSize="sm"
        pointerEvents="none"
        whiteSpace="pre"
      />
    </Box>
  );
}
