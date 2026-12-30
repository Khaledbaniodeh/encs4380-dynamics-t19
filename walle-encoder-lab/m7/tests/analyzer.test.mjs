import test from 'node:test';import assert from 'node:assert/strict';
import * as A from '../analyzer.mjs';
// The analyzer came with its own checks. They run here so a change to the copy cannot break it unnoticed.
test('the copied analyzer passes all the checks it came with',()=>{
 const r=A.selfTest(),bad=r.results.filter(x=>!x.pass&&!x.ok);
 assert.ok(r.results.length>50,'found '+r.results.length+' checks');assert.deepEqual(bad.map(x=>x.name),[]);
});
