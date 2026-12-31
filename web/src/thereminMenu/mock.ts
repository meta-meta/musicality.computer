// Local UI preview. No Unity requests, ADB calls, files or checkout.
import type {AddOn,InstrumentPreset,ListKind,MenuReply,MenuRequest,PresetInfo,Toggles} from './headset.ts';
import {DEFAULTS,loadSettings} from '../acoustics/model.ts';
import {defaultValues,ID,loadValues,toSettings} from '../thereminVoice/params.ts';
import {loadMacros} from '../thereminVoice/macros.ts';
import type {PresetStore} from '../thereminVoice/presets.ts';
import {readKeyboard} from '../thereminVoice/guide/keyboard.ts';

const key='theremin.mock.v1';
const currentKey=key+'.current';
const STANDARD_COLOR='#27092f'; // ThereminChassis.mat
const STANDARD_PITCH='#c40c92'; // ThereminFreq.mat's rim
const STANDARD_VOLUME='#12c4ca'; // ThereminAmp.mat's rim
type Entry=PresetInfo & {text:string};
function entry(name:string,value:unknown):Entry{
  const now=new Date().toISOString();
  return {name,text:JSON.stringify(value),modifiedUtc:now,createdUtc:now};
}
function defaults(){
  const voice=defaultValues();
  const toggles:Toggles={ghostHands:true,soundLab:true,ghostHandsOwned:true,mirrorAvailable:true,mirror:false,chromeAntennas:false,
    waveform:true,freqViz:true,freqLabels:false,ampViz:true,controllerModels:true,controllerTooltips:true,controllerPitch:false};
  const addons:AddOn[]=[
    {id:'ghostHands',name:'Ghost Hands',sku:'mock-ghost',known:true,owned:true,devOnly:false},
    {id:'tinkerer',name:'Sound Lab',sku:'',known:true,owned:true,devOnly:true},
  ];
  const lists:Record<ListKind,Entry[]>={
    voiceDefault:[{...entry('Classic',toSettings(voice)),production:true},
      entry('Warm reed',toSettings({...voice,[ID.cutoff]:3400,[ID.tilt]:-.35}))],
    voiceUser:[entry('My lead',{...toSettings({...voice,[ID.duty]:.42}),basedOn:'Classic'})],
    spaceDefault:[{...entry('Studio',{...DEFAULTS,model:'shoebox',room:{...DEFAULTS.room,width:6,height:3,depth:7}}),production:true},
      entry('Concert hall',{...DEFAULTS,model:'shoebox',reverbSendDb:-12,room:{...DEFAULTS.room,width:19,height:12,depth:32}})],
    spaceUser:[entry('My room',DEFAULTS)],
    instrumentUser:sampleInstruments(),
    ghostScene:[entry('Slow duet',{ghosts:2}),entry('Bass line',{ghosts:1}),
      {...entry('2026-05-11--00.33.25',{ghosts:3}),createdUtc:new Date(2026,4,11,0,33,25).toISOString()}],
  };
  return {toggles,addons,lists,range:{lowest:130.8128,octaves:3,distance:1},color:'',pitchColor:'',volumeColor:'',ghosts:0,ghostsUnsaved:false,scene:''};
}
// Instruments made up of the editors' presets.
function sampleInstruments(){
  const instrument=(voice:string,space:string,knobs:number[]):InstrumentPreset=>({voice,space,knobs});
  return [entry('Classic in the studio',instrument('Classic','Studio',[0.5,0.3,0.5])),
    entry('Reed in the hall',instrument('Warm reed','Concert hall',[0.4,0.6,0.5]))];
}
function createMock(){
  const data:ReturnType<typeof defaults>=JSON.parse(localStorage.getItem(key)??'null')??defaults();
  // Instruments replaced the menu's own voice and space presets on 2026-12-20: as the headset does,
  // each user voice becomes an instrument, with no space.
  if(!data.lists.instrumentUser){
    data.lists.instrumentUser=data.lists.voiceUser.map(item=>{
      const saved=JSON.parse(item.text) as {basedOn?:string;macros?:{value:number}[];tuning?:InstrumentPreset['tuning']};
      return entry(item.name,{voice:saved.basedOn??'',space:'',knobs:[0,1,2].map(i=>saved.macros?.[i]?.value??-1),tuning:saved.tuning});
    });
  }
  // Stock and own instruments became one list on 2026-12-28.
  const old=data.lists as Record<string,Entry[]>;
  for(const item of old.instrumentDefault??[]){
    if(!data.lists.instrumentUser.some(other=>other.name.toLowerCase()===item.name.toLowerCase()))data.lists.instrumentUser.push(item);
  }
  delete old.instrumentDefault;
  // Student was dropped on 2026-12-19: the melody guide is open to everyone.
  data.addons=data.addons.filter(a=>a.id!=='student');
  // Names follow the headset's, as renamed (Tinkerer became Sound Lab on 2026-12-19).
  const names=Object.fromEntries(defaults().addons.map(a=>[a.id,a.name]));
  for(const a of data.addons)a.name=names[a.id]??a.name;
  // A switch added since the mock was stored starts as the headset's does.
  data.toggles={...defaults().toggles,...data.toggles};
  data.lists.ghostScene??=defaults().lists.ghostScene;
  data.ghosts??=0;
  const {toggles,addons,lists}=data;
  const listeners=new Set<(r:MenuReply)=>void>();
  const owned=(id:string)=>addons.some(a=>a.id===id && a.owned);
  // Unowned here stands for a production build, which has no Sound Lab at all.
  const soundLab=()=>owned('tinkerer') && toggles.soundLab;
  function list(kind:ListKind){
    return lists[kind].map(({name,modifiedUtc,createdUtc,text,production})=>{
      if(kind==='ghostScene')return {name,modifiedUtc,createdUtc};
      if(!kind.startsWith('instrument'))return {name,modifiedUtc,production:!!production};
      const held=JSON.parse(text) as Partial<InstrumentPreset>;
      return {name,modifiedUtc,range:!!held.pitchRange?.saved,tuning:!!held.tuning?.saved,homeNote:!!held.homeNote?.saved};
    });
  }
  function reply():MenuReply{
    return {color:data.color||STANDARD_COLOR,standardColor:STANDARD_COLOR,
      pitchColor:data.pitchColor||STANDARD_PITCH,standardPitchColor:STANDARD_PITCH,volumeColor:data.volumeColor||STANDARD_VOLUME,standardVolumeColor:STANDARD_VOLUME,seq:0,op:'list',kind:'',name:'',ok:true,text:'',error:'',tinkerer:soundLab(),
      voiceDefault:list('voiceDefault'),voiceUser:list('voiceUser'),spaceDefault:list('spaceDefault'),spaceUser:list('spaceUser'),instrumentUser:list('instrumentUser'),ghostScene:list('ghostScene'),ghosts:data.ghosts,ghostsUnsaved:!!data.ghostsUnsaved,scene:data.scene??'',
      toggles:{...toggles,ghostHandsOwned:owned('ghostHands')},addons:addons.filter(a=>a.owned||!a.devOnly).map(a=>({...a})),
      range:{saved:true,lowestHz:data.range.lowest,octaves:data.range.octaves,distance:data.range.distance},
      firstInstrument:'Reed in the hall'};
  }
  function publish(){
    localStorage.setItem(key,JSON.stringify(data));
    listeners.forEach(receive=>receive(reply()));
  }
  function find(kind:ListKind,name:string){
    return lists[kind].find(item=>item.name.toLowerCase()===name.toLowerCase());
  }
  function get(kind:ListKind,name:string){
    const item=find(kind,name);
    if(!item)throw Error('Preset not found.');
    return item;
  }
  function save(kind:ListKind,name:string,settings:unknown,overwrite:boolean){
    const existing=find(kind,name);
    if(existing && !overwrite)throw Error('That preset already exists.');
    if(existing)Object.assign(existing,entry(name,settings),{createdUtc:existing.createdUtc});
    else lists[kind].push(entry(name,settings));
    publish();
    return list(kind);
  }
  function remove(kind:ListKind,name:string){
    const item=get(kind,name);
    lists[kind]=lists[kind].filter(p=>p!==item);
    if(kind==='ghostScene' && data.scene===name)data.scene='';
    publish();
    return list(kind);
  }
  function mark(kind:ListKind,name:string,on:boolean){
    get(kind,name).production=on;
    publish();
    return list(kind);
  }
  function rename(kind:ListKind,from:string,to:string){
    const item=get(kind,from),other=find(kind,to);
    if(other && other!==item)throw Error('That preset already exists.');
    item.name=to;
    if(kind==='ghostScene' && data.scene===from)data.scene=to;
    publish();
    return list(kind);
  }
  // The editors' own lists: the default voices and spaces.
  const store=(kind:ListKind):PresetStore<unknown>=>({
    where:'headset',
    async list(){return list(kind);},
    async save(name,settings,overwrite){return save(kind,name,settings,overwrite);},
    async load(name){return JSON.parse(get(kind,name).text);},
    async remove(name){return remove(kind,name);},
    async setProduction(name,on){return mark(kind,name,on);},
    async rename(from,to){return rename(kind,from,to);},
  });
  const voice=store('voiceDefault');
  const space=store('spaceDefault');
  const guide=createGuide();
  // From the console: a ghost recorded on the headset.
  (window as Window & {__mockGhost?:()=>void}).__mockGhost=()=>{data.ghosts++;data.ghostsUnsaved=true;publish();};
  return {
    voice,space,currentKey,
    /** Every add-on, with the ones this pretend build leaves out. */
    addons:()=>addons.map(a=>({...a})),
    listen(receive:(r:MenuReply)=>void){
      listeners.add(receive);
      receive(reply());
      const stop=guide.start();
      return ()=>{listeners.delete(receive);stop?.();};
    },
    setOwned(id:string,value:boolean){
      const addon=addons.find(a=>a.id===id);
      if(addon){addon.owned=value;publish();}
    },
    reset(){
      localStorage.removeItem(key);
      localStorage.removeItem(currentKey);
      localStorage.removeItem(currentKey+'.voice');
      localStorage.removeItem(key+'.accompaniments');
      location.reload();
    },
    send({op,add,keepRange,color,kind,name='',newName='',settings,on,sku,basedOn,overwrite,saveRange,saveTuning,a4,saveHome,homeFollows,homeNote,lowestHz,octaves,voice,space}:Omit<MenuRequest,'seq'|'page'>){
      let text='';
      if(op==='setRange'){
        if(lowestHz!==undefined && !(lowestHz>=0.125 && lowestHz<=20000))throw Error('Invalid local pitch range.');
        if(octaves!==undefined && !(octaves>=0.25 && octaves<=10))throw Error('Invalid local pitch range.');
        if(lowestHz!==undefined)data.range.lowest=lowestHz;
        if(octaves!==undefined)data.range.octaves=octaves;
        publish();
      }else if(op==='setColor'){
        data[name==='pitchAntenna'?'pitchColor':name==='volumeAntenna'?'volumeColor':'color']=color??'';
        publish();
      }else if(op==='toggle' && name in toggles){
        toggles[name as keyof Toggles]=!!on;
        publish();
      }else if(op==='loadAccompaniments'){
        text=localStorage.getItem(key+'.accompaniments')??'';
      }else if(op==='saveAccompaniments'){
        localStorage.setItem(key+'.accompaniments',settings!);
      }else if(op==='saveScene'||op==='loadScene'){
        if(!owned('ghostHands')||!toggles.ghostHands)throw Error('Switch Ghost Hands on first.');
        if(op==='saveScene'){
          if(!data.ghosts)throw Error('There are no ghosts to save.');
          data.ghostsUnsaved=false;
          data.scene=name;
          save('ghostScene',name,{ghosts:data.ghosts},!!overwrite);
        }else{
          const {ghosts}=JSON.parse(get('ghostScene',name).text) as {ghosts:number};
          data.ghostsUnsaved=!!add && data.ghostsUnsaved;
          data.scene=add && data.ghosts?'':name;
          data.ghosts=(add?data.ghosts:0)+ghosts;
          publish();
        }
      }else if(op==='review'){
        // The headset opens this page in its own store.
        window.open('https://www.meta.com/experiences/theremin/29752287957695971/','_blank','noopener');
      }else if(op==='buy'){
        const item=addons.find(a=>a.sku===sku && !a.devOnly);
        if(!item)throw Error('Unknown mock add-on.');
        item.owned=true;
        publish();
      }else if(op==='saveMidi'){
        text=name+'.mid';
      }else if(op==='guide'){
        guide.command(name,JSON.parse(settings||'{}'));
      }else if(kind){
        if(op!=='load' && kind.endsWith('Default') && !soundLab())throw Error('Switch Sound Lab on.');
        if(op==='load'){
          text=get(kind,name).text;
          const saved=JSON.parse(text);
          if(saved.range){data.range=saved.range;publish();}
          // An instrument's range, as Unity applies it.
          const r=saved.pitchRange;
          if(r?.saved && !keepRange){data.range={lowest:r.lowestHz,octaves:r.octaves,distance:r.distance};publish();}
        }else if(op==='saveVoice'){
          save(kind,name,{...toSettings(loadValues()),macros:loadMacros(),basedOn,range:saveRange?data.range:undefined,
            tuning:saveTuning?{saved:true,a4}:undefined},!!overwrite);
        }else if(op==='saveSpace')save(kind,name,JSON.parse(settings!),!!overwrite);
        else if(op==='saveInstrument'){
          // A knob is saved where the voice or the space has its macro, as Unity reads the knob itself.
          const macros=loadMacros(),spaceMacros=loadSettings().macros;
          const instrument:InstrumentPreset={voice:voice??'',space:space??'',knobs:[0,1,2].map(i=>macros[i]?.value??spaceMacros[i]?.value??-1),
            pitchRange:saveRange?{saved:true,lowestHz:data.range.lowest,octaves:data.range.octaves,distance:data.range.distance}:undefined,
            tuning:saveTuning?{saved:true,a4:a4!}:undefined,
            homeNote:saveHome?{saved:true,follows:!!homeFollows,note:homeNote!}:undefined};
          save(kind,name,instrument,!!overwrite);
        }
        else if(op==='delete')remove(kind,name);
        else if(op==='rename')rename(kind,name,newName);
        else if(op==='production')mark(kind,name,!!on);
      }
      const r=reply();
      const answer:MenuReply=op==='guide'
        // Unity skips the lists for the guide, but JsonUtility still writes them, empty; the pages ignore them.
        ?{...r,op,kind:kind??'',name,text,voiceDefault:[],voiceUser:[],spaceDefault:[],spaceUser:[],instrumentUser:[],ghostScene:[],ghosts:0,ghostsUnsaved:false}
        :{...r,op,kind:kind??'',name,text};
      // As in the headset, every listener on the page gets every answer, not only the one that asked.
      listeners.forEach(receive=>receive(answer));
      return answer;
    }
  };

  // Advance the guide in browser time. No hand input or spatial audio: while playing, a pretend player
  // follows the guide's notes a little sharp and flat, so the page's played line can be seen.
  function createGuide(){
    const host=window as Window & {__studentClock?:unknown; __mockMetronome?:(bpm:number)=>void; __mockStick?:(across:number)=>void};
    let stick=0,piece='',bpm=0,time=0,playing=false,last=performance.now(),speed=1,end=0,a=0,b=0,shift=0,cents:number[]=[];
    function tick(){
      const stamp=performance.now();
      // As GuideScrub.cs: a loaded piece is held and moved here, and the page only shows it.
      const push=Math.abs(stick)>.18?Math.sign(stick)*((Math.abs(stick)-.18)/.82)**2:0, held=!!piece && push!==0;
      if(held)time=Math.max(0,Math.min(end,time+12*push*(stamp-last)/1000));
      else if(playing)time+=(stamp-last)*speed/1000;
      last=stamp;
      if(!held && b>a && time>=b)time=a+(time-a)%(b-a);
      if(!held && time>=end){playing=false;time=end;}
      const now=Math.floor(time*100), start=playing?Math.max(0,now-20):0;
      const trace=playing?cents.slice(start,now+1).map((c,i)=>c<0?-1:Math.round(c+35*Math.sin((start+i)/23))):[];
      host.__studentClock={stamp,time,playing,held,piece,shift,loop:[a,b],stick:piece?0:stick,speed,lowest:data.range.lowest,hz:0,gain:0,band:[0,1],start,trace,levels:trace.map(()=>60)};
    }
    return {
      start(){
        tick();
        const timer=setInterval(tick,40);
        // From the console: what turning the headset's metronome knob does to the guide.
        host.__mockMetronome=value=>{tick();if(bpm)speed=Math.max(1/16,Math.min(4,value/bpm));};
        // And a thumbstick held left or right, from -1 to 1. Let go, the piece goes into its loop, if it has one.
        host.__mockStick=across=>{tick();stick=across;if(!across && b>a && (time<a||time>=b))time=a;};
        return ()=>{clearInterval(timer);delete host.__studentClock;};
      },
      command(action:string,s:{piece:string;shift:number;bpm:number;position:number;speed:number;cents:number[];loopStart:number;loopEnd:number}){
        tick();
        if(action==='Fit'){
          const notes=s.cents.filter(c=>c>=0);
          const low=Math.floor(Math.min(...notes)/100)-6;
          data.range.lowest=readKeyboard().a4*2**((low-69)/12);
          // As Theremin.FitRange: half an octave below the piece, a full octave above it.
          data.range.octaves=(Math.ceil(Math.max(...notes)/100)+12-low)/13.2;
          publish();
        }
        if(action==='Start'){piece=s.piece;end=s.cents.length/100;playing=true;cents=s.cents;shift=s.shift;}
        if(action==='Transpose'){
          cents=cents.map(c=>c<0?c:c+100*(s.shift-shift));
          shift=s.shift;
        }
        if(action==='Tempo')bpm=s.bpm;
        if(action==='Speed'||action==='Start')speed=s.speed;
        if(action==='Start'||action==='Seek')time=s.position;
        if(action==='Start'||action==='Loop'){a=s.loopStart;b=s.loopEnd;}
        if(b>a && (time<a||time>=b))time=a;
        if(action==='Resume')playing=true;
        if(action==='Pause')playing=false;
        if(action==='Stop'){playing=false;piece='';time=end=a=b=0;}
        tick();
      }
    };
  }
}

export const mock=import.meta.env?.DEV && new URLSearchParams(location.search).get('mock')==='1'
  && !('__thereminPageId' in window) ? createMock() : null;
export const previewPath=(url:string)=>mock?url+(url.includes('?')?'&':'?')+'mock=1':url;
