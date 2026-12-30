import test from 'node:test';import assert from 'node:assert/strict';
import {readLog,liveLine} from '../log.mjs';import {motions,motionAt,readingAt} from '../motion.mjs';import {stops,tailOf,clockOf} from '../path.mjs';import {legsOf,poseAt,lengths} from '../replay.mjs';import {parseLog} from '../analyzer.mjs';import {openMaze,drive} from '../simulate.mjs';
// A robot that starts in (0, 0), drives north, turns right and drives east. L, R in mm; lean pushes the wheels apart.
const box='+---+---+\n|       |\n+   +   +\n|   |   |\n+---+---+';
function log({live=true,stamped=true,senses=[[39,300,39],[39,16,221],[39,16,39]],enc=[[182,182],[182,182]],end=99}={}){
 const o=[];let t=5;const say=(l,dt=.01)=>{t+=dt;o.push((stamped?'['+t.toFixed(3).padStart(8)+'] ':'')+l);},ms=()=>Math.round((t-5)*1000+2000);
 const sense=(x,y,h,[l,f,r])=>{say(`HAL sense L=${l} F=${f} R=${r}`,.25);say(`Sensing cell (${x},${y}), heading=${h}`);for(const [k,v] of [['Front',f],['Right',r],['Left',l]])say(k+': '+(v<100?'WALL':'OPEN'));};
 const go=(op,L,R,deg,mm)=>{if(live)for(let i=1;i<=10;i++){t+=.1;const k=i/10;o.push((stamped?'['+t.toFixed(3).padStart(8)+'] ':'')+`HAL live ${op} t=${ms()} L=${(L*k).toFixed(1)} R=${(R*k).toFixed(1)} deg=${(deg*k).toFixed(1)} l=${mm[0]} f=${mm[1]} r=${mm[2]}`);}else t+=1;};
 say('mm: HAL 1.0, team T19, esp32, maze 2x2, goal (1,1)-(1,1)');say('solver started: maze 2x2');say('Initial position: x=0, y=0, heading=0');sense(0,0,0,senses[0]);
 say('---------- STEP 0 ----------');go('forward',...enc[0],(enc[0][0]-enc[0][1])/88*57.2958,[40,200,41]);say(`HAL forward 1 cell(s), encoder L=${enc[0][0]}.00 R=${enc[0][1]}.00 mm`,.2);say('Moved forward to (0,1), heading=0');sense(0,1,0,senses[1]);
 say('---------- STEP 1 ----------');go('turn',69.1,-69.1,90,[-1,50,60]);say('HAL turn 1 complete by encoder/sensor checks, not independent acceptance',.3);if(end<2)return o.join('\n');go('forward',...enc[1],0,[38,150,220]);if(end<3)return o.join('\n');
 say(`HAL forward 1 cell(s), encoder L=${enc[1][0]}.00 R=${enc[1][1]}.00 mm`,.2);say('Moved forward to (1,1), heading=1');sense(1,1,1,senses[2]);return o.join('\n');
}
const all=(text,centres)=>{const l=readLog(text),m=motions(l),s=stops(l,m,centres),g=legsOf(l.run,m,{log:l,stops:s});return {l,m,s,g,tail:tailOf(l,m,s,g)};};
test('a live line is read, and other lines are not',()=>{
 assert.deepEqual(liveLine('HAL live turn t=2100 L=6.9 R=-6.9 deg=9.0 l=-1 f=50 r=60'),{op:'turn',s:2.1,l:6.9,r:-6.9,deg:9,mm:{left:-1,front:50,right:60}});assert.equal(liveLine('HAL forward 1 cell(s), encoder L=182.00 R=182.00 mm'),null);
});
test('live lines do not change what the analyzer finds',()=>{
 const a=parseLog(log({stamped:false})),b=parseLog(log({stamped:false,live:false}));assert.ok(a.ok);assert.deepEqual(a.moves.map(m=>[m.to,m.dir,m.phase]),b.moves.map(m=>[m.to,m.dir,m.phase]));assert.equal(a.warnings?.length,b.warnings?.length);
});
test('the robot stands where its readings say, not always in the middle',()=>{
 const {s}=all(log({senses:[[39,300,39],[47,16,221],[39,26,39]]}),{left:39,front:16,right:39});assert.ok(Math.abs(s[1].dx-8)<.01,'8 mm further from the left wall');assert.ok(Math.abs(s[1].dy)<.01);assert.ok(Math.abs(s[2].dx+10)<.01,'10 mm short of the wall in front');
});
test('without a wall the encoder says how far it went, and which way it leans',()=>{
 const {s}=all(log({senses:[[39,300,39],[250,300,221],[39,16,39]],enc:[[180,176],[182,182]]}));assert.ok(Math.abs(s[1].dy+4)<.2,s[1].dy);assert.ok(Math.abs(s[1].dev-2.6)<.1,s[1].dev);
});
test('a wall reading that cannot be true does not throw the robot out of its cell',()=>{const {s}=all(log({senses:[[39,300,39],[95,16,221],[39,16,39]]}),{left:39,front:16,right:39});assert.ok(Math.hypot(s[1].dx,s[1].dy)<15);});
test('between two stops the live lines move the robot, with their own speed',()=>{
 const {l,m,g}=all(log({enc:[[190,170],[182,182]]}));let was=-1,drove=0;for(let i=0;i<=60;i++){const u=i/60,p=poseAt(l.run,g,u);assert.ok(p.y>=was-1e-6);was=p.y;if(p.act==='drive'){drove++;const q=motionAt(l,g,m,u);assert.ok(q.left>q.right,'the left wheel is faster: '+q.left+' '+q.right);assert.ok(q.left>120&&q.left<260,q.left);}}
 assert.ok(drove>25);const mid=poseAt(l.run,g,.6);assert.ok(mid.deg>2&&mid.deg<14,'it leans right on the way: '+mid.deg);
});
test('a turn follows the turn lines, and the path has no jumps',()=>{
 const {l,m,g}=all(log({senses:[[39,300,39],[45,16,221],[39,22,39]]}));let p=poseAt(l.run,g,0),turned=0;for(let i=1;i<=800;i++){const u=i/400,q=poseAt(l.run,g,u);assert.ok(Math.hypot(q.x-p.x,q.y-p.y)<.04,'jump at '+u+': '+Math.hypot(q.x-p.x,q.y-p.y));assert.ok(Math.abs(q.deg-p.deg)<4,'spin at '+u);if(q.act==='turn'){turned++;const o=motionAt(l,g,m,u);assert.ok(o.left>0&&o.right<0);assert.match(o.text,/Turning right, \d+° of 90°/);}p=q;}
 assert.ok(turned>40);assert.ok(Math.abs(p.x-1)<.05&&Math.abs(p.y-1)<.01&&Math.abs(p.deg-90)<1);
});
test('readings on the way are the live ones',()=>{const {l,m,g}=all(log()),r=readingAt(l,g,.6,{},poseAt(l.run,g,.6));assert.equal(r.from,'live');assert.deepEqual(r.mm,{left:40,front:200,right:41});assert.equal(r.side.left,'1');assert.equal(r.side.front,'0');const e=readingAt(l,g,1,{},poseAt(l.run,g,1));assert.equal(e.from,'log');assert.equal(e.mm.right,221);});
test('a move that is not finished yet is already followed',()=>{
 const {l,m,g,tail}=all(log({end:2}));assert.equal(g.length,1);assert.ok(tail);const p=tail.at(tail.t1);assert.ok(Math.abs(p.x-1)<.06,'x '+p.x);assert.ok(Math.abs(p.deg-90)<1);assert.equal(p.i,1);const h=tail.at((tail.t0+tail.t1)/2);assert.ok(h.x<p.x);const o=motionAt(l,g,m,1,h);assert.match(o.text,/Turning right|Driving|Reading/);assert.ok(o.second>0);
 assert.equal(all(log()).tail,null);
});
test('a log without browser times takes them from the robot, so speeds and seconds work',()=>{
 const l=readLog(log({stamped:false}));assert.equal(l.timed,true);assert.equal(l.clock,'robot');assert.ok(lengths(l)[1]>1.5);assert.equal(readLog(log({stamped:false,live:false})).timed,false);
});
test('clock and moves are the same thing said twice',()=>{const {l,g}=all(log()),c=clockOf(l);for(const u of [0,.3,1,1.7,2])assert.ok(Math.abs(c.u(c.t(u))-u)<1e-6,u);});
test('a simulated run writes live lines too, and drives inside the corridor',()=>{
 const m=openMaze(box,'1,1,1,1'),{l,g}=all(drive(m).text);assert.ok(l.live.length>30);for(let u=0;u<=g.length;u+=.01){const p=poseAt(l.run,g,u);assert.ok(Math.min(Math.abs(p.x-Math.round(p.x)),Math.abs(p.y-Math.round(p.y)))*182<20);}
});
test('lines lost on the way do not lengthen the move',()=>{
 const some=log().split('\n').filter((l,i,a)=>!/HAL live forward/.test(l)||!/ L=(72\.8|91\.0|109\.2|127\.4|145\.6) /.test(l)).join('\n'),{g}=all(some),e=g[0].path.at(-1);assert.ok(Math.abs(e.l-182)<1,'left wheel '+e.l);assert.equal(g[0].path.filter(p=>p.act==='look').length<=4,true);
});
test('lines that reached the page late do not shift the whole run',()=>{
 const late=log().split('\n').map(l=>{const m=l.match(/^\[\s*([\d.]+)\] (HAL live forward .*)$/);return m&&+m[1]<6.7?'['+(+m[1]+.2).toFixed(3).padStart(8)+'] '+m[2]:l;}).join('\n');
 const a=readLog(log()),b=readLog(late);assert.notEqual(late,log());assert.ok(Math.abs(a.shift-b.shift)<.03,a.shift+' '+b.shift);
});
