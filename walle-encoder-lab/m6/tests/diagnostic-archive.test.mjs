import test from 'node:test';
import assert from 'node:assert/strict';
import {TelemetryHistory,exampleRows,diagnosticCSV} from '../telemetry-state.mjs?v=2';
import {motionPlan} from '../motion-transport.mjs?v=3';
import {createDiagnosticFile,openDiagnosticFile,compareDiagnostics} from '../diagnostic-archive.mjs?v=1';
const frame=(ms,left=0,right=0,extra={})=>({ms,left,right,encoderOK:true,ranges:[100,110,-1],adc:2048,id:0,active:false,armed:false,phase:0,pwmL:0,pwmR:0,...extra});
function run(move='R',track=82,pwm=45,id=1){
    const h=new TelemetryHistory(),p=motionPlan(move,track,pwm);
    h.start(id,p,frame(100));
    h.addRun(frame(200,p.targetLeft,p.targetRight,{id,active:true,phase:1,pwmL:45,pwmR:-45}));
    h.terminal({id,reason:'encoder-target',valid:true,left:p.targetLeft,right:p.targetRight});
    return h.run;
}
test('Diagnostic JSON round-trip rebuilds signed samples and terminal values; never becomes verified live data',()=>{
    const r=run(),json=createDiagnosticFile(r,'2026-12-30T00:00:00Z');
    const file=openDiagnosticFile(json);
    assert.equal(file.run.rows.length,2);assert.equal(file.run.rows[0].baseline,true);
    assert.equal(file.run.rows[1].heading,r.rows[1].heading);
    assert.equal(file.run.rows[1].ranges[2],null);
    assert.equal(file.run.rows[1].source,'imported-motion-run');
    assert.deepEqual(file.run.terminal,r.terminal);
    assert.throws(()=>diagnosticCSV(file.run.rows,{source:'verified-motion-run',run:file.run}));
    assert.throws(()=>createDiagnosticFile(file.run));
});
test('Reject malformed, synthetic, active or unmatched file input without restoring a verified board',()=>{
    const r=run(),raw=JSON.parse(createDiagnosticFile(r));
    const bad=[{...raw,format:'physical-log'},
        {...raw,run:{...raw.run,state:'capturing'}},
        {...raw,run:{...raw.run,frames:[raw.run.frames[0],{...raw.run.frames[1],id:999}]}},
        {...raw,run:{...raw.run,frames:[raw.run.frames[0],{...raw.run.frames[1],ms:100}]}},
        {...raw,run:{...raw.run,terminal:{...raw.run.terminal,id:999}}},
        {...raw,run:{...raw.run,terminal:{...raw.run.terminal,reason:'made-up'}}}];
    for(const x of bad)assert.throws(()=>openDiagnosticFile(JSON.stringify(x)));
    assert.throws(()=>createDiagnosticFile({...r,rows:exampleRows()}));
    assert.throws(()=>openDiagnosticFile('not json'));
});
test('Comparisons report configuration differences and do not calculate physical accuracy',()=>{
    const a=openDiagnosticFile(createDiagnosticFile(run('R',82,45)));
    const b=openDiagnosticFile(createDiagnosticFile(run('L',83,50,2)));
    const c=compareDiagnostics(a,b);assert.deepEqual(c.differences,['Movement','Command track','Commissioning PWM']);
    assert.equal(c.a.count,2);assert.ok(c.a.heading<0);assert.ok(c.b.heading>0);
    assert.equal(c.a.reason,'encoder-target');assert.equal(c.a.left,a.run.terminal.left);
    assert.deepEqual(compareDiagnostics(a,a).differences,[]);
    assert.equal(compareDiagnostics(a,null),null);
});
test('Interrupted capture and missing baseline remain incomplete; gaps are not interpolated',()=>{
    const h=new TelemetryHistory(),p=motionPlan('R',82,45);
    h.start(9,p,null);
    h.addRun(frame(100,1,1,{id:9,active:true,phase:1,pwmL:45,pwmR:-45}));
    h.addRun(frame(1200,2,2,{id:9,active:true,phase:1,pwmL:45,pwmR:-45}));
    h.interrupt('Connection ended before matching terminal frame');
    const a=openDiagnosticFile(createDiagnosticFile(h.run));
    assert.equal(a.run.state,'interrupted');assert.equal(a.run.terminal,null);
    assert.ok(a.run.rows.every(r=>r.heading===null));
    assert.equal(a.run.rows[1].gap,true);assert.equal(compareDiagnostics(a,a).a.heading,null);
});
