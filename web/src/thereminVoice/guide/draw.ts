import {antennaRgb,css} from '../../visualizer/color.ts';
import {noteName,type LabelMode} from '../../lumatone/leadSheet/labels.ts';
import {evaluate} from './timeline.ts';
import type {PianoNote} from './midi.ts';
import {midi, type Performance} from './performance.ts';

const colors: Record<string,string> = {Perfect:'#65f8bd', Good:'#83d7ff', Okay:'#ffd27b', Miss:'#ff897b'};
let antennaReference=0;
const antennaPalette=new Map<number,string>();
function antennaColor(pitch:number,lowestHz:number) {
  if (antennaReference!==lowestHz) {
    antennaReference=lowestHz;
    antennaPalette.clear();
  }
  const key=Math.round(pitch*8);
  let color=antennaPalette.get(key);
  if (!color) {
    color=css(antennaRgb(440*2**((key/8-69)/12),lowestHz));
    antennaPalette.set(key,color);
  }
  return color;
}
/** The accompaniment's notes at the pitches the guide shows (transposed, before tuning), and their range. */
export type Roll={notes:PianoNote[]; low:number; high:number};
const gradients=new WeakMap<HTMLCanvasElement,{key:string;paint:CanvasGradient}>();

export function guideName(pitch:number,run:Performance,mode:LabelMode) {
  const n=Math.round(pitch)-run.home;
  if(mode==='dozenal')return noteName(n,mode);
  const name=run.names[((n%12)+12)%12];
  return name+(Math.floor(n/12)-1-(name==='B♯'?1:0));
}

export function draw(canvas: HTMLCanvasElement, run: Performance, hz: number, mode:LabelMode, review?:number, gain=0, live?:{start:number;trace:number[];levels:number[]}, roll?:Roll) {
  const lowestHz=440*2**((60+run.home+run.tuning-69)/12);
  const colorAt=(pitch:number)=>antennaColor(pitch+run.tuning,lowestHz);
  const ctx = canvas.getContext('2d')!;
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio;
  if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio);
    canvas.height = Math.round(h*ratio);
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const {song,shift}=run;
  const time=review??run.time;
  const history=review===undefined?run.history:run.trace;
  const now = 38+(w-38)/4, speed = (w-38)/8;
  const x = (t:number) => now+(t-time)*speed;
  // Room for the melody, and for the accompaniment's notes when they are shown.
  const lo=Math.min(song.low+shift,roll?.low??Infinity), hi=Math.max(song.high+shift,roll?.high??-Infinity);
  const step = (h-40)/Math.max(8,hi-lo+2);
  const y = (p:number) => (h+8)/2+((hi+lo)/2-p)*step;
  const key=[h,ratio,lo,hi,lowestHz,run.home].join('/');
  let gradient=gradients.get(canvas);
  if (gradient?.key!==key) {
    const paint=ctx.createLinearGradient(0,y(lo-1),0,y(hi+1));
    const steps=(hi-lo+2)*4;
    for(let i=0;i<=steps;i++) paint.addColorStop(i/steps,colorAt(lo-1+i/4));
    gradient={key,paint};
    gradients.set(canvas,gradient);
  }
  const active = evaluate(song,time);
  const last = history[history.length-1];
  const status = run.state === 'Playing' && last?.index === active ? last.status : run.state;
  const accent = colors[status] ?? '#f5faff';
  ctx.fillStyle = '#091522';
  ctx.fillRect(0,0,w,h);
  ctx.fillStyle = '#112436';
  ctx.fillRect(38,0,now-38,h);
  ctx.font = '11px monospace';
  const size=Math.max(8,Math.min(11,step-1));
  for (let p=lo; p<=hi; p++) {
    const key=((p-run.home)%12+12)%12;
    ctx.fillStyle=[1,3,6,8,10].includes(key)?'#050b1477':'#ffffff08';
    ctx.fillRect(38,y(p)-step/2,w,step);
    ctx.fillStyle = key ? '#30475c' : colorAt(p);
    ctx.fillRect(38,y(p),w,1);
    // Every pitch is named once its row is 9 px or more, the text shrinking to fit; in shorter rows, only
    // the home note and a spaced few. The home note is the same size as the rest.
    if (key===0 || (step>=9 ? true : key%Math.ceil(14/step)===0 && (12-key)*step>=14)) {
      ctx.fillStyle = colorAt(p);
      ctx.font = `${size}px monospace`;
      ctx.fillText(guideName(p,run,mode),5,y(p)+size*0.36);
    }
  }
  ctx.font = '11px monospace';
  ctx.save();
  ctx.beginPath();
  ctx.rect(38,0,w-38,h);
  ctx.clip();
  for (let t=Math.ceil(time-2); t<time+6; t++) {
    ctx.fillStyle = '#ffffff10';
    ctx.fillRect(x(t),0,1,h);
    if (t>=0 && t<=song.duration && Math.abs(t-time)>.45) {
      ctx.fillStyle = '#849bb1';
      ctx.fillText(t+'s',x(t)+3,13);
    }
  }
  if (roll) {
    // Behind the melody and colourless, so the line to follow stands out. As long as the key is down, not the pedal.
    const tall=Math.max(2,Math.min(9,step-1));
    for (const note of roll.notes) {
      if (note.start>time+6) break;
      const end=note.up??note.end;
      if (end<=time-2) continue;
      ctx.fillStyle='#dbe7f5';
      ctx.globalAlpha=(note.start<=time && end>time ? .5 : .2)+.12*note.velocity/127;
      ctx.beginPath();
      ctx.roundRect(x(note.start),y(note.pitch)-tall/2,Math.max(2,(end-note.start)*speed-1),tall,2);
      ctx.fill();
    }
    ctx.globalAlpha=1;
  }
  const width=(level:number)=>1.5+Math.min(10,Math.max(5,step*.72))*level;
  for (let i=0;i<song.notes.length;i++) {
    const note=song.notes[i];
    if (note.start > time+6) break;
    if (note.end <= time-2) continue;
    // Leave a six-pixel break on repeats, preserving at least half of short notes.
    const previous=song.notes[i-1], next=song.notes[i+1];
    const inset=(rest:number)=>Math.min((note.end-note.start)/4,Math.max(0,3/speed-rest/2));
    const left=previous?.pitch===note.pitch ? inset(note.start-previous.end) : 0;
    const right=next?.pitch===note.pitch ? inset(next.start-note.end) : 0;
    const start=Math.max(note.start+left,time-2), end=Math.min(note.end-right,time+6);
    if (end<=start) continue;
    const count=Math.max(1,Math.ceil((end-start)*120));
    const line=new Path2D();
    ctx.beginPath();
    for(let j=0;j<=count;j++) {
      const t=start+(end-start)*j/count, py=y(song.pitchAt(t,i)+shift);
      line.lineTo(x(t),py);
      ctx.lineTo(x(t),py-width(run.gainAt(t,i)));
    }
    for(let j=count;j>=0;j--) {
      const t=start+(end-start)*j/count;
      ctx.lineTo(x(t),y(song.pitchAt(t,i)+shift)+width(run.gainAt(t,i)));
    }
    ctx.fillStyle=gradient.paint;
    ctx.globalAlpha=i===active ? .72 : .48;
    ctx.fill();
    ctx.globalAlpha=1;
    ctx.lineJoin='round';
    ctx.lineWidth=i===active ? 2 : 1;
    ctx.strokeStyle=gradient.paint;
    ctx.stroke(line);
  }
  for (const boundary of [run.loop?.start,run.loop?.end]) {
    if (boundary!==undefined) {
      ctx.fillStyle='#fcd780';
      ctx.fillRect(x(boundary),0,2,h);
    }
  }
  if (live?.trace?.length) {
    ctx.beginPath();
    let connected=false,px=0,prev=0;
    ctx.strokeStyle='#ffcc78';
    // Only the visible stretch; while playing, nothing past the playhead (an earlier pass of a loop).
    const first=Math.max(0,Math.floor((time-(now-38)/speed)*100)-live.start-1);
    const last=Math.min(live.trace.length,Math.ceil((time+(w-now)/speed)*100)-live.start+1);
    for (let j=first;j<last;j++) {
      const t=(live.start+j)/100;
      if(t>time && run.state==='Playing') break;
      const cents=live.trace[j];
      if(cents===-1) {connected=false;continue;}
      const py=Math.max(22,Math.min(h-10,y(cents/100)));
      if(connected){
        ctx.beginPath();
        ctx.moveTo(px,prev);
        ctx.lineTo(x(t),py);
        ctx.lineWidth=width(live.levels[j]/100);
        ctx.stroke();
      }
      px=x(t);
      prev=py;
      connected=true;
    }
  }
  for (const s of history) {
    if (s.time<time-2 || s.time>time+(review===undefined?0:6)) continue;
    if (colors[s.status]) {
      ctx.fillStyle = colors[s.status];
      ctx.fillRect(x(s.time),y(s.target)+3,3,2);
    }
    if (s.sounding) {
      ctx.fillStyle = '#ffdb99';
      ctx.fillRect(x(s.time),y(s.actual)-1,2,2);
    }
  }
  ctx.fillStyle = accent;
  ctx.fillRect(now-1,17,2,h);
  ctx.fillText('NOW',now-10,13);
  const actual = review===undefined?midi(hz)-run.tuning:NaN;
  if (Number.isFinite(actual)) {
    const py = y(actual);
    ctx.beginPath();
    const quiet=gain<=.005;
    ctx.arc(now,Math.max(22,Math.min(h-10,py)),quiet?4:width(gain),0,2*Math.PI);
    ctx.fillStyle = '#ffcc78';
    if(!quiet)ctx.fill();
    ctx.strokeStyle = quiet?'#ffcc78':'#091522';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (py<22 || py>h-10) ctx.fillText(py<22?'↑':'↓',now+10,py<22?26:h-6);
  }
  ctx.restore();
  const target = active < 0 ? NaN : song.pitchAt(time,active)+shift;
  const error = last?.index === active && run.state === 'Playing' ? last.error : NaN;
  const direction = Number.isFinite(error) ? (Math.abs(error)<=25 ? ' · '+Math.round(error)+'¢' : error>0 ? ' · ↓ lower +' + Math.round(error)+'¢' : ' · ↑ raise '+Math.round(error)+'¢') : '';
  return {target, actual, error, active, color:active<0?'transparent':colorAt(target), text: (active<0?'—':guideName(target,run,mode))+' · '+(review!==undefined?'Review':status)+direction};
}
