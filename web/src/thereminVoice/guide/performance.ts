import {dynamics} from './dynamics.ts';
import {defaultKeyboard,home,spelling,tuningShift,type Keyboard} from './keyboard.ts';
import {evaluate, type Timeline} from './timeline.ts';

/** The guide plays from 1/16 to 4 times a piece's own timing; Unity's guide accepts the same range. */
export const SPEED_MIN=1/16, SPEED_MAX=4;
/** The furthest the guide transposes a piece, in semitones either way: two octaves. */
export const TRANSPOSE_MAX=24;

export const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const grade = (cents: number) => cents <= 25 ? 'Perfect' : cents <= 50 ? 'Good' : cents <= 100 ? 'Okay' : 'Miss';
export type Sample = {time: number; index: number; target: number; actual: number; sounding: boolean; error: number; status: string};

// Shape the demonstration only. The voice's master gain smooths these frame updates.
export function repeatGain(song:Timeline,index:number,time:number,speed:number) {
  const note=song.notes[index];
  if (!note) return 1;
  const prev=song.notes[index-1], next=song.notes[index+1];
  const half=(note.end-note.start)/2;
  let phase=1;
  if (prev?.pitch===note.pitch && prev.end===note.start)
    phase=Math.min(phase,(time-note.start)/Math.min(half,.035*speed));
  if (next?.pitch===note.pitch && next.start===note.end)
    phase=Math.min(phase,(note.end-time)/Math.min(half,.065*speed));
  return phase===1 ? 1 : 1-.32*(1+Math.cos(Math.PI*phase));
}

export class Performance {
  history: Sample[] = [];
  gate = false;
  state: 'Playing' | 'Paused' | 'Stopped' | 'Complete' = 'Stopped';
  time = 0;
  private anchor = 0;
  get audioStart() {return this.anchor;}
  speed = 1;
  loop?: {start:number; end:number};
  autoRetry = false;
  retry?: {start:number; end:number; attempt:number};
  trace:Sample[]=[];
  private missedSince?:number;
  private nextCheck=0;
  private failedRetry=false;

  setSpeed(speed:number, now:number) {
    this.tick(now);
    this.speed=Math.max(SPEED_MIN,Math.min(SPEED_MAX,speed));
    this.anchor=now-this.time/this.speed;
  }
  private jump(time:number,now:number) {
    this.time=time;
    this.anchor=now-time/this.speed;
    this.last=now;
    this.window=[];
    this.history=[];
    this.gate=false;
    this.missedSince=undefined;
  }
  private retryPhrase(now:number) {
    const section=this.retry;
    const start=section?.start ?? Math.max(0,this.time-2.5);
    const end=section?.end ?? Math.min(this.song.duration,this.time+1);
    this.failedRetry=false;
    this.retry={start,end,attempt:(section?.attempt??0)+1};
    this.jump(start,now);
  }
  private last = 0;
  private window: Sample[] = [];
  song: Timeline;
  shift: number;
  names:string[];
  home:number;
  private keyboard:Keyboard;
  readonly tuning:number;
  readonly gainAt:ReturnType<typeof dynamics>;
  constructor(song: Timeline, shift = 0, keyboard:Keyboard=defaultKeyboard) {
    this.song=song;
    this.shift=shift;
    this.keyboard=keyboard;
    this.home=home({...keyboard,shift});
    this.names=spelling({...keyboard,shift});
    this.tuning=tuningShift(keyboard.a4);
    this.gainAt=dynamics(song,keyboard.song);
  }

  /** Moves the piece to another key where it is, playing or not. What was played moves too, so it still compares with the guide. */
  transpose(shift:number) {
    const by=shift-this.shift;
    if (!by) return;
    this.shift=shift;
    this.home=home({...this.keyboard,shift});
    this.names=spelling({...this.keyboard,shift});
    const moved=(samples:Sample[])=>samples.map(s=>({...s,target:s.target+by,actual:s.actual+by}));
    this.history=moved(this.history);
    this.trace=moved(this.trace);
  }

  seek(time: number, now: number) {
    this.time = Math.max(0, Math.min(time, this.song.duration));
    this.jump(this.time,now);
    this.retry=undefined;
    this.nextCheck=0;
    if (this.time === this.song.duration) this.state = 'Complete';
    else if (this.state === 'Complete' || this.state === 'Stopped') this.state = 'Paused';
  }
  play(now: number) {
    if (this.state === 'Complete') this.seek(0, now);
    if (this.loop && (this.time<this.loop.start || this.time>=this.loop.end)) this.seek(this.loop.start,now);
    this.anchor = now - this.time/this.speed;
    this.last = now;
    this.state = 'Playing';
  }
  restart(now: number) { this.trace=[]; this.seek(this.loop?.start ?? 0, now); this.play(now); }
  stop() { this.seek(0, 0); this.state = 'Stopped'; }
  pause(now: number) {
    this.tick(now);
    if (this.state === 'Playing') this.state = 'Paused';
    this.window = [];
    this.gate = false;
  }
  tick(now: number) {
    if (this.state !== 'Playing') return;
    if (now < this.last) { this.seek(this.time, now); this.state = 'Paused'; return; }
    this.last = now;
    this.time = Math.max(0,(now-this.anchor)*this.speed);
    if (this.loop && this.time<this.loop.start) this.jump(this.loop.start,now);
    if (this.loop && this.time>=this.loop.end) {
      const {start,end}=this.loop;
      this.jump(start+(this.time-end)%(end-start),now);
    }
    if (this.retry && this.time>=this.retry.end) {
      if (this.autoRetry && this.retry.attempt<2 && this.failedRetry) this.retryPhrase(now);
      else {
        this.nextCheck=this.time+1;
        this.retry=undefined;
        this.missedSince=undefined;
      }
    }
    if (this.time >= this.song.duration) { this.time=this.song.duration; this.state='Complete'; }
  }
  sample(now: number, hz: number, amp: number, open = .01, close = .005) {
    this.tick(now);
    const time = this.time, prev = this.history[this.history.length-1];
    if (this.state !== 'Playing' || (prev && time - prev.time < this.speed/60)) return;
    const index = evaluate(this.song, time), note = this.song.notes[index];
    const actual = midi(hz)-this.tuning, target = this.song.pitchAt(time,index) + this.shift;
    const valid = Number.isFinite(actual) && Number.isFinite(amp);
    this.gate = valid && amp >= (this.gate ? close : open);
    const error = this.gate ? (actual-target)*100 : NaN;
    const grace = note && time-note.start < Math.min(.12, (note.end-note.start)*.25)
      && !note.joined;
    const sample = {time, index, actual, target, sounding: this.gate, error, status:
      !valid ? 'Unavailable' : !note ? 'Rest' : !this.gate ? 'No input' : grace ? 'Transition' : ''};
    if (sample.status || index !== prev?.index) this.window = [];
    if (!sample.status) {
      this.window.push(sample);
      while (this.window[0].time < time-.12*this.speed) this.window.shift();
      const errors = this.window.map(s => Math.abs(s.error)).sort((a,b) => a-b);
      sample.status = grade((errors[Math.floor(errors.length/2)] + errors[Math.floor((errors.length-1)/2)])/2);
    }
    this.history.push(sample);
    if (this.trace.length>=36000) this.trace.splice(0,3000);
    this.trace.push(sample);
    if (sample.status==='Miss') {
      this.missedSince??=time;
      if (this.retry && time-this.missedSince>=.35*this.speed) this.failedRetry=true;
    }
    else this.missedSince=undefined;
    if (this.autoRetry && !this.loop && !this.retry && time>=this.nextCheck &&
        this.missedSince!==undefined && time-this.missedSince>=.35*this.speed) {
      this.retryPhrase(now);
      return;
    }
    while (this.history[0].time < time-2) this.history.shift();
  }
}
