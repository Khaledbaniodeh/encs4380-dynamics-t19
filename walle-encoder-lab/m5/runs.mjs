// Saved runs. A full run is about 200 readings of 48 values, and the browser gives this page about 5 MB. So the readings are
// kept by column: a value that never changes is written once, a counter as its start and step, the rest with five decimals.
const KEY='walle-m5-v1-runs',round=v=>typeof v==='number'?(Number.isFinite(v)?+v.toFixed(5):null):v??null;
function column(a){
 if(a.every(v=>v===a[0]))return {is:a[0]};
 const step=a[1]-a[0];if(a.every((v,i)=>Number.isInteger(v)&&v===a[0]+i*step))return {from:a[0],step};
 return a;
}
const at=(c,i)=>Array.isArray(c)?c[i]:'is' in c?c.is:c.from+i*c.step;
export function pack(run){
 if(!run||!Array.isArray(run.data))return run;const {data}=run,names=[...new Set(data.flatMap(t=>Object.keys(t)))];
 return {...run,data:{n:data.length,columns:Object.fromEntries(names.map(k=>[k,column(data.map(t=>round(t[k])))]))}};
}
// Runs saved by earlier versions hold a plain list and pass through unchanged
export function unpack(run){
 const d=run?.data;if(!d||Array.isArray(d)||!d.columns)return run;const names=Object.entries(d.columns);
 return {...run,data:Array.from({length:d.n},(_,i)=>{const t={};for(const [k,c] of names){const v=at(c,i);if(v!==null)t[k]=v;}return t;})};
}
const packed=new WeakMap(),once=run=>{if(!packed.has(run))packed.set(run,pack(run));return packed.get(run);};
export function loadRuns(){try{return (JSON.parse(localStorage.getItem(KEY))||[]).map(unpack);}catch{return [];}}
// Throws when the browser has no room left; the caller must say so
export function saveRuns(runs){localStorage.setItem(KEY,JSON.stringify(runs.map(once)));}
export const isRuns=key=>key===KEY;
