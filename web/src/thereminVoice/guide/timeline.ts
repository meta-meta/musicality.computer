import {contour, deviation, expression, expressive, prepare} from './expression.ts';
import {parseDocument} from 'yaml';

type Row = Record<string, unknown>;
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected a USTX mapping.');
  return value as Row;
}
function rows(value: unknown, field: string) {
  if (!Array.isArray(value)) throw Error('Expected a list in ' + field);
  return value.map(row);
}
function number(value: unknown, field: string, min = 0, integer = true) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || (integer && !Number.isSafeInteger(value)))
    throw Error('Invalid ' + field + ' (minimum ' + min + ').');
  return value;
}

export type Note = {start: number; end: number; pitch: number; lyric: unknown; expression: ReturnType<typeof expression>; joined:boolean};
/** bpm: the piece's reference tempo in beats per minute, averaged across its tempo map. A beat is a quarter note, or a
 * dotted quarter in 6/8, 9/8 and 12/8. beats: the time of each beat, as a metronome would click them, to just past the end. */
export type Timeline = {duration: number; low: number; high: number; notes: Note[]; authored:boolean; bpm:number; beats:()=>number[]; pitchAt:(time:number,index?:number)=>number};

function parseProject(text:string):unknown {
  // Long bundled scores are JSON, a subset of YAML. Flow YAML still uses the full parser.
  if (text.startsWith('{')) {
    try {return JSON.parse(text);} catch { /* continue with YAML */ }
  }
  const doc=parseDocument(text);
  const issue=doc.errors[0]??doc.warnings[0];
  if (issue) throw Error(issue.message);
  return doc.toJS({maxAliasCount:0});
}

export function loadUstx(text: string) {
  if (text.length > 4000000) throw Error('Choose a melody project under 4 MB.');
  const root = row(parseProject(text));
  if (root.ustx_version !== undefined && !(Number(root.ustx_version) >= .6))
    throw Error('Choose a USTX 0.6 or newer project.');
  const resolution = number(root.resolution === undefined ? 480 : root.resolution, 'resolution', 1);
  const changes = root.tempos === undefined ? [{position: 0, bpm: root.bpm}] : rows(root.tempos, 'tempos');
  const tempos = changes.map(t => ({
    tick: number(t.position, 'tempo position'), rate: 60 / number(t.bpm, 'BPM', Number.EPSILON, false) / resolution, time: 0
  })).sort((a,b) => a.tick - b.tick);
  if (tempos[0]?.tick !== 0) throw Error('Supply a tempo at tick zero.');
  for (let i = 1; i < tempos.length; i++) {
    const prev = tempos[i-1], next = tempos[i];
    if (prev.tick === next.tick) throw Error('Duplicate tempo position.');
    next.time = prev.time + (next.tick - prev.tick) * prev.rate;
  }
  function seconds(tick: number) {
    const t = tempos[indexAt(tempos, tick, tempo => tempo.tick)];
    const result = t.time + (tick - t.tick) * t.rate;
    if (!Number.isSafeInteger(tick) || !Number.isFinite(result)) throw Error('Check project timing and resolution.');
    return result;
  }
  function ticks(time:number) {
    const t=tempos[Math.max(0,indexAt(tempos,time,tempo=>tempo.time))];
    return t.tick+(time-t.time)/t.rate;
  }
  const tracks = rows(root.tracks, 'tracks').map((track, id) => ({
    name: String(track.track_name || track.name || 'Track ' + (id+1)), id, parts: [] as Row[]
  }));
  for (const part of rows(root.voice_parts, 'voice_parts')) {
    const track = tracks[number(part.track_no, 'track_no')];
    if (!track) throw Error('Voice part references a missing track.');
    track.parts.push(part);
  }
  const choices = tracks.filter(t => t.parts.some(p => Array.isArray(p.notes) && p.notes.length));
  if (!choices.length) throw Error('No melody found. Choose a USTX with nonempty voice parts.');
  function compile(id = choices[0].id, phrase = false): Timeline {
    const notes: Note[] = [];
    let duration = 0, low = Infinity, high = -Infinity, lastTick = 0;
    for (const part of tracks[id].parts) {
      const offset = number(part.position, 'part position');
      const curve = deviation(part,offset);
      if (part.duration !== undefined) duration = Math.max(duration, seconds(offset + number(part.duration, 'part duration')));
      for (const note of rows(part.notes, 'notes')) {
        const tick = offset + number(note.position, 'note position');
        const endTick = tick + number(note.duration, 'note duration', 1);
        lastTick = Math.max(lastTick, endTick);
        const start = seconds(tick), end = seconds(endTick);
        const pitch = number(note.tone, 'tone');
        if (pitch > 127 || !(end > start)) throw Error('Check note duration and MIDI tone (0–127).');
        low = Math.min(low, pitch);
        high = Math.max(high, pitch);
        duration = Math.max(duration, end);
        notes.push({start, end, pitch, lyric: note.lyric, joined:false,
          expression:expression(note,part,tick,endTick,start,ticks,curve)});
      }
    }
    notes.sort((a,b) => a.start - b.start);
    if (!notes.length) throw Error('Select a nonempty track.');
    if (notes.some((n,i) => i && n.start < notes[i-1].end)) throw Error('Overlapping notes. Select a monophonic track.');
    const authored=notes.some(expressive);
    prepare(notes,phrase && !authored,ticks);
    // Average over the whole project, so a rubato piece's reference tempo is its overall pace.
    const grid=beatGrid(root.time_signatures,resolution);
    const bpm=60*lastTick/grid.beat/seconds(lastTick);
    const song:Timeline={duration,low,high,notes,authored,bpm,
      beats:()=>grid.until(Math.ceil(ticks(duration))).map(seconds),
      pitchAt(time,index=evaluate(song,time)) {
        return index<0 ? NaN : contour(notes,index,time,ticks);
      }};
    notes.forEach((note,i)=>{
      const prev=notes[i-1];
      note.joined=!!prev && prev.end===note.start &&
        Math.abs(song.pitchAt(note.start,i)-song.pitchAt(note.start-1e-7,i-1))<.01;
      if (!authored && !phrase) return;
      // Include excursions in the display range without unbounded work on long imports.
      const count=Math.min(2048,Math.ceil((note.end-note.start)*200));
      for(let j=0;j<=count;j++){
        const pitch=song.pitchAt(note.start+(note.end-note.start)*j/count,i);
        song.low=Math.min(song.low,Math.floor(pitch+1e-7));
        song.high=Math.max(song.high,Math.ceil(pitch-1e-7));
      }
    });
    return song;
  }
  return {choices, compile, version: root.ustx_version, meter: root.time_signatures};
}

// Beats restart at each bar where the meter changes. An opening bar that is not a whole number of beats is an upbeat,
// so its beats are counted back from the bar line after it.
function beatGrid(value:unknown,resolution:number) {
  const meters=(Array.isArray(value)?value as Row[]:[]).map(m=>({bar:Number(m?.bar_position),count:Number(m?.beat_per_bar),unit:Number(m?.beat_unit)}))
    .filter(m=>m.bar>=0 && m.count>0 && m.unit>0).sort((a,b)=>a.bar-b.bar);
  if (meters[0]?.bar!==0) meters.unshift({bar:0,count:4,unit:4});
  const compound=meters[0].unit===8 && meters[0].count>3 && meters[0].count%3===0;
  const beat=Math.round(resolution*(compound?1.5:1));
  return {beat,until(end:number) {
    const result:number[]=[];
    let start=0;
    for (let i=0;i<meters.length && start<=end;i++) {
      const {bar,count,unit}=meters[i], length=Math.round(count*4/unit*resolution), next=meters[i+1];
      const stop=next?start+(next.bar-bar)*length:Infinity;
      const first=start+(i===0 && next?.bar===1 ? length%beat : 0);
      // One beat past the end, so the last one has a length.
      for (let t=first;t<stop && (t<=end || result[result.length-1]<=end) && result.length<5000;t+=beat) result.push(t);
      start=stop;
    }
    return result;
  }};
}

function indexAt<T>(items: T[], time: number, start: (item: T) => number) {
  let a = 0, b = items.length;
  while (a < b) {
    const mid = (a+b) >>> 1;
    if (start(items[mid]) <= time) a = mid+1;
    else b = mid;
  }
  return a-1;
}
export function evaluate(song: Timeline, time: number) {
  const i = indexAt(song.notes, time, n => n.start);
  return i >= 0 && time < song.notes[i].end ? i : -1;
}
