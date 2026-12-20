// Local UI preview. No Unity requests, ADB calls, files or checkout.
import type {AddOn,ListKind,MenuReply,MenuRequest,PresetInfo,Toggles} from './headset.ts';
import {DEFAULTS} from '../acoustics/model.ts';
import {defaultValues,ID,loadValues,toSettings} from '../thereminVoice/params.ts';
import {loadMacros} from '../thereminVoice/macros.ts';
import type {PresetStore} from '../thereminVoice/presets.ts';
import {readKeyboard} from '../thereminVoice/guide/keyboard.ts';

const key='theremin.mock.v1';
const currentKey=key+'.current';
type Entry=PresetInfo & {text:string};
function entry(name:string,value:unknown):Entry{
  return {name,text:JSON.stringify(value),modifiedUtc:new Date().toISOString()};
}
function defaults(){
  const voice=defaultValues();
  const toggles:Toggles={ghostHands:true,ghostHandsOwned:true,mirrorAvailable:true,mirror:false,
    waveform:true,freqViz:true,ampViz:true,controllerModels:true,controllerTooltips:true};
  const addons:AddOn[]=[
    {id:'ghostHands',name:'Ghost Hands',sku:'mock-ghost',known:true,owned:true,devOnly:false},
    {id:'tinkerer',name:'Sound Lab',sku:'',known:true,owned:true,devOnly:true},
  ];
  const lists:Record<ListKind,Entry[]>={
    voiceDefault:[entry('Classic',toSettings(voice)),
      entry('Warm reed',toSettings({...voice,[ID.cutoff]:3400,[ID.tilt]:-.35}))],
    voiceUser:[entry('My lead',{...toSettings({...voice,[ID.duty]:.42}),basedOn:'Classic'})],
    spaceDefault:[entry('Studio',{...DEFAULTS,model:'shoebox',room:{...DEFAULTS.room,width:6,height:3,depth:7}}),
      entry('Concert hall',{...DEFAULTS,model:'shoebox',reverbSendDb:-12,room:{...DEFAULTS.room,width:19,height:12,depth:32}})],
    spaceUser:[entry('My room',DEFAULTS)]
  };
  return {toggles,addons,lists,range:{lowest:130.8128,octaves:3,distance:1}};
}
function createMock(){
  const data:ReturnType<typeof defaults>=JSON.parse(localStorage.getItem(key)??'null')??defaults();
  // Student was dropped on 2026-12-19: the performance guide is open to everyone.
  data.addons=data.addons.filter(a=>a.id!=='student');
  // Names follow the headset's, as renamed (Tinkerer became Sound Lab on 2026-12-19).
  const names=Object.fromEntries(defaults().addons.map(a=>[a.id,a.name]));
  for(const a of data.addons)a.name=names[a.id]??a.name;
  const {toggles,addons,lists}=data;
  const listeners=new Set<(r:MenuReply)=>void>();
  const owned=(id:string)=>addons.some(a=>a.id===id && a.owned);
  function list(kind:ListKind){
    return lists[kind].map(({name,modifiedUtc})=>({name,modifiedUtc}));
  }
  function reply():MenuReply{
    return {seq:0,op:'list',kind:'',name:'',ok:true,text:'',error:'',tinkerer:owned('tinkerer'),
      voiceDefault:list('voiceDefault'),voiceUser:list('voiceUser'),spaceDefault:list('spaceDefault'),spaceUser:list('spaceUser'),
      toggles:{...toggles,ghostHandsOwned:owned('ghostHands')},addons:addons.map(a=>({...a})),
      range:{saved:true,lowestHz:data.range.lowest,octaves:data.range.octaves,distance:data.range.distance}};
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
    if(existing)Object.assign(existing,entry(name,settings));
    else lists[kind].push(entry(name,settings));
    publish();
    return list(kind);
  }
  function remove(kind:ListKind,name:string){
    const item=get(kind,name);
    lists[kind]=lists[kind].filter(p=>p!==item);
    publish();
    return list(kind);
  }
  const voice:PresetStore={
    where:'headset',
    async list(){return list('voiceDefault');},
    async save(name,settings,overwrite){return save('voiceDefault',name,settings,overwrite);},
    async load(name){return JSON.parse(get('voiceDefault',name).text);},
    async remove(name){return remove('voiceDefault',name);},
    async rename(from,to){
      const item=get('voiceDefault',from),other=find('voiceDefault',to);
      if(other && other!==item)throw Error('That preset already exists.');
      item.name=to;
      publish();
      return list('voiceDefault');
    },
  };
  const guide=createGuide();
  return {
    voice,currentKey,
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
      location.reload();
    },
    send({op,kind,name='',settings,on,sku,basedOn,overwrite,saveRange,saveTuning,a4,lowestHz}:Omit<MenuRequest,'seq'|'page'>){
      let text='';
      if(op==='setRange'){
        if(!(lowestHz!>=0.125 && lowestHz!<=20000))throw Error('Invalid local pitch range.');
        data.range.lowest=lowestHz!;
        publish();
      }else if(op==='toggle' && name in toggles){
        toggles[name as keyof Toggles]=!!on;
        publish();
      }else if(op==='buy'){
        const item=addons.find(a=>a.sku===sku && !a.devOnly);
        if(!item)throw Error('Unknown mock add-on.');
        item.owned=true;
        publish();
      }else if(op==='guide'){
        guide.command(name,JSON.parse(settings||'{}'));
      }else if(kind){
        if(op!=='load' && kind.endsWith('Default') && !owned('tinkerer'))throw Error('Own Sound Lab in the mock settings.');
        if(op==='load'){
          text=get(kind,name).text;
          const range=JSON.parse(text).range;
          if(range){data.range=range;publish();}
        }else if(op==='saveVoice'){
          save(kind,name,{...toSettings(loadValues()),macros:loadMacros(),basedOn,range:saveRange?data.range:undefined,
            tuning:saveTuning?{saved:true,a4}:undefined},!!overwrite);
        }else if(op==='saveSpace')save(kind,name,JSON.parse(settings!),!!overwrite);
        else if(op==='delete')remove(kind,name);
      }
      return {...reply(),op,kind:kind??'',name,text};
    }
  };

  // Advance the guide in browser time. No synthesized hand input or spatial audio.
  function createGuide(){
    const host=window as Window & {__studentClock?:unknown};
    let time=0,playing=false,last=performance.now(),speed=1,end=0,a=0,b=0;
    function tick(){
      const stamp=performance.now();
      if(playing)time+=(stamp-last)*speed/1000;
      last=stamp;
      if(b>a && time>=b)time=a+(time-a)%(b-a);
      if(time>=end){playing=false;time=end;}
      host.__studentClock={stamp,time,playing,lowest:data.range.lowest,hz:0,gain:0,band:[0,1],start:0,trace:[]};
    }
    return {
      start(){
        tick();
        const timer=setInterval(tick,40);
        return ()=>{clearInterval(timer);delete host.__studentClock;};
      },
      command(action:string,s:{position:number;speed:number;cents:number[];loopStart:number;loopEnd:number}){
        tick();
        if(action==='Fit'){
          const notes=s.cents.filter(c=>c>=0);
          const low=Math.floor(Math.min(...notes)/100)-6;
          data.range.lowest=readKeyboard().a4*2**((low-69)/12);
          data.range.octaves=(Math.ceil(Math.max(...notes)/100)+6-low)/13.2;
          publish();
        }
        if(action==='Start'){end=s.cents.length/100;playing=true;}
        if(action==='Speed'||action==='Start')speed=s.speed;
        if(action==='Start'||action==='Seek')time=s.position;
        if(action==='Start'||action==='Loop'){a=s.loopStart;b=s.loopEnd;}
        if(b>a && (time<a||time>=b))time=a;
        if(action==='Resume')playing=true;
        if(action==='Pause')playing=false;
        if(action==='Stop'){playing=false;time=end=a=b=0;}
        tick();
      }
    };
  }
}

export const mock=import.meta.env?.DEV && new URLSearchParams(location.search).get('mock')==='1'
  && !('__thereminPageId' in window) ? createMock() : null;
export const previewPath=(url:string)=>mock?url+(url.includes('?')?'&':'?')+'mock=1':url;
