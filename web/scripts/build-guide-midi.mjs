// Original accompaniments. Positions are quarter notes from the start of each USTX,
// including its pickup. Chord changes can fall between barlines.
import {writeMidi} from 'midi-file';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {studies,arrange} from './classical-piano.mjs';
import {parse} from 'yaml';

const arrangements = {
  ...Object.fromEntries(Object.keys(studies).map(name=>[name,[]])),
  'Night Signal':['space','2:Dm 6:A7 7:Dm 10:F 14:Bb 15:Dm'],
  'Orbital Drift':['space','2:Em 6:B7 7:Am 11:C 14:Am 16:B7 18:Em 22:G 26:D7 28:C 29:B7 30:Em'],
  'Last Transmission':['space','2:Cm 4:D7 6:Cm 7:Db 8:Ab 12:Ab 14:Db 19:Ab 22:Bb 24:Db 26:Cm'],
  'Happy Birthday':['waltz','2:A7 3:D 6:A7 9:A7 12:D 15:D 18:G 21:G 24:D 26:A7 27:D'],
  'Amazing Grace':['waltz','2:D7 3:G 6:G 9:C 12:G 15:G 18:Em 21:D7 27:G 30:G 33:C 36:G 39:G 42:D7 45:G'],
  'Danny Boy':['ballad','2.5:G 4:C 8:F 12:C 16:G7 20:C 24:F 28:C 30:G7 32:C 36:F 40:C 44:F 46:C 48:G7 52:C 54:F 56:C 60:Am 62:G7 64:C'],
  'Ode to Joy':['ballad','0:D 4:D 8:A7 12:D 16:D 18:A7 20:D 24:A7 28:Bm 32:A7 34:D 36:A7 38:D 40:A7 42:D 44:A7 46:Bm 48:D 49:E7 50:A7 52:D 56:A7 60:Bm 64:A7 66:D'],
  "Brahms' Lullaby":['waltz','0:Eb 3:Eb 6:Eb 9:Eb 12:Eb 15:Bb7 18:Bb7 21:Bb7 24:Eb 27:Ab 30:Eb 33:Bb7 36:Eb 39:Ab 42:Eb 45:Bb7 48:Eb'],
  'Greensleeves':['waltz','0:Em 3:Em 6:G 9:D 12:D 15:Em 18:Am 21:B7 24:B7 27:Em 30:G 33:D 36:D 39:Em 42:B7 45:Em 48:Em 51:G 54:G 57:D 60:D 63:Em 66:Am 69:B7 72:B7 75:G 78:G 81:D 84:D 87:Em 90:B7 93:Em'],
  'Largo (New World)':['ballad','0:Db 4:Db 8:Db 10:Ab7 12:Db 16:Ab7 18:Db 20:Gb 22:Fm 23:Bbm 24:Gb 25:Fm 26:Bbm 28:Gb 30:Fm 31:Bbm 32:Gb 33:Fm 34:Bbm 36:Db 40:Db 42:Ab7 44:Db 46:Bbm 48:Ebm 50:Db']
};
const root={C:36,Db:37,'C#':37,D:38,Eb:39,E:40,F:41,Gb:42,'F#':42,G:43,Ab:44,'G#':44,A:45,Bb:46,B:47};
function voicing(symbol){
  const [,key,kind]=symbol.match(/^([A-G][b#]?)(m|7)?$/);
  const bass=root[key];
  const chord=[0,kind==='m'?3:4,7,...(kind==='7'?[10]:[])]
    .map(n=>bass+n).map(p=>p<48?p+12:p).sort((a,b)=>a-b);
  return [bass,...chord];
}

// The sustain pedal, as a pianist changes it with the harmony: lifted just after each new bass note (or the
// next note, once it has been down four seconds) and pressed again at once, so the new notes are caught and
// the old ones let go. It also changes when a new note would clash with one that only the pedal still holds: a
// semitone away, or a whole tone when either is below middle C or two such pairs meet higher up. In a rest it
// comes up three quarters of a second after the last key. The Nocturne's edition marks its own; this is a rule
// of thumb, not a source; the Air, arranged from flute and guitar, has none.
const UNPEDALLED=new Set(['Air on the G String']);
const LIFT=.06, CATCH=.01, LONGEST=4, REST=.75;
function pedalling(events,end,chords) {
  const tempos=events.filter(e=>e.type==='setTempo').sort((a,b)=>a.tick-b.tick);
  const map=[];
  for (const {tick,microsecondsPerBeat} of tempos) {
    const last=map.at(-1);
    map.push({tick,rate:microsecondsPerBeat/480e6,seconds:last?last.seconds+(tick-last.tick)*last.rate:0});
  }
  const seconds=tick=>{const t=map.findLast(m=>m.tick<=tick);return t.seconds+(tick-t.tick)*t.rate;};
  const ticks=time=>{const t=map.findLast(m=>m.seconds<=time);return Math.min(end,Math.round(t.tick+(time-t.seconds)/t.rate));};
  const held=new Map(), notes=[];
  for (const e of [...events].sort((a,b)=>a.tick-b.tick)) {
    if (e.type==='noteOn') {
      const note={start:seconds(e.tick),pitch:e.noteNumber};
      notes.push(note);
      held.set(e.noteNumber,note);
    } else if (e.type==='noteOff') held.get(e.noteNumber).end=seconds(e.tick);
  }
  // Nothing lower is struck close by or, in the chord arrangements with their long basses, still held by its key.
  const isBass=n=>n.pitch<=55 && !notes.some(m=>m.pitch<n.pitch && (Math.abs(m.start-n.start)<.6
    || (chords && m.start<n.start && m.end>n.start+LIFT)));
  const bass=new Set(notes.filter(isBass).map(n=>n.start));
  const result=[], move=(time,value)=>result.push({tick:ticks(time),type:'controller',channel:0,controllerType:64,value});
  const clashes=start=>{
    const ringing=notes.filter(n=>n.start>=down && n.start<start && n.end<=start+LIFT);
    let weight=0;
    for (const n of notes) if (n.start===start) for (const r of ringing) {
      const gap=Math.abs(n.pitch-r.pitch);
      if (gap===1 || (gap===2 && Math.min(n.pitch,r.pitch)<60)) return true;
      if (gap===2) weight++;
    }
    return weight>1;
  };
  let down, released=0;
  for (const start of [...new Set(notes.map(n=>n.start))].sort((a,b)=>a-b)) {
    if (down===undefined) {move(start,127);down=start;}
    else if (start-released>REST) {move(released+REST,0);move(start,127);down=start;}
    else if (bass.has(start) || start-down>=LONGEST || clashes(start)) {move(start+LIFT,0);move(start+LIFT+CATCH,127);down=start;}
    for (const n of notes) if (n.start===start) released=Math.max(released,n.end);
  }
  move(released+REST,0);
  return result;
}

await mkdir('public/guide-midi',{recursive:true});
for (const [name,[style,changes]] of Object.entries(arrangements)) {
  const score=studies[name]?await arrange(name):null;
  const project=parse(await readFile('src/thereminVoice/guide/'+name+'.ustx','utf8')); // arrange has just written a score's.
  const part=project.voice_parts[0], end=score?score.duration/480:(part.position+part.duration)/480;
  const events=[];
  const add=(beat,type,values)=>events.push({tick:Math.round(beat*480),type,...values});
  add(0,'trackName',{text:name+' · Piano'});
  if (score?.credit) add(0,'text',{text:score.credit});
  add(0,'programChange',{channel:0,program:0});
  if (score) {
    for (const [tick,numerator,denominator] of score.meters)
      add(tick/480,'timeSignature',{numerator,denominator,metronome:denominator===8?36:24,thirtyseconds:8});
    for (const {position,us} of score.tempos) add(position/480,'setTempo',{microsecondsPerBeat:us});
    for(const {tick,length,pitch,velocity} of score.piano) {
      if(tick<0 || length<=0 || tick+length>score.duration) throw Error(name+' timing at '+tick);
      const note={channel:0,noteNumber:pitch};
      add(tick/480,'noteOn',{...note,velocity});
      add((tick+length)/480,'noteOff',{...note,velocity:0});
    }
  } else {
    add(0,'setTempo',{microsecondsPerBeat:Math.round(60000000/project.tempos[0].bpm)});
    const chords=changes.split(' ').map(s=>s.split(':'));
    chords.forEach(([beat,symbol],i)=>{
      const start=+beat, stop=+(chords[i+1]?.[0]??end), duration=stop-start;
      const [bass,...chord]=voicing(symbol);
      const key=(offset,n,length,velocity)=>{
        if (offset>=duration) return;
        const note={channel:0,noteNumber:n};
        add(start+offset,'noteOn',{...note,velocity});
        add(start+Math.min(duration,offset+length)-.025,'noteOff',{...note,velocity:0});
      };
      key(0,bass,Math.min(4,duration),62);
      if (i===chords.length-1) {
        chord.forEach((p,j)=>key(.05*(j+1),p,duration,53-j*3));
      } else if (style==='waltz') {
        for(let t=duration<=1?.1:1;t<duration;t++) chord.forEach((p,j)=>key(t,p,.8,51-j*3-(t%3===2?6:0)));
      } else if (style==='space') {
        chord.forEach((p,j)=>key(.08+j*.28,p,duration,47+j*3));
        if(duration>2) key(duration*.6,chord[0]+12,duration*.35,37);
      } else {
        const pattern=[1,0,2,1,0,1,2,1];
        for(let j=0;j*.5<duration;j++) key(j*.5,chord[pattern[j%pattern.length]],.92,j%2?42:51);
        if(chord.length===4) key(.1,chord[3],duration*.7,44);
      }
    });
  }
  if (!UNPEDALLED.has(name)) events.push(...pedalling(events,Math.round((end-.025)*480),!score)); // Up before the end, as the keys are.
  add(end,'endOfTrack',{});
  let last=0;
  const track=events.sort((a,b)=>a.tick-b.tick).map(({tick,...event})=>{
    const deltaTime=tick-last;
    last=tick;
    return {...event,deltaTime};
  });
  if (studies[name]) {
    const down=new Set();
    for (const event of track) {
      if(event.type==='noteOn') {
        if(down.has(event.noteNumber)) throw Error(name+' overlapping key '+event.noteNumber);
        down.add(event.noteNumber);
      }
      if(event.type==='noteOff') down.delete(event.noteNumber);
    }
    if(down.size) throw Error(name+' stuck key');
  }
  // The theremin's line is a second track, for anyone who saves the file: its notes without the slides and
  // vibrato. The guide itself plays only the first.
  const line=[{tick:0,type:'trackName',text:name+' · Theremin'},{tick:0,type:'programChange',channel:1,programNumber:40}];
  for (const {position,duration,tone} of part.notes) {
    const tick=part.position+position;
    line.push({tick:tick+duration,type:'noteOff',channel:1,noteNumber:tone,velocity:0},{tick,type:'noteOn',channel:1,noteNumber:tone,velocity:80});
  }
  const order=e=>e.type==='noteOn'?1:0; // A note is let go before the next starts.
  line.sort((a,b)=>a.tick-b.tick || order(a)-order(b));
  let at=0;
  const melody=line.map(({tick,...event})=>{const deltaTime=tick-at;at=tick;return {...event,deltaTime};});
  melody.push({deltaTime:0,type:'endOfTrack'});
  const midi=writeMidi({header:{format:1,numTracks:2,ticksPerBeat:480},tracks:[track,melody]});
  await writeFile('public/guide-midi/'+name+'.mid',Uint8Array.from(midi));
}
