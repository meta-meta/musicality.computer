type Fields = Record<string, unknown>;
type Point = {x:number; y:number; shape:string};
type Axis = (seconds:number)=>number;
type Bend = {points:Point[]; snap:boolean};
type Vibrato = {length:number; period:number; depth:number; attack:number; release:number; phase:number; drift:number};
type Expression = {tick:number; endTick:number; part:object; deviation:Point[]; bend:Bend; vibrato?:Vibrato};
type VoiceNote = {start:number; end:number; pitch:number; expression:Expression};

function fields(v:unknown):Fields {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Expected pitch or vibrato settings.');
  return v as Fields;
}
function value(n:unknown, name:string, min=-1e8, max=1e8) {
  if (typeof n!=='number' || !Number.isFinite(n) || n<min || n>max) throw Error('Invalid '+name+'.');
  return n;
}
function ordered(points:Point[]) {
  if (points.some((p,i)=>i && p.x<=points[i-1].x)) throw Error('Pitch points must have increasing positions.');
  return points;
}

export function deviation(part:Fields, offset:number):Point[] {
  if (part.curves==null) return [];
  if (!Array.isArray(part.curves)) throw Error('Expected a list of part curves.');
  const curve=part.curves.map(fields).find(c=>c.abbr==='pitd');
  if (!curve) return [];
  const {xs,ys}=curve;
  if (!Array.isArray(xs) || !Array.isArray(ys) || xs.length!==ys.length) throw Error('pitd needs matching xs and ys.');
  return ordered(xs.map((x,i)=>({x:offset+value(x,'pitd tick'),y:value(ys[i],'pitd cents',-1200,1200)/100,shape:'l'})));
}

export function expression(note:Fields, part:object, tick:number, endTick:number, start:number,
  ticks:Axis, deviation:Point[]):Expression {
  const pitch=fields(note.pitch??{}), data=pitch.data??[];
  if (!Array.isArray(data)) throw Error('Expected a list of pitch points.');
  const points=ordered(data.map(item=>{
    const p=fields(item), shape=String(p.shape??'io');
    if (!['i','o','io','l','sp'].includes(shape)) throw Error('Unsupported pitch shape '+shape);
    return {x:ticks(start+value(p.x,'bend time')/1000),y:value(p.y,'bend height',-1280,1280)/10,shape};
  }));
  const v=fields(note.vibrato??{}), length=value(v.length??0,'vibrato length',0,100)/100;
  const vibrato=length ? {
    length, period:value(v.period??180,'vibrato period',5,500)/1000,
    depth:value(v.depth??35,'vibrato depth',0,200)/100,
    attack:value(v.in??20,'fade in',0,100)/100, release:value(v.out??20,'fade out',0,100)/100,
    phase:value(v.shift??0,'phase',0,100)/100, drift:value(v.drift??0,'drift',-100,100)/100
  } : undefined;
  return {tick,endTick,part,deviation,bend:{points,snap:pitch.snap_first!==false},vibrato};
}

// Pitch points use note-relative semitones here. pitd uses zero outside its domain.
function interpolate(points:Point[], x:number) {
  let lo=0, hi=points.length;
  while (lo<hi) {
    const mid=(lo+hi)>>>1;
    if (points[mid].x<=x) lo=mid+1;
    else hi=mid;
  }
  if (!lo) return points[0].y;
  const a=points[lo-1], b=points[lo];
  if (!b) return a.y;
  const width=b.x-a.x, t=(x-a.x)/width;
  if (a.shape==='sp' && points.length>2) {
    const left=points[lo-2]??a, right=points[lo+1]??b;
    const m=(b.y-left.y)*width/(b.x-left.x), n=(right.y-a.y)*width/(right.x-a.x);
    return a.y+(b.y-a.y)*t*t*(3-2*t)+t*(1-t)*((1-t)*m-t*n);
  }
  const f=a.shape==='l'?t:a.shape==='i'?1-Math.cos(t*Math.PI/2):
    a.shape==='o'?Math.sin(t*Math.PI/2):(1-Math.cos(t*Math.PI))/2;
  return a.y+(b.y-a.y)*f;
}

export function expressive(note:VoiceNote) {
  const e=note.expression;
  return !!(e.bend.points.length || e.vibrato || e.deviation.length);
}

export function prepare(notes:VoiceNote[], phrase:boolean, ticks:Axis) {
  notes.forEach((note,i)=>{
    const e=note.expression, prev=notes[i-1];
    const joined=prev && prev.expression.part===e.part && prev.end===note.start;
    const span=note.end-note.start;
    if (phrase) {
      const glide=joined && prev.pitch!==note.pitch;
      if (glide || !joined) {
        const lead=glide?Math.min(.22,(prev.end-prev.start)*.34):0;
        const settle=Math.min(.23,span*.34);
        e.bend={snap:!!glide,points:[
          {x:ticks(note.start-lead),y:-.75,shape:glide?'io':'o'},
          {x:ticks(note.start+settle),y:0,shape:'io'}
        ]};
      }
      if (span>=.55) e.vibrato={length:.55,depth:.32,period:.185,attack:.35,release:.2,phase:0,drift:0};
    }
    if (e.bend.snap && e.bend.points.length) e.bend.points[0].y=joined?prev.pitch-note.pitch:0;
  });
}

// Combine the sustained note, its neighbors' overlapping bends and the part curve.
// Evaluate in ticks after converting each millisecond anchor through the tempo map.
export function contour(notes:VoiceNote[], i:number, time:number, ticks:Axis) {
  const note=notes[i], e=note.expression, x=ticks(time);
  let pitch=note.pitch;
  const points=e.bend.points;
  if (points.length) pitch+=interpolate(points,x);
  const prev=notes[i-1], next=notes[i+1];
  if (prev && prev.end===note.start && prev.expression.part===e.part) {
    const tail=prev.expression.bend.points;
    if (tail.length && x<tail[tail.length-1].x) pitch+=interpolate(tail,x);
  }
  if (next && next.start===note.end && next.expression.part===e.part) {
    const lead=next.expression.bend.points;
    if (lead.length && x>=lead[0].x) pitch+=next.pitch-note.pitch+interpolate(lead,x);
  }
  const d=e.deviation;
  if (d.length && x>=d[0].x && x<=d[d.length-1].x) pitch+=interpolate(d,x);
  const v=e.vibrato;
  if (v) {
    const elapsed=(x-e.tick)/(e.endTick-e.tick)-(1-v.length);
    if (elapsed>=0) {
      const progress=elapsed/v.length;
      const envelope=progress<v.attack?progress/v.attack:progress>1-v.release?(1-progress)/v.release:1;
      const cycles=elapsed*(note.end-note.start)/v.period+v.phase;
      pitch+=v.depth*envelope*(Math.sin(2*Math.PI*cycles)+v.drift);
    }
  }
  return pitch;
}
