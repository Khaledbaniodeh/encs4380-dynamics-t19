import test from 'node:test';import assert from 'node:assert/strict';
import {drive,centre,openMaze} from '../simulate.mjs';import {readLog,mapAt} from '../log.mjs';import {passChecks} from '../checks.mjs';import {parseMaze} from '../analyzer.mjs';import {example} from '../example.mjs';
// Mazes made for these tests. Rows go from the top of the maze (north) to the bottom, like the mms files used in M1.
const FOUR=`+---+---+---+---+
|               |
+   +   +---+   +
|   |   |   |   |
+   +   +   +   +
|   |           |
+   +   +---+   +
|   |           |
+---+---+---+---+`,CLOSED=`+---+---+
|   |   |
+   +---+
|       |
+---+---+`;
const run=(text,goal)=>{const m=openMaze(text,goal),d=drive(m);return {m,d,l:readLog(d.text)};};
test('the goal is the middle of the maze when no goal file is given, like mms',()=>{assert.deepEqual(centre(8,8),[3,3,4,4]);assert.deepEqual(centre(16,16),[7,7,8,8]);assert.deepEqual(centre(4,4),[1,1,2,2]);assert.deepEqual(centre(5,5),[2,2,2,2]);});
test('the robot explores the maze of the file, comes back and drives again',()=>{
 const {l}=run(FOUR,'2,2,2,2');assert.ok(l.run.ok);assert.deepEqual([l.run.w,l.run.h,l.run.goal],[4,4,[2,2,2,2]]);assert.deepEqual(l.run.markers.done.map(m=>m.ok),[true,true,true]);assert.equal(l.run.dumps.length,3);assert.ok(l.run.dumps.every(d=>d.valid));
});
test('it never drives through a wall, and reads every wall as the file draws it',()=>{
 const {l,m}=run(FOUR,'2,2,2,2');for(const q of l.run.moves)assert.equal(m.cells[q.from.join()][q.dir],'0');const know=mapAt(l.run,l.senses);for(const k in know)know[k].forEach((v,d)=>{if(v!=='?')assert.equal(v,m.cells[k][d],k+' side '+d);});
});
test('it says that it is made up, has times, and passes the four checks on its own maze',()=>{
 const {l,m}=run(FOUR,'2,2,2,2');assert.equal(l.run.synthetic,true);assert.equal(l.timed,true);assert.deepEqual(passChecks(l,m).map(c=>c.state),['pass','pass','pass','pass']);
});
test('a goal behind walls, a goal outside, and a text that is no maze are refused with a reason',()=>{
 assert.throws(()=>drive(openMaze(CLOSED,'1,1,1,1')),/no way/i);assert.throws(()=>openMaze(FOUR,'2,2,7,7'),/goal/i);assert.throws(()=>openMaze('hello'),/maze/i);assert.throws(()=>openMaze(FOUR,'2;2'),/goal/i);
});
test('a gap in the outer wall is closed, and said so',()=>{const m=openMaze(FOUR.replace('+---+---+---+---+\n|  ','+---+   +---+---+\n|  '),'2,2,2,2');assert.match(m.note,/outer wall/);assert.equal(m.cells['1,3'][0],'1');assert.ok(drive(m).text);});
test('Windows line ends and a taller maze work; a big maze is quick',()=>{
 assert.ok(run(FOUR.replace(/\n/g,'\r\n'),'2,2,2,2').l.run.ok);const row='+'+'---+'.repeat(16),mid=' '.repeat(63),big=[row,...Array(15).fill(['|'+mid+'|','+'+'   +'.repeat(16)]).flat(),'|'+mid+'|',row].join('\n'),t=performance.now(),{l}=run(big);assert.ok(l.run.markers.done[2].ok);assert.ok(performance.now()-t<1500);
});
test('the example is still the run it was',()=>{const l=readLog(example().text);assert.equal(l.run.moves.length,26);assert.deepEqual(parseMaze(example().maze).w,4);});
