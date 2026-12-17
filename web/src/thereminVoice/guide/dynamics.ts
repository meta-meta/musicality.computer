import {evaluate,type Timeline} from './timeline.ts';

// Editorial phrase shapes in song seconds and normalized antenna gain. No key pressure
// or measured loudness is implied. Dynamics move with the same tempo map as pitch.
type Shape={attack:number;release:number;swell:number;points:number[][]};
const shapes:Record<string,Shape>={
  'The Swan':{attack:.25,release:.38,swell:.13,points:[
    [0,.26],[9,.42],[15,.56],[21,.36],[29,.58],[36,.34],[43,.49],[50,.63],[55,.43],
    [62,.61],[69,.36],[76,.53],[85,.72],[92,.46],[99,.68],[106,.39],[115,.52],
    [123,.6],[130,.4],[136,.47],[143,.25],[151,.06]]},
  'Vocalise':{attack:.16,release:.29,swell:.17,points:[
    [0,.28],[8,.49],[16,.64],[22,.37],[31,.63],[37,.26],[44,.47],[53,.65],[61,.34],
    [70,.56],[76,.38],[86,.59],[96,.68],[104,.29],[111,.54],[119,.74],[126,.47],
    [134,.7],[143,.33],[152,.58],[161,.74],[169,.39],[179,.64],[189,.75],[198,.47],
    [207,.84],[217,.39],[226,.56],[238,.68],[245,.41],[256,.72],[267,.9],[274,.57],
    [283,.67],[291,.35],[299,.57],[307,.78],[313,.42],[319,.48],[326,.23],[332,.05]]},
  'Clair de lune':{attack:.31,release:.46,swell:.09,points:[
    [0,.16],[8,.29],[13,.19],[21,.36],[27,.2],[35,.45],[44,.24],[53,.39],[62,.21],
    [71,.41],[80,.32],[87,.48],[94,.25],[100,.35],[109,.31],[120,.45],[128,.36],
    [137,.6],[144,.41],[152,.69],[158,.47],[167,.58],[175,.4],[184,.63],[193,.34],
    [201,.45],[212,.21],[220,.36],[229,.22],[238,.33],[247,.19],[253,.28],[264,.04]]},
};
const standard:Shape={attack:.11,release:.19,swell:.11,points:[]};
function smooth(x:number){
  const t=Math.max(0,Math.min(1,x));
  return t*t*(3-2*t);
}
export function dynamics(song:Timeline,name:string) {
  const {attack,release,swell,points}=shapes[name]??standard;
  const peaks=song.notes.map((note,i)=>{
    const before=song.notes[i-1], after=song.notes[i+1];
    const accent=before && note.pitch>before.pitch+3 ? .055 : 0;
    return {attack:!before || before.end<note.start-.015, release:!after || after.start>note.end+.015,
      repeat:before?.pitch===note.pitch && before.end===note.start,
      nextRepeat:after?.pitch===note.pitch && after.start===note.end,accent};
  });
  return (time:number,index=evaluate(song,time))=>{
    const n=song.notes[index];
    if(!n) return 0;
    const p=peaks[index], length=n.end-n.start, elapsed=time-n.start, left=n.end-time;
    let gain=.42+.13*Math.sin(Math.PI*(index%8)/8);
    if(points.length){
      let j=1;
      while(j<points.length-1 && points[j][0]<time) j++;
      const [t,a]=points[j-1], [end,b]=points[j];
      gain=a+(b-a)*smooth((time-t)/(end-t));
    }
    const arch=Math.sin(Math.PI*elapsed/length);
    gain*=1+swell*Math.min(1,length)*arch*arch;
    gain+=p.accent*Math.exp(-elapsed/.16);
    if(p.attack) gain*=smooth(elapsed/Math.min(attack,length*.4));
    if(p.release) gain*=smooth(left/Math.min(release,length*.45));
    if(p.repeat) gain*=.36+.64*smooth(elapsed/Math.min(.045,length*.4));
    if(p.nextRepeat) gain*=.36+.64*smooth(left/Math.min(.075,length*.4));
    return Math.max(0,Math.min(.95,gain));
  };
}
