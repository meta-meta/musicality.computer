import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {FaustCompiler,FaustPolyDspGenerator,LibFaust,instantiateFaustModuleFromFile} from '@grame/faustwasm/dist/esm/index.js';

const module=await instantiateFaustModuleFromFile(resolve('node_modules/@grame/faustwasm/libfaust-wasm/libfaust-wasm.js'));
const compiler=new FaustCompiler(new LibFaust(module));
const source=await readFile('src/dsp/guidePiano.dsp','utf8');
await mkdir('public/dsp',{recursive:true});
// A poly factory, though it is one shared effect: it must work in the voices' memory, and a mono one brings its own.
const soundboard=await compiler.createPolyDSPFactory('piano-soundboard',await readFile('src/dsp/pianoSoundboard.dsp','utf8'),'-ftz 2');
if (!soundboard) throw Error(compiler.getErrorMessage());
await writeFile('public/dsp/piano-soundboard.wasm',soundboard.code);
await writeFile('public/dsp/piano-soundboard.json',soundboard.json);
for (const voice of ['studio','electric','physical','harp']) {
  const name='piano-'+voice;
  const gen=new FaustPolyDspGenerator();
  Object.assign(gen,await compiler.getAsyncInternalMixerModule(false));
  gen.voiceFactory=await compiler.createPolyDSPFactory(name,source.replace('process = studio;', 'process = '+voice+';'),'-ftz 2');
  if (!gen?.voiceFactory) throw Error(compiler.getErrorMessage());
  if (voice==='physical' || voice==='harp') gen.effectFactory=soundboard;
  for (const rate of [44100,48000]) {
    const player=await gen.createOfflineProcessor(rate,128,12);
    for (const key of [40,52,59,64,67,74]) player.keyOn(0,key,80);
    const samples=player.render([],rate)[0];
    const peak=samples.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    const rms=Math.sqrt(samples.reduce((s,x)=>s+x*x,0)/samples.length);
    const held=samples.slice(-4096).reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    for (const key of [40,52,59,64,67,74]) player.keyOff(0,key,0);
    const tail=player.render([],rate)[0].slice(-1024);
    const end=tail.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    player.keyOn(0,52,80);
    const resumed=player.render([],Math.floor(rate/2))[0].slice(-4096).reduce((p,x)=>Math.max(p,Math.abs(x)),0);
    console.log({voice,rate,peak,rms,held,end,resumed});
    if (!(rms>.001 && peak<2 && held>.001 && end<.001 && resumed>.001)) throw Error('Invalid piano rendering');
  }
  {
    // The soundboard's own slider follows the strings', as the headset numbers them (Native/GuidePiano/Piano.cpp).
    const items=factory=>JSON.parse(factory.json).ui[0].items;
    const controls=[...items(gen.voiceFactory),...(gen.effectFactory?items(gen.effectFactory):[])]
      .filter(item=>!['freq','gain','gate'].includes(item.label))
      .map(({label,address,min,max,step,init})=>({label,address,min,max,step,init}));
    if (controls.length!==(gen.effectFactory?8:7)) throw Error('Missing controls for '+voice);
    // Compare identical strikes so a disconnected slider cannot pass on metadata alone.
    const strike=async control=>{
      const player=await gen.createOfflineProcessor(48000,128,12);
      if (control) player.setParamValue(control.address,control.max);
      player.keyOn(0,60,90);
      const held=player.render([],16000)[0];
      player.keyOff(0,60,0); // The harp's Let ring is heard only after a note ends.
      return Float32Array.from([...held,...player.render([],8000)[0]]);
    };
    const baseline=await strike();
    if (gen.effectFactory) {
      // Without the soundboard the same strike must differ, or the effect is not reaching the output.
      gen.effectFactory=null;
      const dry=await strike();
      gen.effectFactory=soundboard;
      if (!dry.some((x,i)=>Math.abs(x-baseline[i])>1e-3)) throw Error('Soundboard not heard');
    }
    for (const control of controls) {
      const audio=await strike(control);
      const delta=audio.reduce((sum,x,i)=>sum+Math.abs(x-baseline[i]),0)/audio.length;
      if (!Number.isFinite(delta) || delta<1e-6) throw Error('Check '+control.label);
    }
    await writeFile('src/thereminVoice/guide/'+voice+'.json',JSON.stringify(controls,null,2)+'\n');
  }
  await writeFile('public/dsp/'+name+'.wasm',gen.voiceFactory.code);
  await writeFile('public/dsp/'+name+'.json',gen.voiceFactory.json);
  await writeFile('public/dsp/piano-mixer.wasm',gen.mixerBuffer);
}
