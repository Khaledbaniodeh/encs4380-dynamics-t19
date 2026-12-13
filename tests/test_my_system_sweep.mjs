import test from 'node:test';
import assert from 'node:assert/strict';
import { sweepPlan, SweepScheduler } from '../js/my_system_sweep.mjs';
import { readControlMetadata } from '../js/my_system_control.mjs';
const values = { levels:'65, 95, 127', cap:127, dwell_seconds:4, cpr:138.5 };

test('test plan bounds drive, duration, calibration and level order', () => {
  const p=sweepPlan(values);
  assert.deepEqual(p.levels,[65,95,127]); assert.equal(p.duration,16);
  assert.deepEqual(sweepPlan({...values,levels:'65،95،127'}).levels,p.levels);
  for(const change of [{levels:''},{levels:'65'},{levels:'65,65'},{levels:'127,65'},{levels:'0,65'},
    {levels:'65,128'},{levels:'65,90.5'},{cap:256},{dwell_seconds:3},{cpr:0},
    {levels:'10,20,30,40,50,60,70,80',dwell_seconds:12}]) assert.throws(()=>sweepPlan({...values,...change}));
});

test('device timestamps and acknowledged actual PWM delimit a complete test', () => {
  const plan=sweepPlan(values), run=new SweepScheduler(plan), commands=[];
  let duty=0, finished=false;
  assert.equal(run.observe([0,0,0]),null);
  for(let time=20;time<=16000;time+=20) {
    const action=run.observe([time,duty*100/255,time]);
    if(action?.type==='duty'){commands.push(action.duty);duty=action.duty;run.acknowledge();}
    if(action?.type==='finish'){finished=true;break;}
  }
  assert.equal(finished,true);assert.equal(run.normalEnd,true);
  assert.deepEqual(commands,[65,95,127,0]);
  assert.equal(run.segments.length,3);
  for(const s of run.segments){assert.ok(s.acknowledged&&s.duration_met);assert.ok(s.end_ms-s.start_ms>=4000);}
  assert.ok(run.tailStartedAt>=13000);
});

test('a field edit or pending acknowledgement cannot advance a level', () => {
  const run=new SweepScheduler(sweepPlan(values));
  assert.equal(run.observe([999,0,0]),null);
  assert.deepEqual(run.observe([1000,0,0]),{type:'duty',duty:65});
  assert.equal(run.observe([1020,65*100/255,1]),null);
  assert.equal(run.observe([5500,65*100/255,500]),null); // ACK still missing
  run.acknowledge();
  assert.deepEqual(run.observe([5520,65*100/255,501]),{type:'duty',duty:95});
});

test('Stop cancels future stages even when an old acknowledgement arrives', () => {
  const run=new SweepScheduler(sweepPlan(values));
  run.observe([1000,0,0]);run.cancel();run.acknowledge();
  assert.equal(run.observe([6000,65*100/255,50]),null);
  assert.equal(run.normalEnd,false);assert.equal(run.active,false);
});

test('a missing reported duty cannot be mistaken for a completed level', () => {
  const run=new SweepScheduler(sweepPlan(values));run.observe([1000,0,0]);run.acknowledge();
  assert.equal(run.observe([9000,0,0]),null);
  assert.equal(run.segments[0].start_ms,null);assert.equal(run.normalEnd,false);
  run.cancel();run.close(9000);assert.equal(run.segments[0].end_ms,null);
});

test('sweep CSV metadata round-trips and rejects malformed time bounds', () => {
  const p=sweepPlan(values), segment={duty:65,start_ms:1020,end_ms:5040,acknowledged:true,duration_met:true};
  const original={...p,segments:[segment],telemetry:[[100,0,0,0],[1100,0,60,65]]};
  assert.deepEqual(readControlMetadata(original),original);
  for(const segments of [[{...segment,duty:95}],[{...segment,end_ms:1}],[{...segment,start_ms:null}]])
    assert.throws(()=>readControlMetadata({...original,segments}));
});
