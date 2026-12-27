// Writes four traditional and public-domain tunes as plain USTX guides, from the lists below. Then run
// beginner-phrasing.mjs, which adds the slides and vibrato, and build-guide-midi.mjs for the accompaniment.
// Written from the well-known melodies, not converted from an edition.
import {readFile,writeFile} from 'node:fs/promises';

// One entry a note: name, octave and beats. Bars are for reading. '/' takes a breath: a quarter beat off the note before.
const tunes={
  'Ode to Joy':{meter:4,bpm:84,lead:4,tune:`
    F#4:1 F#4:1 G4:1 A4:1 | A4:1 G4:1 F#4:1 E4:1 | D4:1 D4:1 E4:1 F#4:1 | F#4:1.5 E4:.5 E4:2 /
    F#4:1 F#4:1 G4:1 A4:1 | A4:1 G4:1 F#4:1 E4:1 | D4:1 D4:1 E4:1 F#4:1 | E4:1.5 D4:.5 D4:2 /
    E4:1 E4:1 F#4:1 D4:1 | E4:1 F#4:.5 G4:.5 F#4:1 D4:1 | E4:1 F#4:.5 G4:.5 F#4:1 E4:1 | D4:1 E4:1 A3:2 /
    F#4:1 F#4:1 G4:1 A4:1 | A4:1 G4:1 F#4:1 E4:1 | D4:1 D4:1 E4:1 F#4:1 | E4:1.5 D4:.5 D4:4`},
  "Brahms' Lullaby":{meter:3,bpm:72,lead:2,tune:`
    G4:.5 G4:.5 | Bb4:1.5 G4:.5 G4:1 | Bb4:2 / G4:.5 Bb4:.5 | Eb5:1 D5:1.5 C5:.5 | C5:1 Bb4:1 /
    F4:.5 G4:.5 | Ab4:1.5 F4:.5 F4:.5 G4:.5 | Ab4:2 / F4:.5 Ab4:.5 | D5:.5 C5:.5 Bb4:1 D5:1 | Eb5:2 /
    Eb4:.5 Eb4:.5 | Eb5:2 C5:.5 Ab4:.5 | Bb4:2 G4:.5 Eb4:.5 | Ab4:1 Bb4:1 C5:1 | Bb4:2 /
    Eb4:.5 Eb4:.5 | Eb5:2 C5:.5 Ab4:.5 | Bb4:2 G4:.5 Eb4:.5 | Ab4:1 G4:1 F4:1 | Eb4:3`},
  'Greensleeves':{meter:3,bpm:96,lead:2,tune:`
    E4:1 | G4:2 A4:1 | B4:1.5 C#5:.5 B4:1 | A4:2 F#4:1 | D4:1.5 E4:.5 F#4:1 |
    G4:2 E4:1 | E4:1.5 D#4:.5 E4:1 | F#4:2 D#4:1 | B3:2 /
    E4:1 | G4:2 A4:1 | B4:1.5 C#5:.5 B4:1 | A4:2 F#4:1 | D4:1.5 E4:.5 F#4:1 |
    G4:1.5 F#4:.5 E4:1 | D#4:1.5 C#4:.5 D#4:1 | E4:6 /
    | D5:3 | D5:1.5 C#5:.5 B4:1 | A4:2 F#4:1 | D4:1.5 E4:.5 F#4:1 |
    G4:2 E4:1 | E4:1.5 D#4:.5 E4:1 | F#4:2 D#4:1 | B3:3 /
    | D5:3 | D5:1.5 C#5:.5 B4:1 | A4:2 F#4:1 | D4:1.5 E4:.5 F#4:1 |
    G4:1.5 F#4:.5 E4:1 | D#4:1.5 C#4:.5 D#4:1 | E4:6`},
  // The theme of the slow movement, without the orchestra's middle section.
  'Largo (New World)':{meter:4,bpm:50,lead:4,tune:`
    F4:.75 Ab4:.25 Ab4:1 F4:.75 Eb4:.25 Db4:1 | Eb4:.75 F4:.25 Ab4:.75 F4:.25 Eb4:2 /
    F4:.75 Ab4:.25 Ab4:1 F4:.75 Eb4:.25 Db4:1 | Eb4:.75 F4:.25 Eb4:.75 Db4:.25 Db4:2 /
    Bb4:.75 Db5:.25 Db5:1 C5:.75 Ab4:.25 Bb4:1 | Bb4:.75 Db5:.25 C5:.75 Ab4:.25 Bb4:2 /
    Bb4:.75 Db5:.25 Db5:1 C5:.75 Ab4:.25 Bb4:1 | Bb4:.75 Db5:.25 C5:.75 Ab4:.25 Bb4:2 /
    F4:.75 Ab4:.25 Ab4:1 F4:.75 Eb4:.25 Db4:1 | Eb4:.75 F4:.25 Ab4:.75 F4:.25 Eb4:2 /
    F4:.75 Ab4:.25 Ab4:1 Db5:.75 Eb5:.25 F5:1 | Eb5:.75 Db5:.25 Eb5:.75 Bb4:.25 Db5:4`},
};
const steps={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const tone=name=>{
  const [,letter,sign,octave]=/^([A-G])([#b]?)(\d)$/.exec(name);
  return 12*(+octave+1)+steps[letter]+(sign==='#'?1:sign==='b'?-1:0);
};
const template=await readFile(new URL('../src/thereminVoice/guide/Amazing Grace.ustx',import.meta.url),'utf8');
const header=template.slice(0,template.indexOf('  - position: 960')), note=/ {4}phoneme_expressions: \[\]\n {4}phoneme_overrides: \[\]\n/.exec(template)[0];

for (const [name,{meter,bpm,lead,tune}] of Object.entries(tunes)) {
  const notes=[];
  let beat=lead;
  // Bar lines must fall on whole bars: a wrong length shows here rather than in the guide.
  for (const word of tune.trim().split(/\s+/)) {
    if (word==='|') {if (beat%meter) throw Error(`${name}: bar line at beat ${beat}`);}
    else if (word==='/') notes.at(-1).length-=.25;
    else {
      const [pitch,length]=word.split(':');
      notes.push({beat,length:+length,tone:tone(pitch)});
      beat+=+length;
    }
  }
  const quoted=JSON.stringify(name);
  const end=(beat+1)*480;
  const text=header.replace(/^name: .*/m,'name: '+quoted).replace(/^- name: .*/m,'- name: '+quoted)
    .replace(/bpm: \d+/g,'bpm: '+bpm).replace(/beat_per_bar: \d+/g,'beat_per_bar: '+meter)
    .replace(/(position: 0\n {2}duration: )\d+/,'$1'+end)
    +notes.map(n=>`  - position: ${n.beat*480}\n    duration: ${n.length*480}\n    tone: ${n.tone}\n    lyric: a\n    pitch:\n      data: []\n      snap_first: true\n    vibrato:\n`
      +'      length: 0\n      period: 190\n      depth: 24\n      in: 35\n      out: 20\n      shift: 0\n      drift: 0\n      vol_link: 0\n'+note).join('')
    +'  curves: []\nwave_parts: []\n';
  await writeFile(new URL('../src/thereminVoice/guide/'+name+'.ustx',import.meta.url),text);
  console.log(name,notes.length,'notes',end,'ticks; leaps',notes.flatMap((n,i)=>{
    const p=notes[i-1];return p && p.beat+p.length===n.beat && Math.abs(n.tone-p.tone)>=5?[`${n.beat*480}(${n.tone-p.tone})`]:[];}).join(' '));
}
