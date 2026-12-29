// Separate passive wheel observations from the control/acceptance sample series.
export const postStopPending=run=>['hardware','imported-review'].includes(run?.source)&&run.stop==='target'&&[4,5].includes(run.config?.mode)&&run.data?.at(-1)?.phase===6&&run.data.at(-1).running===0;
const tail=run=>Array.isArray(run?.postStop)?run.postStop:[];
export function appendPostStop(run,frame){
 if(run?.source!=='hardware'||!postStopPending(run)||tail(run).at(-1)?.phase===5||frame.id!==run.id||frame.running!==0||frame.reason!=='target'||![4,5].includes(frame.phase)||frame.pwmL!==0||frame.pwmR!==0)return false;
 const stop=run.data.at(-1),last=tail(run).at(-1)||stop;
 if(!['elapsed','ms','vl','vr','l','r'].every(k=>Number.isFinite(frame[k]))||frame.elapsed<=last.elapsed||frame.elapsed-stop.elapsed>2500)return false;
 (run.postStop??=[]).push(frame);return true;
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
 return 'Passive encoder capture after motor cutoff: final measured wheel speeds '+last.vl.toFixed(1)+' / '+last.vr.toFixed(1)+' mm/s.';
}
