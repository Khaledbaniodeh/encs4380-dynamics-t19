import test from 'node:test';import assert from 'node:assert/strict';
import {readLog} from '../log.mjs';import {example} from '../example.mjs';import * as A from '../analyzer.mjs';
import {summary,threshold,fromRun,wrongReadings,typed,toCsv} from '../sensors.mjs';
const row=(sensor,wall,mm)=>({sensor,wall,mm});
test('the limit goes half way between the farthest wall and the nearest open side',()=>{
 const s=summary([...[38,40,42].map(v=>row('left',true,v)),...[110,130].map(v=>row('left',false,v))]).left;
 assert.equal(s.wall.n,3);assert.equal(s.wall.mean,40);assert.equal(s.wall.max,42);assert.equal(s.open.min,110);assert.deepEqual(threshold(s),{state:'few',at:76,room:34});
});
test('a sensor that sees nothing counts as open, not as a distance',()=>{
 const s=summary([row('front',true,16),row('front',false,-1),row('front',false,-1)]).front;
 assert.equal(s.open.n,2);assert.equal(s.open.none,2);assert.equal(s.open.min,null);assert.equal(threshold(s).at,null);assert.equal(threshold(s).state,'none');
});
test('readings that overlap give no limit at all',()=>{
 const s=summary([row('right',true,90),row('right',false,80)]).right;assert.equal(threshold(s).state,'overlap');assert.equal(threshold(s).at,null);
 assert.equal(threshold(summary([row('right',true,90)]).right).state,'missing');
});
test('twenty readings on each side make a limit ready',()=>{
 const many=Array.from({length:20},(_,i)=>[row('left',true,38+i%3),row('left',false,120+i)]).flat();assert.equal(threshold(summary(many).left).state,'ready');
});
test('typed numbers: spaces, commas, Arabic digits and dashes for no target',()=>{
 assert.deepEqual(typed('39, 40;41\n٣٨ -'),[39,40,41,38,-1]);assert.throws(()=>typed('39 wall'),/wall/);assert.throws(()=>typed('9000'),/9000/);assert.throws(()=>typed(' '));
});
test('the readings of a run are sorted by the real maze, not by what the robot decided',()=>{
 const e=example(),l=readLog(e.text),rows=fromRun(l.senses,A.parseMaze(e.maze)),bad=rows.filter(r=>r.wall&&r.mm>90);
 assert.equal(rows.length,l.senses.length*3);assert.equal(bad.length,1,'the one missed wall counts as a wall');
});
test('the example has one wrong reading, found with the maze and put right later',()=>{
 const e=example(),l=readLog(e.text),w=wrongReadings(l,A.parseMaze(e.maze));assert.equal(w.length,1);
 assert.equal(w[0].truth,'1');assert.equal(w[0].read,'0');assert.ok(w[0].fixedAt>w[0].moveIndex);assert.deepEqual(w[0].dumps,[1]);assert.ok(w[0].mm>90);
});
test('without the maze it still shows when two readings of one side disagree',()=>{
 const l=readLog(example().text),w=wrongReadings(l,null);assert.equal(w.length,1);assert.equal(w[0].truth,null);assert.equal(w[0].before,'0');assert.equal(w[0].read,'1');
});
test('a clean run has no wrong readings, and the table can be exported',()=>{
 const e=example({mistake:false}),l=readLog(e.text);assert.deepEqual(wrongReadings(l,A.parseMaze(e.maze)),[]);
 assert.equal(toCsv([row('left',true,39)]),'sensor,wall,mm\r\nleft,yes,39\r\n');
});
test('a wall the sensor did not see at all cannot be fixed by a limit',()=>assert.equal(threshold(summary([row('left',true,40),row('left',true,-1),row('left',false,120)]).left).state,'overlap'));
