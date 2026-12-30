// What M7 asks for, judged only from the log and the real maze. A check waits when the log cannot answer it; it never passes on a guess.
import {phaseMetrics,snapshotStats} from './analyzer.mjs?v=5';
import {seconds} from './log.mjs?v=5';
import {fits} from './sensors.mjs?v=5';
export const NAMES=['Explore','Return','Speed run'],HUES=['#ffb067','#7fe0ff','#8fe3b0'];
const s1=v=>v.toFixed(1)+' s',many=(n,w)=>n+' '+w+(n===1?'':'s'),at=c=>'('+c[0]+', '+c[1]+')';
export function phases(l){
 const t=seconds(l);if(!l.run.ok)return NAMES.map((name,i)=>({name,hue:HUES[i],moves:0,turns:0,seconds:null,perCell:null,begun:false,done:false,visited:0,revisits:0,longest:0}));
 return phaseMetrics(l.run).map((m,i)=>({name:NAMES[i],hue:HUES[i],moves:m.moves,turns:m.dirChanges,seconds:t[i],perCell:t[i]!==null&&m.moves?t[i]/m.moves:null,begun:m.begun,done:!!l.run.markers.done[i]?.ok,visited:m.unique,revisits:m.revisits,longest:m.longest,start:m.start,visits:m.visits}));
}
export function passChecks(l,ref){
 const {run}=l,out=[],add=(id,title,state,text)=>out.push({id,title,state,text}),mk=run.markers.done,p=phases(l);
 for(const [i,id,title,wait] of [[0,'goal','Goal reached','No run has reached the goal yet.'],[1,'home','Returned to the start by itself','Waiting for the way back.']])
  add(id,title,!mk[i]?'wait':mk[i].ok?'pass':'fail',!mk[i]?wait:mk[i].ok?'At '+at(mk[i].at)+' after '+many(p[i].moves,'move')+'.':'The log says '+at(mk[i].at)+', but '+(mk[i].problems||[]).join(' and ')+'.');
 const [a,,b]=p,title='Faster second run';
 if(!mk[2]?.ok||!mk[0]?.ok)add('fast',title,mk[2]&&!mk[2].ok?'fail':'wait',mk[2]&&!mk[2].ok?'The second run did not end at the goal.':'Waiting for the second run to end at the goal.');
 else if(a.seconds!==null&&b.seconds!==null)add('fast',title,b.seconds<a.seconds?'pass':'fail',s1(b.seconds)+' against '+s1(a.seconds)+' for the first.');
 else add('fast',title,'part',b.moves+' moves against '+a.moves+', but this log has no times. Connect the ESP32 here during the run to record them.');
 const last=run.dumps.at(-1),m='Map matches the real maze';
 if(!mk[2]||!last)add('map',m,'wait','Checked with the last map, after the second run.');
 else if(!last.valid)add('map',m,'fail','The last map did not arrive whole. '+dumpFault(last));
 else if(!ref)add('map',m,'wait','Add the real maze to compare.');
 else if(!fits(run,ref))add('map',m,'fail','The real maze is '+ref.w+'×'+ref.h+', the log is '+run.w+'×'+run.h+'.');
 else{const s=snapshotStats(run,last,ref);add('map',m,s.wrong.length?'fail':'pass',s.wrong.length?many(s.wrong.length,'side')+' of the last map '+(s.wrong.length===1?'is':'are')+' wrong.':'All '+s.sidesKnown+' known sides are right.'+(s.sidesUnknown?' '+many(s.sidesUnknown,'side')+' never seen.':''));}
 return out;
}
export function dumpFault(d){
 const c=d.checks;return !c.terminated?'It has no @END line.':!c.dims?'Its size is not the size of the run.':!c.complete?many(d.missing.length,'cell')+' missing.':!c.clean?'Some of its lines are damaged or repeated.':!c.crc?'Its CRC does not match its lines.':!c.countField||!c.lineCount?'Its cell count is wrong.':'';
}
export function logState(l){
 const {run}=l;if(!run.ok)return {state:'fail',text:run.fatal};const bad=run.dumps.filter(d=>!d.valid);
 if(l.faults.length)return {state:'fail',text:'The robot stopped itself: '+l.faults.at(-1).text};
 if(bad.length)return {state:'fail',text:'Map '+bad[0].n+': '+dumpFault(bad[0])};
 return run.dumps.length?{state:'pass',text:many(run.dumps.length,'map')+' received whole, CRC right.'}:{state:'wait',text:'No map in this log yet.'};
}
