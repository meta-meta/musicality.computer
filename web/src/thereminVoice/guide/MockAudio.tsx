import {useEffect,useMemo,useRef,useState} from 'react';
import {LuVolume2,LuVolumeX} from 'react-icons/lu';
import {Badge,Button,Flex,Text} from '@chakra-ui/react';
import {Checkbox} from '../../components/chakra-ui/checkbox.tsx';
import {VoiceEngine} from '../engine.ts';
import {loadValues,runtimeValues} from '../params.ts';
import type {NativeBacking} from './Backing.tsx';
import type {PianoNote} from './midi.ts';
import type {Performance} from './performance.ts';
import {Piano} from './piano.ts';
import {evaluate} from './timeline.ts';
import harp from './harp.json';
import physical from './physical.json';
import electric from './electric.json';
import studio from './studio.json';

// In the backing's voice order, as the headset numbers them.
const models=[['studio',studio],['electric',electric],['physical',physical],['harp',harp]] as const;
/** The piano starts again from the transport's time when the two differ by this many seconds, as after a seek or a loop. */
const DRIFT=.06;

/**
 * Sound for the menu mock, which otherwise has none: the piano the headset would play, from the same notes
 * and controls, and the melody in the player's own voice preset, following the mock's transport. In the
 * browser's plain stereo: no spatial audio and no room.
 */
export default function MockAudio({run,speed,backing}:{run:Performance; speed:number; backing?:NativeBacking}) {
  const [engine,setEngine]=useState<VoiceEngine>();
  const [starting,setStarting]=useState(false);
  const [melody,setMelody]=useState(true);
  const [piano,setPiano]=useState<Piano>();
  const [error,report]=useState('');
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useEffect(()=>()=>{void engine?.close();},[engine]);

  async function start() {
    setStarting(true);report('');
    try {
      const values=loadValues();
      const next=await VoiceEngine.create(rate=>runtimeValues(values,rate),220,0);
      if(!mounted.current) return void next.close();
      next.setLevel(.15);
      setEngine(next);
    } catch(e) {report('Audio unavailable. '+String(e));}
    finally {if(mounted.current) setStarting(false);}
  }

  // The backing's notes arrive transposed and tuned; the browser piano wants the written keys and the shift apart.
  const shift=run.shift+run.tuning;
  const flat=JSON.stringify(backing?.notes??[]);
  const notes=useMemo(()=>{
    const data=JSON.parse(flat) as number[], result:PianoNote[]=[];
    for(let i=0;i<data.length;i+=4) result.push({start:data[i],end:data[i+1],pitch:Math.round(data[i+2]-shift),velocity:data[i+3]});
    return result;
  },[flat,shift]);
  const voice=backing?.patch.voice??0;
  useEffect(()=>{
    if(!engine || !notes.length) return;
    let current=true, made:Piano|undefined;
    Piano.create(engine.context,models[voice][0],notes).then(next=>{
      if(!current) return next.dispose();
      made=next;
      setPiano(next);
    }).catch(e=>{if(current) report('Piano unavailable. '+String(e));});
    return ()=>{current=false;setPiano(undefined);made?.dispose();};
  },[engine,voice,notes]);

  const parameters=JSON.stringify(backing?.patch.parameters??[]);
  useEffect(()=>{
    const values=JSON.parse(parameters) as number[];
    if(piano && values.length) piano.setModel(Object.fromEntries(models[voice][1].map((control,i)=>[control.address,values[i]])));
  },[piano,voice,parameters]);

  const level=backing?.patch.level??0;
  useEffect(()=>{
    if(!engine) return;
    let frame=0, origin=NaN;
    function update() {
      const now=engine!.context.currentTime, playing=run.state==='Playing';
      if(!playing) origin=NaN;
      else if(!(Math.abs((now-origin)*speed-run.time)<DRIFT*speed)) origin=now-run.time/speed;
      if(playing && level>0) piano?.update(origin,speed,shift,run.loop?.end??run.song.duration,level);
      else piano?.silence();
      const index=playing && melody ? evaluate(run.song,run.time) : -1;
      if(index<0) engine!.play(engine!.pitchHz,0);
      else engine!.play(440*2**((run.song.pitchAt(run.time,index)+shift-69)/12),run.gainAt(run.time,index));
      frame=requestAnimationFrame(update);
    }
    update();
    return ()=>{cancelAnimationFrame(frame);engine.play(engine.pitchHz,0);piano?.silence();};
  },[engine,piano,run,speed,shift,level,melody]);

  return <Flex wrap="wrap" align="center" gap={3} fontSize="xs" borderWidth="1px" borderStyle="dashed" rounded="md" px={3} py={2}>
    <Badge colorPalette="cyan" size="sm">mock</Badge>
    <Button size="xs" variant="outline" loading={starting} onClick={()=>engine?setEngine(undefined):void start()}>
      {engine?<><LuVolumeX/> Stop audio</>:<><LuVolume2/> Start audio</>}
    </Button>
    <Checkbox size="sm" checked={melody} onCheckedChange={e=>setMelody(!!e.checked)}>Melody</Checkbox>
    <Text color="fg.muted" flex="1 1 12rem">{!engine?'Silent until you start the audio.'
      :level>0?'Plays in the browser, without the room.':'Turn on the accompaniment to hear the piano.'}</Text>
    {error && <Text role="alert" color="fg.error">{error}</Text>}
  </Flex>;
}
