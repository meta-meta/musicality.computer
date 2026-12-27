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
  // Derived from each arrangement's piano dynamic curve (classical-piano.mjs), in song seconds.
  'Air on the G String':{attack:.2,release:.34,swell:.12,points:[
    [0,.52],[20,.67],[35,.74],[48,.62],[52,.48],[54,.43],[68,.57],[83,.67],[96,.55],
    [100,.52],[102,.62],[117,.76],[131,.85],[148,.74],[163,.81],[179,.85],[194,.71],[204,.57],
    [205,.48],[218,.57],[235,.67],[250,.62],[266,.71],[281,.79],[294,.57],[303,.43],[309,.05]]},
  'Ave Maria (Schubert)':{attack:.2,release:.34,swell:.12,points:[
    [0,.43],[14,.38],[19,.48],[43,.62],[66,.74],[89,.67],[113,.57],[122,.43],[124,.48],
    [146,.67],[169,.81],[192,.71],[216,.57],[225,.43],[227,.43],[249,.55],[273,.67],[297,.52],
    [322,.38],[331,.31],[340,.24],[350,.05]]},
  'Ave Maria (Bach–Gounod)':{attack:.2,release:.34,swell:.12,points:[
    [0,.38],[13,.43],[16,.52],[32,.62],[47,.57],[62,.71],[77,.67],[92,.57],[107,.67],
    [122,.79],[136,.85],[151,.85],[165,.85],[179,.85],[194,.85],[209,.81],[223,.71],[239,.62],
    [254,.52],[267,.43],[277,.05]]},
  'Arabesque No. 1':{attack:.2,release:.34,swell:.12,points:[
    [0,.43],[7,.52],[12,.62],[22,.71],[33,.62],[43,.76],[63,.85],[78,.76],[91,.62],
    [98,.48],[99,.52],[117,.62],[134,.71],[151,.67],[166,.52],[169,.57],[180,.67],[189,.52],
    [192,.48],[203,.62],[218,.76],[238,.81],[259,.67],[273,.52],[281,.38],[287,.05]]},
  'Gymnopédie No. 1':{attack:.2,release:.34,swell:.12,points:[
    [0,.33],[12,.38],[34,.48],[50,.52],[55,.57],[77,.62],[87,.52],[99,.43],[104,.33],
    [107,.33],[118,.43],[140,.52],[156,.57],[161,.62],[182,.62],[193,.52],[202,.38],[208,.26],
    [215,.05]]},
  'Gymnopédie No. 2':{attack:.2,release:.34,swell:.12,points:[
    [0,.29],[12,.38],[31,.43],[34,.38],[50,.52],[66,.57],[69,.43],[77,.52],[91,.62],[96,.57],
    [102,.43],[105,.38],[126,.48],[129,.38],[134,.48],[150,.57],[159,.48],[164,.43],[170,.29],
    [177,.2],[181,.05]]},
  'Gymnopédie No. 3':{attack:.2,release:.34,swell:.12,points:[
    [0,.29],[12,.38],[29,.48],[35,.43],[46,.48],[52,.38],[58,.43],[72,.38],[78,.29],[81,.33],
    [87,.43],[103,.52],[112,.43],[120,.48],[132,.38],[138,.43],[152,.38],[158,.29],[165,.2],
    [172,.2],[176,.05]]},
  'Moonlight Sonata':{attack:.2,release:.34,swell:.12,points:[
    [0,.43],[11,.41],[18,.33],[20,.41],[38,.48],[56,.53],[67,.64],[82,.67],[95,.53],[102,.41],[104,.48],
    [113,.67],[122,.48],[139,.57],[152,.74],[160,.62],[174,.41],[182,.29],[183,.41],[201,.5],[214,.72],[222,.67],
    [240,.62],[252,.67],[259,.48],[261,.43],[280,.41],[294,.26],[302,.14],[311,.05]]},
  'Nocturne Op. 9 No. 2':{attack:.2,release:.34,swell:.12,points:[
    [0,.48],[3,.57],[14,.64],[20,.79],[23,.6],[25,.6],[34,.74],[42,.81],[46,.55],[48,.43],[54,.43],
    [59,.38],[60,.81],[66,.72],[70,.57],[72,.57],[80,.76],[86,.81],[89,.85],[90,.79],[92,.62],[96,.43],
    [102,.38],[107,.38],[108,.81],[114,.72],[118,.57],[120,.57],[129,.76],[134,.81],[137,.85],[139,.79],[141,.62],
    [144,.57],[150,.43],[156,.33],[162,.33],[168,.48],[174,.76],[177,.85],[183,.85],[186,.85],[193,.85],[195,.62],
    [198,.85],[200,.76],[204,.43],[207,.29],[214,.19],[218,.1],[223,.05]]},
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
