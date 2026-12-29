import test from 'node:test';
import assert from 'node:assert/strict';
import {appendPostStop,motionData,telemetryData,postStopNote,postStopPending} from '../poststop.mjs';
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
