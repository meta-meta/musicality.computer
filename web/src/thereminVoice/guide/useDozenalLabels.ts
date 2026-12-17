import {useSyncExternalStore} from 'react';

const key='theremin.guide.dozenal.v1';
const listeners=new Set<()=>void>();
function read() {
  try {return localStorage.getItem(key)==='true';}
  catch {return false;}
}
let current=read();
function publish(value:boolean){
  current=value;
  listeners.forEach(listener=>listener());
}
function onStorage(event:StorageEvent){
  if(event.key===key || event.key===null)publish(read());
}
function subscribe(listener:()=>void){
  if(!listeners.size)window.addEventListener('storage',onStorage);
  listeners.add(listener);
  return ()=>{
    listeners.delete(listener);
    if(!listeners.size)window.removeEventListener('storage',onStorage);
  };
}
function change(value:boolean){
  try {localStorage.setItem(key,String(value));}
  catch { /* Keep the selection in memory for this session. */ }
  publish(value);
}
export function useDozenalLabels(){
  return [useSyncExternalStore(subscribe,()=>current),change] as const;
}
