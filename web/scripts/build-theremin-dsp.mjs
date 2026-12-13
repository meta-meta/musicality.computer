// Compiles MusicalityVR's development theremin voice (src/dsp/thereminSquareOctFifth.dsp) to
// WebAssembly for the /theremin/voice page, and checks that it renders finite, audible samples.
// Run with `npm run build:theremin-dsp` after changing the .dsp; the outputs in public/dsp are
// committed so the dev server and the site build do not need the Faust compiler.
// Modelled on musicality.meta/web/scripts/build-faust.mjs.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FaustCompiler, FaustMonoDspGenerator, LibFaust, instantiateFaustModuleFromFile} from '@grame/faustwasm/dist/esm/index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'thereminSquareOctFifth';
const dependency = resolve(root, 'node_modules/@grame/faustwasm');
await mkdir(resolve(root, 'public/dsp'), {recursive: true});

const compiler = new FaustCompiler(new LibFaust(await instantiateFaustModuleFromFile(resolve(dependency, 'libfaust-wasm/libfaust-wasm.js'))));
const code = await readFile(resolve(root, `src/dsp/${name}.dsp`), 'utf8');
const generator = await new FaustMonoDspGenerator().compile(compiler, name, code, '-ftz 2');
if (!generator?.factory) throw new Error(compiler.getErrorMessage() || `${name} compilation failed.`);
await writeFile(resolve(root, `public/dsp/${name}.wasm`), generator.factory.code);
await writeFile(resolve(root, `public/dsp/${name}.json`), generator.getJSON());
console.log(`Compiled ${name} with Faust ${compiler.version()}: ${generator.factory.code.length} bytes.`);

const processor = await generator.createOfflineProcessor(48000, 128);
const address = label => {
  const found = processor.getDescriptors().find(p => p.label === label)?.address;
  if (!found) throw new Error(`Missing parameter ${label}`);
  return found;
};
processor.setParamValue(address('source/frequency'), 220);
processor.setParamValue(address('source/gain'), 0.2);
const samples = processor.render([], 9600)[0];
const peak = samples.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
if (!samples.every(Number.isFinite) || peak < 0.001) throw new Error(`${name} did not produce finite audible samples.`);
console.log(`Verified ${processor.getDescriptors().length} controls and non-silent output (peak ${peak.toFixed(4)}).`);
processor.destroy();
compiler.deleteAllDSPFactories();
