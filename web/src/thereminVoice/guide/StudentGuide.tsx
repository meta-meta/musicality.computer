import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {Box,Button,Flex,Heading,Stack,Text} from '@chakra-ui/react';
import {Dropdown} from '../../components/Dropdown.tsx';
import {mock} from '../../thereminMenu/mock.ts';
import {MENU_PATH,MenuClient,listenToMenu} from '../../thereminMenu/headset.ts';
import {Backing,type NativeBacking} from './Backing.tsx';
import {ScrubCanvas} from './ScrubCanvas.tsx';
import {appSongs,levels,songs} from './songs.ts';
import {Tempo} from './Tempo.tsx';
import {Transpose} from './Transpose.tsx';
import {loadUstx} from './timeline.ts';
import {midi,Performance,TRANSPOSE_MAX} from './performance.ts';
import {spatialGuide} from './spatial.ts';
import {useDozenalLabels} from './useDozenalLabels.ts';
import {SettingRow,ToggleRow} from '../../thereminMenu/SettingRow.tsx';
import {ControllerButton} from '../../thereminMenu/ControllerButton.tsx';
import {draw,guideName} from './draw.ts';

import {describeKey,readKeyboard,saveKeyboard,type Keyboard} from './keyboard.ts';

type Clock={stick?:number;time:number;playing:boolean;lowest:number;hz:number;stamp:number;gain:number;band:[number,number];start:number;trace:number[];levels?:number[]};
const clock=()=>(window as Window & {__studentClock?:Clock}).__studentClock;
type Song=keyof typeof songs;

// The mock has no headset to play the sound, so the browser does.
const MockAudio=mock && lazy(()=>import('./MockAudio.tsx'));
const SHOW_3D_KEY='theremin.guide.show3d.v1';
const isSong=(name:string):name is Song=>(appSongs as readonly string[]).includes(name);

/** Choosing a piece, with "No piece" first. */
function PieceDropdown({value,disabled,onChange}:{value:Song|'';disabled?:boolean;onChange:(name:Song|'')=>void}) {
  return <Dropdown aria-label="Melody" fitChoices disabled={disabled} value={value} onValueChange={v=>onChange(isSong(v)?v:'')}>
    <option value="">No piece</option>
    {levels.map(([level,names])=><optgroup key={level} label={level}>{names.map(name=><option key={name} value={name}>{name}</option>)}</optgroup>)}
  </Dropdown>;
}

/**
 * The headset's melody guide. Embedded (the menu's Play along tab), it leaves out its heading and
 * Menu button. No piece is chosen at first; the guide runs, and the headset shows it, only with one.
 */
export function StudentGuide({embedded=false}:{embedded?:boolean}={}) {
  const [prefs]=useState(readKeyboard);
  const [name,select]=useState<Song|''>(isSong(prefs.song)?prefs.song:'');
  const choose=(next:Song|'')=>{
    select(next);
    // Without a piece the keyboard's Song key falls back to C, so the choice is kept at once.
    if (!next) saveKeyboard({...readKeyboard(),song:'',shift:0});
  };
  return <Stack className="rate-picker-scope theremin-voice" gap={3} p={embedded?0:3} textAlign="left" fontSize="sm">
    {!embedded && <Flex align="center" gap={2}>
      <Heading size="lg" flex="1">Melody guide</Heading>
      <Button asChild variant="outline" size="sm"><a href={MENU_PATH}>Menu</a></Button>
    </Flex>}
    {name
      ? <GuidePlayer name={name} prefs={prefs} onChoose={choose}/>
      : <>
          <Flex><PieceDropdown value="" onChange={choose}/></Flex>
          <Text color="fg.muted">Choose a piece to practise. The guide shows its melody for you to follow, and its key can colour the keyboard.</Text>
        </>}
  </Stack>;
}

function GuidePlayer({name,prefs,onChoose}:{name:Song;prefs:Keyboard;onChoose:(name:Song|'')=>void}) {
  const readout=useRef<HTMLDivElement>(null);
  const meter=useRef<HTMLDivElement>(null);
  const zone=useRef<HTMLDivElement>(null);
  const [shift,transpose]=useState(()=>Math.max(-TRANSPOSE_MAX,Math.min(TRANSPOSE_MAX,prefs.shift)));
  const keyboard=useMemo(()=>({...prefs,song:name,shift}),[prefs,name,shift]);
  useEffect(()=>saveKeyboard(keyboard),[keyboard]);
  useEffect(()=>{
    const host=window as Window & {__studentActive?:boolean};
    host.__studentActive=true;
    return ()=>{host.__studentActive=false;};
  },[]);
  const [speed,setSpeed]=useState(1);
  const [a,setA]=useState(0);
  const [b,setB]=useState<number>();
  const [loop,setLoop]=useState(false);
  const [dozenal]=useDozenalLabels();
  const [allowed,allow]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,report]=useState('');
  const [status,setStatus]=useState('');
  const [backing,setBacking]=useState<NativeBacking>();
  const [show3D,setShow3D]=useState(()=>{try{return localStorage.getItem(SHOW_3D_KEY)!=='0';}catch{return true;}});
  const client=useMemo(()=>new MenuClient(),[]);
  // Compiled once a piece, so turning the transpose dial stays quick.
  const song=useMemo(()=>loadUstx(songs[name]).compile(),[name]);
  const run=useMemo(()=>new Performance(song,shift,keyboard),[song,shift,keyboard]);
  const end=b??run.song.duration;
  // Everything played since Play started the piece, on the song's 10 ms grid (-1 where silent or not yet
  // played), so scrubbing can compare it with the guide. Only a new start clears it.
  const recording=useMemo(()=>{
    const length=Math.ceil(run.song.duration*100)+1;
    return {start:0,trace:new Array<number>(length).fill(-1),levels:new Array<number>(length).fill(0)};
  },[run]);
  useEffect(()=>{
    run.loop=loop?{start:a,end}:undefined;
  },[run,loop,a,end]);
  const canvas=useRef<HTMLCanvasElement>(null);
  const time=useRef<HTMLInputElement>(null);
  const info=useRef<HTMLSpanElement>(null);
  const dragging=useRef(false);
  const lastCommand=useRef(0);
  const queue=useRef(Promise.resolve());
  const previousNotes=useRef('');
  useEffect(()=>listenToMenu(reply=>{
    allow(true); // Any answer: the headset is there. The guide needs no add-on.
    client.receive(reply);
  }),[client]);

  // MenuClient uses a single request slot. Serialize transport and piano edits.
  const send=useMemo(()=> (action:string,settings?:object)=>{
    const task=queue.current.then(async()=>{
      const encoded=settings && JSON.stringify(settings);
      if (encoded && encoded.length>600000) throw Error('Choose a shorter piano track.');
      await client.send({op:'guide',name:action,settings:encoded});
    });
    queue.current=task.catch(e=>report(String(e)));
    return task;
  },[client]);

  useEffect(()=>{
    try{localStorage.setItem(SHOW_3D_KEY,show3D?'1':'0');}catch{/* private browser */}
    if (allowed) void send('Show3D',{visible:show3D}).catch(()=>{});
  },[show3D,allowed,send]);

  useEffect(()=>{
    if (!loaded || !backing?.ready || !allowed) return;
    const timer=setTimeout(()=>{
      const notes=JSON.stringify(backing.notes);
      const changed=notes!==previousNotes.current;
      void send('Piano',{patch:backing.patch,notes:changed?backing.notes:undefined})
        .then(()=>{previousNotes.current=notes;}).catch(()=>{});
    },150);
    return ()=>clearTimeout(timer);
  },[loaded,backing,allowed,send]);

  const seekTimer=useRef<number|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(seekTimer.current),[]);
  const seek=useMemo(()=>(position:number,finished:boolean)=>{
    run.time=position;
    dragging.current=!finished;
    if (finished && loaded) {
      lastCommand.current=Infinity;
      clearTimeout(seekTimer.current);
      seekTimer.current=window.setTimeout(()=>{
        void send('Seek',{position}).finally(()=>{lastCommand.current=performance.now();}).catch(()=>{});
      },60);
    }
  },[run,loaded,send]);
  useEffect(()=>{
    let frame=0,stamp=-1,previous=performance.now(),scrolling=false;
    function render(){
      const c=clock();
      const now=performance.now();
      const dt=Math.min(.05,(now-previous)/1000);
      previous=now;
      const axis=c && now-c.stamp<200 ? c.stick??0 : 0;
      if(Math.abs(axis)>.18 && (scrolling || !dragging.current)){
        scrolling=true;
        const speed=12*Math.sign(axis)*((Math.abs(axis)-.18)/.82)**2;
        seek(Math.max(0,Math.min(run.song.duration,run.time+dt*speed)),false);
      } else if(scrolling){
        scrolling=false;
        seek(run.time,true);
      }
      if (c && loaded && !dragging.current && c.stamp>lastCommand.current) {
        run.time=Math.min(run.song.duration,c.time+(c.playing?(performance.now()-c.stamp)*speed/1000:0));
        if(run.loop && run.time>=run.loop.end && c.playing)
          run.time=run.loop.start+(run.time-run.loop.start)%(run.loop.end-run.loop.start);
        if(c.playing!==(run.state==='Playing')) setPlaying(c.playing);
        run.state=c.playing?'Playing':'Paused';

      }
      const tracing=loaded && !dragging.current && c && c.stamp>lastCommand.current;
      if (c && stamp!==c.stamp) {
        stamp=c.stamp;
        if(tracing && c.trace?.length){
          for(let j=0;j<c.trace.length;j++){
            const index=c.start+j;
            if(index<0 || index>=recording.trace.length) continue;
            recording.trace[index]=c.trace[j];
            recording.levels[index]=c.levels?.[j]??50;
          }
        }
        const actual=c.hz?midi(c.hz)-run.tuning:NaN;
        const cents=Math.round((actual-run.song.pitchAt(c.time)-shift)*100);
        const band=tracing && c.playing ? c.band : undefined;
        const hint=!band?'':band[1]<.1?'Rest':c.gain<band[0]?'Lift gently':c.gain>band[1]?'Soften':'In range';
        const pitch=c.hz?guideName(actual,run,dozenal?'dozenal':'jazz'):'—';
        const delta=tracing && Number.isFinite(cents)?(cents>0?'+':'')+cents+'¢':'—';
        const values=['You '+pitch,c.hz?c.hz.toFixed(1)+' Hz':'—',delta,Math.round((c.gain||0)*100)+'%',hint];
        const cells=readout.current?.children;
        if(cells)values.forEach((v,i)=>{if(cells[i].textContent!==v)cells[i].textContent=v;});
        if(meter.current) meter.current.style.left=c.gain*100+'%';
        if(zone.current){
          zone.current.style.left=(band?band[0]*100:0)+'%';
          zone.current.style.width=(band?(band[1]-band[0])*100:0)+'%';
        }
      }
      if (canvas.current) draw(canvas.current,run,c?.hz||NaN,dozenal?'dozenal':'jazz',undefined,c?.gain,recording);
      if (time.current) time.current.value=String(run.time);
      if (info.current) info.current.textContent=run.time.toFixed(1)+' / '+run.song.duration.toFixed(1)+' s'
        +(c?.lowest?' · Lowest '+c.lowest.toFixed(1)+' Hz':'');
      frame=requestAnimationFrame(render);
    }
    render();
    return ()=>cancelAnimationFrame(frame);
  },[run,loaded,speed,dozenal,shift,seek,recording]);

  async function command(action:string) {
    setBusy(true);report('');setStatus('');
    try {
      const start=action==='Start', fit=action==='Fit';
      const chart=start || fit ? JSON.parse(spatialGuide(songs[name],speed,shift,name)):undefined;
      if (start && run.time>=run.song.duration) run.time=0;
      if (start) {recording.trace.fill(-1);recording.levels.fill(0);}
      if(start && loop && (run.time<a || run.time>=end))run.time=a;
      await send(action,start?{...chart,loopStart:loop?a:0,loopEnd:loop?end:0,position:run.time,notes:backing?.notes,patch:backing?.patch}:chart);
      lastCommand.current=performance.now();
      if (fit) setStatus(`Range fitted to ${name}.`);
      if (start) {setLoaded(true);previousNotes.current=JSON.stringify(backing?.notes);}
      if (action==='Stop') {setLoaded(false);run.stop();}
      if (!fit) setPlaying(start || action==='Resume');
    } catch(e) {report(String(e));}
    finally {setBusy(false);}
  }
  async function changeLoop(left:number,right:number|undefined,on:boolean){
    const limit=right??run.song.duration;
    if(limit-left<.099999){
      report('Set A at least 0.1 seconds before B.');
      return;
    }
    report('');
    if(loaded && (loop || on)){
      setBusy(true);
      try {
        await send('Loop',{loopStart:on?left:0,loopEnd:on?limit:0});
        lastCommand.current=performance.now();
      }catch(e){report(String(e));return;}
      finally{setBusy(false);}
    }
    if(on && (run.time<left || run.time>=limit))run.time=left;
    setA(left);setB(right);setLoop(on);
  }
  function reset(){
    setA(0);setB(undefined);setLoop(false);
    if (loaded) void command('Stop');
    setStatus('');report('');setLoaded(false);setPlaying(false);
  }
  const disabled=busy || !allowed;
  return <>
    <Flex wrap="wrap" align="center" gap={2}>
      <PieceDropdown value={name} disabled={busy} onChange={v=>{reset();onChoose(v);transpose(0);}}/>
      <Transpose shift={shift} disabled={busy} onChange={v=>{reset();transpose(v);}}/>
    </Flex>
    <Flex>
      <Tempo base={run.song.bpm} speed={speed} disabled={busy}
        onChange={v=>{setSpeed(v);if(loaded) void send('Speed',{speed:v});}}/>
    </Flex>
    <Text fontSize="sm">{describeKey(keyboard)}</Text>
    <SettingRow label="Fit range" detail="Sets the theremin's lowest note and octaves so you can reach every note of this piece, with half an octave to spare below and a full octave above.">
      <Button size="sm" variant="outline" disabled={disabled} onClick={()=>void command('Fit')}>Fit range</Button>
    </SettingRow>
    <ToggleRow label="3D guide" detail="Also shows the falling melody in the air at the pitch antenna." checked={show3D} onChange={setShow3D}/>
    <Flex wrap="wrap" gap={2}>
      <Button size="sm" colorPalette="cyan" disabled={disabled || !backing?.ready}
        onClick={()=>void command(playing?'Pause':loaded && run.time<run.song.duration?'Resume':'Start')}>
        {playing?'Pause':loaded && run.time<run.song.duration?'Resume':'Play'}
      </Button>
      <Button size="sm" variant="outline" disabled={disabled} onClick={()=>void command('Stop')}>Stop</Button>
    </Flex>
    {MockAudio && <Suspense fallback={null}><MockAudio run={run} speed={speed} backing={backing}/></Suspense>}
    {!allowed && <Text>Waiting for the headset…</Text>}
    {error && <Text role="alert" color="fg.error">{error}</Text>}
    {status && <Text role="status">{status}</Text>}
    <Box rounded="md" overflow="hidden" bg="#091522">
      <ScrubCanvas canvas={canvas} duration={run.song.duration} position={()=>run.time} seek={seek} height="clamp(280px,48vh,520px)"/>
      <Box px={2} py={2} color="#ffcc78" bg="#152a3d">
        <div className="student-readout" ref={readout}>
          <span>You —</span><span>—</span><span>—</span><span>0%</span><span/>
        </div>
        <Box mt={2} height="6px" position="relative" rounded="sm" bg="#30475c">
          <Box ref={zone} position="absolute" height="100%" bg="#58e7ff" opacity={.75}/>
          <Box ref={meter} position="absolute" top="-2px" height="10px" width="3px" bg="#ffcc78"/>
        </Box>
      </Box>
    </Box>
    <Flex gap={2} align="center">
      <input ref={time} style={{minWidth:0,flex:1}} aria-label="Song time" type="range" min={0}
        max={run.song.duration} step={.01} onChange={e=>seek(e.target.valueAsNumber,true)}/>
      <span ref={info}/>
    </Flex>
    <Flex wrap="wrap" gap={2} align="center">
      <Button size="sm" variant="outline" disabled={busy} onClick={()=>void changeLoop(run.time,b,loop)}>Set A · {a.toFixed(2)}</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={()=>void changeLoop(a,run.time,loop)}>Set B · {end.toFixed(2)}</Button>
      <label><input type="checkbox" disabled={busy} checked={loop} onChange={e=>void changeLoop(a,b,e.target.checked)}/> Loop A–B</label>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void changeLoop(0,undefined,false)}>Clear loop</Button>
    </Flex>
    <Text fontSize="xs" color="fg.muted">Drag or tilt either <ControllerButton id="stick"/> stick left or right to scrub. The gold line is what you played; it stays until you play the piece from the start again, so you can scrub back and compare it with the guide. The hollow gold dot shows silent pitch. Follow the falling line to the pitch ruler. Green is within 25¢, blue within 50¢. Wider means louder. Cyan suggests a comfortable volume range.</Text>
    <Backing run={run} song={name} onNative={setBacking}/>
  </>;
}
