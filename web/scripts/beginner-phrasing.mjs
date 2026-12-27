// Writes theremin phrasing into the beginner guides: slides between joined notes and vibrato on held ones.
// Run from web/ after changing it, then run the guide tests. Our interpretation, not taken from a recording.
//
// Every slide leaves late and lands on the beat, so the melody meets the piano in tune. Wider steps take longer.
// The leaps listed here, by the tick they land on, are the expressive ones and slide for longer. Repeated notes and
// notes after a breath start clean, as the volume hand would shape them.
import {readFile,writeFile} from 'node:fs/promises';

const leaps={
  'Happy Birthday':[2400,5280,7200],
  'Amazing Grace':[1440,7200,10080,12960,18720],
  'Danny Boy':[3120,10800,24960,26640,29040],
  'Ode to Joy':[24000],
  "Brahms' Lullaby":[4320,12960,18720],
  'Greensleeves':[],
  'Largo (New World)':[22080],
};
const HELD=850;

for (const [name,featured] of Object.entries(leaps)) {
  const url=new URL('../src/thereminVoice/guide/'+name+'.ustx',import.meta.url);
  const text=await readFile(url,'utf8');
  const ms=60000/Number(/^bpm: ([\d.]+)/m.exec(text)[1])/480;
  const pattern=/ {2}- position: (\d+)\n {4}duration: (\d+)\n {4}tone: (\d+)\n {4}lyric: a\n {4}pitch:\n {6}data: .*\n([^]*?) {6}length: \d+\n {6}period: \d+\n {6}depth: \d+\n {6}in: \d+\n {6}out: \d+\n/g;
  const notes=[...text.matchAll(pattern)].map(m=>({start:+m[1],length:+m[2],tone:+m[3]}));
  if (notes.length!==(text.match(/^ {2}- position: /gm)??[]).length) throw Error('Unexpected note layout in '+name);
  for (const tick of featured) if (!notes.some(n=>n.start===tick)) throw Error(name+' has no note at '+tick);
  const lead=notes.map((n,i)=>{
    const prev=notes[i-1];
    if (!prev || prev.start+prev.length!==n.start || prev.tone===n.tone) return 0;
    const gap=Math.abs(n.tone-prev.tone), span=prev.length*ms;
    return Math.round(featured.includes(n.start) ? Math.min(180+35*gap,span*.65) : Math.min(90+22*gap,span*.38));
  });
  let i=0;
  const result=text.replace(pattern,(_,start,length,tone,middle)=>{
    const n=notes[i], glide=lead[i], next=lead[i+1]??0, rise=glide && (notes[i-1].tone-n.tone)*10;
    i++;
    const span=n.length*ms, held=span>=HELD;
    // Vibrato waits, then fades out before the next slide leaves.
    const out=Math.min(65,Math.max(20,Math.ceil(100*next/(span*.6))));
    return `  - position: ${start}\n    duration: ${length}\n    tone: ${tone}\n    lyric: a\n    pitch:\n      data: ${
      glide ? `[{x: ${-glide}, y: ${rise}, shape: io}, {x: 0, y: 0, shape: io}]` : '[]'}\n${middle}      length: ${
      held?60:0}\n      period: 190\n      depth: ${span>1800?30:24}\n      in: 35\n      out: ${held?out:20}\n`;
  }).replace(/Pitch curves and phoneme timing are intentionally left\s+unauthored\./,'Slides and vibrato are written by\n  scripts/beginner-phrasing.mjs.');
  await writeFile(url,result);
  console.log(name+': '+lead.filter(Boolean).length+' slides, '+notes.filter(n=>n.length*ms>=HELD).length+' held notes');
}
