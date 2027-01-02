import {Dropdown} from 'spiral-slider-dials';
// The browser's output as a scrolling spectrogram and a waveform, each with a row of controls kept
// in this browser. First written for the sitar string page; shared with the theremin voice page.
import {useEffect, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {LIGHTNESS_RANGE, tonneggRgb} from '../../visualizer/color.ts';
import './liveOutput.css';

// ---- Spectrogram of the browser's output -------------------------------------------------------

const CEILING_DB = -20;
/** The lowest frequency of the logarithmic scale. */
const LOG_LOW_HZ = 40;

/** Hue reference for the Tonnegg colors on this page: C, so every C is red, as on the spiral spectrogram's default. */
export const COLOR_REFERENCE_HZ = 440 * 2 ** (-9 / 12);   // C4: lightness 0.5 there

/**
 * Scrolling spectrogram, linear in frequency like the paper's Fig. 1 and 9. Each row takes the
 * full Tonnegg color of its frequency (hue from its place in the octave, lighter by 0.1 per octave
 * above the reference, within the theme's range), by the level there: on the dark theme up from
 * black to the color and on toward white, on the light theme down from white to the color and on
 * toward black.
 */
export function Spectrogram({analyser, theme = 'dark', topHz = 8000, floorDb = -100, log = false, height: shownHeight = 110}: {analyser: AnalyserNode | null; theme?: 'light' | 'dark'; topHz?: number; floorDb?: number; log?: boolean; height?: number}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser) return;
    const g = canvas.getContext('2d')!;
    const bins = new Float32Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const top = Math.min(bins.length, Math.round(topHz / hzPerBin));
    const {width, height} = canvas;
    const column = g.createImageData(1, height);
    const binOf = (row: number) => log
      ? Math.max(1, Math.min(top - 1, Math.round(LOG_LOW_HZ * (topHz / LOG_LOW_HZ) ** (1 - (row + 0.5) / height) / hzPerBin)))
      : Math.min(top - 1, Math.floor((1 - row / height) * top));
    const hues = Array.from({length: height}, (_, row) => tonneggRgb(Math.log2(Math.max(1, binOf(row)) * hzPerBin / COLOR_REFERENCE_HZ), 0.1, LIGHTNESS_RANGE[theme]));
    // The canvas's ground, and the far end the loudest levels run to.
    const ground = theme === 'light' ? 255 : 0, extreme = 255 - ground;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      analyser.getFloatFrequencyData(bins);
      g.drawImage(canvas, -1, 0);
      for (let row = 0; row < height; row++) {
        const level = Math.max(0, Math.min(1, (bins[binOf(row)] - floorDb) / (CEILING_DB - floorDb)));
        // From the ground to the row's hue, then toward the far end for the loudest fifth of the range.
        const shade = Math.min(1, level * 1.25), beyond = Math.max(0, level * 5 - 4);
        const o = row * 4;
        for (let c = 0; c < 3; c++) { const hue = ground + (hues[row][c] - ground) * shade; column.data[o + c] = hue + (extreme - hue) * beyond; }
        column.data[o + 3] = 255;
      }
      g.putImageData(column, width - 1, 0);
    };
    g.fillStyle = theme === 'light' ? '#fff' : '#000';
    g.fillRect(0, 0, width, height);
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, theme, topHz, floorDb, log]);
  return (
    <div className="live-spectrogram sitar-spectrogram" data-theme={theme} style={{'--spectrogram-height': `${shownHeight}px`} as CSSProperties}>
      <canvas ref={canvasRef} width={640} height={220} aria-label="Spectrogram of the browser's output"/>
      <span className="live-spectrogram-top sitar-spectrogram-top">{topHz / 1000} kHz</span>
      <span className="live-spectrogram-bottom sitar-spectrogram-bottom">{log ? `${LOG_LOW_HZ} Hz · logarithmic` : '0 Hz · linear'} · {floorDb} to {CEILING_DB} dB · newest at the right</span>
    </div>
  );
}

// ---- The output's two pictures and their controls ------------------------------------------------

/** The top frequencies offered unless a page gives its own. */
export const SPECTROGRAM_TOPS = [2000, 4000, 8000, 16000];
const FLOORS = [-60, -80, -100, -120], PERIODS = [1, 2, 3, 6, 12], SIZES = [60, 80, 110, 160, 240];
/** The waveform's vertical zoom: 0 fits it to its own peak, the rest show +-1 / zoom from top to bottom. */
const ZOOMS = [0, 1, 2, 4, 8, 16, 32, 64];
type OutputView = {top: number; floor: number; log: boolean; spectrogramHeight: number; periods: number; vertical: number; phosphor: boolean; scopeHeight: number};
const OUTPUT_DEFAULT: OutputView = {top: 8000, floor: -100, log: false, spectrogramHeight: 110, periods: 3, vertical: 0, phosphor: true, scopeHeight: 80};
function storedOutput(key: string, tops: number[]): OutputView {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? 'null') ?? {};
    const pick = (value: unknown, among: number[], otherwise: number) => among.includes(value as number) ? value as number : otherwise;
    return {
      top: pick(v.top, tops, OUTPUT_DEFAULT.top), floor: pick(v.floor, FLOORS, OUTPUT_DEFAULT.floor), log: v.log === true,
      spectrogramHeight: pick(v.spectrogramHeight, SIZES, OUTPUT_DEFAULT.spectrogramHeight),
      periods: pick(v.periods, PERIODS, OUTPUT_DEFAULT.periods), vertical: pick(v.vertical, ZOOMS, v.fit === false ? 1 : 0), phosphor: v.phosphor !== false, scopeHeight: pick(v.scopeHeight, SIZES, OUTPUT_DEFAULT.scopeHeight),
    };
  } catch { return OUTPUT_DEFAULT; }
}

/**
 * The spectrogram and the waveform of the browser's output with one row of controls each, kept in
 * this browser under storageKey. `tops` lists the spectrogram's top frequencies on offer.
 */
export function OutputViews({analyser, theme, scope, storageKey, tops = SPECTROGRAM_TOPS}: {
  analyser: AnalyserNode | null; theme: 'light' | 'dark'; scope: (props: {periods: number; fit: boolean; zoom: number; phosphor: boolean}) => ReactNode;
  storageKey: string; tops?: number[];
}) {
  const [view, setView] = useState(() => storedOutput(storageKey, tops));
  const change = (patch: {[K in keyof OutputView]?: OutputView[K]}) => setView(current => {
    const next = {...current, ...patch};
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* not kept */ }
    return next;
  });
  const choice = (label: string, value: number, among: number[], text: (n: number) => string, set: (n: number) => void) => (
    <label>{label}
      <Dropdown aria-label={label} value={value} onValueChange={choiceValue => set(Number(choiceValue))}>{among.map(n => <option key={n} value={n}>{text(n)}</option>)}</Dropdown>
    </label>
  );
  return (
    <>
      <div className="output-controls" role="group" aria-label="Spectrogram controls">
        <b>spectrogram</b>
        {choice('top', view.top, tops, n => `${n / 1000} kHz`, top => change({top}))}
        <label>scale
          <Dropdown aria-label="Spectrogram scale" value={view.log ? 'log' : 'linear'} onValueChange={choiceValue => change({log: choiceValue === 'log'})}>
            <option value="linear">linear</option><option value="log">logarithmic</option>
          </Dropdown>
        </label>
        {choice('floor', view.floor, FLOORS, n => `${n} dB`, floor => change({floor}))}
        {choice('height', view.spectrogramHeight, SIZES, n => `${n} px`, spectrogramHeight => change({spectrogramHeight}))}
      </div>
      <Spectrogram analyser={analyser} theme={theme} topHz={view.top} floorDb={view.floor} log={view.log} height={view.spectrogramHeight}/>
      <div className="output-controls" role="group" aria-label="Waveform controls">
        <b>waveform</b>
        {choice('periods', view.periods, PERIODS, n => String(n), periods => change({periods}))}
        {choice('vertical', view.vertical, ZOOMS, n => n ? `×${n} (±${Number((1 / n).toPrecision(3))})` : 'fitted to the peak', vertical => change({vertical}))}
        <label>drawn
          <Dropdown aria-label="Waveform style" value={view.phosphor ? 'phosphor' : 'line'} onValueChange={choiceValue => change({phosphor: choiceValue === 'phosphor'})}>
            <option value="phosphor">phosphor screen</option><option value="line">plain line</option>
          </Dropdown>
        </label>
        {choice('height', view.scopeHeight, SIZES, n => `${n} px`, scopeHeight => change({scopeHeight}))}
      </div>
      <div className="live-output-scope" style={{'--scope-height': `${view.scopeHeight}px`} as CSSProperties}>{scope({periods: view.periods, fit: view.vertical === 0, zoom: view.vertical || 1, phosphor: view.phosphor})}</div>
    </>
  );
}
