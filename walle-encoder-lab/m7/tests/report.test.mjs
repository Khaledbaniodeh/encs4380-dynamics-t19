import test from 'node:test';import assert from 'node:assert/strict';
import {readLog} from '../log.mjs';import {example} from '../example.mjs';import * as A from '../analyzer.mjs';import {markdown,sheet,missing} from '../report.mjs';
const e=example(),l=readLog(e.text),ref=A.parseMaze(e.maze),rows=Array.from({length:20},()=>['left','front','right'].flatMap(s=>[{sensor:s,wall:true,mm:40},{sensor:s,wall:false,mm:200}])).flat();
const full={name:'Practice 1',log:l,ref,maze:e.maze,rows,photo:'data:image/jpeg;base64,AAAA',answers:{changed:'Size and goal.'}};
test('the text report has the four checks, the times, the limits, the wrong reading and the last map',()=>{
 const t=markdown(full);for(const s of ['Practice 1','Goal reached','Faster second run','| Left |','131 mm','@END','Size and goal.'])assert.ok(t.includes(s),s);assert.match(t,/made up|synthetic/i);
});
test('the printed report puts the photo beside the map and never shows raw input as markup',()=>{
 const h=sheet({...full,name:'<script>x</script>',answers:{changed:'<b>x</b>'}});assert.ok(h.includes('data:image/jpeg;base64,AAAA'));assert.ok(!h.includes('<script>'));assert.ok(!h.includes('<b>x</b>'));assert.match(h,/not evidence/i);
 assert.ok(!sheet({...full,photo:'javascript:alert(1)'}).includes('javascript:'));
});
test('what is still missing is listed, for an empty lab and for a full one',()=>{
 const none=missing({log:null,ref:null,rows:[],photo:null,answers:{}}).map(x=>x.id).join();assert.equal(none,'walls,run,answer');
 assert.equal(missing(full).map(x=>x.id).join(),'real');assert.ok(missing({...full,photo:null,ref:null}).map(x=>x.id).join().includes('photo'));
});
