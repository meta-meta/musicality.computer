import midi from 'midi-file';

/** up: when the key is let go, where the pedal holds the note on to a later end. */
export type PianoNote={start:number; end:number; pitch:number; velocity:number; up?:number};
type Sequence={name:string; notes:PianoNote[]};

export function readBacking(bytes:Uint8Array):Sequence[] {
  if (bytes.length>2000000) throw Error('Choose a MIDI file under 2 MB.');
  const {header,tracks}=midi.parseMidi(bytes);
  const ppq=header.ticksPerBeat;
  if (!ppq || header.format>1 || tracks.length!==header.numTracks)
    throw Error('Use a format 0 or 1 MIDI file with quarter-note timing.');
  const parts=tracks.map((track,i)=>{
    const title=track.find(e=>e.type==='trackName');
    const label=title?.type==='trackName'?title.text:undefined;
    return {name:(i+1)+' · '+(label||'Piano'),notes:[] as PianoNote[]};
  });
  // Merge tempo events from all tracks before integrating elapsed seconds.
  const events=tracks.flatMap((track,index)=>{
    let tick=0;
    return track.map(event=>{
      if (!Number.isSafeInteger(event.deltaTime) || event.deltaTime<0) throw Error('Invalid MIDI time.');
      tick+=event.deltaTime;
      return {index,tick,event};
    });
  }).sort((a,b)=>a.tick-b.tick);
  const held=new Map<number,PianoNote>();
  const sustain=new Set<number>();
  const pending=new Set<number>();
  let seconds=0, last=0, us=500000;
  function release(key:number){
    const note=held.get(key);
    if (note) note.end=seconds;
    pending.delete(key);
    held.delete(key);
  }
  for(const {event:e,tick,index} of events) {
    seconds+=(tick-last)*us/(ppq*1000000);
    last=tick;
    if (e.type==='setTempo') {
      if (!(e.microsecondsPerBeat>0)) throw Error('Invalid MIDI tempo.');
      us=e.microsecondsPerBeat;
    }
    if (!('channel' in e) || e.channel===9) continue;
    const channel=index*16+e.channel;
    if (e.type==='controller' && e.controllerType===64) {
      if (e.value>=64) sustain.add(channel);
      else {
        sustain.delete(channel);
        for(const key of pending) if (Math.floor(key/128)===channel) release(key);
      }
    }
    if (e.type!=='noteOn' && e.type!=='noteOff') continue;
    const key=channel*128+e.noteNumber;
    if (e.type==='noteOn' && e.velocity>0) {
      if (e.noteNumber>127 || e.velocity>127) throw Error('Invalid MIDI note or velocity.');
      release(key);
      const note={start:seconds,end:seconds,pitch:e.noteNumber,velocity:e.velocity};
      parts[index].notes.push(note);
      held.set(key,note);
    } else if (sustain.has(channel)) {
      const note=held.get(key);
      if (note && !pending.has(key)) note.up=seconds;
      pending.add(key);
    }
    else release(key);
  }
  for(const key of held.keys()) release(key);
  const choices=parts.map(p=>({...p,notes:p.notes.filter(n=>n.end>n.start)})).filter(p=>p.notes.length);
  if (!choices.length) throw Error('No playable notes. Choose a MIDI file with a pitched track.');
  return choices;
}

/** Notes a piano can sound at once, in the browser and the headset (Native/GuidePiano/Piano.cpp): room for the pedal. */
export const PIANO_VOICES=24;

// Reconstruct keys after transport jumps. A newer strike takes over the same piano key.
export class PianoCursor {
  private next=0;
  private last=-1;
  private active=new Map<number,PianoNote>();
  private notes:PianoNote[];
  constructor(notes:PianoNote[]) {this.notes=notes;}
  get nextChange() {
    let next=this.notes[this.next]?.start??Infinity;
    for(const note of this.active.values()) next=Math.min(next,note.end);
    return next;
  }
  at(time:number) {
    if (time<this.last) {this.next=0;this.active.clear();}
    this.last=time;
    while(this.next<this.notes.length && this.notes[this.next].start<=time){
      const note=this.notes[this.next++];
      this.active.set(note.pitch,note);
    }
    for(const [pitch,note] of this.active) if (time>=note.end) this.active.delete(pitch);
    return this.active;
  }
}

// Faust accepts absolute AudioContext times. Dispatch every boundary, even if
// several short notes fit between two display frames.
type Keys={
  keyOn(channel:number,pitch:number,velocity:number,time:number):void;
  keyOff(channel:number,pitch:number,velocity:number,time:number):void;
  allNotesOff(hard:boolean):void;
};
export class PianoSchedule {
  private cursor:PianoCursor;
  private output:Keys;
  private down=new Map<number,PianoNote>();
  private origin?:number;
  private speed=1;
  private shift=0;
  private limit=Infinity;
  constructor(notes:PianoNote[],output:Keys) {
    this.cursor=new PianoCursor(notes);
    this.output=output;
  }

  silence() {
    // Also cancels queued worklet messages, including notes not yet sounding.
    if (this.origin!==undefined) this.output.allNotesOff(false);
    this.down.clear();
    this.origin=undefined;
  }

  update(now:number,origin:number,speed:number,shift:number,limit:number) {
    const current=(now-origin)*speed;
    if (origin!==this.origin || speed!==this.speed || shift!==this.shift || limit!==this.limit) {
      this.silence();
      this.origin=origin;
      this.speed=speed;
      this.shift=shift;
      this.limit=limit;
      if (current<limit) this.sync(current,now);
    }
    if (current>=limit) {this.silence();return;}
    // Recover from a missed scheduling window without playing a burst of stale notes.
    if (this.cursor.nextChange<current) this.sync(current,now);
    const horizon=Math.min(limit,current+.12*speed);
    while (this.cursor.nextChange<horizon) {
      const time=this.cursor.nextChange;
      this.sync(time,origin+time/speed);
    }
  }

  private sync(time:number,when:number) {
    const active=this.cursor.at(time);
    for (const [pitch,note] of this.down) {
      if (active.get(Math.round(pitch-this.shift))!==note) {
        this.output.keyOff(0,pitch,0,when);
        this.down.delete(pitch);
      }
    }
    for(const [key,note] of active) {
      const pitch=key+this.shift;
      if (pitch<0 || pitch>127 || this.down.has(pitch)) continue;
      this.output.keyOn(0,pitch,note.velocity,when);
      this.down.set(pitch,note);
    }
  }
}
