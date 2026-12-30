import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {emptyView,previewMove,LiveMoveTrace,manualSpinView,calibrationVisual,rehearsalVisual,alignmentLesson,sampleAlignment,WALL_REFERENCE} from '../visual-state.mjs?v=1';
import {motionPlan} from '../motion-transport.mjs';
import {rehearse,sampleRehearsal} from '../acceptance.mjs?v=6';
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const frame=(ms,left=0,right=0,patch={})=>({ms,left,right,encoderOK:true,id:0,active:false,phase:0,pwmL:0,pwmR:0,ranges:[100,110,120],...patch});
const driving={id:1,active:true,phase:1,pwmL:45,pwmR:45};

test('offline preview follows enumerated geometry and never presents live samples',()=>{
    const f=previewMove(motionPlan('C',82,45),.5);
    assert.equal(f.source,'preview');near(f.pose.x,91,.04);assert.equal(f.gridPitch,182);assert.equal(f.ranges,null);
    const r=previewMove(motionPlan('R',82,45),1);
    near(r.pose.heading,-Math.PI/2,.001);assert.ok(r.wheelL>0&&r.wheelR<0);
    const s=previewMove(motionPlan('S',82,45),1);near(s.pose.heading,-20*Math.PI,.001);
    assert.equal(previewMove(motionPlan('A',82,45,[45,50,30,0,0]),1).valid,false);
});
test('live pose uses matched successive encoder frames and ignores duplicate and idle packets',()=>{
    const t=new LiveMoveTrace();t.start(1,motionPlan('F',82,45),frame(100,500,-20));
    assert.equal(t.state().valid,false);
    t.ingest(frame(200,500+1964,-20-1951,driving));const v=t.state();
    assert.equal(v.source,'live');near(v.pose.x,100,.04);assert.equal(v.ranges[1],110);
    t.ingest(frame(200,99999,99999,driving));t.ingest(frame(300,99999,99999));
    assert.deepEqual(t.state(),v);
    t.ingest(frame(300,500+3928,-20-3902,driving));
    near(t.state().pose.x,200,.08);
    t.finish({id:2,valid:true});assert.equal(t.ended,false);
    t.finish({id:1,valid:true,left:4000,right:-4000});assert.equal(t.ended,true);
    near(t.state().pose.x,200,.08);assert.equal(t.state().ranges,null);assert.equal(t.state().moving,false);
});
test('signed counter and board time wraps retain the relative trajectory',()=>{
    const t=new LiveMoveTrace();t.start(1,motionPlan('R',82,45),frame(4294967290,2147483600,2147483600));
    t.ingest(frame(94,-2147482431,-2147482439,driving));
    near(t.state().pose.heading,-Math.PI/2,.003);
    assert.ok(t.state().wheelL>0&&t.state().wheelR<0);
});
test('invalid samples, discontinuities, unrelated runs, stale gaps and invalid results blank display',()=>{
    for(const bad of [
        frame(900,1,-1,driving), frame(200,1,-1,{...driving,id:2}),
        frame(200,1,-1,{...driving,encoderOK:false}), frame(200,999999999,-1,driving)
    ]){
        const t=new LiveMoveTrace();t.start(1,motionPlan('F',82,45),frame(100));
        t.ingest(bad);assert.equal(t.state().valid,false);assert.equal(t.state().ranges,null);
    }
    const t=new LiveMoveTrace();t.start(1,motionPlan('F',82,45),null);assert.equal(t.state().valid,false);
    t.start(1,motionPlan('R',82,45),frame(100));t.finish({id:1,valid:true,left:1265,right:1257});
    assert.equal(t.state().valid,false);assert.match(t.state().caption,/Terminal frame only/);
    t.start(2,motionPlan('F',82,45),frame(100));t.ingest(frame(200,196,-195,{...driving,id:2}));
    t.finish({id:2,valid:false});assert.equal(t.state().valid,false);
    t.reset();assert.equal(t.state().valid,false);
});
test('manual spin keeps independent marks and nominal width, entered counts are not a trace',()=>{
    const v=manualSpinView({state:'capturing',rawL:5060,rawR:5027,scales:[19.6422,19.5134],marks:1});
    assert.equal(v.marks,1);near(v.pose.heading,-2*Math.PI,.001);assert.equal(v.pose.x,0);assert.equal(v.targetKnown,false);
    assert.equal(manualSpinView({state:'invalid'}).valid,false);
    assert.equal(manualSpinView({state:'capturing',rawL:1,rawR:1,scales:[0,1],marks:1}).valid,false);
    const c=calibrationVisual(10,{rawLeft:50600,rawRight:50269},82,'entered');
    assert.equal(c.valid,false);assert.equal(c.source,'geometry');
    const s=calibrationVisual(1,{rawLeft:5060,rawRight:5027},82,'synthetic');
    assert.equal(s.source,'simulation');near(s.pose.heading,-2*Math.PI,.001);
});
test('3D rehearsal receives the original sample geometry and correct cell pitch',()=>{
    const d=rehearse('loop',82,81,182);
    for(const x of [0,.5,1,3.25,8]){
        const r=rehearsalVisual(d,x,sampleRehearsal),s=sampleRehearsal(d,x);
        assert.deepEqual(r.pose,s.pose);assert.deepEqual(r.ideal,s.expected);assert.equal(r.gridPitch,182);
        assert.equal(r.source,'simulation');assert.equal(r.ranges,null);
    }
    assert.equal(rehearse('dead',82,82).meetsModelLimit,null);
});
test('ideal wall fit recovers opposite heading correction and normal range for all slider extremes',()=>{
    for(const a of [-12,-8,0,8,12])for(const g of [-15,0,15]){
        const d=alignmentLesson(a,g);
        near(d.correction,-a);near(d.normalRange,50+g);
        const r=sampleAlignment(d,4);near(r.heading,0);near(r.gap,WALL_REFERENCE);near(r.range,50);
        assert.equal(d.stages.length,5);
    }
    assert.throws(()=>alignmentLesson(13,0));
    assert.throws(()=>alignmentLesson(0,16));
    assert.equal(emptyView().valid,false);
});
test('visual module has no serial writer or physical persistence and uses shared 3D',()=>{
    const s=readFileSync(new URL('../visual-view.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(s,/navigator\.serial|\.write\(|\.arm\(|\.execute\(|localStorage|sessionStorage/);
    assert.match(s,/import\('\.\/robot3d\.mjs\?v=2'\)/);
    const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    for(const id of ['live-vis-host','cal-viz-host','manual-viz-host','wall-alignment','alignment-map']){
        assert.equal([...h.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
    }
});
