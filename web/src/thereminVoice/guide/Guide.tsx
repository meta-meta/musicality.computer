import {ScrubCanvas} from './ScrubCanvas.tsx';
import {Dropdown} from '../../components/Dropdown.tsx';
import {Backing} from './Backing.tsx';
import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Box, Button, Flex, Stack} from '@chakra-ui/react';
import type {VoiceEngine} from '../engine.ts';
import {PAD_LOW_MIDI, PAD_HIGH_MIDI} from '../views.tsx';
import {loadUstx} from './timeline.ts';
import {describeKey,readKeyboard,saveKeyboard} from './keyboard.ts';
import {Performance} from './performance.ts';
import {useDozenalLabels} from './useDozenalLabels.ts';
import {draw} from './draw.ts';
import {credits,browserLevels,hasOrnaments,melody,songs} from './songs.ts';
import {useOrnaments} from './useOrnaments.ts';
import {Tempo} from './Tempo.tsx';
const detail = (pitch: number) => Number.isFinite(pitch)
  ? pitch.toFixed(2)+' MIDI / '+(440*2**((pitch-69)/12)).toFixed(1)+' Hz' : '—';

export function Guide({engine, children, standalone=false}: {standalone?:boolean; engine: VoiceEngine|null; children: ReactNode}) {
  const [enabled, enable] = useState(standalone);
  const [file, setFile] = useState<{name:string; text:string}>();
  const [prefs]=useState(readKeyboard);
  const [name, select] = useState(Object.prototype.hasOwnProperty.call(songs,prefs.song)?prefs.song:'The Swan');
  const [phrase, setPhrase] = useState(false);
  const [ornaments, setOrnaments] = useOrnaments();
  const [track, setTrack] = useState<number>();
  const [shift, transpose] = useState(prefs.shift);
  const keyboard=useMemo(()=>({...prefs,song:name,shift}),[prefs,name,shift]);
  useEffect(()=>{if(enabled) saveKeyboard(keyboard);},[enabled,keyboard]);
  const [error, report] = useState('');
  const [dozenal,setDozenal]=useDozenalLabels();
  const [debug, show] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [mode,setMode]=useState(standalone?'Listen':'Solo practice');
  const [ready,readyFor]=useState<VoiceEngine|null>(null);
  const [volume,setVolume]=useState(.18);
  const [speed,setSpeed]=useState(1);
  const [a,setA]=useState(0);
  const [b,setB]=useState<number>();
  const [loop,setLoop]=useState(false);
  const [retry,setRetry]=useState(false);
  const [takeAvailable,showTake]=useState(false);
  const [review,setReview]=useState<number>();
  const feedback=useRef<HTMLSpanElement>(null);
  const settings=useRef({mode,volume,review,dozenal});
  settings.current={mode,volume,review,dozenal};
  const resumeDrag=useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const seek = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const text = name === 'local' ? file!.text : melody(name as keyof typeof songs,ornaments);
  const project = useMemo(() => loadUstx(text), [text]);
  const result = useMemo(() => {
    try { return {song: project.compile(track,phrase)}; }
    catch (e) { return {error: String(e)}; }
  }, [project, track, phrase]);
  const run = useMemo(() => result.song && new Performance(result.song,0,{...prefs,song:name}), [result,prefs,name]);
  run?.transpose(shift); // The same run, so it plays on in the new key.
  const end=b??run?.song.duration??0;
  const needsVoice=mode!=='Solo practice';
  const waiting=needsVoice && engine!==ready;
  useEffect(()=>{
    if (!enabled || !engine || !needsVoice) return;
    let current=true;
    engine.prepareGuide().then(()=>{if(current) readyFor(engine);})
      .catch(e=>{if(current){report('Guide audio unavailable: '+String(e)); setMode('Solo practice');}});
    return ()=>{current=false;};
  },[enabled,engine,needsVoice]);
  useEffect(()=>{
    setA(0);setB(undefined);setLoop(false);setReview(undefined);
  },[run]);
  useEffect(()=>{
    if (!run) return;
    const t=engine?.context.currentTime??0;
    run.setSpeed(speed,t);
    run.loop=loop && end-a>=.1 ? {start:a,end} : undefined;
    run.autoRetry=retry && !loop && mode!=='Listen';
    if (!run.autoRetry) run.retry=undefined;
    if (run.loop && (run.time<a || run.time>=end)) run.seek(a,t);
  },[run,engine,speed,loop,a,end,retry,mode]);
  const now = () => engine?.context.currentTime ?? 0;
  const outside = run && (run.song.low+shift<PAD_LOW_MIDI || run.song.high+shift>PAD_HIGH_MIDI);
  useEffect(() => {
    setPlaying(false);
    showTake(!!run?.trace.length);
    if (!enabled || !run) return;
    let id = 0, hadTrace=false;
    const pause = () => {
      engine?.guideTone(NaN,0,false);
      run.pause(engine?.context.currentTime ?? 0);
      setPlaying(false);
    };
    function frame() {
      if (!run || !canvas.current) return;
      const {mode,volume,review,dozenal}=settings.current;
      const listen=mode==='Listen';
      const hz = listen ? NaN : engine?.pitchHz ?? NaN;
      if (engine && run.state === 'Playing') {
        if (engine.context.state !== 'running') pause();
        else if (listen) run.tick(engine.context.currentTime);
        else run.sample(engine.context.currentTime,hz,engine.amplitude);
        if (run.state !== 'Playing') setPlaying(false);
      }
      const live=run.state==='Playing';
      if (!live && run.trace.length>0 && !hadTrace) { showTake(true); hadTrace=true; }
      if (live || !run.trace.length) hadTrace=false;
      const view = draw(canvas.current,run,hz,dozenal?'dozenal':'jazz',review,engine?.amplitude);
      const demonstrate=live && mode!=='Solo practice';
      const gain=demonstrate ? volume*run.gainAt(run.time,view.active)/.65 : 0;
      engine?.guideTone(demonstrate?view.target+run.tuning:NaN,gain,live && listen);
      if (feedback.current) feedback.current.textContent=run.retry?'Retry '+run.retry.attempt+' / 2':run.state;

      if (info.current && info.current.textContent !== view.text) info.current.textContent = view.text;
      if (seek.current) seek.current.value = String(run.time);
      if (clock.current) clock.current.textContent = run.time.toFixed(1)+' / '+run.song.duration.toFixed(1)+' s';
      if (marker.current) {
        marker.current.hidden = view.active<0;
        marker.current.style.backgroundColor=view.color;
        if (view.active>=0) marker.current.style.left = (view.target+run.tuning-PAD_LOW_MIDI)*100/(PAD_HIGH_MIDI-PAD_LOW_MIDI)+'%';
      }
      if (readout.current) readout.current.textContent = run.state+' · note '+view.active+' · gate '+(run.gate?'open':'closed')
        +' · target '+detail(view.target+run.tuning)+' · actual '+detail(view.actual+run.tuning)+' · '+(Number.isFinite(view.error)?view.error.toFixed(1)+'¢':'—');
      id = requestAnimationFrame(frame);
    }
    frame();
    window.addEventListener('blur',pause);
    document.addEventListener('visibilitychange',pause);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('blur',pause);
      document.removeEventListener('visibilitychange',pause);
      engine?.guideTone(NaN,0,false);
      run.stop();
    };
  }, [enabled,run,engine]);

  function choose(value: string) {
    report('');
    select(value);
    setPhrase(false);
    setTrack(undefined);
    transpose(0);
  }
  async function load(input: File) {
    try {
      if (input.size > 4000000) throw Error('Choose a USTX under 4 MB.');
      const text = new TextDecoder('utf-8',{fatal:true}).decode(await input.arrayBuffer());
      const candidate = loadUstx(text);
      if (candidate.choices.length === 1) candidate.compile();
      setFile({name:input.name,text});
      choose('local');
    } catch (e) { report('Cannot load '+input.name+'. '+String(e)); }
  }
  return <>
    <Flex gap={2} align="center" wrap="wrap">
      {standalone ? <strong>Melody</strong> : <Button size="xs" variant={enabled?'solid':'outline'} colorPalette="cyan" aria-expanded={enabled}
        onClick={() => enable(!enabled)}>Melody guide {enabled?'▴':'▾'}</Button>}
      {enabled && <>
        <Dropdown aria-label="Melody" value={name} onValueChange={choiceValue =>choose(choiceValue)}>
          {browserLevels.map(([level,names])=><optgroup key={level} label={level}>{names.map(s=><option key={s} value={s}>{s}</option>)}</optgroup>)}
          {file && <option value="local">{file.name}</option>}
        </Dropdown>
        <Button as="label" size="xs" position="relative" variant="outline" cursor="pointer">Open .ustx
          <input type="file" accept=".ustx,.yaml,.yml" style={{position:'absolute',opacity:0,inset:0,height:'100%',width:'100%',cursor:'pointer'}}
            onChange={e=>{const f=e.target.files?.[0]; if(f) void load(f); e.target.value='';}}/>
        </Button>
        {project.choices.length>1 && <Dropdown aria-label="Melody track" value={track ?? project.choices[0].id}
          onValueChange={choiceValue =>{setTrack(Number(choiceValue)); transpose(0);}}>
          {project.choices.map(t=><option key={t.id} value={t.id}>{t.id+1} · {t.name}</option>)}
        </Dropdown>}
      </>}
    </Flex>
    {enabled && (error || result.error) && <Box role="alert" fontSize="sm" color="red.500">{error || result.error}</Box>}
    {enabled && run && <Stack gap={1} fontSize="xs">
      <Flex gap={2} wrap="wrap" align="center">
        {['Listen','Play along','Solo practice'].map(m=><Button key={m} size="xs" variant={mode===m?'solid':'outline'}
          aria-pressed={mode===m} onClick={()=>{
            run.pause(now()); run.seek(run.time,now()); setPlaying(false);setReview(undefined);setMode(m);
          }}>{m}</Button>)}
        {needsVoice && <label>Guide <input aria-label="Guide volume" type="range" min="0" max=".5" step=".01"
          style={{width:80}} value={volume} onChange={e=>setVolume(+e.target.value)}/></label>}
        <Tempo base={run.song.bpm} speed={speed} onChange={setSpeed}/>
      </Flex>
      <div>{describeKey(keyboard)} · Wider means louder</div>
      {credits[name] && <div>{credits[name]}</div>}
      <Box colorPalette="cyan"><Backing context={engine?.context} run={run} song={name}/></Box>
      <Flex gap={2} wrap="wrap" align="center">
        <Button size="xs" colorPalette="cyan" disabled={!engine || outside || waiting} onClick={()=>{
          setReview(undefined);
          if (playing) run.pause(now()); else run.play(now());
          setPlaying(run.state==='Playing');
        }}>{playing?'Pause':'Play'}</Button>
        <Button size="xs" variant="outline" disabled={!engine || outside || waiting} onClick={()=>{setReview(undefined);run.restart(now()); setPlaying(true);}}>Restart</Button>
        <Button size="xs" variant="outline" onClick={()=>{setReview(undefined);run.stop(); setPlaying(false);}}>Stop</Button>
        <label>Transpose <Dropdown aria-label="Transpose" value={shift} onValueChange={choiceValue =>transpose(Number(choiceValue))}>
          {Array.from({length:97},(_,i)=>i-48).map(n=><option key={n} value={n}>{n>0?'+':''}{n} st</option>)}
        </Dropdown></label>
        {run.song.authored ? <strong>USTX expression</strong> :
          <label><input type="checkbox" checked={phrase} onChange={e=>setPhrase(e.target.checked)}/> Add slides &amp; vibrato</label>}
        {hasOrnaments(name) && <label><input type="checkbox" checked={ornaments} disabled={playing} onChange={e=>setOrnaments(e.target.checked)}/> Ornaments</label>}
        <label><input type="checkbox" checked={dozenal} onChange={e=>setDozenal(e.target.checked)}/> Dozenal labels</label>
        <label><input type="checkbox" checked={debug} onChange={e=>show(e.target.checked)}/> Diagnostics</label>
      </Flex>
      <Flex gap={2} wrap="wrap" align="center">
        <Button size="xs" variant="outline" disabled={playing} onClick={()=>{if(run.time<end-.1){setA(run.time);report('');}else report('Set A at least 0.1 s before B.');}}>Set A · {a.toFixed(2)}</Button>
        <Button size="xs" variant="outline" disabled={playing} onClick={()=>{if(run.time>a+.1){setB(run.time);report('');}else report('Set B at least 0.1 s after A.');}}>Set B · {end.toFixed(2)}</Button>
        <label><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Loop A–B</label>
        <Button size="xs" variant="ghost" onClick={()=>{setA(0);setB(undefined);setLoop(false);}}>Clear loop</Button>
        {mode!=='Listen' && <label><input type="checkbox" checked={retry} disabled={loop} title="Replay after 350 ms more than a semitone off, up to twice" onChange={e=>setRetry(e.target.checked)}/> Auto-retry</label>}
        <span ref={feedback}/>
      </Flex>
      {!playing && takeAvailable && run.trace.length>0 && <Flex gap={2} align="center">
        <Button size="xs" variant="outline" onClick={()=>setReview(review===undefined?Math.max(0,run.trace[0].time-1):undefined)}>
          {review===undefined?'Review take':'Close review'}</Button>
        {review!==undefined && <><input aria-label="Review time" style={{flex:1}} type="range" min={0} max={run.song.duration}
          step=".01" value={review} onChange={e=>setReview(+e.target.value)}/>{review.toFixed(2)} s</>}
        <Button size="xs" variant="ghost" onClick={()=>{run.trace=[];setReview(undefined);showTake(false);}}>Clear take</Button>
      </Flex>}
      {outside && <strong role="alert">Outside C1–C8. Transpose between {PAD_LOW_MIDI-run.song.low} and {PAD_HIGH_MIDI-run.song.high} semitones or select a narrower melody.</strong>}
      <Flex align="center" gap={2}>
        <input ref={seek} style={{flex:1,minWidth:0}} type="range" aria-label="Song time" min={0} step={.01} max={run.song.duration}
          onChange={e=>{setReview(undefined);run.seek(Number(e.target.value),now()); setPlaying(run.state==='Playing');}}/>
        <span ref={clock}/>
      </Flex>
      <Box borderRadius="md" overflow="hidden" background="#091522" color="#effaff">
        <ScrubCanvas canvas={canvas} duration={run.song.duration} position={()=>review??run.time}
          begin={()=>{
            resumeDrag.current=run.state==='Playing';
            if (resumeDrag.current) run.pause(now());
          }}
          seek={(time,finished)=>{
            if (review!==undefined) {setReview(time);return;}
            run.seek(time,now());
            if (finished && resumeDrag.current && time<run.song.duration) run.play(now());
            setPlaying(run.state==='Playing');
          }}/>
        <Flex px={3} py={1} justify="space-between" align="center" wrap="wrap" background="#152a3d">
          <Box fontWeight="bold" fontSize="sm" ref={info}/>
          <span>{mode!=='Listen' && '● Your pitch · '}━ Tonnegg · ±50¢</span>
        </Flex>
      </Box>
      {debug && <div ref={readout}/>}
      <span>{!engine && 'Start audio first. '}{mode==='Listen'?'The guide plays the melody.':'Follow the colored line on the pad.'} Pause and scrub to set A and B. {run.song.authored || phrase ? 'Follow bends through the note boundaries.' : 'Straight notes.'}</span>
    </Stack>}
    <Box position="relative" overflow="hidden" hidden={enabled && mode==='Listen' && !!run}>
      {children}
      {enabled && run && <div ref={marker} hidden style={{position:'absolute',top:0,bottom:0,width:3,boxShadow:'0 0 0 1px #071421,0 0 4px #fff',pointerEvents:'none'}}/>}
    </Box>
  </>;
}
