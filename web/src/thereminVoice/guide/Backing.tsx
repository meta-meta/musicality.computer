import {Dropdown} from '../../components/Dropdown.tsx';
import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import harp from './harp.json';
import physical from './physical.json';
import electric from './electric.json';
import studio from './studio.json';
import {LuCheck,LuDownload,LuFolderOpen,LuRotateCcw} from 'react-icons/lu';
import {Box,Button,Flex,Grid,Stack,Text} from '@chakra-ui/react';
import {SettingRow,ToggleRow} from '../../thereminMenu/SettingRow.tsx';
import {Range} from './Range.tsx';
import {readBacking,type PianoNote} from './midi.ts';
import {Piano} from './piano.ts';
import type {Performance} from './performance.ts';

const panels={studio,electric,physical,harp};
function initial(controls:typeof studio):Record<string,number> {
  return Object.fromEntries(controls.map(c=>[c.address,c.init]));
}
const defaults={studio:initial(studio),electric:initial(electric),physical:initial(physical),harp:initial(harp)};
export type NativeBacking={
  patch:{voice:number;level:number;parameters:number[]};
  notes:number[];
  /** The same notes as written, on song time: neither transposed nor tuned. */
  score:PianoNote[];
  ready:boolean;
};
type Props={onNative?:(settings:NativeBacking)=>void; context?:AudioContext; run:Performance; song:string; localName?:string; children?:ReactNode};
type Tracks=ReturnType<typeof readBacking>;
const voices={studio:'Studio piano',electric:'DX7-style EP',physical:'Physical piano',harp:'Physical harp'};
type VoiceName=keyof typeof voices;
const isVoice=(name:unknown):name is VoiceName=>typeof name==='string' && Object.prototype.hasOwnProperty.call(voices,name);
type Settings={enabled:boolean; voice:VoiceName; level:number; models:typeof defaults};

const storageKey='theremin.piano.v1';
// The physical model was revised on 2026-12-26 with new defaults. In settings saved before that (without
// this revision), a control still at its old default moves to the new one; anything the player set stays.
const REVISION=2;
const OLD_PHYSICAL:Record<string,number>={'/Guide_Piano/Detune':2.77,'/Guide_Piano/Second_string':48,'/Guide_Piano/Strike_position':13.5};
function readPiano(){
  const settings:Settings={enabled:false,voice:'studio',level:.34,models:structuredClone(defaults)};
  try {
    const data=JSON.parse(localStorage.getItem(storageKey)??'null');
    if(!data)return settings;
    settings.enabled=data.enabled===true;
    if(isVoice(data.voice))settings.voice=data.voice;
    if(Number.isFinite(data.level) && data.level>=0 && data.level<=.6)settings.level=data.level;
    for(const voice of Object.keys(voices) as VoiceName[]){
      for(const {address,min,max} of panels[voice]){
        const value=data.models?.[voice]?.[address];
        if(voice==='physical' && data.revision!==REVISION && value===OLD_PHYSICAL[address])continue;
        if(Number.isFinite(value) && value>=min && value<=max)settings.models[voice][address]=value;
      }
    }
  } catch { /* Invalid or unavailable settings use the built-in piano. */ }
  return settings;
}

const LEVEL_MAX=.6;

// A piece's own accompaniment, saved for it and used whenever it is chosen. Pieces without one share readPiano's settings.
const PIECES_KEY='theremin.piano.pieces.v1';
type Saved={enabled:boolean; voice:VoiceName; level:number; parameters:Record<string,number>};
function readPieces():Record<string,Saved> {
  const result:Record<string,Saved>={};
  try {
    for(const [song,data] of Object.entries(JSON.parse(localStorage.getItem(PIECES_KEY)??'{}') as Record<string,Saved>)){
      if(!isVoice(data?.voice) || !(data.level>=0 && data.level<=LEVEL_MAX))continue;
      const parameters={...defaults[data.voice]} as Record<string,number>;
      for(const {address,min,max} of panels[data.voice]){
        const value=data.parameters?.[address];
        if(value>=min && value<=max)parameters[address]=value;
      }
      result[song]={enabled:data.enabled===true,voice:data.voice,level:data.level,parameters};
    }
  } catch { /* None saved. */ }
  return result;
}
const saving=({enabled,voice,level,models}:Settings):Saved=>({enabled,voice,level,parameters:models[voice]});
const settingsFor=(piece:Saved|undefined,shared:Settings):Settings=>piece
  ? {enabled:piece.enabled,voice:piece.voice,level:piece.level,models:{...shared.models,[piece.voice]:piece.parameters}} : shared;

/** Children sit with the accompaniment's switch, while it is on. */
export function Backing({context,run,song,localName,onNative,children}:Props) {
  // What pieces without their own accompaniment use, now and as it stood when this piece was chosen.
  const [shared,setShared]=useState(readPiano);
  const [before,setBefore]=useState(shared);
  const [pieces,setPieces]=useState(readPieces);
  const own=pieces[song];
  const [settings,setSettings]=useState(()=>settingsFor(own,shared));
  const [shown,setShown]=useState(song);
  if (shown!==song) {
    setShown(song);
    setBefore(shared);
    setSettings(settingsFor(own,shared));
  }
  const {enabled,voice,level,models}=settings;
  const apply=(next:Partial<Settings>)=>{
    setSettings(s=>({...s,...next}));
    if (!own) setShared(s=>({...s,...next}));
  };
  const enable=(on:boolean)=>apply({enabled:on});
  const select=(name:VoiceName)=>apply({voice:name});
  const volume=(value:number)=>apply({level:value});
  const off=useRef(()=>{});
  off.current=()=>enable(false);
  const storePieces=(next:typeof pieces)=>{
    setPieces(next);
    try {localStorage.setItem(PIECES_KEY,JSON.stringify(next));} catch { /* Session only. */ }
  };
  // Trying sounds out for this piece leaves the others as they were once it has its own.
  const keep=()=>{storePieces({...pieces,[song]:saving(settings)});if (!own) setShared(before);};
  const forget=()=>{
    const next={...pieces};
    delete next[song];
    storePieces(next);
    setBefore(shared);
    setSettings(shared);
  };
  const kept=!!own && JSON.stringify(own)===JSON.stringify(saving(settings));
  type Override={name:string; parts:Tracks; track:number; delay:string};
  const [files,setFiles]=useState<Record<string,Override>>({});
  const id=song==='local'?'local:'+localName:song;
  const custom=files[id];
  const track=custom?.track??0, delay=Number(custom?.delay)||0;
  const change=(value:Override)=>setFiles(previous=>({...previous,[id]:value}));
  const [error,report]=useState('');
  const [status,setStatus]=useState('');
  useEffect(()=>{
    try {localStorage.setItem(storageKey,JSON.stringify({revision:REVISION,...shared}));}
    catch { /* Session only. */ }
  },[shared]);
  const controls=panels[voice], model=models[voice];
  const setModel=(values:typeof model)=>apply({models:{...models,[voice]:values}});
  const prefs=useRef({level,delay,model});
  prefs.current={level,delay,model};
  const url=song==='local'?'':import.meta.env.BASE_URL+'guide-midi/'+encodeURIComponent(song)+'.mid';
  const parts=custom?.parts;
  const available=!!(url||custom);

  const [loaded,setLoaded]=useState<{url:string;parts:Tracks}>();
  useEffect(()=>{
    if (!onNative || !enabled || !url || parts) return;
    const abort=new AbortController();
    fetch(url,{signal:abort.signal}).then(async response=>{
      if (!response.ok) throw Error('Piano track unavailable.');
      const parsed=readBacking(new Uint8Array(await response.arrayBuffer()));
      if (!abort.signal.aborted) setLoaded({url,parts:parsed});
    }).catch(e=>{if (!abort.signal.aborted) {off.current(); report(String(e));}});
    return ()=>abort.abort();
  },[url,parts,onNative,enabled]);
  useEffect(()=>{
    if (!onNative) return;
    const part=parts?.[track]??(loaded?.url===url?loaded.parts[0]:undefined);
    const notes:number[]=[], score:PianoNote[]=[];
    if (enabled && part) for (const note of part.notes) {
      const start=Math.max(0,note.start+delay), end=Math.min(run.song.duration,note.end+delay);
      const pitch=note.pitch+run.shift+run.tuning;
      if (pitch>=0 && pitch<=127 && start<end)
        {notes.push(+start.toFixed(5),+end.toFixed(5),pitch,note.velocity);score.push({...note,start,end,up:note.up===undefined?undefined:Math.min(end,note.up+delay)});}
    }
    onNative({ready:!enabled || !!part,notes,score,patch:{
      voice:Object.keys(voices).indexOf(voice),level:enabled && notes.length?level:0,
      parameters:controls.map(c=>model[c.address])
    }});
  },[onNative,enabled,level,voice,controls,model,delay,parts,track,loaded,url,run]);

  useEffect(()=>{report('');setStatus('');},[id]);
  useEffect(()=>{
    if (onNative || !context || !enabled || !available) return;
    let cancelled=false, frame=0, piano:Piano|undefined;
    const silence=()=>piano?.silence();
    async function start(ctx:AudioContext) {
      setStatus('Loading piano…');
      const part=parts?.[track];
      const notes=part ? part.notes : await fetch(url).then(async response=>{
        if (!response.ok) throw Error('Bundled MIDI could not load.');
        return readBacking(new Uint8Array(await response.arrayBuffer()))[0].notes;
      });
      if (cancelled) return;
      if (!notes?.length) throw Error('No piano notes in this track.');
      piano=await Piano.create(ctx,voice,notes);
      if (cancelled) {piano.dispose();return;}
      setStatus('');
      let applied:typeof model|undefined;
      function update(){
        const {level,delay,model}=prefs.current;
        if (applied!==model) {
          piano?.setModel(model);
          applied=model;
        }
        if (run.state==='Playing' && ctx.state==='running' && level>0) {
          const end=run.loop?.end??run.song.duration;
          piano?.update(run.audioStart+delay/run.speed,run.speed,run.shift+run.tuning,end-delay,level);
        } else silence();
        frame=requestAnimationFrame(update);
      }
      update();
    }
    start(context).catch(e=>{
      if (!cancelled) {setStatus('');report('Accompaniment unavailable. '+String(e));off.current();}
    });
    window.addEventListener('blur',silence);
    return ()=>{
      cancelled=true;
      cancelAnimationFrame(frame);
      window.removeEventListener('blur',silence);
      piano?.dispose();
    };
  },[context,enabled,voice,parts,track,url,run,available,onNative]);

  async function open(file:File){
    try {
      if (file.size>2000000) throw Error('Choose a MIDI file under 2 MB.');
      const parts=readBacking(new Uint8Array(await file.arrayBuffer()));
      change({name:file.name,parts,track:0,delay:'0'});
      enable(true);report('');
    } catch(e) { report('Cannot load '+file.name+'. '+String(e)); }
  }
  const on=enabled && available;
  return <Stack gap={2}>
    <ToggleRow label="Play the accompaniment" detail={available?'A piano or harp part that follows the guide.':'Open a MIDI file to add a part.'}
      checked={on} disabled={!available} onChange={value=>{enable(value);report('');}}/>
    {on && <Stack gap={3} borderWidth="1px" borderRadius="md" px={3} py={3} bg="bg">
      <Flex gap={4} wrap="wrap" align="center">
        <Dropdown aria-label="Accompaniment sound" fitChoices value={voice} onValueChange={choiceValue =>select(choiceValue as VoiceName)}>
          {Object.entries(voices).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </Dropdown>
        <Flex as="label" flex="1 1 12rem" align="center" gap={3}>
          Level
          <Range label="Accompaniment level" min={0} max={LEVEL_MAX} step={.01} value={level} onChange={volume}/>
          <Box as="span" minW="5ch" whiteSpace="nowrap" textAlign="right" color="fg.muted" fontVariantNumeric="tabular-nums">{Math.round(100*level/LEVEL_MAX)}%</Box>
        </Flex>
        {context && status && <span role="status">{status}</span>}
      </Flex>
      <Grid gapX={6} gapY={2} pt={3} borderTopWidth="1px" borderColor="border.subtle"
        templateColumns="repeat(auto-fit,minmax(min(100%,13rem),1fr))">
        {controls.map(({label,address,min,max,step})=><label key={address}>
          <Flex justify="space-between" align="center" fontSize="xs">
            {label}<Box as="span" color="fg.muted" fontVariantNumeric="tabular-nums">{model[address]}{label==='Detune'?' ¢':'%'}</Box>
          </Flex>
          <Range label={label} min={min} max={max} step={step} value={model[address]} onChange={value=>setModel({...model,[address]:value})}/>
        </label>)}
      </Grid>
      <Button size="xs" variant="ghost" alignSelf="flex-end" color="fg.muted" onClick={()=>setModel(defaults[voice])}><LuRotateCcw/> Reset sound</Button>
    </Stack>}
    {on && children}
    {url && <SettingRow label="Default for this piece" detail={kept?`${song} opens with this accompaniment.`
      :own?`Changed since you saved it. ${song} still opens with the saved one.`
      :`Saves this accompaniment for ${song}: its sound, level and settings. Other pieces keep theirs.`}>
      <Flex gap={2} wrap="wrap" justify="flex-end">
        {own && <Button size="xs" variant="ghost" onClick={forget}>Clear</Button>}
        <Button size="xs" variant="outline" disabled={kept} onClick={keep}>{kept?<><LuCheck/> Saved</>:own?'Update':'Save as default'}</Button>
      </Flex>
    </SettingRow>}
    <SettingRow label="MIDI file" detail={custom?custom.name:url?'The built-in arrangement. Open a file to play your own instead.':'Open a file to play along with.'}>
      <Flex gap={2} wrap="wrap" justify="flex-end">
        {custom?<Button size="xs" variant="ghost" onClick={()=>{setFiles(prev=>{const next={...prev};delete next[id];return next;});report('');}}>
            {url?'Use built-in':'Remove'}</Button>
          :url && <Button asChild size="xs" variant="ghost"><a href={url} download><LuDownload/> Save</a></Button>}
        <Button as="label" size="xs" variant="outline" position="relative" cursor="pointer"><LuFolderOpen/> Open
          <input aria-label="Open MIDI backing" type="file" accept=".mid,.midi" style={{position:'absolute',opacity:0,inset:0,width:'100%',height:'100%',cursor:'pointer'}}
            onChange={e=>{const f=e.target.files?.[0]; if(f) void open(f);e.target.value='';}}/>
        </Button>
      </Flex>
    </SettingRow>
    {custom && <Flex gap={4} wrap="wrap" align="center" px={3}>
      {custom.parts.length>1 && <Dropdown aria-label="Backing track" value={track} style={{maxWidth:180}} onValueChange={choiceValue =>change({...custom,track:+choiceValue})}>
        {custom.parts.map((p,i)=><option key={i} value={i}>{p.name}</option>)}
      </Dropdown>}
      <label>Delay (s) <input aria-label="Backing delay" type="number" step=".05" style={{width:65}}
        value={custom.delay} onChange={e=>change({...custom,delay:e.target.value})}/></label>
    </Flex>}
    {error && <Text role="alert" color="fg.error">{error}</Text>}
  </Stack>;
}
