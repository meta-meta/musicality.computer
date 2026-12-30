import {MenuClient, listenToMenu} from '../../thereminMenu/headset.ts';

// The accompaniment settings are a file on the headset (Accompaniments.json, beside the presets' folders), so they
// can be copied off, shared and backed up as the presets can. This page's storage is only its working copy: the
// file replaces it as the page loads, and every change goes back to the file.

/** What pieces without an accompaniment of their own use. */
export const SHARED_KEY='theremin.piano.v1';
/** Each piece's own accompaniment, by the piece's name. */
export const PIECES_KEY='theremin.piano.pieces.v1';
// Changed here and not yet in the file, as when the app closes at once after a change: then this copy is the newer.
const UNSAVED_KEY='theremin.accompaniments.unsaved';
const SAVE_AFTER_MS=1000, RETRY_AFTER_MS=10000;

const parse=(text:string|null):Record<string,unknown>|null=>{
  try {
    const value:unknown=JSON.parse(text??'null');
    return value && typeof value==='object' && !Array.isArray(value)?value as Record<string,unknown>:null;
  } catch {return null;}
};

/** The file's text for what this page has, or '' if the player has set nothing. */
export function toFile(shared:string|null,pieces:string|null) {
  const own=parse(pieces), common=parse(shared);
  if (!common && !Object.keys(own??{}).length) return '';
  return JSON.stringify({version:1,...common && {shared:common},pieces:own??{}},null,2)+'\n';
}

/** A file's two parts as this page keeps them, or null if it is not one of ours. */
export function fromFile(text:string):{shared:string|null; pieces:string}|null {
  const file=parse(text);
  if (!file || !(file.shared || file.pieces)) return null;
  return {shared:file.shared?JSON.stringify(file.shared):null,pieces:JSON.stringify(file.pieces??{})};
}

const mine=()=>toFile(localStorage.getItem(SHARED_KEY),localStorage.getItem(PIECES_KEY));
const client=new MenuClient();
const readers=new Set<()=>void>();
let started=false, ready=false, timer:number|undefined;

/** Reads the file once a page load, when the headset first answers. */
export function startAccompaniments() {
  if (started) return;
  started=true;
  listenToMenu(reply=>{
    client.receive(reply);
    if (ready) return;
    ready=true;
    // After this answer has been handled everywhere.
    setTimeout(()=>void load(),0);
  });
}

async function load() {
  try {
    const {text}=await client.send({op:'loadAccompaniments'});
    const file=fromFile(text);
    if (file && localStorage.getItem(UNSAVED_KEY)===null) {
      if (file.shared) localStorage.setItem(SHARED_KEY,file.shared);
      else localStorage.removeItem(SHARED_KEY);
      localStorage.setItem(PIECES_KEY,file.pieces);
      readers.forEach(read=>read());
    // No file yet: what was set before there was one.
    } else if (mine()) await save();
  } catch (e) {console.warn('The accompaniments were not read from the headset.',e);}
}

async function save() {
  const text=mine();
  if (!text) return;
  await client.send({op:'saveAccompaniments',settings:text});
  if (mine()===text) localStorage.removeItem(UNSAVED_KEY);
}

/** Keeps a change: here at once, and in the file once the changes rest. */
export function keepAccompaniments(key:typeof SHARED_KEY|typeof PIECES_KEY,value:object) {
  try {
    localStorage.setItem(key,JSON.stringify(value));
    localStorage.setItem(UNSAVED_KEY,'1');
  } catch {return; /* This visit only. */}
  schedule(SAVE_AFTER_MS);
}

function schedule(after:number) {
  clearTimeout(timer);
  timer=window.setTimeout(()=>{
    // Outside the headset there is no file, and until it answers load() will send what is unsaved.
    if (ready) save().catch(e=>{console.warn('The accompaniments were not saved to the headset.',e);schedule(RETRY_AFTER_MS);});
  },after);
}

/** Calls read when the file has replaced this page's copy. Returns the unsubscribe function. */
export function onAccompanimentsRead(read:()=>void) {
  readers.add(read);
  return ()=>{readers.delete(read);};
}
