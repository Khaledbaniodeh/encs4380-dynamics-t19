// A made-up run in the robot's own log format, so the page can be tried without a robot. It says SYNTHETIC in its first line and is never evidence.
import {simulateRun,parseLog,DIRS} from './analyzer.mjs?v=5';
import {TURN} from './log.mjs?v=5';
import {writeLog} from './simulate.mjs?v=5';
export function example({mistake=true}={}){
 const sim=simulateRun({w:4,h:4,goal:[2,2,2,2],seed:280}),{moves}=parseLog(sim.log),open=(x,y,d)=>sim.truth[x+','+y][d]==='0';
 // One wall is missed while exploring and read right on the way back: the case the demo asks to be explained
 const looks=[[0,0,0,0]];for(const m of moves)looks.push([...m.to,m.dir,m.phase]);
 let slip=null;if(mistake)for(let i=1;i<looks.length&&!slip;i++)for(const k of ['right','left']){const [a,b,q,p]=looks[i],d=(q+TURN[k])&3,n=[a+DIRS[d][0],b+DIRS[d][1]];
  if(p!==0||open(a,b,d)||n[0]<0||n[1]<0||n[0]>3||n[1]>3)continue;const same=(o,j)=>Object.values(TURN).some(r=>{const e=(o[2]+r)&3;return j!==i&&((o[0]===a&&o[1]===b&&e===d)||(o[0]===n[0]&&o[1]===n[1]&&e===((d+2)&3)));});
  const again=looks.findIndex(same);if(again>i&&looks[again][3]===1){slip={i,k};break;}}
 return {name:'Example run',text:writeLog({w:4,h:4,goal:[2,2,2,2],cells:sim.truth,moves,slip}),maze:sim.maze};
}
