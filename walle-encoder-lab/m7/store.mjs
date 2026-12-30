// Opened and recorded runs stay in this browser only (IndexedDB), with their real maze and photo. When it is not available they last until the page closes.
const wish=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
export async function openStore(idb=globalThis.indexedDB){
 try{if(!idb)throw 0;const q=idb.open('walle-m7',1);q.onupgradeneeded=()=>q.result.createObjectStore('runs',{keyPath:'id'});const db=await wish(q),s=mode=>db.transaction('runs',mode).objectStore('runs');
  return {lasting:true,all:async()=>(await wish(s('readonly').getAll())).sort((a,b)=>a.id-b.id),put:r=>wish(s('readwrite').put(r)),remove:id=>wish(s('readwrite').delete(id))};}
 catch{const m=new Map();return {lasting:false,all:async()=>[...m.values()].sort((a,b)=>a.id-b.id),put:async r=>{m.set(r.id,structuredClone(r));},remove:async id=>{m.delete(id);}};}
}
export function nameFor(runs,name){const base=String(name).trim().slice(0,80)||'Run',used=new Set(runs.map(r=>r.name));let n=base,i=2;while(used.has(n))n=base+' ('+i+++')';return n;}
