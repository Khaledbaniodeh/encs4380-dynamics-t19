import test from 'node:test';import assert from 'node:assert/strict';
import {readLog} from '../log.mjs';import {example} from '../example.mjs';import * as A from '../analyzer.mjs';import {passChecks,phases,logState} from '../checks.mjs';
const e=example(),l=readLog(e.text),ref=A.parseMaze(e.maze),states=c=>c.map(x=>x.state).join();
const plain=t=>t.replace(/^\[[^\]]*\] /gm,'');
test('a whole run with the real maze meets all four',()=>assert.equal(states(passChecks(l,ref)),'pass,pass,pass,pass'));
test('no maze, no match: the check waits instead of passing',()=>assert.equal(states(passChecks(l,null)),'pass,pass,pass,wait'));
test('a log saved without times still has the times of the robot, when it sent live lines',()=>assert.equal(passChecks(readLog(plain(e.text)),ref)[2].state,'pass'));
test('without times fewer moves is not yet faster',()=>{const c=passChecks(readLog(plain(e.text).replace(/^HAL live.*\n/gm,'')),ref);assert.equal(c[2].state,'part');assert.match(c[2].text,/no times/);});
test('a slower second run fails',()=>{
 let t=0;const slow=e.text.split('\n').map(x=>{const m=x.match(/^\[\s*([\d.]+)\] (.*)$/);if(/Starting speed run/.test(x))t=1;return m&&t?'['+(+m[1]*9).toFixed(3)+'] '+m[2]:x;}).join('\n');assert.equal(passChecks(readLog(slow),ref)[2].state,'fail');});
test('one wrong side in the last map fails the match',()=>{
 const c=Object.fromEntries(Object.entries(ref.cells).map(([k,v])=>[k,[...v]])),k=Object.keys(c).find(k=>l.run.dumps[2].cells[k][0]==='0');c[k][0]='1';
 const m=passChecks(l,{...ref,cells:c})[3];assert.equal(m.state,'fail');assert.match(m.text,/1 side/);});
test('a maze of another size cannot match',()=>assert.equal(passChecks(l,A.parseMaze(A.simulateRun({w:5,h:3,goal:[4,0,4,0],seed:3}).maze))[3].state,'fail'));
test('a run that stops half way leaves the rest waiting',()=>{
 const half=readLog(e.text.slice(0,e.text.indexOf('Starting return home')));assert.equal(states(passChecks(half,ref)),'pass,wait,wait,wait');
 assert.equal(states(passChecks(readLog(''),null)),'wait,wait,wait,wait');});
test('an edited dump cannot pass the match',()=>{const bad=readLog(e.text.replace(/crc=\w+(?![\s\S]*crc=)/,'crc=0000'));assert.equal(passChecks(bad,ref)[3].state,'fail');assert.match(logState(bad).text,/CRC/);});
test('the three parts count moves, turns and seconds',()=>{
 const p=phases(l);assert.deepEqual(p.map(x=>x.moves),l.run.counts);assert.ok(p[0].seconds>p[2].seconds);assert.ok(p[2].turns>=0);assert.equal(p[2].perCell>0,true);});
