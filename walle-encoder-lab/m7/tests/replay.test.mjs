import test from 'node:test';import assert from 'node:assert/strict';
import {readLog} from '../log.mjs';import {example} from '../example.mjs';import {legsOf,poseAt,lengths,step} from '../replay.mjs';
const l=readLog(example().text),legs=legsOf(l.run),n=legs.length;
test('the robot starts at the start, ends at the goal, and stands on a cell after every whole move',()=>{
 assert.deepEqual([poseAt(l.run,legs,0).x,poseAt(l.run,legs,0).y],[0,0]);for(let i=0;i<=n;i++){const p=poseAt(l.run,legs,i),c=i?l.run.moves[i-1].to:[0,0];assert.deepEqual([p.x,p.y],c);}
 assert.deepEqual([poseAt(l.run,legs,n+5).x,poseAt(l.run,legs,n+5).y],[2,2]);
});
test('it turns the short way, on the spot, before it drives',()=>{
 for(const q of legs)assert.ok(q.turn>=-180&&q.turn<=180);const i=legs.findIndex(q=>Math.abs(q.turn)===90),p=poseAt(l.run,legs,i+.15);assert.deepEqual([p.x,p.y],legs[i].from);assert.notEqual(p.deg,legs[i].deg);
});
test('never outside the path between two cells',()=>{for(let u=0;u<n;u+=.07){const p=poseAt(l.run,legs,u),q=legs[Math.floor(u)];for(const [v,k] of [[p.x,0],[p.y,1]])assert.ok(v>=Math.min(q.from[k],q.to[k])-1e-9&&v<=Math.max(q.from[k],q.to[k])+1e-9);}});
test('a run without moves, and a jump in the log, do not break it',()=>{
 const none=readLog('mm: HAL X, team T19, esp32, maze 4x4, goal (3,3)-(3,3)\nInitial position: x=0, y=0, heading=1');assert.deepEqual(poseAt(none.run,legsOf(none.run),0),{x:0,y:0,deg:90,i:-1,phase:0,cell:[0,0],heading:1,act:'look',part:0});
 const jump=readLog('mm: HAL X, team T19, esp32, maze 4x4, goal (3,3)-(3,3)\nMoved forward to (0,1), heading=0\nMoved forward to (3,3), heading=1'),q=poseAt(jump.run,legsOf(jump.run),2);assert.deepEqual([q.x,q.y,q.jump],[3,3,true]);
});
test('a timed log is replayed at its own speed, so the speed run is quicker; without times every move is equal',()=>{
 const t=lengths(l),avg=p=>{const a=t.filter((_,i)=>l.run.moves[i].phase===p);return a.reduce((x,y)=>x+y,0)/a.length;};assert.equal(t.length,n);assert.ok(avg(2)<avg(0));
 const plain=lengths(readLog(example().text.replace(/^\[[^\]]*\] /gm,'').replace(/^HAL live.*\n/gm,'')));assert.ok(plain.every(v=>v===plain[0]));
});
test('a step in time crosses moves and stops at the end',()=>{const t=[1,1,.5];assert.equal(step(t,0,.5),.5);assert.equal(step(t,.5,1),1.5);assert.equal(step(t,1.5,.75),2.5);assert.equal(step(t,2.5,9),3);});
