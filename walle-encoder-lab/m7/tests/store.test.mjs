import test from 'node:test';import assert from 'node:assert/strict';
import {openStore,nameFor} from '../store.mjs';
test('without a database the runs are kept for this visit, and it says so',async()=>{
 const s=await openStore(undefined);assert.equal(s.lasting,false);await s.put({id:2,name:'b',text:'x'});await s.put({id:1,name:'a',text:'y'});await s.put({id:2,name:'c',text:'x'});
 assert.deepEqual((await s.all()).map(r=>r.name),['a','c']);await s.remove(1);assert.equal((await s.all()).length,1);
});
test('a database that refuses to open does not stop the page',async()=>{const s=await openStore({open(){throw Error('blocked');}});assert.equal(s.lasting,false);});
test('new runs get the next free name',()=>{assert.equal(nameFor([],'log.txt'),'log.txt');assert.equal(nameFor([{name:'log.txt'}],'log.txt'),'log.txt (2)');assert.equal(nameFor([{name:'log.txt'},{name:'log.txt (2)'}],'log.txt'),'log.txt (3)');assert.equal(nameFor([],'  '),'Run');});
