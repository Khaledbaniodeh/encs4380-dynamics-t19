// Wall limits and wrong wall readings. A row is one reading: {sensor, wall: was there really a wall, mm}. -1 means the sensor saw nothing in range.
import {key} from './analyzer.mjs?v=5';
import {SENSORS,TURN,blank,setSide} from './log.mjs?v=5';
export const ENOUGH=20;
const stats=v=>{const d=v.filter(x=>x>=0),n=v.length;return {n,none:n-d.length,mean:d.length?d.reduce((a,b)=>a+b,0)/d.length:null,min:d.length?Math.min(...d):null,max:d.length?Math.max(...d):null};};
export const summary=rows=>Object.fromEntries(SENSORS.map(s=>[s,Object.fromEntries([['wall',true],['open',false]].map(([k,w])=>[k,stats(rows.filter(r=>r.sensor===s&&r.wall===w).map(r=>r.mm))]))]));
// The limit goes half way between the farthest reading of a wall and the nearest reading of an open side. When those cross, no limit is right every time.
export function threshold({wall,open}){
 if(!wall.n||!open.n)return {state:'missing',at:null,room:null};
 if(wall.none||(open.min!==null&&open.min<=wall.max))return {state:'overlap',at:null,room:null};
 if(open.min===null)return {state:'none',at:null,room:null};
 return {state:Math.min(wall.n,open.n)<ENOUGH?'few':'ready',at:Math.round((wall.max+open.min)/2),room:Math.round((open.min-wall.max)/2)};
}
export function typed(text){
 const parts=String(text).replace(/[٠-٩]/g,c=>c.charCodeAt(0)-0x660).split(/[\s,;،]+/).filter(Boolean);if(!parts.length)throw Error('Type at least one reading in mm.');
 return parts.map(p=>{if(/^[-–—]$|^-1$/.test(p))return -1;if(!/^\d+(\.\d+)?$/.test(p)||+p>4000)throw Error('"'+p.slice(0,20)+'" is not a reading in mm. Use numbers from 0 to 4000, or - when the sensor saw nothing.');return Math.round(+p);});
}
const sides=s=>SENSORS.filter(k=>s.see[k]).map(k=>({sensor:k,read:s.see[k],mm:s.mm?.[k]??null,d:(s.heading+TURN[k])&3}));
export const fits=(run,ref)=>!!ref&&ref.w===run.w&&ref.h===run.h;
// Sorts the distances of a run by what the real maze has there, whatever the robot decided
export const fromRun=(senses,ref)=>senses.flatMap(s=>sides(s).filter(k=>k.mm!==null&&ref.cells[key(s.x,s.y)]).map(k=>({sensor:k.sensor,wall:ref.cells[key(s.x,s.y)][k.d]==='1',mm:k.mm})));
export function wrongReadings({run,senses},ref){
 const known=fits(run,ref),all=[],cells=blank(run.w,run.h);
 for(const s of senses)for(const k of sides(s)){const before=cells[key(s.x,s.y)][k.d],truth=known?ref.cells[key(s.x,s.y)][k.d]:null;setSide(run,cells,s.x,s.y,k.d,k.read);
  if(known?truth!==k.read:before!=='?'&&before!==k.read)all.push({x:s.x,y:s.y,...k,truth,before,line:s.line,moveIndex:s.moveIndex,phase:s.phase,fixedAt:null,dumps:[]});}
 if(known)for(const w of all){
  const o=[w.x+[0,1,0,-1][w.d],w.y+[1,0,-1,0][w.d]],same=(s,k)=>(s.x===w.x&&s.y===w.y&&k.d===w.d)||(s.x===o[0]&&s.y===o[1]&&k.d===((w.d+2)&3));
  w.fixedAt=senses.find(s=>s.line>w.line&&sides(s).some(k=>same(s,k)&&k.read===w.truth))?.moveIndex??null;
  w.dumps=run.dumps.filter(d=>d.line>w.line&&d.cells[key(w.x,w.y)]?.[w.d]===w.read).map(d=>d.n);
 }
 return all;
}
export const toCsv=rows=>'sensor,wall,mm\r\n'+rows.map(r=>[r.sensor,r.wall?'yes':'no',r.mm].join(',')+'\r\n').join('');
