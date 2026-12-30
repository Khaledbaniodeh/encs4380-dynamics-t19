import test from 'node:test';import assert from 'node:assert/strict';
import {readLog,mapAt,seconds,stamp,moveTimes} from '../log.mjs';
import {example} from '../example.mjs';
const small=['mm: HAL X, team T19, esp32, maze 2x2, goal (1,1)-(1,1)','Initial position: x=0, y=0, heading=0',
 'HAL sense L=39 F=140 R=38','Sensing cell (0,0), heading=0','Front: OPEN','Right: WALL','Left: WALL','---------- STEP 0 ----------','Moved forward to (0,1), heading=0',
 'HAL sense L=40 F=16 R=-1','Sensing cell (0,1), heading=0','Front: WALL','Right: OPEN','Left: WALL','HAL turn 1 complete','Moved forward to (1,1), heading=1',
 'HAL sense L=41 F=15 R=120','Sensing cell (1,1), heading=1','Front: WALL','Right: OPEN','Left: WALL','Goal reached at (1,1)'];
test('time stamps are taken off the lines, and the rest reads as before',()=>{
 const plain=readLog(small.join('\n')),timed=readLog(small.map((l,i)=>stamp(i*1.5)+l).join('\r\n'));
 assert.deepEqual(timed.lines,plain.lines);assert.equal(timed.times[4],6);assert.equal(plain.timed,false);assert.equal(timed.timed,true);assert.equal(timed.run.moves.length,2);
});
test('each reading knows its cell, heading, walls and distances',()=>{
 const s=readLog(small.join('\n')).senses;assert.equal(s.length,3);
 assert.deepEqual([s[1].x,s[1].y,s[1].heading,s[1].moveIndex],[0,1,0,1]);assert.deepEqual(s[1].mm,{left:40,front:16,right:-1});assert.deepEqual(s[1].see,{front:'1',right:'0',left:'1'});
});
test('a side is turned from the robot to the maze, and the neighbour learns it too',()=>{
 const {run,senses:s}=readLog(small.join('\n')),before=mapAt(run,s,0),after=mapAt(run,s,2);
 assert.deepEqual(before['0,0'],['0','1','1','1']);assert.equal(before['0,1'][1],'?');assert.equal(before['0,1'][2],'0');
 assert.equal(after['0,1'][1],'0');assert.equal(after['1,1'][3],'0','seen from the other side');assert.equal(after['1,0'][0],'0');
});
test('without wall readings in the log the map comes from the dumps',()=>{
 const l=readLog(example().text.split('\n').filter(x=>!/Sensing cell/.test(x)).join('\n'));assert.equal(l.senses.length,0);
 assert.deepEqual(mapAt(l.run,l.senses,1),l.run.dumps[0].cells);assert.deepEqual(mapAt(l.run,l.senses,99),l.run.dumps[2].cells);
});
test('the example is one whole run: map from readings equals every dump the robot sent',()=>{
 const l=readLog(example().text);assert.equal(l.run.synthetic,true);assert.equal(l.run.dumps.length,3);assert.ok(l.run.dumps.every(d=>d.valid));
 for(const d of l.run.dumps)assert.deepEqual(mapAt(l.run,l.senses,d.moveIndex),Object.fromEntries(Object.entries(d.cells).map(([k,v])=>[k,[...v]])));
});
test('seconds come from the stamps, and stay unknown without them',()=>{
 const t=seconds(readLog(example().text));assert.ok(t[0]>t[2]&&t[2]>0);assert.deepEqual(seconds(readLog(small.join('\n'))),[null,null,null]);
});
test('a half-finished log is read as far as it goes',()=>{
 const l=readLog(example().text.split('\n').slice(0,60).join('\n'));assert.ok(l.run.ok);assert.ok(l.senses.length>0);assert.equal(seconds(l)[2],null);
 assert.equal(readLog('').run.ok,false);assert.equal(readLog('hello').senses.length,0);
});
test('a robot that stops itself is noticed, and two runs in one log can be chosen',()=>{
 const l=readLog(small.concat('HAL FAULT forward: encoder').join('\n'));assert.deepEqual(l.faults,[{line:23,moveIndex:2,text:'HAL FAULT forward: encoder'}]);
 const two=example().text+'\n'+small.join('\n');assert.equal(readLog(two).run.w,2);assert.equal(readLog(two,{run:0}).run.w,4);assert.equal(readLog(two,{run:0}).senses.length,readLog(example().text).senses.length);
});
test('the time of each move only goes up',()=>{const t=moveTimes(readLog(example().text));assert.equal(t.length,26);assert.ok(t.every((v,i)=>!i||v>t[i-1]));});
