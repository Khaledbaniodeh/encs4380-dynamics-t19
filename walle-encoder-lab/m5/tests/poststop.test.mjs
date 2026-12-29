import test from 'node:test';
import assert from 'node:assert/strict';
import {appendPostStop,motionData,telemetryData,postStopNote,postStopPending,postStopExpected} from '../poststop.mjs';
import {metrics,status,defaults,parse,keys} from '../model.mjs';
import {pack,unpack} from '../runs.mjs';
import {plotSet} from '../chart.mjs';
const series={id:1,target:910,tolerance:10};
function frame(extra={}){return {id:9,ms:10000,elapsed:10000,running:0,reason:'target',phase:6,pwmL:0,pwmR:0,vl:65,vr:66,l:910,r:910,distance:910,error:0,deg:0,y:0,...extra};}
function run(){return {id:9,source:'hardware',section:'Final Acceptance',series:1,config:{...defaults,mode:5},stop:'target',physical:{distance:910,contact:'no',centre:'yes'},data:[frame({ms:9900,elapsed:9900,running:1,reason:'running',phase:3,pwmL:40,pwmR:40}),frame()]};}
test('capture uses only actual new same-run disarmed tail samples; original acceptance unchanged',()=>{
 const r=run(),before=metrics(r),result=status(r,series),original=JSON.stringify(r.data);
 assert(postStopPending(r));
 for(const bad of [{id:10},{pwmL:1},{running:1},{reason:'manual-stop'},{phase:3},{elapsed:9999},{elapsed:13000},{vl:NaN}])assert(!appendPostStop(r,frame({ms:10100,elapsed:10100,phase:4,...bad})));
 const a=frame({ms:10100,elapsed:10100,phase:4,vl:13,vr:15,l:911,r:911}),b=frame({ms:11500,elapsed:11500,phase:5,vl:0,vr:0,l:912,r:912});
 assert(appendPostStop(r,a));assert(!appendPostStop(r,a));assert(appendPostStop(r,b));assert(!appendPostStop(r,frame({ms:11600,elapsed:11600,phase:4})));
 assert.equal(JSON.stringify(r.data),original);assert.deepEqual(metrics(r),before);assert.equal(result,'PASS');assert.equal(status(r,series),result);
 assert.deepEqual(motionData(r).slice(-2),[a,b]);assert.deepEqual(telemetryData(r).map(t=>t.sample_stage),['control','control','post-stop','post-stop']);
 assert.deepEqual(unpack(pack(r)).postStop,r.postStop);
 assert.match(plotSet(r.data,'motion',r.config,motionData(r))[0],/11\.50, 0\.00/);
 assert.match(postStopNote(r),/0\.0 \/ 0\.0/);
});
test('old firmware and simulations cannot gain fabricated coast data; incomplete traces stay incomplete',()=>{
 const old=run();old.data.at(-1).phase=3;
 assert(!appendPostStop(old,frame({phase:4,elapsed:10100})));assert.deepEqual(telemetryData(old),old.data);assert.equal(postStopNote(old),'');
 const sim=run();sim.source='simulation';assert(!appendPostStop(sim,frame({phase:4,elapsed:10100})));
 const r=run();assert.match(postStopNote(r),/not verified/);assert(appendPostStop(r,frame({phase:4,elapsed:10100,vl:20})));assert.match(postStopNote(r),/Partial/);assert(appendPostStop(r,frame({phase:5,elapsed:11500,vl:5,vr:7})));assert.match(postStopNote(r),/5\.0 \/ 7\.0/);
});
test('new phase markers retain the existing 39-field M5T protocol',()=>{
 for(const phase of [4,5,6]){
  const raw=Object.fromEntries(keys.map(k=>[k,0]));Object.assign(raw,{reason:'target',id:9,ms:100,elapsed:100,phase});
  assert.equal(parse('M5T,'+keys.map(k=>raw[k]).join(',')).phase,phase);
 }
});
// The installed firmware: at the cutoff its speed, distance and control phase freeze, and only the raw counts stay live.
const frozen={vl:51,vr:51.2,l:910,r:910,distance:910,error:0,x:910,y:0,heading:0,deg:0,phase:3,p:.4,i:.2,w:0,base:40,correction:.6};
const counts=(elapsed,rawL,rawR,extra={})=>frame({...frozen,ms:elapsed+5000,elapsed,rawL,rawR,...extra});
function countsRun(){const r=run();r.data=[counts(9900,17873,-17757,{running:1,reason:'running',pwmL:40,pwmR:40}),counts(10000,17900,-17780)];return r;}
test('without capture phases, speed comes only from raw count changes and reaches zero only when the counts stop',()=>{
 const r=countsRun(),before=metrics(r),original=JSON.stringify(r.data),near=(a,b)=>assert(Math.abs(a-b)<1e-9,a+' is not '+b);
 assert(postStopExpected(r));assert(!postStopPending(r));
 for(const bad of [{id:10},{pwmL:1},{running:1},{reason:'manual-stop'},{phase:4},{phase:6},{elapsed:9999},{elapsed:13000},{rawL:undefined},{rawR:1.5}])assert(!appendPostStop(r,counts(10100,17920,-17800,bad)));
 const a=appendPostStop(r,counts(10100,17920,-17800));
 near(a.vl,20/defaults.ticksL/.1);near(a.vr,20/defaults.ticksR/.1);near(a.l,910+47/defaults.ticksL);near(a.r,910+43/defaults.ticksR);near(a.distance,(a.l+a.r)/2);near(a.error,a.r-a.l);
 assert.equal(a.phase,4);assert.equal(a.speed_source,'raw-counts');assert.equal(a.base,0);
 // A lost packet makes the interval longer; the movement in it is averaged over the real time
 near(appendPostStop(r,counts(10300,17926,-17800)).vl,6/defaults.ticksL/.2);
 assert(Object.is(r.postStop.at(-1).vr,0));
 const end=appendPostStop(r,counts(11500,17926,-17800));assert.equal(end.phase,5);assert(Object.is(end.vl,0)&&Object.is(end.vr,0));
 assert(!appendPostStop(r,counts(11600,17926,-17800)));
 assert.equal(JSON.stringify(r.data),original);assert.deepEqual(metrics(r),before);assert.equal(status(r,series),'PASS');
 assert.match(postStopNote(r),/raw encoder counts: final measured wheel speeds 0\.0 \/ 0\.0/);assert.deepEqual(unpack(pack(r)).postStop,r.postStop);
 assert.match(plotSet(r.data,'motion',r.config,motionData(r))[0],/11\.50, 0\.00/);assert.equal(telemetryData(r).at(-1).sample_stage,'post-stop');
});
test('counts still changing at the end are reported as movement, and a counter wrap is not a jump',()=>{
 const r=countsRun();appendPostStop(r,counts(10100,17920,-17800));const end=appendPostStop(r,counts(11500,17950,-17800));assert(end.vl>1);assert.doesNotMatch(postStopNote(r),/speeds 0\.0/);
 const w=countsRun();w.data[0].rawL=2147483640;w.data[1].rawL=2147483645;const s=appendPostStop(w,counts(10100,-2147483641,-17800));assert(Math.abs(s.vl-10/defaults.ticksL/.1)<1e-9);
});
test('saved runs, other experiments and simulations gain nothing from raw counts',()=>{
 const saved=countsRun();assert.deepEqual(telemetryData(saved),saved.data);assert.deepEqual(motionData(saved),saved.data);assert.equal(postStopNote(saved),'');
 for(const change of [r=>r.source='simulation',r=>r.source='imported-review',r=>r.config.mode=2,r=>r.stop='front-obstacle',r=>r.data.shift()]){const r=countsRun();change(r);assert(!appendPostStop(r,counts(10100,17920,-17800)));assert.equal(r.postStop,undefined);}
});
