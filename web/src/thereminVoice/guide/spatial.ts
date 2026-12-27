import {dynamics} from './dynamics.ts';
import {loadUstx} from './timeline.ts';

// Compact 100 Hz target stream in cents above MIDI zero. -1 marks a rest.
export function spatialGuide(text:string, speed:number, transpose:number, name='') {
  const song=loadUstx(text).compile();
  if (song.duration>420 || song.low+transpose<0 || song.high+transpose>127)
    throw Error('Choose a shorter melody or another octave.');
  const cents=Array.from({length:Math.ceil(song.duration*100)},(_,i)=>{
    const pitch=song.pitchAt(i/100);
    return Number.isFinite(pitch)?Math.round((pitch+transpose)*100):-1;
  });
  // Only cut the drawn line. Leave the sampled performance and piano clock intact.
  const breaks:number[]=[];
  song.notes.forEach((note,i)=>{
    const prev=song.notes[i-1];
    if (!prev || note.pitch!==prev.pitch || note.start-prev.end>=.08) return;
    const width=Math.min(.04,(prev.end-prev.start)/4,(note.end-note.start)/4);
    for(let j=Math.ceil((prev.end-width)*100);j<(note.start+width)*100;j++) breaks.push(j);
  });
  const gainAt=dynamics(song,name);
  const gains=cents.map((_,i)=>Math.round(100*gainAt(i/100)));
  // For the headset's metronome, which keeps time with the piece.
  const beats=song.beats().map(t=>+t.toFixed(5));
  return JSON.stringify({speed,cents,breaks,gains,beats});
}
