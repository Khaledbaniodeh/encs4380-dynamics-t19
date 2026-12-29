// Separate passive wheel observations from the control/acceptance sample series.
const CONTROL=[1,2,3],CAPTURE_MS=1500;
const targetStop=run=>['hardware','imported-review'].includes(run?.source)&&run.stop==='target'&&[4,5].includes(run.config?.mode)&&run.data?.at(-1)?.running===0;
export const postStopPending=run=>targetStop(run)&&run.data.at(-1).phase===6;
// Firmware without phases 4 to 6 stops with its last control phase. It freezes its own speed and distance at the cutoff, but
// every later packet still carries the live raw encoder counts, so the wheel movement can be worked out from those.
const countsOnly=run=>targetStop(run)&&CONTROL.includes(run.data.at(-1).phase);
export const postStopExpected=run=>run?.source==='hardware'&&(postStopPending(run)||countsOnly(run));
const tail=run=>Array.isArray(run?.postStop)?run.postStop:[];
// Speed is the change in counts since the previous packet over the time between them: zero only if the counts did not change.
// Distance continues from the last running packet, where the counts and the firmware's distance belong to the same instant.
function fromCounts(run,f){
 const c=run.config,ref=run.data.findLast(t=>t.running===1),last=tail(run).at(-1)||run.data.at(-1),dt=(f.ms-last.ms)/1000;
 if(!ref||!(dt>0)||![f,ref,last].every(t=>Number.isInteger(t.rawL)&&Number.isInteger(t.rawR)))return null;
 const moved=(from,w)=>((f['raw'+w]-from['raw'+w])|0)*c['sign'+w]/c['ticks'+w]+0;
 const l=ref.l+moved(ref,'L'),r=ref.r+moved(ref,'R'),dl=l-last.l,dr=r-last.r,turn=(dr-dl)/c.track,mid=last.heading+turn/2,heading=last.heading+turn;
 return {...f,l,r,vl:moved(last,'L')/dt,vr:moved(last,'R')/dt,x:last.x+(dl+dr)/2*Math.cos(mid),y:last.y+(dl+dr)/2*Math.sin(mid),heading,deg:heading*180/Math.PI,distance:(l+r)/2,error:r-l,
  p:0,i:0,w:0,base:0,correction:0,saturated:0,phase:f.elapsed-run.data.at(-1).elapsed>=CAPTURE_MS?5:4,speed_source:'raw-counts'};
}
// Returns the stored sample, or false if the packet does not belong to this capture
export function appendPostStop(run,packet){
 if(!postStopExpected(run)||tail(run).at(-1)?.phase===5||packet.id!==run.id||packet.running!==0||packet.reason!=='target'||packet.pwmL!==0||packet.pwmR!==0)return false;
 const counts=!postStopPending(run);if(!(counts?CONTROL:[4,5]).includes(packet.phase))return false;
 const frame=counts?fromCounts(run,packet):packet,stop=run.data.at(-1),last=tail(run).at(-1)||stop;
 if(!frame||!['elapsed','ms','vl','vr','l','r'].every(k=>Number.isFinite(frame[k]))||frame.elapsed<=last.elapsed||frame.elapsed-stop.elapsed>2500)return false;
 (run.postStop??=[]).push(frame);return frame;
}
export const motionData=run=>[...(run?.data||[]),...tail(run)];
export function telemetryData(run){
 if(!postStopPending(run)&&!tail(run).length)return run?.data||[];
 return [...(run.data||[]).map(t=>({...t,sample_stage:'control'})),...tail(run).map(t=>({...t,sample_stage:'post-stop'}))];
}
export function postStopNote(run){
 const samples=tail(run),last=samples.at(-1);
 if(!last)return postStopPending(run)?'No post-stop samples received; stopping speed is not verified.':'';
 if(last.phase!==5)return 'Partial passive post-stop capture; stopping speed is not verified.';
 return 'Passive encoder capture after motor cutoff'+(last.speed_source==='raw-counts'?', worked out from the raw encoder counts':'')+': final measured wheel speeds '+last.vl.toFixed(1)+' / '+last.vr.toFixed(1)+' mm/s.';
}
