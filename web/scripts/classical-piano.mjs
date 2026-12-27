// Guide reductions: [start tick, MIDI pitch, duration ticks] at 480 PPQ.
// Shape phrases with quarter-note position / BPM / piano dynamic anchors.
// The timing is our interpretation, independent of the reference MIDI performances.
import {mkdir,readFile,writeFile} from 'node:fs/promises';

export const studies={
  'The Swan': {file:'swan', intro:2, pulse:3, points:[
    [0,63,48],[4,68,54],[6,66,54],[10,69,55],[15,66,52],[18,67,52],[23,71,61],[24,66,59],
    [29,64,49],[30,67,52],[36,69,57],[42,65,55],[47,72,65],[48,67,63],[53,63,49],
    [54,66,57],[60,70,55],[65,64,49],[66,67,55],[72,69,52],[77,63,48],[78,66,53],
    [83,71,59],[87,67,54],[90,65,54],[96,71,64],[99,67,60],[101,59,50],[102,65,49],
    [109,69,54],[114,66,55],[119,71,64],[120,66,62],[125,64,53],[126,68,59],
    [132,70,56],[138,64,51],[143,68,55],[146,64,49],[149,57,46],[150,63,48],
    [156,61,43],[160,54,40],[164.5,38,33]
  ]},
  'Vocalise': {file:'vocal',intro:1,pulse:2,points:[
    [0,44,49],[1,45,53],[5.5,47,56],[9.5,44,51],[13,42,50],[16,46,59],[18,44,56],[20,40,49],[23,34,43],
    [24,48,55],[30,51,60],[34,48,58],[38,52,64],[43,46,54],[46,49,57],[52,51,58],[57.5,48,54],
    [61,45,52],[63.5,40,46],[65,46,51],[67.5,39,46],[68,43,48],[73.5,47,55],[77.5,45,52],[82,43,53],
    [85,48,62],[88,42,50],[91,36,44],[92,49,58],[100,52,62],[103,48,56],[106,53,64],[111,46,57],
    [114,50,58],[120,52,60],[125,48,54],[129,46,53],[131.5,40,48],[134,51,52],[140,54,59],[146,49,54],
    [147.5,52,58],[153,55,61],[159,56,65],[162,52,62],[167.5,50,70],[171,52,63],[174,55,60],[179,48,52],
    [181.5,43,47],[184,52,54],[190,55,60],[196,50,55],[198,53,59],[205,56,63],[209,57,66],
    [213,54,67],[217.5,50,72],[221,52,65],[224,54,59],[229,48,53],[232,43,48],[234.5,47,54],
    [239,50,60],[243.5,46,66],[247,43,67],[249.5,41,58],[253.5,39,49],[255,44,53],[257.5,40,47],[263.5,29,32]
  ]},
  'Clair de lune': {file:'lune',intro:1.5,pulse:1.5,points:[
    [0,53,47],[1,58,52],[3,55,46],[4.5,61,50],[6,58,49],[8.5,51,42],[9,62,50],[11.25,67,56],[13.5,59,46],
    [16,61,47],[18,67,52],[21,72,58],[25.5,63,50],[27,69,53],[31.5,65,48],[34.5,55,42],[36,58,44],
    [37.5,65,52],[43,59,47],[45,65,51],[51,64,50],[54,68,58],[59,64,49],[62,55,45],[63,59,51],
    [67.5,67,60],[71,57,52],[72,61,54],[76,69,63],[80,57,50],[81,58,50],[84,64,57],[88,55,47],
    [92,62,55],[96,66,57],[99,81,64],[103.5,69,60],[106.5,77,57],[108,72,55],[111,62,47],
    [112.5,83,47],[117,88,51],[121.5,92,54],[126,87,50],[130.5,90,51],[135,92,54],
    [139.5,89,53],[144,92,58],[148.5,86,52],[153,93,57],[157.5,96,62],[162,91,59],
    [166.5,94,62],[170,88,64],[171,93,66],[175.5,98,70],[180,91,62],[184.5,80,49],[189,86,53],
    [193.5,91,56],[198,87,55],[202.5,92,60],[207,95,63],[211.5,91,65],[216,84,62],[220.5,76,49],
    [222,82,54],[225,79,50],[229.5,83,55],[234,78,49],[238.5,80,56],[243,76,52],[247.5,78,53],
    [252,69,47],[255,58,42],[256.5,59,44],[258,64,49],[264,58,45],[267,65,50],[273,61,47],
    [279,66,50],[283.5,63,48],[286.5,54,41],[288,79,43],[294,85,49],[297,81,44],[303,87,50],
    [306,81,48],[309,71,45],[310.5,62,42],[314,51,37],[318,34,30]
  ]},
  // Repeats written out: A (24 beats) twice, then B (52 beats) twice, softer the second time.
  'Air on the G String': {file:'air',intro:2,pulse:2,points:[
    [0,29.2,46],[8,30.3,52],[16,30.8,55],[22,29.2,50],[24,28.1,44],[25,29.7,42],[32,30.3,48],[40,30.8,52],
    [46,28.6,47],[48,27,46],[49,29.7,50],[56,30.8,56],[64,31.4,60],[72,30.3,55],[80,30.8,58],[88,31.4,62],
    [96,29.7,54],[100,27.6,48],[101,29.7,44],[108,30.3,48],[116,30.8,52],[124,30.3,50],[132,30.8,54],
    [140,30.3,57],[146,28.1,48],[150,24.9,42],[152,21.6,36]
  ]},
  // Piano introduction, three verses of 52 beats, short postlude. Averages 30 quarter notes per minute.
  'Ave Maria (Schubert)': {file:'schubert',intro:1,pulse:2,points:[
    [0,29.3,42],[6,28.7,40],[8,29.3,44],[20,30.6,50],[32,31.2,55],[44,30.6,52],[56,29.3,48],[60,27.4,42],
    [61,29.3,44],[72,30.6,52],[84,31.8,58],[96,30.6,54],[108,29.3,48],[112,27.4,42],[113,29.3,42],
    [124,29.9,47],[136,30.6,52],[148,29.3,46],[160,27.4,40],[164,26.7,37],[168,26.1,34],[172,24.2,30]
  ]},
  'Ave Maria (Bach–Gounod)': {file:'gounod',intro:1,pulse:2,points:[
    [0,62,40],[12,63,42],[16,62,46],[32,64,50],[48,63,48],[64,65,54],[80,64,52],[96,62,48],
    [112,64,52],[128,66,57],[144,67,62],[160,68,66],[176,67,68],[192,66,64],[208,65,60],
    [224,66,58],[240,64,54],[256,62,50],[272,60,46],[284,56,42],[293,48,36]
  ]},
  // Tempo eases at the middle section (A major, beat 152) and returns at the reprise (beat 280).
  'Arabesque No. 1': {file:'arabesque',intro:2,pulse:2,points:[
    [0,85,42],[8,90,46],[16,93,50],[32,95,54],[48,93,50],[64,95,56],[96,98,60],[120,95,56],
    [140,90,50],[150,83,44],[152,81,46],[176,83,50],[200,85,54],[224,83,52],[244,78,46],
    [248,81,48],[264,85,52],[276,81,46],[280,88,44],[296,93,50],[320,95,56],[352,95,58],
    [384,90,52],[404,85,46],[416,78,40],[423,68,34]
  ]},
  // Written out from Mutopia's first and second endings: two 39-bar halves.
  'Gymnopédie No. 1': {file:'gymnopedie',intro:1,pulse:3,points:[
    [0,64,38],[12,66,40],[36,67,44],[54,66,46],[60,67,48],[84,68,50],[96,66,46],
    [108,64,42],[114,60,38],[117,64,38],[129,67,42],[153,68,46],[171,66,48],[177,67,50],
    [201,68,50],[213,66,46],[222,62,40],[228,56,35],[234,48,30]
  ]},
  // Mutopia's edition is written out in full (65 bars). Lent et triste.
  'Gymnopédie No. 2': {file:'gymnopedie2',intro:1,pulse:3,points:[
    [0,64,36],[12,66,40],[33,64,42],[36,66,40],[54,68,46],[72,66,48],[75,64,42],[84,67,46],
    [99,68,50],[105,66,48],[111,63,42],[114,66,40],[138,67,44],[141,64,40],[147,67,44],
    [165,68,48],[174,64,44],[180,62,42],[186,57,36],[192,50,30]
  ]},
  // Mutopia's edition is written out in full (60 bars). Lent et grave.
  'Gymnopédie No. 3': {file:'gymnopedie3',intro:1,pulse:3,points:[
    [0,62,36],[12,64,40],[30,65,44],[36,63,42],[48,64,44],[54,60,40],[60,64,42],[75,62,40],
    [81,58,36],[84,63,38],[90,64,42],[108,65,46],[117,63,42],[126,64,44],[138,60,40],
    [144,64,42],[159,62,40],[165,57,36],[171,54,32],[177,47,28]
  ]},
  // Adagio sostenuto, 69 bars. Broadens before the reprise (bar 42) and through the coda (bar 60).
  'Moonlight Sonata': {file:'moonlight',intro:2,pulse:4,points:[
    [0,53,42],[8,54,41],[14,51,38],[16,53,41],[32,55,44],[48,54,46],[58,56,51],[72,56,52],[84,53,46],
    [90,51,41],[92,54,44],[100,57,52],[108,53,44],[124,56,48],[136,58,55],[144,56,50],[156,52,41],
    [163,48,36],[164,53,41],[180,55,45],[192,57,54],[200,56,52],[216,56,50],[228,55,52],[234,52,44],
    [236,53,42],[252,53,41],[264,49,35],[270,43,30],[276,36,26]
  ]},
  // Two eighth-note beats of lead-in, the pickup, then 12/8. It gives way at bars 16 and 24, whose runs need the
  // time, and moves freely through the closing cadenza (beats 189-213).
  'Nocturne Op. 9 No. 2': {file:'nocturne',intro:0,pulse:1.5,points:[
    [0,62,44],[3,63,48],[15,65,51],[21,66,57],[25,61,49],[27,63,49],[36,65,55],[45,65,58],[49,61,47],
    [51,60,42],[57,61,42],[62,56,40],[63,64,58],[69,63,54],[73,55,48],[75,61,48],[84,65,56],[90,65,58],
    [93,60,60],[94.5,46,57],[96,46,50],[99,60,42],[105,60,40],[110,55,40],[111,64,58],[117,63,54],
    [121,55,48],[123,61,48],[132,65,56],[138,65,58],[141,58,60],[143,46,57],[144,46,50],[147,59,48],[153,61,42],
    [159,60,38],[165,56,38],[171,60,44],[177,62,56],[180,66,66],[186,64,76],[189,52,82],[195,50,70],
    [197,82,50],[202,104,62],[206,96,56],[210,60,42],[213,50,36],[219,48,32],[222,42,28],[225,36,24]
  ]}
};

function at(points,beat,index) {
  const right=points.findIndex(p=>p[0]>beat);
  if(right<0) return points.at(-1)[index];
  const a=points[right-1], b=points[right];
  const u=(beat-a[0])/(b[0]-a[0]);
  return a[index]+(b[index]-a[index])*u*u*(3-2*u);
}

export async function arrange(name) {
  const {file,intro,pulse,points}=studies[name];
  const data=JSON.parse(await readFile(new URL('./guide-scores/'+file+'.json',import.meta.url),'utf8'));
  const offset=intro*480;
  const duration=offset+data.end;
  const tempos=[];
  let elapsed=0;
  // Use MIDI's integer microseconds per quarter as the common time unit.
  for (let tick=0;tick<data.end;tick+=120) {
    const beat=tick/480;
    const bpm=at(points,beat,1)*(1-.018*Math.cos(2*Math.PI*beat/pulse));
    const us=Math.round(60000000/bpm);
    const position=tick?tick+offset:0;
    if (tempos.length) {
      const prev=tempos.at(-1);
      elapsed+=(position-prev.position)*prev.us/480000;
    }
    tempos.push({position,us,elapsed});
  }
  function milliseconds(tick) {
    const t=tempos[Math.min(tempos.length-1,Math.max(0,Math.floor(tick/120)))];
    return t.elapsed+(tick+offset-t.position)*t.us/480000;
  }
  const phrase=melody=>melody.map(([tick,tone,length],i)=>{
    const prev=melody[i-1];
    const span=milliseconds(tick+length)-milliseconds(tick);
    const linked=prev && prev[0]+prev[2]===tick;
    const delta=linked?prev[1]-tone:0;
    const glide=Math.min(145,38+Math.abs(delta)*10);
    const lead=linked?Math.min(glide,(milliseconds(tick)-milliseconds(prev[0]))*.27):0;
    const bend=[{x:-Math.round(lead),y:linked?10*delta:-4,shape:'io'},
      {x:Math.round(Math.min(span*.29,glide)),y:0,shape:'io'}];
    const note={position:tick,duration:length,tone,lyric:'a',pitch:{snap_first:!!linked,data:bend}};
    if(span>570) note.vibrato={length:55,period:file==='swan'?195:182,depth:Math.round((file==='lune'?21:29)*Math.min(1.15,at(points,tick/480,2)/56)),in:35,out:25,shift:0,drift:0,vol_link:0};
    return note;
  });
  let bar=0;
  const time_signatures=data.meters.map(([tick,n,d],i)=>{
    if(i) {
      const [origin,num,den]=data.meters[i-1];
      bar+=Math.round((tick-origin)*den/(480*4*num));
    }
    return {bar_position:bar,beat_per_bar:n,beat_unit:d};
  });
  const project=melody=>({ustx_version:'0.6',name,...(data.credit && {comment:data.credit}),resolution:480,time_signatures,
    tempos:tempos.map(({position,us})=>({position,bpm:60000000/us})),
    tracks:[{track_name:'Theremin'}],voice_parts:[{track_no:0,position:offset,duration:data.end,notes:phrase(melody)}]});
  const save=(path,melody)=>writeFile('src/thereminVoice/guide/'+path+name+'.ustx',JSON.stringify(project(melody)).replaceAll('},{','},\n{')+'\n');
  await save('',data.melody);
  // The same line with the edition's grace notes, turns and trills: each entry replaces the notes from..to.
  if (data.ornaments) {
    const plain=data.melody.filter(([tick])=>!data.ornaments.some(o=>tick>=o.from && tick<o.to));
    await mkdir('src/thereminVoice/guide/ornamented',{recursive:true});
    await save('ornamented/',[...plain,...data.ornaments.flatMap(o=>o.notes)].sort((a,b)=>a[0]-b[0]));
  }
  const piano=data.piano.map(([tick,pitch,length])=>{
    const beat=tick/480;
    const accent=tick%(480*pulse)===0?4:tick%240===0?0:-3;
    const weight=pitch<49?7:pitch>=77?-7:0;
    const velocity=Math.round(at(points,beat,2)+accent+weight);
    return {tick:tick+offset,pitch,length,velocity};
  });
  return {duration,tempos,piano,credit:data.credit,meters:data.meters.map(([t,n,d])=>[t?t+offset:0,n,d])};
}
