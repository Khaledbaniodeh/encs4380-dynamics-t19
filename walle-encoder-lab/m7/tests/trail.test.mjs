import test from 'node:test';import assert from 'node:assert/strict';import {ribbon} from '../trail.mjs';
const jump=r=>Math.max(...r.slice(1).map((p,i)=>p.age&&r[i].age?Math.hypot(p.x-r[i].x,p.y-r[i].y):0));
test('a corner of the way is round, and stays close to the real corner',()=>{const r=ribbon([{pts:[[0,0],[0,60],[0,182]],age:1},{pts:[[0,182],[90,182],[182,182]],age:1}]);
 let turn=0;for(let i=1;i<r.length;i++){const c=r[i].nx*r[i-1].nx+r[i].ny*r[i-1].ny;turn=Math.max(turn,Math.acos(Math.min(1,c))*180/Math.PI);}assert.ok(turn<25,'sharpest bend '+turn);
 const near=Math.min(...r.map(p=>Math.hypot(p.x,p.y-182)));assert.ok(near>2&&near<13,near);assert.deepEqual([r[0].x,r[0].y,r.at(-1).x,r.at(-1).y],[0,0,182,182]);for(let i=1;i<r.length;i++)assert.ok(r[i].far>=r[i-1].far);});
test('small sideways moves of the robot are kept',()=>{const r=ribbon([{pts:[[0,0],[4,60],[-3,120],[0,182]],age:1}]);assert.ok(r.some(p=>Math.abs(p.x-4)<1.5)&&r.some(p=>Math.abs(p.x+3)<1.5));});
test('a turn round starts a new piece, so the ribbon never folds over itself',()=>{const r=ribbon([{pts:[[0,0],[182,0]],age:1},{pts:[[182,0],[0,0]],age:1}]);assert.equal(r.filter(p=>p.from===0).length,2);for(const p of r)assert.ok(Math.abs(Math.hypot(p.nx,p.ny)-1)<.3);});
test('a jump in the log leaves a gap',()=>{const r=ribbon([{pts:[[0,0],[182,0]],age:1},{pts:[[364,182],[546,182]],age:1}]);assert.ok(jump(r)<190);assert.ok(r.some(p=>p.age===0));});
test('nothing driven, nothing drawn',()=>{assert.deepEqual(ribbon([]),[]);assert.deepEqual(ribbon([{pts:[[5,5],[5,5]],age:1}]),[]);});
