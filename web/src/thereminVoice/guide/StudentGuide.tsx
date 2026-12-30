import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {LuCheck,LuPause,LuPiano,LuPlay,LuRadioTower,LuSquare,LuWaves,LuX} from 'react-icons/lu';
import {Box,Button,Flex,Grid,Heading,IconButton,Stack,Text} from '@chakra-ui/react';
import {MenuSection} from '../../thereminMenu/MenuChrome.tsx';
import {PERFORMANCE} from '../../thereminMenu/menuStyle.ts';
import {useFolded} from '../../thereminMenu/useFolded.ts';
import {Switch} from '../../components/chakra-ui/switch.tsx';
import {Dropdown} from '../../components/Dropdown.tsx';
import {mock} from '../../thereminMenu/mock.ts';
import {MENU_PATH,MenuClient,listenToMenu} from '../../thereminMenu/headset.ts';
import {Backing,type NativeBacking} from './Backing.tsx';
import {ScrubCanvas} from './ScrubCanvas.tsx';
import {credits,appSongs,hasOrnaments,levels,melody,type songs} from './songs.ts';
import {useOrnaments} from './useOrnaments.ts';
import {Tempo} from './Tempo.tsx';
import {Transpose} from './Transpose.tsx';
import {loadUstx} from './timeline.ts';
import {midi,Performance,TRANSPOSE_MAX} from './performance.ts';
import {spatialGuide} from './spatial.ts';
import {useDozenalLabels} from './useDozenalLabels.ts';
import {SettingRow,ToggleRow} from '../../thereminMenu/SettingRow.tsx';
import {ControllerButton} from '../../thereminMenu/ControllerButton.tsx';
import {draw,guideName,type Roll} from './draw.ts';
import './guide.css';

import {describeKey,readKeyboard,saveKeyboard,type Keyboard} from './keyboard.ts';

/**
 * speed: the headset's, which the metronome's knob can change. held: waiting for the metronome's beat to start, or
 * being moved with a thumbstick. piece, shift, loop: what the headset has loaded; piece is '' with nothing loaded.
 * stick: a thumbstick held left or right, only while nothing is loaded. The headset moves a loaded piece itself.
 */
type Clock={speed?:number;held?:boolean;stick?:number;piece?:string;shift?:number;loop?:[number,number];time:number;playing:boolean;lowest:number;hz:number;stamp:number;gain:number;band:[number,number];start:number;trace:number[];levels?:number[]};
const clock=()=>(window as Window & {__studentClock?:Clock}).__studentClock;
type Song=keyof typeof songs;

// The mock has no headset to play the sound, so the browser does.
const MockAudio=mock && lazy(()=>import('./MockAudio.tsx'));
const SHOW_3D_KEY='theremin.guide.show3d.v1';
const SHOW_ROLL_KEY='theremin.guide.roll.v1';
const SHOW_ROLL_3D_KEY='theremin.guide.roll3d.v1';
const isSong=(name:string):name is Song=>(appSongs as readonly string[]).includes(name);

/** Choosing a piece, with "No piece" first. */
function PieceDropdown({value,disabled,onChange}:{value:Song|'';disabled?:boolean;onChange:(name:Song|'')=>void}) {
  return <Dropdown aria-label="Melody" fitChoices disabled={disabled} value={value} onValueChange={v=>onChange(isSong(v)?v:'')}>
    <option value="">No piece</option>
    {levels.map(([level,names])=><optgroup key={level} label={level}>{names.map(name=><option key={name} value={name}>{name}</option>)}</optgroup>)}
  </Dropdown>;
}

/** Which sections are folded, and folding one: the menu keeps them with its other tabs' sections. */
type Folding={folded:Record<string,boolean>; onFold:(id:string,open:boolean)=>void};
// In the page's order, which sets each one's shade of the tab's colour. The first keeps its id from when it was the only one.
const SECTIONS=[
  {id:'guide',title:'Melody guide',icon:LuWaves},
  {id:'guideSetup',title:'Theremin setup',icon:LuRadioTower},
  {id:'backing',title:'Accompaniment',icon:LuPiano},
] as const;
function GuideSection({id,summary,folding,children}:{id:typeof SECTIONS[number]['id']; summary?:string; folding:Folding; children:ReactNode}) {
  const index=SECTIONS.findIndex(s=>s.id===id), {title,icon}=SECTIONS[index];
  return <MenuSection id={id} title={title} icon={icon} palette={PERFORMANCE.palette} index={index} count={SECTIONS.length}
    summary={summary} open={!folding.folded[id]} onOpenChange={folding.onFold}>{children}</MenuSection>;
}

/** One line of the key to the score: what it looks like, then what it means. */
function Key({mark,children}:{mark:ReactNode; children:ReactNode}) {
  return <Flex gap={2} align="baseline"><Box flex="0 0 22px" display="flex" justifyContent="center" alignSelf="flex-start" pt="5px" aria-hidden>{mark}</Box><Text flex="1">{children}</Text></Flex>;
}

/**
 * The headset's melody guide, in folding sections like the menu's. In the menu's Play along tab (menu given)
 * it leaves out its heading and Menu button. No piece is chosen at first; the guide runs, and the headset shows it, only with one.
 */
export function StudentGuide({menu}:{menu?:Folding}={}) {
  const [folded,onFold]=useFolded('theremin.guide.folded.v1');
  const folding=menu??{folded,onFold};
  const [prefs]=useState(readKeyboard);
  const [name,select]=useState<Song|''>(isSong(prefs.song)?prefs.song:'');
  const choose=(next:Song|'')=>{
    select(next);
    // Without a piece the keyboard's Song key falls back to C, so the choice is kept at once.
    if (!next) saveKeyboard({...readKeyboard(),song:'',shift:0});
  };
  // With no piece the metronome is on its own again.
  useEffect(()=>{
    if (name) return;
    const client=new MenuClient();
    let told=false;
    return listenToMenu(reply=>{
      client.receive(reply);
      if (told) return;
      told=true;
      void client.send({op:'guide',name:'Tempo',settings:'{"bpm":0}'}).catch(()=>{});
    });
  },[name]);
  return <Stack className="rate-picker-scope theremin-voice" gap={3} p={menu?0:3} textAlign="left" fontSize="sm">
    {!menu && <Flex align="center" gap={2}>
      <Heading size="lg" flex="1">Melody guide</Heading>
      <Button asChild variant="outline" size="sm"><a href={MENU_PATH}>Menu</a></Button>
    </Flex>}
    {name
      ? <GuidePlayer name={name} prefs={prefs} onChoose={choose} folding={folding}/>
      : <GuideSection id="guide" folding={folding}>
          <Flex><PieceDropdown value="" onChange={choose}/></Flex>
          <Text color="fg.muted">Choose a piece to practise. The guide shows its melody for you to follow, and its key can colour the keyboard.</Text>
        </GuideSection>}
  </Stack>;
}

function GuidePlayer({name,prefs,onChoose,folding}:{name:Song;prefs:Keyboard;onChoose:(name:Song|'')=>void;folding:Folding}) {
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
  const [showRoll,setShowRoll]=useState(()=>{try{return localStorage.getItem(SHOW_ROLL_KEY)==='1';}catch{return false;}});
  const [roll3D,setRoll3D]=useState(()=>{try{return localStorage.getItem(SHOW_ROLL_3D_KEY)==='1';}catch{return false;}});
  const client=useMemo(()=>new MenuClient(),[]);
  // Compiled once a piece, so turning the transpose dial stays quick.
  const [ornaments,setOrnaments]=useOrnaments();
  const text=melody(name,ornaments);
  const song=useMemo(()=>loadUstx(text).compile(),[text]);
  const run=useMemo(()=>new Performance(song,0,{...prefs,song:name}),[song,prefs,name]);
  run.transpose(shift); // The same run, so it plays on in the new key.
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
  const lowest=useRef<HTMLSpanElement>(null);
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

  const saveMidi=async(piece:string,url:string)=>{
    const response=await fetch(url);
    if (!response.ok) throw Error('The MIDI file could not be read.');
    const bytes=new Uint8Array(await response.arrayBuffer());
    let binary='';
    for (const byte of bytes) binary+=String.fromCharCode(byte);
    return (await client.send({op:'saveMidi',name:piece,settings:btoa(binary)})).text;
  };

  useEffect(()=>{
    try{
      localStorage.setItem(SHOW_3D_KEY,show3D?'1':'0');
      localStorage.setItem(SHOW_ROLL_3D_KEY,roll3D?'1':'0');
    }catch{/* private browser */}
    if (allowed) void send('Show3D',{visible:show3D,roll:roll3D}).catch(()=>{});
  },[show3D,roll3D,allowed,send]);

  // The headset keeps the speed, and ties it to the metronome's knob while Ghost Hands is showing. This page takes
  // it from the clock, except while a change of its own is on the way.
  const tempo=useRef<{wanted?:number; sending:boolean; since:number}>({sending:false,since:Infinity});
  useEffect(()=>{
    if (!allowed) return;
    const link=tempo.current;
    link.since=Infinity;
    void send('Tempo',{bpm:song.bpm}).then(()=>{if (!link.sending) link.since=performance.now();}).catch(()=>{});
  },[allowed,song.bpm,send]);
  async function changeSpeed(value:number) {
    const link=tempo.current;
    setSpeed(value);
    if (!allowed) return;
    link.wanted=value;
    link.since=Infinity;
    if (link.sending) return;
    link.sending=true;
    try {
      // Only the latest value: a turning dial makes many.
      while (link.wanted!==undefined) {
        const next=link.wanted;
        link.wanted=undefined;
        await send('Speed',{speed:next});
      }
      lastCommand.current=performance.now();
    } catch { /* send reports it */ }
    finally {link.sending=false;link.since=performance.now();}
  }

  // A piece that is loaded moves to the new key where it is; the accompaniment's notes follow below, once the
  // dial rests. What was played moves with the guide, here and in the headset, so the two still compare.
  const key=useRef<{sent:number; wanted?:number; sending:boolean}>({sent:0,sending:false});
  async function changeKey(value:number) {
    const link=key.current;
    transpose(value);
    if (!loaded) return;
    link.wanted=value;
    if (link.sending) return;
    link.sending=true;
    report('');
    try {
      while (link.wanted!==undefined) {
        const next=link.wanted;
        link.wanted=undefined;
        const by=100*(next-link.sent);
        link.sent=next;
        await send('Transpose',{shift:next}).catch(()=>{}); // send reports it
        recording.trace.forEach((cents,i)=>{if (cents!==-1) recording.trace[i]=cents+by;});
      }
    } finally {link.sending=false;}
  }

  useEffect(()=>{
    if (!loaded || !backing?.ready || !allowed) return;
    const timer=setTimeout(()=>{
      const notes=JSON.stringify(backing.notes);
      const changed=notes!==previousNotes.current;
      void send('Piano',{patch:backing.patch,...(changed && {notes:backing.notes,ups:backing.ups})})
        .then(()=>{previousNotes.current=notes;}).catch(()=>{});
    },150);
    return ()=>clearTimeout(timer);
  },[loaded,backing,allowed,send]);

  const score=backing?.score;
  const roll=useMemo<Roll|undefined>(()=>{
    if (!showRoll || !score?.length) return;
    const notes=score.map(n=>({...n,pitch:n.pitch+shift}));
    return {notes,low:notes.reduce((p,n)=>Math.min(p,n.pitch),127),high:notes.reduce((p,n)=>Math.max(p,n.pitch),0)};
  },[showRoll,score,shift]);
  // The headset keeps its piece when this page is left for an editor or loaded again: take it up as it stands.
  const joined=useRef(false);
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
      if (c && !joined.current) {
        joined.current=true;
        if (!loaded && c.piece===name) {
          key.current.sent=c.shift??0;
          if (c.loop && c.loop[1]>0) {
            setA(c.loop[0]);
            setB(c.loop[1]<run.song.duration-.01?c.loop[1]:undefined);
            setLoop(true);
          }
          setPlaying(c.playing);
          setLoaded(true);
        }
      }
      // Before the piece is started there is only this page's position to move.
      const axis=c && !loaded && now-c.stamp<200 ? c.stick??0 : 0;
      if(Math.abs(axis)>.18 && (scrolling || !dragging.current)){
        scrolling=true;
        const speed=12*Math.sign(axis)*((Math.abs(axis)-.18)/.82)**2;
        seek(Math.max(0,Math.min(run.song.duration,run.time+dt*speed)),false);
      } else if(scrolling){
        scrolling=false;
        seek(run.time,true);
      }
      if (c?.speed && c.stamp>tempo.current.since && Math.abs(c.speed-speed)>1e-5) setSpeed(c.speed);
      if (c && loaded && !dragging.current && c.stamp>lastCommand.current) {
        run.time=Math.min(run.song.duration,c.time+(c.playing && !c.held?(performance.now()-c.stamp)*speed/1000:0));
        if(run.loop && run.time>=run.loop.end && c.playing && !c.held)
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
      if (canvas.current) draw(canvas.current,run,c?.hz||NaN,dozenal?'dozenal':'jazz',undefined,c?.gain,recording,roll);
      if (time.current) {
        time.current.value=String(run.time);
        time.current.style.setProperty('--fill',100*run.time/run.song.duration+'%');
      }
      if (info.current) info.current.textContent=run.time.toFixed(1)+' / '+run.song.duration.toFixed(1)+' s';
      if (lowest.current) lowest.current.textContent=c?.lowest?'From '+c.lowest.toFixed(1)+' Hz':'';
      frame=requestAnimationFrame(render);
    }
    render();
    return ()=>cancelAnimationFrame(frame);
  },[run,name,loaded,speed,dozenal,shift,seek,recording,roll]);

  async function command(action:string) {
    setBusy(true);report('');setStatus('');
    try {
      const start=action==='Start', fit=action==='Fit';
      const chart=start || fit ? JSON.parse(spatialGuide(text,speed,shift,name)):undefined;
      if (start && run.time>=run.song.duration) run.time=0;
      if (start) {recording.trace.fill(-1);recording.levels.fill(0);}
      if(start && loop && (run.time<a || run.time>=end))run.time=a;
      await send(action,start?{...chart,piece:name,ornaments:ornaments && hasOrnaments(name),roll:showRoll,shift,loopStart:loop?a:0,loopEnd:loop?end:0,position:run.time,notes:backing?.notes,ups:backing?.ups,patch:backing?.patch}:chart && {...chart,piece:name});
      lastCommand.current=performance.now();
      if (fit) setStatus(`Range fitted to ${name}.`);
      if (start) {key.current.sent=shift;setLoaded(true);previousNotes.current=JSON.stringify(backing?.notes);}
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
  const resumable=loaded && run.time<run.song.duration, looped=loop || a>0 || b!==undefined;
  const percent=(t:number)=>100*t/run.song.duration+'%';
  return <>
    <GuideSection id="guide" summary={name} folding={folding}>
      <Flex wrap="wrap" align="center" gapX={5} gapY={2}>
        <PieceDropdown value={name} disabled={busy} onChange={v=>{reset();onChoose(v);transpose(0);}}/>
        <Transpose shift={shift} disabled={busy} onChange={v=>void changeKey(v)}/>
        {/* Also in Theremin setup: a new piece or key usually needs a new range. */}
        <Button size="sm" variant="outline" minW="7rem" disabled={disabled} title="Set the theremin's lowest note and octaves to reach every note of this piece"
          onClick={()=>void command('Fit')}>{status?<><LuCheck/> Fitted</>:'Fit range'}</Button>
      </Flex>
      <Flex wrap="wrap" align="center" gapX={5} gapY={2}>
        <Tempo base={run.song.bpm} speed={speed} disabled={busy}
          onChange={v=>void changeSpeed(v)}/>
        {hasOrnaments(name) && <Switch size="sm" checked={ornaments} disabled={busy} title="Play the score's grace notes, turns and trills, or a simpler line without them"
          onCheckedChange={e=>{reset();setOrnaments(e.checked);}}>Ornaments</Switch>}
      </Flex>
      <Text fontSize="xs" color="fg.muted">{describeKey(keyboard,false)}</Text>
      {credits[name] && <Text fontSize="xs" color="fg.muted">{credits[name]}</Text>}

      <Box rounded="md" overflow="hidden" borderWidth="1px" borderColor="border.subtle" bg="#091522">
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

      <Stack gap={3} borderWidth="1px" borderRadius="md" px={3} py={3} bg="bg">
        <Flex gap={3} align="center" wrap="wrap">
          <Button size="sm" minW="6.5rem" disabled={disabled || !backing?.ready}
            onClick={()=>void command(playing?'Pause':resumable?'Resume':'Start')}>
            {playing?<><LuPause/> Pause</>:<><LuPlay/> {resumable?'Resume':'Play'}</>}
          </Button>
          <IconButton size="sm" variant="outline" aria-label="Stop" title="Stop" disabled={disabled} onClick={()=>void command('Stop')}><LuSquare/></IconButton>
          <Flex flex="1 1 16rem" gap={3} align="center"><Box flex="1" minW={0} position="relative">
            {looped && <Box position="absolute" bottom="1px" height="3px" rounded="sm" bg="#fcd780" opacity={loop?1:.4} pointerEvents="none"
              left={percent(a)} width={percent(end-a)}/>}
            <input ref={time} className="guide-range" aria-label="Song time" type="range" min={0}
              max={run.song.duration} step={.01} onChange={e=>seek(e.target.valueAsNumber,true)}/>
          </Box>
          <Box as="span" ref={info} fontSize="xs" color="fg.muted" whiteSpace="nowrap" fontVariantNumeric="tabular-nums"/></Flex>
        </Flex>
        <Flex wrap="wrap" gapX={3} gapY={2} align="center">
          <Switch size="sm" checked={loop} disabled={busy} onCheckedChange={e=>void changeLoop(a,b,e.checked)}>Loop A–B</Switch>
          <Button size="xs" variant="outline" disabled={busy} onClick={()=>void changeLoop(run.time,b,loop)}>
            Set A <Text as="span" ms={1} color="fg.muted" fontVariantNumeric="tabular-nums">{a.toFixed(1)} s</Text></Button>
          <Button size="xs" variant="outline" disabled={busy} onClick={()=>void changeLoop(a,run.time,loop)}>
            Set B <Text as="span" ms={1} color="fg.muted" fontVariantNumeric="tabular-nums">{end.toFixed(1)} s</Text></Button>
          {looped && <Button size="xs" variant="ghost" color="fg.muted" disabled={busy} onClick={()=>void changeLoop(0,undefined,false)}><LuX/> Clear loop</Button>}
        </Flex>
        {!allowed && <Text color="fg.muted">Waiting for the headset…</Text>}
        {error && <Text role="alert" color="fg.error">{error}</Text>}
      </Stack>
      {MockAudio && <Suspense fallback={null}><MockAudio run={run} speed={speed} backing={backing}/></Suspense>}

      <Grid gapX={5} gapY={1} px={1} fontSize="xs" color="fg.muted" templateColumns="repeat(auto-fit,minmax(min(100%,17rem),1fr))">
        <Key mark={<Box width="22px" height="6px" rounded="sm" bgImage="linear-gradient(to right,#0ea5b7,#6d5ef0,#d43fa0)"/>}>The melody. Match it on the pitch ruler at the left; wider means louder.</Key>
        <Key mark={<Box width="22px" height="4px" rounded="sm" bg="#ffcc78"/>}>What you played. It stays until you start the piece again, so you can go back and compare.</Key>
        {roll && <Key mark={<Box width="22px" height="6px" rounded="sm" bg="#dbe7f5" opacity={.45}/>}>The accompaniment's notes.</Key>}
        <Key mark={<Box width="9px" height="9px" rounded="full" borderWidth="2px" borderColor="#ffcc78"/>}>Where your pitch is while you are silent.</Key>
        <Key mark={<Box width="22px" height="6px" rounded="sm" bg="#58e7ff"/>}>A comfortable volume for this moment.</Key>
        <Key mark={<ControllerButton id="stick"/>}>Tilt either stick left or right, or drag the score, to move through the piece.</Key>
      </Grid>
    </GuideSection>

    <GuideSection id="guideSetup" folding={folding}>
      <SettingRow label="Fit range" detail="Sets the theremin's lowest note and octaves so you can reach every note of this piece, with half an octave to spare below and a full octave above.">
        <Stack gap={1} align="center">
          <Button size="sm" variant="outline" disabled={disabled} onClick={()=>void command('Fit')}>Fit range</Button>
          <Box as="span" ref={lowest} fontSize="xs" color="fg.muted" whiteSpace="nowrap"/>
        </Stack>
      </SettingRow>
      {status && <Text role="status" fontSize="xs" color="fg.muted" px={3}>{status}</Text>}
      <ToggleRow label="3D guide" detail="Also shows the falling melody in the air at the pitch antenna. Notes you have played turn green within 25¢ and blue within 50¢." checked={show3D} onChange={setShow3D}/>
    </GuideSection>

    <GuideSection id="backing" summary={backing && backing.patch.level>0?'On':'Off'} folding={folding}>
      <Backing run={run} song={name} onNative={setBacking} onSaveMidi={saveMidi}>
        <ToggleRow label="Show its notes" detail="Draws the accompaniment behind the melody in the guide, as a piano roll. The guide zooms out to fit its range." checked={showRoll}
          onChange={on=>{setShowRoll(on);try{localStorage.setItem(SHOW_ROLL_KEY,on?'1':'0');}catch{/* this visit only */}}}/>
        <ToggleRow label="Show its notes in 3D" detail={show3D?"Draws them in the air along with the falling melody. Notes outside the theremin's range are moved by octaves into it and drawn fainter.":'Turn on 3D guide, in Theremin setup, to use this.'}
          checked={roll3D} disabled={!show3D} onChange={setRoll3D}/>
      </Backing>
    </GuideSection>
  </>;
}
