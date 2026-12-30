import test from 'node:test';
import assert from 'node:assert/strict';
import {rehearse,sampleRehearsal} from '../acceptance.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('Continuous playback exactly reaches every original trace endpoint',()=>{
    for(const kind of ['eight','loop','dead']){
        const d=rehearse(kind,82,80,182);
        for(const row of d.rows){
            const p=sampleRehearsal(d,row.step);
            for(const k of ['x','y','heading']){near(p.pose[k],row.pose[k]);near(p.expected[k],row.expected[k]);}
            near(p.error,row.error);
        }
    }
});
test('Partial move uses fractional wheel travels and preserves turn direction',()=>{
    const d=rehearse('eight',82,80);
    const p=sampleRehearsal(d,.5);
    near(p.expected.heading,-Math.PI/4);
    near(p.pose.heading,d.rows[1].pose.heading/2);
    assert.equal(p.completed,0);
    assert.equal(p.move,'right');
    const f=sampleRehearsal(rehearse('loop',82,82,182),.5);
    assert.ok(Math.abs(f.pose.x-91)<.1);
});
test('Final playback metrics match model and dead-end status stays unknown',()=>{
    for(const kind of ['eight','loop','dead']){
        const d=rehearse(kind,82,80);
        const p=sampleRehearsal(d,999);
        near(p.closure,d.closure);
        near(p.error,d.rows.at(-1).error);
        assert.equal(p.completed,d.rows.length-1);
        assert.equal(sampleRehearsal(d,-3).completed,0);
        assert.equal(sampleRehearsal(d,NaN).completed,0);
        if(kind==='dead')assert.equal(d.meetsModelLimit,null);
    }
});
test('Loop uses selected cell pitch and exposes signed raw counts per move',()=>{
    const d=rehearse('loop',82,82,200);
    near(d.rows[1].expected.x,200);
    assert.equal(d.rows.length,9);
    assert.ok(d.rows[1].command.rawL>0&&d.rows[1].command.rawR<0);
    assert.ok(d.rows[2].command.rawL>0&&d.rows[2].command.rawR>0);
});
