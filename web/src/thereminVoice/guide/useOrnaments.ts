import {useState} from 'react';

const KEY='theremin.guide.ornaments.v1';

/** Whether pieces that have ornaments play them (the default) or their simplified line, kept in this browser. */
export function useOrnaments() {
  const [ornaments,setOrnaments]=useState(()=>{try{return localStorage.getItem(KEY)!=='0';}catch{return true;}});
  return [ornaments,(on:boolean)=>{
    setOrnaments(on);
    try{localStorage.setItem(KEY,on?'1':'0');}catch{/* this visit only */}
  }] as const;
}
