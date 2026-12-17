import {FaustPolyDspGenerator, type FaustPolyAudioWorkletNode} from '@grame/faustwasm';
import {PianoSchedule, type PianoNote} from './midi.ts';

const base=import.meta.env.BASE_URL+'dsp/piano-';
let serial=0;
async function resource(path:string) {
  const response=await fetch(base+path);
  if (!response.ok) throw Error('Piano DSP unavailable. Reload the guide.');
  return response;
}

export class Piano {
  private node:FaustPolyAudioWorkletNode;
  private level:GainNode;
  private schedule:PianoSchedule;

  private volume=-1;

  static async create(context:AudioContext,voice:string,notes:PianoNote[]) {
    const [module,json,mixer]=await Promise.all([
      resource(voice+'.wasm').then(async r=>WebAssembly.compile(await r.arrayBuffer())),
      resource(voice+'.json').then(r=>r.text()),
      resource('mixer.wasm').then(async r=>WebAssembly.compile(await r.arrayBuffer()))
    ]);
    const node=await new FaustPolyDspGenerator().createNode(context,12,'piano-'+voice,
      {module,json},mixer,null,false,128,'guide_piano_'+(++serial));
    if (!node) throw Error('Cannot start piano audio.');
    return new Piano(context,node,notes);
  }
  private constructor(context:AudioContext,node:FaustPolyAudioWorkletNode,notes:PianoNote[]) {
    this.node=node;
    this.schedule=new PianoSchedule(notes,node);
    this.level=context.createGain();
    this.level.gain.value=0;
    const limiter=context.createDynamicsCompressor();
    limiter.threshold.value=-9;
    limiter.ratio.value=16;
    node.connect(this.level);
    this.level.connect(limiter);
    limiter.connect(context.destination);
    node.start();
  }
  setModel(settings:Record<string,number>) {
    for (const [address,value] of Object.entries(settings)) this.node.setParamValue(address,value);
  }
  update(origin:number,speed:number,transpose:number,limit:number,volume:number) {
    this.schedule.update(this.level.context.currentTime,origin,speed,transpose,limit);
    if (volume!==this.volume) {
      this.level.gain.setTargetAtTime(volume,this.level.context.currentTime,.012);
      this.volume=volume;
    }
  }
  silence() {
    if (this.volume===0) return;
    this.level.gain.setTargetAtTime(0,this.level.context.currentTime,.008);
    this.volume=0;
    this.schedule.silence();
  }
  dispose(){
    this.silence();
    this.node.stop();
    this.node.disconnect();
    this.node.destroy();
    this.level.disconnect();
  }
}
