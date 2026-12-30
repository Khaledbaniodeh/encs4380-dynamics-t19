import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDES, GuidedTest } from '../guided-tests.mjs?v=4';

const terminal=(g,id,extra={})=>{
    const plan=g.pending.plan;
    return {id,plan,reason:'encoder-target',valid:true,left:plan.targetLeft,right:plan.targetRight,...extra};
};
const next=(g,id,extra={})=>{
    assert.equal(g.start(id,g.expected),true);
    assert.equal(g.record(terminal(g,id,extra)),true);
};
test('guide plans match the one-shot firmware; the loop uses 182 mm while preserving 180 mm as a separate move',()=>{
    assert.deepEqual(GUIDES.eight.moves,Array(8).fill('R'));
    assert.deepEqual(GUIDES.loop.moves,['C','R','C','R','C','R','C','R']);
    assert.match(GUIDES.loop.instruction,/182 mm/);
    assert.deepEqual(GUIDES.dead.moves,['U']);
    const g=new GuidedTest();g.begin('loop',82.004,45);
    assert.equal(g.expected.track,82);
    assert.deepEqual([g.expected.targetLeft,g.expected.targetRight],[3575,-3551]);
    assert.equal(g.expected.distanceMm,182);
    assert.throws(()=>g.begin('eight',82,45));
    for(const args of [['bogus',82,45],['eight',50,45],['eight',82,200]])
        assert.throws(()=>new GuidedTest().begin(...args));
});
test('every step requires its own matched started run and terminal frame; eight turns finish without declaring acceptance',()=>{
    const g=new GuidedTest();g.begin('eight',82,45);
    assert.equal(g.record({id:1}),false);
    for(let i=1;i<=8;i++){
        assert.equal(g.completed,i-1);
        assert.equal(g.start(i,{...g.expected,pwm:60}),false);
        assert.equal(g.start(i,g.expected),true);
        assert.equal(g.start(i+1,g.expected),false);
        assert.equal(g.record(terminal(g,i+1)),false);
        assert.equal(g.record(terminal(g,i)),true);
        assert.equal(g.record({id:i}),false);
    }
    assert.equal(g.state,'complete');assert.equal(g.expected,null);
    assert.equal(g.completed,8);assert.ok(Math.abs(g.pose.heading+720)<.2);
    assert.equal(g.start(9,g.plan[0]),false);
    assert.match(g.csv(),/hardware-encoder-diagnostic/);
    assert.doesNotMatch(g.csv(),/\bpass\b/i);
});
test('four 182 mm legs and four turns yield only encoder odometry, not independent return error',()=>{
    const g=new GuidedTest();g.begin('loop',82,45);
    for(let i=1;i<=8;i++)next(g,i);
    assert.ok(Math.hypot(g.pose.x,g.pose.y)<1);
    assert.ok(Math.abs(g.pose.heading+360)<.2);
    assert.equal(g.state,'complete');assert.equal(g.completed,8);
    assert.deepEqual(g.rows.map(r=>r.plan.distanceMm),[182,0,182,0,182,0,182,0]);
    assert.match(g.csv(),/"C","182"/);
});
test('STOP preserves the interrupted terminal readings but never advances a guide',()=>{
    const g=new GuidedTest();g.begin('eight',82,45);next(g,10);
    assert.equal(g.start(11,g.expected),true);g.abort('Operator requested STOP.');
    assert.equal(g.record(terminal(g,11,{reason:'stop',left:200,right:210})),true);
    assert.equal(g.state,'aborted');assert.equal(g.completed,1);assert.equal(g.rows.length,2);
    assert.equal(g.expected,null);assert.equal(g.start(12,g.plan[2]),false);
    assert.match(g.csv(),/"stop","true","false","200","210"/);
});
test('failed or invalid encoder result ends the guide; unknown odometry remains unknown',()=>{
    const a=new GuidedTest();a.begin('dead',82,45);
    next(a,1,{reason:'obstacle',left:200,right:205});assert.equal(a.state,'aborted');
    const b=new GuidedTest();b.begin('dead',82,45);
    next(b,1,{reason:'encoder-read',valid:false,left:0,right:0});
    assert.equal(b.state,'aborted');assert.equal(b.pose,null);assert.equal(b.rows[0].left,null);
    const c=new GuidedTest();c.begin('eight',82,45);next(c,1);
    c.start(2,c.expected);c.lost('Disconnected');
    assert.equal(c.pending,null);assert.equal(c.pose,null);assert.equal(c.rows.length,1);
    assert.match(c.csv(),/terminal result unavailable/);
    assert.equal(c.record({id:2}),false);
});
test('aborted before any move exports an explicit incomplete diagnostic, not fabricated measurements',()=>{
    const g=new GuidedTest();g.begin('loop',82,45,0);g.abort('No test performed');
    const csv=g.csv().trim().split('\r\n');
    assert.equal(csv.length,2);assert.match(csv[1],/"aborted","No test performed"/);
    assert.equal(csv[0].split(',').length,csv[1].split(',').length);
    assert.equal(g.rows.length,0);
});
test('guide module contains no motor command writer or physical storage integration',()=>{
    const src=readFileSync(new URL('../guided-tests.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(src,/M6V[234](?:MOVE|ARM)|\bSerial\b|localStorage|writePhysical|savePhysical/);
});

test('a step the board refused to start stays the next step',()=>{
    const g=new GuidedTest();g.begin('dead',82,45);
    assert.equal(g.withdraw(),false,'nothing is waiting');
    assert.ok(g.start(1,g.expected));assert.equal(g.withdraw(),true);
    assert.equal(g.state,'active');assert.equal(g.pending,null);assert.equal(g.completed,0);assert.equal(g.rows.length,0);
    assert.equal(g.expected.move,'U');
    assert.ok(g.start(2,g.expected));
});
