// Compiles the sitar string model (src/dsp/sitarString.dsp, after Siddiq 2012) to WebAssembly for
// the /sitar/string page, and checks that a plucked note is finite, audible and in tune.
// Run with `npm run build:sitar-dsp` after changing the .dsp; the outputs in public/dsp are
// committed so the dev server and the site build do not need the Faust compiler.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FaustCompiler, FaustMonoDspGenerator, LibFaust, instantiateFaustModuleFromFile} from '@grame/faustwasm/dist/esm/index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'sitarString';
const dependency = resolve(root, 'node_modules/@grame/faustwasm');
await mkdir(resolve(root, 'public/dsp'), {recursive: true});

const compiler = new FaustCompiler(new LibFaust(await instantiateFaustModuleFromFile(resolve(dependency, 'libfaust-wasm/libfaust-wasm.js'))));
const code = await readFile(resolve(root, `src/dsp/${name}.dsp`), 'utf8');
// The model is compiled once for each of these numbers of strings; the page loads the smallest
// that holds the strings it has, since every compiled string costs time whether strung or not.
// Keep in step with STRING_SIZES in src/sitarString/params.ts.
export const SIZES = [4, 8, 12, 16, 20];
// The size the checks below and `render` use; SITAR_NS picks another, and SITAR_ONLY compiles just that one.
const testSize = Number(process.env.SITAR_NS ?? 4);
// It is also compiled for each oversampling factor: the model then runs at that many times 48 kHz
// with that many times the points over the bridge. Each lists the sizes it is built for, since the
// larger ones cost more than a browser's audio thread has. Keep in step with OVERSAMPLING in params.ts.
export const OVERSAMPLING = {1: SIZES, 2: SIZES, 4: SIZES};
// SITAR_OS picks the factor the checks and `render` use.
export const testOs = Number(process.env.SITAR_OS ?? 1);
/** The sample rate `render` and the checks run at. */
export const rate = 48000 * testOs;
if (!code.includes('NS = 4;') || !code.includes('OS = 1;')) throw new Error('The .dsp no longer has the lines "NS = 4;" and "OS = 1;" that set its strings and oversampling.');
let generator = null;
for (const [os, sizes] of Object.entries(OVERSAMPLING).map(([key, list]) => [Number(key), list])) {
  for (const size of sizes) {
    if (process.env.SITAR_ONLY && (size !== testSize || os !== testOs)) continue;
    const built = await new FaustMonoDspGenerator().compile(compiler, name, code.replace('NS = 4;', `NS = ${size};`).replace('OS = 1;', `OS = ${os};`), '-ftz 2');
    if (!built?.factory) throw new Error(compiler.getErrorMessage() || `${name} compilation failed for ${size} strings at ${os}x.`);
    const file = `public/dsp/${name}-${size}${os > 1 ? `-x${os}` : ''}`;
    await writeFile(resolve(root, `${file}.wasm`), built.factory.code);
    await writeFile(resolve(root, `${file}.json`), built.getJSON());
    console.log(`Compiled ${name} for ${size} strings at ${os}x with Faust ${compiler.version()}: ${built.factory.code.length} bytes.`);
    if (size === testSize && os === testOs) generator = built;
  }
}
if (!generator) throw new Error(`No model was compiled for ${testSize} strings at ${testOs}x.`);

/** The controls each string has for itself, by the names they had when all strings shared them. */
export const PER_STRING = ['string/density', 'string/pluck position', 'string/pluck noise', 'string/pluck noise cutoff', 'string/decay', 'string/damping', 'dispersion/allpass coefficient',
  'bridge/flat bridge', 'bridge/curvature', 'bridge/slope', 'bridge/thread height', 'bridge/stiffness Q', 'bridge/loss d', 'bridge/loss b'];

/** Renders one plucked note. `settings` maps control labels (such as 'bridge/flat bridge') to values. */
export async function render(settings, seconds = 1, sampleRate = rate, changes = []) {
  const processor = await generator.createOfflineProcessor(sampleRate, 128);
  const address = label => {
    const found = processor.getDescriptors().find(p => p.label === label)?.address;
    if (!found) throw new Error(`Missing parameter ${label}`);
    return found;
  };
  // 'string/frequency' is a shorthand kept for these checks: the length that gives it at the given
  // (or default) tension and density, since the model takes length, tension and density.
  // 'string/tension' sets every string's tension. `input` is a function of the sample index, or absent for silence.
  const {'string/frequency': hz, 'string/tension': allTension, input, pluck = 'strings/pluck 1', ...rest} = settings;
  if (allTension) for (let n = 1; n <= testSize; n++) rest[`strings/tension ${n}`] ??= allTension;
  if (hz) rest['strings/length 1'] = Math.sqrt((rest['strings/tension 1'] ?? 36.73) / ((rest['string/density'] ?? 0.55) / 1000)) / (2 * hz);
  // What a string is made of and its end on the bridge are each string's own in the model
  // ('strings/curvature 2'). The checks still name them once, as when all strings shared them, and
  // that sets every string.
  for (const label of PER_STRING) {
    if (!(label in rest)) continue;
    for (let n = 1; n <= testSize; n++) rest[`strings/${label.split('/')[1]} ${n}`] ??= rest[label];
    delete rest[label];
  }
  let clock = 0;
  // The second output: the same as the first unless 'output/split' is on.
  const rightSamples = [];
  const run = count => {
    const block = new Float32Array(count);
    if (input) for (let i = 0; i < count; i++) block[i] = input(clock + i);
    clock += count;
    const [left, right] = processor.render([block], count);
    for (const v of right) rightSamples.push(v);
    return left;
  };
  for (const [label, value] of Object.entries(rest)) processor.setParamValue(address(label), value);
  const silence = run(sampleRate / 10);
  // `pluck` names the string to pluck, or is null to pluck none.
  if (pluck) processor.setParamValue(address(pluck), 1);
  // `changes` are [{at: seconds after the pluck, settings}], applied to the sounding note in order.
  const samples = [];
  const levels = [];
  let done = 0;
  for (const change of [...changes, {at: seconds, settings: {}}]) {
    const until = Math.round(Math.min(seconds, change.at) * sampleRate);
    if (until > done) for (const v of run(until - done)) samples.push(v);
    done = Math.max(done, until);
    // Each string's pickup level at this point, for checks of what one string does to another.
    levels.push({at: done / sampleRate, levels: Array.from({length: testSize}, (_, i) => i + 1).map(n => processor.getParamValue(`/sitarString/pickup_level_${n}`))});
    for (const [label, value] of Object.entries(change.settings)) processor.setParamValue(address(label), value);
  }
  const controls = processor.getDescriptors().length;
  processor.destroy();
  return {samples: Float32Array.from(samples), right: Float32Array.from(rightSamples.slice(sampleRate / 10)), silence, controls, levels};
}

/** Fundamental from the autocorrelation peak nearest the expected period, refined by a parabola. */
export function fundamental(samples, sampleRate, expected) {
  const from = Math.round(sampleRate * 0.2), size = Math.min(samples.length - from, 16384) - 2 * Math.ceil(sampleRate / expected);
  const at = lag => { let sum = 0; for (let i = 0; i < size; i++) sum += samples[from + i] * samples[from + i + lag]; return sum; };
  const guess = sampleRate / expected;
  let best = 0, bestLag = 0;
  for (let lag = Math.floor(guess * 0.9); lag <= Math.ceil(guess * 1.1); lag++) { const v = at(lag); if (v > best) { best = v; bestLag = lag; } }
  const [a, b, c] = [at(bestLag - 1), best, at(bestLag + 1)];
  return sampleRate / (bestLag + 0.5 * (a - c) / (a - 2 * b + c));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // The plain string (no bridge, no dispersion) must be in tune; with them the pitch moves, which is
  // reported, not required: stretched partials and the bridge both pull it sharp.
  const plain = {'bridge/flat bridge': 0, 'dispersion/allpass coefficient': 0, 'body/coupling': 0, 'body/level': 0};
  for (const hz of [110, 146.83, 440]) {
    const {samples, silence, controls} = await render({'string/frequency': hz});
    const peak = samples.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
    if (silence.some(v => v !== 0)) throw new Error(`${name} sounded before it was plucked.`);
    if (!samples.every(Number.isFinite) || peak < 0.001) throw new Error(`${name} did not produce finite audible samples at ${hz} Hz.`);
    const cents = 1200 * Math.log2(fundamental(samples, rate, hz) / hz);
    const plainCents = 1200 * Math.log2(fundamental((await render({'string/frequency': hz, ...plain})).samples, rate, hz) / hz);
    console.log(`${hz} Hz: ${controls} controls, peak ${peak.toFixed(4)}; period ${cents.toFixed(1)} cents from the set frequency with the defaults, ${plainCents.toFixed(2)} as a plain string.`);
    if (Math.abs(plainCents) > 2) throw new Error(`${name} as a plain string is ${plainCents.toFixed(1)} cents off at ${hz} Hz.`);
  }
  compiler.deleteAllDSPFactories();
}
