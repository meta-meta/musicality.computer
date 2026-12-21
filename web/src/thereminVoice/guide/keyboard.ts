export const pitchNames=['C','C♯ / D♭','D','E♭','E','F','F♯ / G♭','G','A♭','A','B♭','B'];
export const keyboardKey='theremin.keyboard.v1';
export type Keyboard={mode:'song'|'concert'|'custom'; custom:number; relative:boolean; a4:number; song:string; shift:number};
// No piece at first (song ''): one is chosen in the performance guide. Without one, Song key falls back to C.
export const defaultKeyboard:Keyboard={mode:'song',custom:0,relative:false,a4:440,song:'',shift:0};
/** Whether a piece is chosen, so the keyboard follows its key. */
export const hasPiece=(k:Keyboard)=>k.song in keys;
// Home notes for the three chromatic studies are editorial choices.
const keys:Record<string,[number,boolean]>={
  'The Swan':[7,false], 'Clair de lune':[1,false], 'Vocalise':[1,true],
  'Air on the G String':[2,false], 'Ave Maria (Schubert)':[10,false], 'Ave Maria (Bach–Gounod)':[0,false],
  'Arabesque No. 1':[4,false], 'Gymnopédie No. 1':[2,false], 'Gymnopédie No. 2':[0,false], 'Gymnopédie No. 3':[9,true],
  'Happy Birthday':[2,false], 'Danny Boy':[0,false], 'Amazing Grace':[7,false],
  'Night Signal':[2,true], 'Last Transmission':[0,true], 'Orbital Drift':[4,true],
};
export const pc=(note:number)=>((note%12)+12)%12;
export function home(k:Keyboard) {
  if (k.mode==='concert') return 0;
  if (k.mode==='custom') return k.custom;
  const key=keys[k.song];
  return key ? pc(key[0]+k.shift+(key[1] && k.relative?3:0)) : 0;
}
export const tuningShift=(a4:number)=>12*Math.log2(a4/440);
export function readKeyboard():Keyboard {
  try {
    const k=JSON.parse(localStorage.getItem(keyboardKey)??'null');
    if (k && ['song','concert','custom'].includes(k.mode) && Number.isInteger(k.custom) &&
        k.custom>=0 && k.custom<12 && Number.isFinite(k.a4) && k.a4>=380 && k.a4<=500 &&
        Number.isInteger(k.shift) && Math.abs(k.shift)<=48 && typeof k.song==='string')
      return k;
  } catch { /* private browser */ }
  return defaultKeyboard;
}
export function saveKeyboard(k:Keyboard) {
  try {localStorage.setItem(keyboardKey,JSON.stringify({...k,home:home(k)}));} catch { /* in-memory only */ }
}
// Select the conventional signature with the fewest accidentals. Minor uses
// its relative major. The displayed keyboard may itself be transposed.
const fifths=[0,-5,2,-3,4,-1,6,1,-4,3,-2,5];
const sharpNames=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const flatNames=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
export function spelling(k:Keyboard,offset=home(k)){
  const key=keys[k.song];
  if(!key) return sharpNames;
  const tonic=pc(key[0]+k.shift-offset);
  const count=fifths[pc(tonic+(key[1]?3:0))];
  const notes=[...(count<0?flatNames:sharpNames)];
  if(count>=6) notes[5]='E♯';
  if(key[1]){
    // Use the raised seventh for harmonic minor rather than a flattened tonic.
    notes[pc(tonic-1)]=['B','B♯','C♯','D','D♯','E','E♯','F♯','F𝄪','G♯','A','A♯'][tonic];
  }
  return notes;
}
export function describeKey(k:Keyboard) {
  const key=keys[k.song];
  const title=key?k.song+' · '+spelling(k,0)[pc(key[0]+k.shift)]+(key[1]?' minor':' major'):'Imported song · concert fallback';
  return title+' · Home note '+(k.mode==='song'?spelling(k,0)[home(k)]:pitchNames[home(k)])+' · A4 = '+k.a4+' Hz';
}
