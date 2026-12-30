import test from 'node:test';import assert from 'node:assert/strict';
import {chevrons,trailOf} from '../trail.mjs';import {fanPath} from '../flat.mjs';import {lightOf} from '../motion.mjs';
const run={w:2,h:1},cells={'0,0':['1','0','1','1'],'1,0':['1','1','1','0']},pose={x:0,y:0,deg:90};
test('arrows stand 40 mm apart, point the way the robot went and move along with time',()=>{
 const line=trailOf([{from:[0,0],to:[1,0],phase:0}],{i:0,x:1,y:0,phase:0}),a=chevrons(line,0),b=chevrons(line,.5);assert.ok(a.length>=3);
 for(const q of a){assert.ok(Math.abs(q.dx-1)<.01&&Math.abs(q.dy)<.01);assert.ok(q.x>=0&&q.x<=182);}for(let i=1;i<a.length;i++)assert.ok(Math.abs(a[i].x-a[i-1].x-40)<.5);assert.ok(Math.abs(((b[0].x-a[0].x)%40+40)%40-17)<.5);
});
test('the light keeps the shape of the walls, and a reading that says otherwise wins',()=>{
 const open=lightOf(run,cells,pose,null,33),like=lightOf(run,cells,pose,{see:{left:open.left[16],right:open.right[16],front:open.front[16]}},33);assert.ok(Math.abs(like.front[16]-open.front[16])<.01);
 const hand=lightOf(run,cells,pose,{see:{left:Infinity,right:open.right[16],front:60}},33);assert.ok(Math.abs(hand.front[16]-60)<.01);assert.equal(hand.left[0],1300);
});
test('a fan starts at the sensor and has one point per ray',()=>{const d=fanPath({x:0,y:44.8,look:0},new Float32Array(33).fill(100));assert.equal((d.match(/L/g)||[]).length,33);assert.match(d,/^M/);assert.match(d,/Z$/);assert.doesNotMatch(d,/NaN/);});
