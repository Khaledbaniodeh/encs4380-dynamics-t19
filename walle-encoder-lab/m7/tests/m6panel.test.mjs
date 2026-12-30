import test from 'node:test';import assert from 'node:assert/strict';import {m6Panel} from '../panels.mjs';
const rows=h=>(h.match(/<li/g)||[]).length;
test('the M6 box has the same rows while it is still reading, so nothing below it jumps',()=>{assert.equal(rows(m6Panel(undefined)),rows(m6Panel({track:null,tests:{}})));assert.doesNotMatch(m6Panel(undefined),/passed|not measured|undefined/);});
test('measured track and passed tests show as done, the rest say what is missing',()=>{
 const h=m6Panel({track:88.456,tests:{eight:'Criterion met',loop:'Criterion not met',dead:null}});assert.match(h,/88\.46 mm/);assert.match(h,/Eight right turns: passed/);assert.match(h,/2 × 2 loop: tried, not passed yet/);assert.match(h,/Dead-end turn: no attempt saved/);assert.equal((h.match(/✓/g)||[]).length,2);});
test('an M6 page that cannot be read shows nothing',()=>assert.equal(m6Panel(null),''));
