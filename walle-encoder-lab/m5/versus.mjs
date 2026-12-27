// Puts two runs next to each other: which run to offer first, the numbers side by side, and what makes them hard to compare.
import {metrics} from './model.mjs?v=10';
import {contacts,lateral,stopName} from './diagnose.mjs?v=10';
import {gainName} from './gains.mjs?v=10';
const n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—',side=v=>Math.abs(v)<.05?'0.0':n(Math.abs(v))+(v>0?' left':' right');
export const nameOf=r=>(r.label||r.section||'Run')+(r.config?', '+gainName(r)+', '+r.config.target+' mm':'');
const key=r=>gainName(r)+'/'+r.config.pwm;
export const comparable=(run,runs)=>runs.filter(r=>r!==run&&r.id!==run.id&&r.data?.length&&r.config);
// The run to start with: the latest over the same distance with other gains, then the latest over the same distance, then the latest
export function partner(run,runs){const a=comparable(run,runs),same=a.filter(r=>r.config.target===run.config.target);return same.filter(r=>key(r)!==key(run)).at(-1)||same.at(-1)||a.at(-1)||null;}
function facts(r,calibrated){
 const last=r.data.at(-1),m=metrics({...r,physical:r.physical||{}}),hit=contacts(r.data,r.config,calibrated)[0];
 return {done:r.stop==='target',stop:stopName(r.stop),off:last.distance-r.config.target,at:last.distance,max:m.max,final:Math.abs(m.final),settled:m.settled,side:lateral(last,r.config,calibrated).y,hit,time:last.elapsed/1000};
}
// Each row: name, unit, this run, other run, and which one did better (0, 1 or null when it is a tie or not a fair question)
export function versus(a,b,calA,calB){
 const A=facts(a,calA),B=facts(b,calB),fair=A.done&&B.done&&a.config.target===b.config.target;
 const best=(x,y,tie=.05)=>!fair||!Number.isFinite(x)&&!Number.isFinite(y)?null:!Number.isFinite(x)?1:!Number.isFinite(y)?0:Math.abs(x-y)<=tie?null:x<y?0:1;
 const rows=[['Stopped at','mm',n(A.at),n(B.at),best(Math.abs(A.off),Math.abs(B.off))],['Largest mismatch','mm',n(A.max),n(B.max),best(A.max,B.max)],['Mismatch at the end','mm',n(A.final),n(B.final),best(A.final,B.final)],['Settled after','s',n(A.settled??NaN),n(B.settled??NaN),best(A.settled??NaN,B.settled??NaN)],
  ['Off centre at the end','mm',side(A.side),side(B.side),best(Math.abs(A.side),Math.abs(B.side))],['Wall contact','',A.hit?'At '+n(A.hit.x,0)+' mm':'None seen',B.hit?'At '+n(B.hit.x,0)+' mm':'None seen',!fair||!!A.hit===!!B.hit?null:A.hit?1:0],['Run time','s',n(A.time),n(B.time),null]];
 const notes=[];if(a.config.target!==b.config.target)notes.push('The distances differ: '+a.config.target+' and '+b.config.target+' mm.');if(a.config.pwm!==b.config.pwm)notes.push('Base PWM differs: '+a.config.pwm+' and '+b.config.pwm+'.');if((a.source==='simulation')!==(b.source==='simulation'))notes.push('One is a robot run, the other a simulation.');
 for(const [who,f] of [['This run',A],['The other run',B]])if(!f.done)notes.push(who+' did not reach the target: '+f.stop.toLowerCase()+'.');
 return {rows,notes,fair};
}
