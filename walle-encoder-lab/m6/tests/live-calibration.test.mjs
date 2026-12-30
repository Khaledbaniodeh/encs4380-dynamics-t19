import test from 'node:test';
import assert from 'node:assert/strict';
import { TenSpinCapture } from '../live-calibration.mjs';
import { syntheticCounts, SCALE_L, SCALE_R } from '../calibration.mjs';
import { readFileSync } from 'node:fs';

const scales=[SCALE_L,SCALE_R];
const sample=(ms,left,right,extra={})=>({ms:ms>>>0,left:left|0,right:right|0,encoderOK:true,...extra});
function run(direction=1,base=0,startMs=0){
    // Test fixture only: the production live panel receives frames from Web Serial.
    const c=new TenSpinCapture();
    let t=1000,b=startMs;
    c.start(sample(b,base,base),7,t,scales,true);
    const feed=(l,r,extra={})=>{t+=100;b=(b+100)>>>0;c.ingest(sample(b,base+l,base+r,extra),7,t);};
    const mark=n=>{
        const count=syntheticCounts(n,direction);
        feed(count.rawLeft,count.rawRight);c.mark(t);
    };
    const settle=()=>{
        const count=syntheticCounts(10,direction);
        feed(count.rawLeft,count.rawRight);feed(count.rawLeft,count.rawRight);feed(count.rawLeft,count.rawRight);
    };
    return {c,mark,settle,feed,time:()=>t};
}
test('ten actual-count fixtures produce the correct width for either direction',()=>{
    for(const direction of [1,-1]){
        const f=run(direction,2000);
        for(let n=1;n<=10;n++)f.mark(n);
        assert.throws(()=>f.c.finish(f.time(),false),/Independently verify/);
        f.settle();
        const r=f.c.finish(f.time(),true);
        assert.ok(Math.abs(r.trackWidth-81.5)<0.001);
        assert.equal(r.marks,10);assert.equal(f.c.state,'finished');
        assert.equal(Math.sign(r.rawLeft),direction);
        assert.equal(Math.sign(r.rawRight),direction);
        assert.match(f.c.csv(),/live_encoder_manual_spin/);
        assert.ok(f.c.csv().split('\r\n').length>11);
    }
});
test('PCNT signed wrap and millis wrap preserve accumulated deltas',()=>{
    const f=run(1,2147483500,4294967200);
    for(let n=1;n<=10;n++)f.mark(n);
    f.settle();
    const cal=f.c.finish(f.time(),true);
    assert.ok(Math.abs(cal.trackWidth-81.5)<0.001);
});
test('capture cannot start without isolated idle and valid fresh real encoder frames',()=>{
    const c=new TenSpinCapture(),f=sample(1,0,0);
    assert.throws(()=>c.start(f,7,1000,scales,false));
    assert.throws(()=>c.start({...f,active:true},7,1000,scales,true));
    assert.throws(()=>c.start({...f,armed:true},7,1000,scales,true));
    assert.throws(()=>c.start({...f,encoderOK:false},7,1000,scales,true));
    assert.throws(()=>c.start(f,null,1000,scales,true));
    assert.throws(()=>c.start(f,7,1000,[0,20],true));
    assert.throws(()=>c.csv());
});
test('marks cannot be duplicated or use wrong logical wheel directions',()=>{
    const f=run();
    assert.throws(()=>f.c.mark(f.time()),/new encoder sample/);
    f.feed(10,-10);
    assert.throws(()=>f.c.mark(f.time()),/opposite logical travel/);
    f.feed(100,100);f.c.mark(f.time());
    assert.throws(()=>f.c.mark(f.time()),/new encoder sample/);
    f.feed(20,20);
    assert.throws(()=>f.c.mark(f.time()),/one direction/);
    f.c.undo();assert.equal(f.c.marks.length,0);
    assert.throws(()=>f.c.finish(f.time(),true),/exactly ten/);
});
test('finish waits for a settled endpoint and rejects travel after the tenth mark',()=>{
    const f=run();
    for(let n=1;n<=10;n++)f.mark(n);
    assert.throws(()=>f.c.finish(f.time(),true),/settle/);
    const count=syntheticCounts(10);
    f.feed(count.rawLeft+200,count.rawRight+200);
    assert.throws(()=>f.c.finish(f.time(),true),/changed substantially/);
});
test('duplicate packets, time gaps, connection changes and active drive invalidate capture',()=>{
    for(const condition of ['gap','duplicate','session','armed','backwards','encoder']){
        const c=new TenSpinCapture();c.start(sample(100,0,0),7,1000,scales,true);
        if(condition==='gap')c.ingest(sample(900,100,100),7,1100);
        if(condition==='duplicate'){c.ingest(sample(100,0,0),7,1300);c.check(1800);}
        if(condition==='session')c.ingest(sample(200,100,100),8,1100);
        if(condition==='armed')c.ingest(sample(200,100,100,{armed:true}),7,1100);
        if(condition==='backwards')c.ingest(sample(90,100,100),7,1100);
        if(condition==='encoder')c.ingest(sample(200,100,100,{encoderOK:false}),7,1100);
        assert.equal(c.state,'invalid',condition);assert.throws(()=>c.finish(1900,true));
        assert.throws(()=>c.csv());
    }
});
test('calibration never sends motor commands or automatically records acceptance',()=>{
    const js=readFileSync(new URL('../live-calibration.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(js,/requestPort|M6V[234]MOVE|localStorage|savePhysical|writePhysical/);
    assert.match(js,/\$\('spin-confirm'\)\.checked=false/);
});
