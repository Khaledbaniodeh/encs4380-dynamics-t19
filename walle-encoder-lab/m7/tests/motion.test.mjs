import test from 'node:test';import assert from 'node:assert/strict';
import {readLog,stamp} from '../log.mjs';import {example} from '../example.mjs';import {legsOf,poseAt} from '../replay.mjs';import {motions,motionAt,rpm,looks,sweep,ANGLE} from '../motion.mjs';
const T=(...a)=>a.map(([t,l])=>stamp(t)+l).join('\n'),HEAD=[0,'mm: HAL X, team T19, esp32, maze 3x3, goal (2,2)-(2,2)'],INIT=[0,'Initial position: x=0, y=0, heading=0'];
const log=T(HEAD,INIT,[.2,'HAL sense L=39 F=-1 R=140'],[.2,'Sensing cell (0,0), heading=0'],[.2,'Front: OPEN'],[.2,'Right: OPEN'],[.2,'Left: WALL'],[.2,'---------- STEP 0 ----------'],[1.0,'HAL turn 1 complete by encoder/sensor checks'],[2.0,'HAL forward 1 cell(s), encoder L=180.0 R=184.0 mm'],[2.0,'Moved forward to (1,0), heading=1'],
 [2.3,'HAL sense L=140 F=16 R=39'],[2.3,'Sensing cell (1,0), heading=1'],[2.3,'Front: WALL'],[2.3,'Right: WALL'],[2.3,'Left: OPEN'],[2.3,'---------- STEP 1 ----------'],[3.1,'HAL turn -1 complete by encoder/sensor checks'],[3.9,'HAL forward 1 cell(s), encoder L=181.0 R=179.0 mm'],[3.9,'Moved forward to (1,1), heading=0']);
const l=readLog(log),m=motions(l),legs=legsOf(l.run,m);
test('each move is split into reading, turning and driving, with the times of the log',()=>{assert.equal(m.length,2);const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' is not '+b);near(m[1].look,.3);near(m[1].turn,.8);near(m[1].drive,.8);near(m[0].drive,1);});
test('wheel speed while driving is encoder distance over time, each side on its own',()=>{assert.equal(Math.round(m[0].left),180);assert.equal(Math.round(m[0].right),184);assert.equal(Math.round(m[1].left),226);});
test('in a turn the wheels go opposite ways: right turn, left wheel forward',()=>{assert.ok(m[0].turnLeft>0&&m[0].turnRight<0&&m[0].turnLeft===-m[0].turnRight);assert.ok(m[1].turnLeft<0&&m[1].turnRight>0);});
test('the replay says what the robot is doing and how far it is',()=>{
 const seen=new Set();for(let u=1.001;u<2;u+=.01){const p=poseAt(l.run,legs,u);seen.add(p.act);}assert.deepEqual([...seen],['look','turn','drive']);
 const at=u=>motionAt(l,legs,m,u);assert.equal(at(1.05).act,'look');assert.equal(at(1.05).left,0);const turn=at(1.35);assert.equal(turn.act,'turn');assert.ok(turn.left<0&&turn.right>0);assert.match(turn.text,/left/i);const go=at(1.8);assert.equal(go.act,'drive');assert.ok(go.left>200);assert.match(go.text,/\(1, 1\)/);
});
test('second and distance follow the run and only grow',()=>{let t=-1,d=-1;for(let n=0;n<=40;n++){const u=n/20,q=motionAt(l,legs,m,u);assert.ok(q.second>=t-1e-9&&q.driven>=d-1e-9);t=q.second;d=q.driven;}assert.ok(Math.abs(t-3.9)<1e-6);assert.equal(d,362);});
test('without times the speeds stay unknown, and nothing is invented',()=>{const p=readLog(log.replace(/^\[[^\]]*\] /gm,'')),q=motions(p);assert.equal(q[0].left,null);assert.equal(q[0].turnLeft,null);const s=motionAt(p,legsOf(p.run,q),q,.9);assert.equal(s.left,null);assert.equal(s.second,null);assert.equal(s.act,'drive');});
test('at the start and at the end the wheels stand still',()=>{for(const u of [0,2]){const q=motionAt(l,legs,m,u);assert.equal(q.left,0);assert.equal(q.right,0);}});
test('rpm of a 34 mm wheel',()=>{assert.equal(rpm(178),100);assert.equal(rpm(-178),-100);assert.equal(rpm(null),null);});
test('a sensor sees the nearest known wall ahead of it, from anywhere in the cell',()=>{
 const run={w:3,h:3},cells=Object.fromEntries([...Array(9)].map((_,i)=>{const x=i%3,y=(i-x)/3;return [x+','+y,[y===2?'1':'0',x===2?'1':'0',y===0?'1':'0',x===0?'1':'0']];}));
 const a=looks(run,cells,{x:0,y:0,deg:0});assert.ok(a.left<70);assert.ok(Math.abs(a.right-a.left-2*182)<1);assert.ok(Math.abs(looks(run,cells,{x:0,y:0,deg:0}).front-looks(run,cells,{x:0,y:.5,deg:0}).front-91)<1);
 assert.equal(looks(run,{...cells,'0,2':['?','0','0','1']},{x:0,y:0,deg:0}).front,Infinity,'an unknown side is not a wall');for(let d=0;d<360;d+=7)for(const v of Object.values(looks(run,cells,{x:1,y:1,deg:d})))assert.ok(v>0&&v<600);
});
test('every made-up move has a speed, and the speed run is quicker',()=>{const e=readLog(example().text),q=motions(e),avg=p=>{const a=q.filter((_,i)=>e.run.moves[i].phase===p);return a.reduce((s,x)=>s+x.left,0)/a.length;};assert.ok(q.every(x=>x.left>50&&x.left<600));assert.ok(avg(2)>avg(0));});
test('the light of a sensor is 27° wide and stops at walls and posts',()=>{
 const n=33,run={w:3,h:3},cells=Object.fromEntries([...Array(9)].map((_,i)=>{const x=i%3,y=(i-x)/3;return [x+','+y,[y===2?'1':'0',x===2?'1':'0',y===0?'1':'0',x===0?'1':'0']];}));
 const s=sweep(run,cells,{x:1,y:0,deg:0},n);for(const k of ['left','front','right'])assert.equal(s[k].length,n);
 assert.equal(ANGLE,27);for(const deg of [0,33,90,200])for(const k of ['left','front','right']){const at={x:1,y:1,deg},c=looks(run,cells,at)[k],m=sweep(run,cells,at,n)[k][n>>1];assert.ok(m<=c+.01&&(m>c-1||m<c-20),'middle ray like the reading, or a post before it: '+m+' '+c);}
 // Straight at a flat wall: every ray ends on the same line
 const flat=sweep({w:1,h:1},{'0,0':['1','1','1','1']},{x:0,y:0,deg:0},n).front,mid=flat[n>>1];flat.forEach((d,i)=>assert.ok(Math.abs(d*Math.cos((i/(n-1)*2-1)*13.5*Math.PI/180)-mid)<.5,i+': '+d));
 // A post stands in every corner, also without walls
 const open=Object.fromEntries(Object.keys(cells).map(k=>[k,['0','0','0','0']])),d=sweep(run,open,{x:1,y:1,deg:45},n).front;assert.ok(Math.min(...d)<80&&Math.max(...d)>300,'post in front of the robot: '+Math.min(...d)+' '+Math.max(...d));
});
