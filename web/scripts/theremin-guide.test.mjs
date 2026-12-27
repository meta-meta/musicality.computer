import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadUstx, evaluate} from '../src/thereminVoice/guide/timeline.ts';
import {midi, grade, Performance, repeatGain} from '../src/thereminVoice/guide/performance.ts';

for (const [name,count,ticks,bpm,pickup,firstPitch] of [
  ['Happy Birthday',25,14400,84,960,69], ['Amazing Grace',35,24480,60,960,62], ['Danny Boy',90,32640,42,1200,59],
  ['Ode to Joy',62,34080,84,1920,66], ["Brahms' Lullaby",51,24960,72,960,67], ['Greensleeves',70,48000,96,960,64],
  ['Largo (New World)',66,26400,50,1920,65],
]) test(name,()=>{
  const song=loadUstx(readFileSync(new URL('../src/thereminVoice/guide/'+name+'.ustx',import.meta.url),'utf8')).compile();
  assert.equal(song.notes.length,count);
  assert.equal(song.notes[0].pitch,firstPitch);
  assert.equal(song.duration,ticks*(60/bpm/480));
  assert.equal(song.notes[0].start,pickup*(60/bpm/480));
  assert.equal(evaluate(song,0),-1);
  assert.equal(evaluate(song,song.duration),-1);
});

test('repeated pitches dip without muting, changing slides or accenting rests',()=>{
  const song=loadUstx(readFileSync(new URL('../src/thereminVoice/guide/Happy Birthday.ustx',import.meta.url),'utf8')).compile();
  const [a,b]=song.notes;
  for (const speed of [.25,1,1.5]) {
    const gain=t=>repeatGain(song,evaluate(song,t),t,speed);
    assert.equal(gain(a.start),1);
    assert.equal(gain(b.start-.07*speed),1);
    assert.ok(gain(b.start-.02*speed)<.6);
    assert.equal(gain(b.start),.36);
    assert.equal(gain(b.start+.04*speed),1);
    assert.equal(gain(b.end-.01),1);
    assert.equal(gain(b.end),1);
  }
  a.end-=.05;
  assert.equal(repeatGain(song,1,b.start,1),1);
  a.end=b.start;
  a.start=a.end-.01;
  assert.equal(repeatGain(song,0,a.start+.004,1),1);
});

const yaml = `
resolution: 100
tempos: [{position: 0, bpm: 60}, {position: 100, bpm: 120}]
tracks: [{}, {}, {}]
voice_parts:
- {track_no: 1, position: 200, duration: 100, notes: [{position: 0, duration: 20, tone: 71}]}
- {track_no: 1, position: 25, notes: [{position: 25, duration: 100, tone: 69}]}
- {track_no: 2, position: 0, notes: [{position: 0, duration: 100, tone: 65}]}
`;
const project=loadUstx(yaml), song=project.compile();
test('parts, pre-roll, tempo crossing, exclusive ends, gap, tail and separate tracks',()=>{
  assert.deepEqual(project.choices.map(c=>c.id),[1,2]);
  assert.equal(project.compile(2).notes[0].pitch,65);
  assert.deepEqual([.49,.5,1.249,1.25,1.49,1.5,1.6].map(t=>evaluate(song,t)),[-1,0,0,-1,-1,1,-1]);
  assert.equal(song.duration,2);
  assert.equal(loadUstx(yaml.replace(/tempos: .*/, 'bpm: 60')).compile().duration,3);
});
test('invalid input, tags, aliases, missing notes and overlaps',()=>{
  for(const s of ['[','tracks: []\nvoice_parts: []',yaml+'unsafe: !exec foo',yaml+'x: &a [1]\ny: *a',
    yaml.replace('bpm: 60','bpm: 0'),yaml.replace('duration: 20','duration: -1'),
    yaml.replace('position: 200','position: 100')]) assert.throws(()=>loadUstx(s).compile());
});
test('frequency conversion and inclusive thresholds',()=>{
  assert.equal(midi(440),69);
  assert.ok(Math.abs(midi(261.6256)-60)<.00001);
  assert.deepEqual([0,25,25.01,50,50.01,100,100.01].map(grade),['Perfect','Perfect','Good','Good','Okay','Okay','Miss']);
});
test('simulated input, gate hysteresis, median, gaps and short-note grace',()=>{
  const p=new Performance(song);
  p.play(0);
  function sample(t,hz=440,amp=.1){p.sample(t,hz,amp);return p.history.at(-1).status;}
  assert.equal(sample(0),'Rest');
  assert.equal(sample(.51),'Transition');
  assert.equal(sample(.65,0),'Unavailable');
  assert.equal(sample(.7,440,0),'No input');
  assert.equal(sample(.75,440,.008),'No input');
  assert.equal(sample(.8),'Perfect');
  assert.equal(sample(.83,440,.008),'Perfect');
  assert.equal(sample(.86,880),'Perfect');
  assert.equal(p.history.at(-1).error,1200);
  assert.equal(sample(1.1,220),'Miss');
  assert.equal(p.history.at(-1).error,-1200);
  assert.equal(sample(1.3),'Rest');
  assert.equal(sample(1.51),'Transition');
  assert.equal(sample(1.55,493.88),'Perfect');
});
test('audio clock, pause, resume, seek, restart, reset, completion and stop',()=>{
  const p=new Performance(song);
  p.play(8); p.sample(8.5,440,.1); p.pause(9); p.tick(25);
  assert.equal(p.time,1);
  p.play(30); p.tick(30.25); assert.equal(p.time,1.25);
  p.seek(.5,31); assert.equal(p.history.length,0);
  p.sample(31.1,440,.1); p.restart(32); assert.equal(p.history.length,0);
  p.tick(0); assert.equal(p.state,'Paused');
  p.play(1); p.tick(4); assert.equal(p.state,'Complete');
  p.stop(); assert.equal(p.time,0); assert.equal(p.state,'Stopped');
});

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' vs '+expected);
function expressiveSong(shape='l',snap=true) {
  return loadUstx(`
resolution: 100
bpm: 60
tracks: [{}]
voice_parts:
- track_no: 0
  position: 100
  notes:
  - {position: 0, duration: 100, tone: 60}
  - position: 100
    duration: 100
    tone: 64
    pitch:
      snap_first: ${snap}
      data: [{x: -200, y: -10, shape: ${shape}}, {x: 200, y: 0}, {x: 600, y: 0}]
`).compile();
}
test('negative points, snapping, easing and nonuniform spline',()=>{
  const linear=expressiveSong();
  close(linear.pitchAt(1.9),61);
  close(linear.pitchAt(2),62);
  close(linear.pitchAt(2.1),63);
  close(expressiveSong('l',false).pitchAt(2),63.5);
  close(expressiveSong('io').pitchAt(1.9),62-Math.SQRT2);
  close(expressiveSong('i').pitchAt(2),64-2*Math.SQRT2);
  close(expressiveSong('o').pitchAt(2),60+2*Math.SQRT2);
  close(expressiveSong('sp').pitchAt(2),62.25);
  assert.throws(()=>expressiveSong('unknown'));
  const p=new Performance(linear);
  p.play(0);p.sample(2,440*2**((62-69)/12),.2);
  assert.equal(p.history[0].status,'Perfect');
  close(p.history[0].target,62);
});
test('part-local pitd, phase, drift, envelopes and tempo changes',()=>{
  const project=loadUstx(`
resolution: 100
tempos: [{position: 0, bpm: 60}, {position: 200, bpm: 120}]
tracks: [{}]
voice_parts:
- track_no: 0
  position: 100
  curves: [{abbr: pitd, xs: [0, 100, 200], ys: [0, 50, 0]}]
  notes:
  - position: 0
    duration: 200
    tone: 60
    pitch: {snap_first: false, data: [{x: 0, y: 0, shape: l}, {x: 1500, y: 20}]}
    vibrato: {length: 100, period: 375, depth: 40, in: 50, out: 50, shift: 25, drift: 25, vol_link: 90}
`).compile();
  close(project.pitchAt(1),60);
  close(project.pitchAt(1.5),61);
  close(project.pitchAt(2),62);
  close(project.pitchAt(2.25),62);
  assert.ok(Number.isNaN(project.pitchAt(2.5)));
});
test('Night Signal scoops, glides, rests, vibrato and original expression preserved',()=>{
  const chart=loadUstx(readFileSync(new URL('../src/thereminVoice/guide/Night Signal.ustx',import.meta.url),'utf8'));
  const s=chart.compile();
  close(s.pitchAt(1.6),59.7);
  assert.ok(s.pitchAt(3)>62 && s.pitchAt(3)<69);
  assert.ok(Number.isNaN(s.pitchAt(7.7)));
  assert.notEqual(s.pitchAt(13),62);
  close(chart.compile(0,true).pitchAt(3),s.pitchAt(3));
});
test('optional phrasing leaves imported nominal notes intact',()=>{
  const original=project.compile(), styled=project.compile(1,true);
  close(original.pitchAt(.5),69);
  close(styled.pitchAt(.5),68.25);
  assert.ok(Number.isNaN(styled.pitchAt(1.4)));
  close(project.compile().pitchAt(.5),69);
});

import {spatialGuide} from '../src/thereminVoice/guide/spatial.ts';
import {readdirSync} from 'node:fs';
const guideDir=new URL('../src/thereminVoice/guide/',import.meta.url);
test('spatial repeat gaps leave the pitch samples and playback intact',()=>{
  const text=readFileSync(new URL('Happy Birthday.ustx',guideDir),'utf8');
  const {cents,breaks}=JSON.parse(spatialGuide(text,1,0));
  // The second note repeats the first; the third steps up.
  const [,again,step]=loadUstx(text).compile().notes.map(n=>Math.ceil(n.start*100));
  assert.ok(breaks.some(i=>Math.abs(i-again)<=1));
  assert.ok(!breaks.some(i=>Math.abs(i-step)<=1));
  assert.equal(cents[again],6900);
  assert.equal(cents[step],7100);
});

test('all twenty-two bundled guides preserve pitch, silences and transpose on the headset grid',()=>{
  const songs=readdirSync(guideDir).filter(f=>f.endsWith('.ustx'));
  assert.equal(songs.length,22);
  for(const file of songs){
    const source=readFileSync(new URL(file,guideDir),'utf8');
    const timeline=loadUstx(source).compile();
    const {cents,speed}=JSON.parse(spatialGuide(source,.75,-12));
    assert.equal(speed,.75);
    assert.equal(cents.length,Math.ceil(100*timeline.duration));
    assert.ok(cents.some(v=>v>0));
    assert.equal(cents[0],-1);
    cents.forEach((v,i)=>{
      const p=timeline.pitchAt(i/100);
      if(Number.isFinite(p)) assert.ok(Math.abs(v/100+12-p)<=.005001);
      else assert.equal(v,-1);
    });
  }
});
test('speed changes retain position, looping carries overshoot and restart clears review',()=>{
  const p=new Performance(song);
  p.play(5);p.setSpeed(.5,5.5);close(p.time,.5);
  p.sample(6,440,.25);close(p.time,.75);
  p.loop={start:.5,end:1};
  p.tick(6.6);close(p.time,.55);
  assert.equal(p.trace.length,1);
  assert.equal(p.history.length,0);
  p.pause(6.7);p.play(10);p.tick(10.2);close(p.time,.7);
  p.stop();assert.equal(p.trace.length,1);
  p.restart(11);close(p.time,.5);assert.equal(p.trace.length,0);
});
test('transposing plays on where it is, and what was played moves with the guide',()=>{
  const p=new Performance(song);
  p.play(0);p.sample(.2,440,.25);
  const {target,actual,error}=p.trace[0], started=p.audioStart;
  p.transpose(5);p.transpose(5);
  assert.equal(p.state,'Playing');
  assert.equal(p.audioStart,started);
  assert.equal(p.trace[0].target,target+5);
  assert.equal(p.trace[0].actual,actual+5);
  assert.equal(p.trace[0].error,error);
  p.sample(.3,440,.25);close(p.time,.3);
  const direct=new Performance(song,5);
  assert.equal(p.home,direct.home);assert.deepEqual(p.names,direct.names);
  assert.equal(p.trace[1].target,target+5);
});
test('auto-retry ignores silence and caps repeated failures at two replays',()=>{
  for(const amp of [0,.5]){
    const p=new Performance(song);p.autoRetry=true;p.play(0);
    const attempts=new Set();
    for(let frame=0;frame<500;frame++){
      p.sample(frame/60,220,amp);
      if(p.retry) attempts.add(p.retry.attempt);
    }
    assert.equal(attempts.size,amp?2:0);
    assert.equal(p.state,'Complete');
  }
});

import midiFile from 'midi-file';
import {PIANO_VOICES,readBacking,PianoCursor,PianoSchedule} from '../src/thereminVoice/guide/midi.ts';

test('all twenty-two piano accompaniments use the melody clock, pickup and duration',()=>{
  for(const file of readdirSync(guideDir).filter(f=>f.endsWith('.ustx'))){
    const song=loadUstx(readFileSync(new URL(file,guideDir),'utf8')).compile();
    const path=new URL('../public/guide-midi/'+file.replace('.ustx','.mid'),import.meta.url);
    const [track]=readBacking(readFileSync(path));
    // These open with a piano introduction.
    if (['Vocalise.ustx','The Swan.ustx','Ave Maria (Schubert).ustx','Ave Maria (Bach–Gounod).ustx','Gymnopédie No. 1.ustx','Gymnopédie No. 2.ustx','Gymnopédie No. 3.ustx','Arabesque No. 1.ustx',
      'Ode to Joy.ustx',"Brahms' Lullaby.ustx",'Greensleeves.ustx','Largo (New World).ustx','Moonlight Sonata.ustx'].includes(file))
      assert.ok(song.notes[0].start>track.notes[0].start);
    else if (file==='Nocturne Op. 9 No. 2.ustx') assert.ok(song.notes[0].start<track.notes[0].start); // An unaccompanied pickup.
    else assert.ok(Math.abs(song.notes[0].start-track.notes[0].start)<.0001,file);
    assert.ok(track.notes.every(n=>n.start<n.end && n.end<=song.duration+.001),file);
    assert.ok(track.notes.some((n,i)=>i>0 && n.start<track.notes[i-1].end),file);
    // The pedalled notes, with their 0.24 s releases, never outnumber the voices, so none is cut off.
    let sounding=0;
    for(const [,step] of track.notes.flatMap(n=>[[n.start,1],[n.end+.24,-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]))
      assert.ok((sounding+=step)<=PIANO_VOICES,file);
    const cursor=new PianoCursor(track.notes);
    assert.equal(cursor.at(song.duration).size,0);
    assert.ok(cursor.at(track.notes[0].start+.05).size>0);
    // Some introductions start with the song itself; nothing else sounds at its first instant.
    assert.equal(cursor.at(0).size,track.notes.filter(n=>n.start===0).length,file);
  }
});

test('import MIDI tempo changes, track selection, pedal, velocity and restarts',()=>{
  const tempo=(deltaTime,microsecondsPerBeat)=>({type:'setTempo',deltaTime,microsecondsPerBeat});
  const note=(type,deltaTime,noteNumber,channel=0)=>({type,deltaTime,noteNumber,velocity:85,channel});
  const pedal=(deltaTime,value)=>({type:'controller',deltaTime,channel:0,controllerType:64,value});
  const tracks=[
    [tempo(0,500000),tempo(480,1000000)],
    [note('noteOn',0,60),pedal(120,127),note('noteOff',120,60),pedal(720,0)],
    [note('noteOn',0,64),note('noteOff',480,64)],
    [note('noteOn',0,36,9),note('noteOff',480,36,9)]
  ];
  const parts=readBacking(Uint8Array.from(midiFile.writeMidi({header:{format:1,numTracks:4,ticksPerBeat:480},tracks})));
  assert.equal(parts.length,2);
  assert.deepEqual(parts[0].notes,[{pitch:60,velocity:85,start:0,end:1.5,up:.25}]);
  assert.equal(parts[1].notes[0].end,.5);
  const cursor=new PianoCursor(parts[0].notes);
  assert.ok(cursor.at(1.49).has(60));
  assert.ok(!cursor.at(1.5).has(60));
  assert.ok(cursor.at(.3).has(60));
  assert.throws(()=>readBacking(new Uint8Array([1,2,3])));
});

// [name, beats, first pitch, last pitch, melody notes, fewest piano notes, melody's share of the duration]
for (const [name,beats,first,last,count,keys=1000,tail=.95] of [
  ['The Swan',166.5,67,67,113],['Vocalise',264.5,76,73,364],['Clair de lune',319.5,68,92,284],
  ['Air on the G String',154,78,74,294,600],['Ave Maria (Schubert)',173,70,70,282,1000,.9],
  ['Ave Maria (Bach–Gounod)',294,76,55,211],['Arabesque No. 1',425,73,64,514,1400],['Gymnopédie No. 1',235,78,74,120,300],
  ['Gymnopédie No. 2',196,79,81,75,250,.9],['Gymnopédie No. 3',181,81,72,84,200]
]) test(name+' complete form and shared piano/theremin rubato',()=>{
  const source=readFileSync(new URL(name+'.ustx',guideDir),'utf8');
  const guide=loadUstx(source).compile();
  const chart=JSON.parse(source);
  const midi=readFileSync(new URL('../public/guide-midi/'+name+'.mid',import.meta.url));
  const [part]=readBacking(midi);
  const raw=midiFile.parseMidi(midi);
  const ppq=raw.header.ticksPerBeat;
  assert.equal(ppq,480);
  assert.equal(guide.notes.length,count);
  assert.equal(guide.notes[0].pitch,first);
  assert.equal(guide.notes.at(-1).pitch,last);
  assert.ok(part.notes.length>keys);
  let tick=0,seconds=0,us=500000;
  const map=[];
  for(const e of raw.tracks[0]){
    tick+=e.deltaTime;
    seconds+=e.deltaTime*us/ppq/1e6;
    if(e.type==='setTempo'){
      us=e.microsecondsPerBeat;
      map.push({tick,us,seconds});
    }
  }
  assert.equal(tick,beats*ppq);
  close(guide.duration,seconds);
  assert.ok(map.length>600);
  assert.ok(new Set(map.map(t=>t.us)).size>100);
  assert.equal(map.length,chart.tempos.length);
  chart.tempos.forEach(({position,bpm},i)=>{
    assert.equal(map[i].tick,position);
    assert.equal(map[i].us,Math.round(6e7/bpm));
  });
  function midiTime(tick) {
    const t=map.findLast(e=>e.tick<=tick);
    return t.seconds+(tick-t.tick)*t.us/ppq/1e6;
  }
  const voice=chart.voice_parts[0];
  voice.notes.forEach((n,i)=>{
    const t=voice.position+n.position;
    close(guide.notes[i].start,midiTime(t));
    close(guide.notes[i].end,midiTime(t+n.duration));
    assert.ok(Number.isFinite(guide.pitchAt(midiTime(t)+.001)));
  });
  assert.ok(guide.notes.at(-1).end>guide.duration*tail);
  assert.ok(part.notes.at(-1).start>guide.duration*.94);
});

test('piano sends future worklet times, respects loop ends and cancels queued notes on seek',()=>{
  const log=[];
  const output={
    keyOn:(_,p,v,time)=>log.push(['on',p,time]),
    keyOff:(_,p,v,time)=>log.push(['off',p,time]),
    allNotesOff:()=>log.push(['reset'])
  };
  const schedule=new PianoSchedule([
    {pitch:60,start:.01,end:.02,velocity:60},
    {pitch:62,start:.03,end:.045,velocity:60},
    {pitch:64,start:.05,end:.4,velocity:60}
  ],output);
  schedule.update(10,10,.5,12,.05);
  assert.deepEqual(log,[['on',72,10.02],['off',72,10.04],['on',74,10.06],['off',74,10.09]]);
  schedule.update(10.01,10,.5,12,.05);
  assert.equal(log.length,4);
  schedule.update(10.02,9.9,1,0,1);
  assert.deepEqual(log.slice(-2),[['reset'],['on',64,10.02]]);
  schedule.silence();
  assert.deepEqual(log.at(-1),['reset']);
});

import {defaultKeyboard,home,tuningShift} from '../src/thereminVoice/guide/keyboard.ts';

test('home is independent of tuning and follows transposition only in song mode',()=>{
  const k={...defaultKeyboard,song:'Vocalise'};
  assert.equal(home(k),1);
  assert.equal(home({...k,relative:true}),4);
  assert.equal(home({...k,shift:-3}),10);
  assert.equal(home({...k,relative:true,song:'Clair de lune'}),1);
  assert.equal(home({...k,song:'The Swan',shift:6}),1);
  assert.equal(home({...k,mode:'concert',shift:1}),0);
  assert.equal(home({...k,mode:'custom',custom:11,shift:-7}),11);
  for(const hz of [380,432,440,442,500])assert.ok(Math.abs(midi(hz)-tuningShift(hz)-69)<1e-10);
});

for(const name of ['The Swan','Vocalise','Clair de lune','Happy Birthday']){
  test(name+' uses the same expressive envelope for Listen and the headset',()=>{
    const text=readFileSync(new URL(name+'.ustx',guideDir),'utf8');
    const song=loadUstx(text).compile();
    const run=new Performance(song,-2,{...defaultKeyboard,song:name,a4:432});
    const {cents,gains}=JSON.parse(spatialGuide(text,.75,-2,name));
    assert.equal(cents.length,gains.length);
    assert.ok(Math.max(...gains)>50 && Math.max(...gains)<=95);
    for(let i=0;i<cents.length;i++){
      assert.equal(gains[i],Math.round(100*run.gainAt(i/100)));
      if(cents[i]<0)assert.equal(gains[i],0);
    }
    if(name==='Happy Birthday'){
      const t=song.notes[1].start;
      assert.ok(run.gainAt(t)>0 && run.gainAt(t)<run.gainAt(t-.1)/2 && run.gainAt(t)<run.gainAt(t+.1)/2);
    }
  });
}

import {spelling,describeKey} from '../src/thereminVoice/guide/keyboard.ts';
test('key signatures distinguish enharmonic tonics and follow the displayed keyboard',()=>{
  const clair={...defaultKeyboard,song:'Clair de lune',mode:'concert'};
  const vocalise={...clair,song:'Vocalise'};
  const scale=(k,notes)=>notes.map(n=>spelling(k)[n]).join(' ');
  assert.equal(scale(clair,[1,3,5,6,8,10,0]),'D♭ E♭ F G♭ A♭ B♭ C');
  assert.equal(scale(vocalise,[1,3,4,6,8,9,11,0]),'C♯ D♯ E F♯ G♯ A B B♯');
  assert.match(describeKey(vocalise),/C♯ minor · Home note C ·/);
  assert.equal(scale({...vocalise,mode:'song'},[0,2,3,5,7,8,10]),'C D E♭ F G A♭ B♭');
  assert.equal(scale({...vocalise,mode:'song',relative:true},[9,11,0,2,4,5,7]),'A B C D E F G');
  const all=k=>spelling(k).join(' ');
  // C and any home note read as the key of C: flats, but F♯. With no piece, concert names follow the home note's key.
  assert.equal(all(defaultKeyboard),'C D♭ D E♭ E F F♯ G A♭ A B♭ B');
  assert.equal(all({...defaultKeyboard,mode:'custom',custom:2}),'C D♭ D E♭ E F F♯ G A♭ A B♭ B');
  assert.equal(spelling({...defaultKeyboard,mode:'custom',custom:2},0).join(' '),'C C♯ D E♭ E F F♯ G G♯ A B♭ B');
  assert.equal(all({...clair}),'C D♭ D E♭ E F G♭ G A♭ A B♭ B');
  assert.equal(all({...clair,song:'Arabesque No. 1'}),'C C♯ D D♯ E F F♯ G G♯ A A♯ B');
  assert.equal(scale({...clair,shift:5},[6,8,10,11,1,3,5]),'F♯ G♯ A♯ B C♯ D♯ E♯');
});

test('reference tempo is the marked BPM for steady songs and the average pace under rubato',()=>{
  const steady=loadUstx(readFileSync(new URL('Happy Birthday.ustx',guideDir),'utf8')).compile();
  close(steady.bpm,84);
  for(const name of ['The Swan','Air on the G String','Gymnopédie No. 1','Gymnopédie No. 2','Gymnopédie No. 3']){
    const text=readFileSync(new URL(name+'.ustx',guideDir),'utf8');
    const song=loadUstx(text).compile();
    const bpms=JSON.parse(text).tempos.map(t=>t.bpm);
    assert.ok(song.bpm>Math.min(...bpms) && song.bpm<Math.max(...bpms),name);
  }
});

test('beginner slides land on the beat and leave repeated notes and entrances clean',()=>{
  for(const name of ['Happy Birthday','Amazing Grace','Danny Boy','Ode to Joy',"Brahms' Lullaby",'Greensleeves','Largo (New World)']){
    const song=loadUstx(readFileSync(new URL(name+'.ustx',guideDir),'utf8')).compile();
    song.notes.forEach((n,i)=>{
      close(song.pitchAt(n.start),n.pitch);
      const prev=song.notes[i-1];
      if(!prev || prev.end!==n.start) return;
      const middle=song.pitchAt(n.start-.05,i-1);
      if(prev.pitch===n.pitch) assert.equal(n.expression.bend.points.length,0,name);
      else assert.ok(Math.abs(middle-prev.pitch)>.1 && n.joined,name+' '+i);
    });
  }
});

test('ornamented lines keep the simplified ones\' timing and landing notes',()=>{
  const files=readdirSync(new URL('ornamented/',guideDir)).sort();
  assert.deepEqual(files,['Air on the G String.ustx','Ave Maria (Schubert).ustx','Clair de lune.ustx','Nocturne Op. 9 No. 2.ustx']);
  const counts=files.map(file=>{
    const [plain,full]=['','ornamented/'].map(dir=>readFileSync(new URL(dir+file,guideDir),'utf8'));
    assert.deepEqual(JSON.parse(full).tempos,JSON.parse(plain).tempos);
    const a=loadUstx(plain).compile(), b=loadUstx(full).compile();
    close(a.duration,b.duration);
    // Every note is long enough to hear as a pitch, and ornaments stay near the line's range.
    assert.ok(Math.min(...b.notes.map(n=>n.end-n.start))>.09,file);
    assert.ok(b.low>=a.low-1 && b.high<=a.high+3,file);
    return b.notes.length-a.notes.length;
  });
  assert.deepEqual(counts,[8,18,1,48]);
});

test('beats follow each piece\'s meter and tempo map, for the headset\'s metronome',()=>{
  for(const file of readdirSync(guideDir).filter(f=>f.endsWith('.ustx'))){
    const text=readFileSync(new URL(file,guideDir),'utf8'), song=loadUstx(text).compile(), beats=song.beats();
    assert.deepEqual(JSON.parse(spatialGuide(text,1,0)).beats,beats.map(t=>+t.toFixed(5)),file);
    assert.ok(beats.every((t,i)=>!i || t>beats[i-1]),file);
    assert.ok(beats.at(-1)>song.duration && beats.at(-2)<=song.duration,file);
    // The tempo shown, and set on the metronome, is these beats' average.
    const average=60*(beats.length-1)/(beats.at(-1)-beats[0]);
    assert.ok(Math.abs(average/song.bpm-1)<.03,`${file}: ${average} and ${song.bpm}`);
  }
  // Nine eighths are three beats. An odd first bar is an upbeat, counted back from the next.
  const beats=name=>loadUstx(readFileSync(new URL(name+'.ustx',guideDir),'utf8')).compile().beats();
  assert.equal(beats('Clair de lune').length,72*3-1);
  assert.ok(beats('Vocalise')[0]>0);
});
