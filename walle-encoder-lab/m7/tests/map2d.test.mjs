import test from 'node:test';import assert from 'node:assert/strict';
import {readLog,mapAt,blank} from '../log.mjs';import {example} from '../example.mjs';import * as A from '../analyzer.mjs';import {drawMap} from '../map2d.mjs';
const e=example(),l=readLog(e.text),ref=A.parseMaze(e.maze),count=(s,c)=>s.split('class="'+c+'"').length-1,m=o=>drawMap({w:4,h:4,goal:[2,2,2,2],...o});
test('walls, unseen sides and open sides are three different things',()=>{
 const none=m({cells:blank(4,4)}),all=m({cells:l.run.dumps[2].cells}),walls=A.edgesOf(4,4).filter(q=>A.edgeState(l.run.dumps[2].cells,q).state==='1').length;
 assert.equal(count(none,'w'),16);assert.equal(count(none,'q'),24);assert.equal(count(all,'w'),walls);assert.equal(count(all,'q'),0);
});
test('sides that differ from the real maze are marked, wall or not',()=>{assert.equal(count(m({cells:l.run.dumps[0].cells,ref}),'bad'),1);assert.equal(count(m({cells:l.run.dumps[2].cells,ref}),'bad'),0);});
test('routes: one line per part, broken where the log jumps',()=>{
 const s=m({cells:blank(4,4),moves:l.run.moves,parts:[0,2]});assert.equal(count(s,'route p0'),1);assert.equal(count(s,'route p1'),0);assert.equal(count(s,'route p2'),1);
 const gap=[{phase:0,from:[0,0],to:[0,1],adjacent:true},{phase:0,from:[0,1],to:[3,3],adjacent:false},{phase:0,from:[3,3],to:[3,2],adjacent:true}];const way=m({cells:blank(4,4),moves:gap,parts:[0]}).match(/class="route p0" d="([^"]+)"/)[1];assert.equal((way.match(/M/g)||[]).length,2);
});
test('every side can be pressed only when the maze is being drawn',()=>{assert.equal((m({cells:blank(4,4),edit:true}).match(/data-side=/g)||[]).length,24);assert.equal((m({cells:blank(4,4)}).match(/data-side=/g)||[]).length,0);});
test('it says in words what it shows',()=>assert.match(m({cells:l.run.dumps[0].cells,ref,title:'First map'}),/aria-label="First map[^"]*4 by 4[^"]*1 side differs/));
test('text from outside cannot become markup',()=>assert.doesNotMatch(m({cells:blank(4,4),title:'<img src=x onerror=1>"'}),/<img/));
