import {test} from 'node:test';import assert from 'node:assert/strict';import {plan,at,levels,offBy,reach} from '../../scenes.mjs?v=10';import {challenge8,practice4} from '../../maze-runs.mjs?v=10';
for(const run of [challenge8,practice4])test(run.name+': the recorded run never crosses a wall and does explore, return, race',()=>{
 const p=plan(run);assert.equal(p.starts.length,3);let x=0,y=0;
 for(const s of p.segs)if(s.dx||s.dy){const d=s.dy===1?0:s.dx===1?1:s.dy===-1?2:3;assert(!p.wall(s.x,s.y,d));assert.deepEqual([s.x,s.y],[x,y]);x+=s.dx;y+=s.dy;}
 assert(p.goal(x,y));const home=at(p,p.starts[2]);assert.deepEqual([home.x,home.y,home.phase],[0,0,2]);assert(p.moves[2]<=p.moves[0]);
 assert.equal(p.moves.reduce((a,b)=>a+b),[...run.acts].filter(a=>a==='F').length);assert.equal(p.numbers[0].t,0);assert(at(p,p.end-.01).done);
});
test('numbers count down to zero at the goal',()=>{const p=plan(challenge8),n=p.numbers[0].text;for(let y=0;y<8;y++)for(let x=0;x<8;x++)assert.equal(n[y*8+x]==='0',p.goal(x,y));});
test('going forward A rises first, going back B does',()=>{assert.deepEqual(levels(.1),[true,false]);assert.deepEqual(levels(.3),[true,true]);assert.deepEqual(levels(.6),[false,true]);});
test('turn error is measured from the nearest right angle',()=>{assert.equal(offBy(87),-3);assert.equal(offBy(94),4);assert.equal(offBy(720),0);});
test('a turned robot touches the wall sooner',()=>{assert.equal(reach(0),29);assert(reach(.1)<29);});
