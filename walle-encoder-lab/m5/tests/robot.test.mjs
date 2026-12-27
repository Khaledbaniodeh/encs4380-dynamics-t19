import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';import {state,sense,lap,track,pieces,ray,spread,PITCH,TRACK,WHEEL,SENSORS,MODES,pace} from '../../robot/drive.mjs';
test('the loop closes: same place and heading after one lap',()=>{const a=state(0),b=state(lap+1e-9);assert.ok(Math.abs(a.x-b.x)<1e-3&&Math.abs(a.y-b.y)<1e-3);assert.equal(((b.deg-a.deg)%360+360)%360,0);});
test('position, heading and wheel travel never jump',()=>{let p=state(0);for(let t=.01;t<lap*2;t+=.01){const s=state(t);assert.ok(Math.hypot(s.x-p.x,s.y-p.y)<2.2,'place at '+t);assert.ok(Math.abs(s.deg-p.deg)<2,'heading at '+t);assert.ok(Math.abs(s.left-p.left)<2.2&&Math.abs(s.right-p.right)<2.2,'wheels at '+t);p=s;}});
test('heading always agrees with the difference between the wheels',()=>{for(let t=0;t<lap;t+=.05){const s=state(t);assert.ok(Math.abs((s.left-s.right)/TRACK*180/Math.PI-s.deg)<1e-6);}});
test('the wheels stand still at rest and turn against each other in a turn',()=>{for(let t=0;t<lap;t+=.02){const s=state(t);if(s.kind==='rest')assert.equal(s.vl+s.vr,0);if(s.kind==='turn')assert.ok(Math.abs(s.vl+s.vr)<1e-9);if(s.kind==='go')assert.equal(s.vl,s.vr);}});
test('centred between two walls each side sensor reads 52.4 mm',()=>{let t=0;while(state(t).y<2*PITCH-32)t+=.005;const r=sense(state(t));assert.ok(Math.abs(r.left-52.4)<1e-6);assert.ok(Math.abs(r.right-52.4)<1e-6);});
test('a side opening gives a longer reading and the front reading shrinks towards a wall',()=>{let far=0;for(let t=0;t<lap;t+=.02){const s=state(t);if(s.kind==='go')far=Math.max(far,sense(s).right);}assert.ok(far>200);const go=pieces().list[0],a=sense(state(go.t+.1)).front,b=sense(state(go.end-.01)).front;assert.ok(a>b&&b<20);});
test('no reading is ever inside a wall or endless',()=>{for(let t=0;t<lap;t+=.02)for(const v of Object.values(sense(state(t))))assert.ok(v>0&&v<4*PITCH);});
test('modes: parked stands still, Eco is slower than Normal, Sport is the fastest, and turns are never rushed',()=>{const top=m=>{let v=0;for(let t=0;t<lap;t+=.02){const s=state(t);if(s.kind==='go')v=Math.max(v,s.vl*pace(m,'go'));}return Math.round(v);};assert.deepEqual(['park','eco','normal','sport'].map(top),[0,60,90,320]);assert.equal(MODES.sport.speed,320);for(const m of Object.keys(MODES))assert.ok(pace(m,'turn')<=2.2);});
test('up to Normal, the wheel tread never moves half a block between two screen pictures, so it cannot seem to roll backwards',()=>{let top=0;for(let t=0;t<lap;t+=.01){const s=state(t);top=Math.max(top,Math.abs(s.vl),Math.abs(s.vr));}const step=top/60/(WHEEL/2)*180/Math.PI;assert.ok(step>2&&step<360/28/2,step);});
test('the sensors sit inside the 110 mm plate',()=>{for(const p of Object.values(SENSORS))assert.ok(Math.abs(p.x)<55&&Math.abs(p.y)<55);});
test('a ray that meets nothing is endless',()=>assert.equal(ray(0,0,0,1,[]),Infinity));
test('labels keep their order, do not overlap and stay inside',()=>{const w=[90,110,80,120],x=[300,310,320,600],p=spread(w.map((v,i)=>({w:v,x:x[i]})),640,14);p.forEach((v,i)=>{assert.ok(v>=-.1&&v+w[i]<=640.1);if(i)assert.ok(v>=p[i-1]+w[i-1]+13.9);});});
test('the packed CAD file opens and every triangle points at a real corner',()=>{
 const b=gunzipSync(readFileSync(new URL('../../robot/walle.bin',import.meta.url))),n=b.readUInt32LE(0),head=JSON.parse(b.toString('utf8',4,4+n));let o=4+n;
 for(const [name,v,t] of head){o+=v*6;let i=0;for(let k=0;k<t*3;k++){i+=b.readInt16LE(o);o+=2;assert.ok(i>=0&&i<v,name);}}assert.equal(o,b.length);for(const k of ['deck','mark','hub','can','tofboard','gyroboard','driverboard'])assert.ok(head.some(h=>h[0]===k),k);
});
// The live 3D corridor of the M5 page
import {poseOf,wallMap,bend} from '../robot3d.mjs';
const C={corridor:168,wallThreshold:100,refL:35,refR:35,signL:1,signR:-1,ticksL:20,ticksR:20,track:82,target:910},at=(x,left,right,more={})=>({x,y:0,deg:0,left,right,rawL:x*20,rawR:-x*20,...more});
test('the live robot stands where the readings say',()=>{const p=poseOf(at(300,25,45,{deg:2}),C,true,true);assert.deepEqual([p.x,p.side,p.deg,p.left,p.right],[300,10,2,300,300]);});
test('before a run it waits on the start line, but still shows its side offset and wheel positions',()=>{const p=poseOf(at(300,25,45,{deg:2}),C,true,false);assert.deepEqual([p.x,p.side,p.deg,p.left],[0,10,0,300]);});
test('a wild side reading never puts the robot inside a wall, and lost readings never give a broken place',()=>{assert.equal(poseOf(at(0,1,99),C,true,true).side,29);for(const v of Object.values(poseOf({x:NaN,y:NaN,deg:NaN,left:0,right:0,rawL:NaN,rawR:undefined},C,false,true)))assert.ok(Number.isFinite(v));});
test('walls: passed pieces are marked, an opening stays open, a lost sensor marks nothing, the rest is not passed yet',()=>{
 const data=[];for(let x=0;x<=400;x+=5)data.push(at(x,35,x>100&&x<220?250:x>300?0:35));const m=wallMap(data,C,42);
 assert.ok(m.left.slice(5,17).every(v=>v===1));assert.ok(m.right.slice(10,12).every(v=>v===2));assert.ok(m.left.slice(20).every(v=>v===0));assert.equal(m.right[17],0);
});
test('a wall piece is not skipped when readings come far apart',()=>{const m=wallMap([at(0,35,35),at(200,35,35)],C,42);assert.ok(m.left.slice(4,12).every(v=>v===1));});
test('the line ahead bends towards the slower wheel and is straight at rest',()=>{assert.ok(bend({vl:40,vr:50},C)>0);assert.ok(bend({vl:50,vr:40},C)<0);assert.equal(bend({vl:0,vr:0},C),0);assert.equal(bend({vl:50,vr:50},C),0);});
