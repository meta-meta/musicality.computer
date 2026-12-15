// Compiles MusicalityVR's development theremin voice to WebAssembly for the /theremin/voice page,
// in two builds: src/dsp/thereminSquareOctFifth.dsp (rectify and waveshape 2x oversampled) and
// src/dsp/thereminSquareOctFifth1x.dsp (the same voice without oversampling, which imports the
// first). Checks that each renders finite, audible samples with the same controls, and times them.
// Run with `npm run build:theremin-dsp` after changing either .dsp; the outputs in public/dsp are
// committed so the dev server and the site build do not need the Faust compiler.
// Modelled on musicality.meta/web/scripts/build-faust.mjs.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FaustCompiler, FaustMonoDspGenerator, LibFaust, instantiateFaustModuleFromFile} from '@grame/faustwasm/dist/esm/index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const NAMES = ['thereminSquareOctFifth', 'thereminSquareOctFifth1x'];
const dependency = resolve(root, 'node_modules/@grame/faustwasm');
await mkdir(resolve(root, 'public/dsp'), {recursive: true});

const libFaust = new LibFaust(await instantiateFaustModuleFromFile(resolve(dependency, 'libfaust-wasm/libfaust-wasm.js')));
const compiler = new FaustCompiler(libFaust);
// The 1x build imports the oversampled one with library(); Faust finds it beside the standard libraries.
const sources = Object.fromEntries(await Promise.all(NAMES.map(async name => [name, await readFile(resolve(root, `src/dsp/${name}.dsp`), 'utf8')])));
libFaust.fs().writeFile(`/usr/share/faust/${NAMES[0]}.dsp`, sources[NAMES[0]]);

const controls = [];
for (const name of NAMES) {
  const generator = await new FaustMonoDspGenerator().compile(compiler, name, sources[name], '-ftz 2');
  if (!generator?.factory) throw new Error(compiler.getErrorMessage() || `${name} compilation failed.`);
  await writeFile(resolve(root, `public/dsp/${name}.wasm`), generator.factory.code);
  await writeFile(resolve(root, `public/dsp/${name}.json`), generator.getJSON());
  console.log(`Compiled ${name} with Faust ${compiler.version()}: ${generator.factory.code.length} bytes.`);

  const processor = await generator.createOfflineProcessor(48000, 128);
  const descriptors = processor.getDescriptors();
  const address = label => {
    const found = descriptors.find(p => p.label === label)?.address;
    if (!found) throw new Error(`Missing parameter ${label}`);
    return found;
  };
  processor.setParamValue(address('source/frequency'), 220);
  processor.setParamValue(address('source/gain'), 0.2);
  processor.setParamValue(address('shape/mix'), 0.5);
  const started = performance.now();
  const samples = processor.render([], 480000)[0];
  const elapsed = performance.now() - started;
  const peak = samples.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
  if (!samples.every(Number.isFinite) || peak < 0.001) throw new Error(`${name} did not produce finite audible samples.`);
  console.log(`Verified ${descriptors.length} controls and non-silent output (peak ${peak.toFixed(4)}); 10 s rendered in ${elapsed.toFixed(0)} ms.`);
  controls.push(descriptors.map(d => `${d.label}:${d.min}:${d.max}:${d.init}`).join('|'));
  processor.destroy();
}
// Unity sets parameters by their order in this list, so both builds must list the same ones.
if (controls[0] !== controls[1]) throw new Error('The two builds do not have the same controls in the same order.');
console.log('Both builds have the same controls in the same order.');
compiler.deleteAllDSPFactories();
