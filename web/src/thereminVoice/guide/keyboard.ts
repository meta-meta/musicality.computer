export const pitchNames=['C','D♭ / C♯','D','E♭','E','F','F♯ / G♭','G','A♭','A','B♭','B'];
export const keyboardKey='theremin.keyboard.v1';
export type Keyboard={mode:'song'|'concert'|'custom'; custom:number; relative:boolean; a4:number; song:string; shift:number};
// No piece at first (song ''): one is chosen in the melody guide. Without one, Song key falls back to C.
export const defaultKeyboard:Keyboard={mode:'song',custom:0,relative:false,a4:440,song:'',shift:0};
/** Whether a piece is chosen, so the keyboard follows its key. */
export const hasPiece=(k:Keyboard)=>k.song in keys;
// Home notes for the three chromatic studies are editorial choices.
const keys:Record<string,[number,boolean]>={
  'The Swan':[7,false], 'Clair de lune':[1,false], 'Vocalise':[1,true],
  'Air on the G String':[2,false], 'Ave Maria (Schubert)':[10,false], 'Ave Maria (Bach–Gounod)':[0,false],
  'Arabesque No. 1':[4,false], 'Gymnopédie No. 1':[2,false], 'Gymnopédie No. 2':[0,false], 'Gymnopédie No. 3':[9,true],
  'Moonlight Sonata':[1,true], 'Nocturne Op. 9 No. 2':[3,false],
  'Happy Birthday':[2,false], 'Danny Boy':[0,false], 'Amazing Grace':[7,false],
  'Ode to Joy':[2,false], "Brahms' Lullaby":[3,false], 'Greensleeves':[4,true], 'Largo (New World)':[1,false],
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
  // home and names (the pitch line's labels, from the home note up) are for the headset, which reads this.
  try {localStorage.setItem(keyboardKey,JSON.stringify({...k,home:home(k),names:spelling(k)}));} catch { /* in-memory only */ }
}
/** Settings stored before names were kept get them, for the headset's labels. */
export function addKeyboardNames() {
  try {
    const stored=localStorage.getItem(keyboardKey);
    if(stored && !stored.includes('"names"')) saveKeyboard(readKeyboard());
  } catch { /* private browser */ }
}
// Note names for a key. The key's own notes follow its signature (a minor key also has its raised
// seventh). The rest are flats except the raised fourth, as the key of C is usually written: D♭, E♭, F♯,
// A♭ and B♭. Outside the key, a name such as C♭, F♭ or a double flat gives way to the plain note.
const majorTonics=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const minorTonics=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','B♭','B'];
const letters='CDEFGAB', naturals=[0,2,4,5,7,9,11];
// How many letters above the tonic each semitone is written: ♭2 is the second letter, ♯4 the fourth.
const steps=[0,1,1,2,2,3,3,4,5,5,6,6];
const accidentals=['𝄫','♭','','♯','𝄪'];
const majorScale=[0,2,4,5,7,9,11], minorScale=[0,2,3,5,7,8,10,11];
function keyNames(tonic:number,minor:boolean){
  const first=letters.indexOf((minor?minorTonics:majorTonics)[tonic][0]);
  const names:string[]=[];
  for(let i=0;i<12;i++){
    const note=pc(tonic+i), letter=(first+steps[i])%7;
    const accidental=pc(note-naturals[letter]+6)-6;
    const plain=naturals.indexOf(note);
    names[note]=!(minor?minorScale:majorScale).includes(i) && plain>=0 ? letters[plain]
      : letters[letter]+accidentals[accidental+2];
  }
  return names;
}
/** The 12 pitch classes' names, counted from offset (the home note by default): in the piece's key, or
 *  with no piece in the home note's own major key. */
export function spelling(k:Keyboard,offset=home(k)){
  const key=keys[k.song];
  return key ? keyNames(pc(key[0]+k.shift-offset),key[1]) : keyNames(pc(home(k)-offset),false);
}
/** The piece, its key, the home note and the tuning; without the piece's name where that is already shown. */
export function describeKey(k:Keyboard,named=true) {
  const key=keys[k.song];
  const title=key?(named?k.song+' · ':'')+spelling(k,0)[pc(key[0]+k.shift)]+(key[1]?' minor':' major'):'Imported song · concert fallback';
  return title+' · Home note '+(k.mode==='song'?spelling(k,0)[home(k)]:pitchNames[home(k)])+' · A4 = '+k.a4+' Hz';
}
