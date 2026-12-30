import test from 'node:test';import assert from 'node:assert/strict';
import {readLog} from '../log.mjs';import {motions} from '../motion.mjs';import {stops} from '../path.mjs';import {legsOf,poseAt} from '../replay.mjs';import {openMaze,drive} from '../simulate.mjs';import {example} from '../example.mjs';
const dead='+---+---+---+\n|       |   |\n+   +---+   +\n|           |\n+   +---+---+\n|       |   |\n+---+   +   +\n|           |\n+---+---+---+';
// Every maze, with and without the robot's live lines: a robot can only drive the way it faces
const runs={'the example':example().text,'dead ends':drive(openMaze(dead,'2,3,2,3')).text};
for(const [name,text] of Object.entries(runs))for(const live of [true,false])test(name+(live?'':', stops only')+': while it drives, WALL.E faces the way it goes',()=>{
 const l=readLog(live?text:text.replace(/^.*HAL live.*\n/gm,'')),m=motions(l),g=legsOf(l.run,m,live?{log:l,stops:stops(l,m)}:{log:l,stops:stops(l,m)});let round=0,was=poseAt(l.run,g,0);
 for(const q of g)if(Math.abs(q.turn)>135)round++;assert.ok(round>0,'this run has a turn round');
 for(let u=0;u<=g.length;u+=.01){const p=poseAt(l.run,g,u),dx=p.x-was.x,dy=p.y-was.y,far=Math.hypot(dx,dy)*182;
  if(p.act==='drive'&&far>1){const way=Math.atan2(dx,dy)*180/Math.PI,off=Math.abs(((p.deg-way)%360+540)%360-180);assert.ok(off<20,`move ${u.toFixed(2)}: faces ${p.deg.toFixed(0)}, drives ${way.toFixed(0)}`);}
  if(p.act==='turn')assert.ok(far<1.5,`move ${u.toFixed(2)}: slides ${far.toFixed(1)} mm while it turns`);was=p;}
});
test('turning round goes to the right, as the robot does it',()=>{for(const text of [runs['the example'],runs['the example'].replace(/^.*HAL live.*\n/gm,'')]){const l=readLog(text),m=motions(l),g=legsOf(l.run,m,{log:l,stops:stops(l,m)});for(const [i,q] of g.entries())if(Math.abs(q.turn)>135){assert.equal(q.turn,180,'move '+(i+1));assert.ok(m[i].turnLeft>0&&m[i].turnRight<0);}}});
