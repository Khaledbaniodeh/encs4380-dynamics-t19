// A made-up run through any maze file, in the robot's own log format, so a maze can be tried before the robot drives it.
// The driver is deliberately plain: it tries the open side nearest the goal and steps back from dead ends. It is not WALL.E's solver and says SYNTHETIC in its first line.
import {parseMaze,parseGoalFile,looksLikeGoal,shortestPath,knownOpen,dumpLines,mazeToAscii,DIRS,key} from './analyzer.mjs?v=5';
import {blank,setSide,inside,stamp,TURN} from './log.mjs?v=5';
import {looks,DRAWN} from './motion.mjs?v=5';
import {TRACK} from '../robot/drive.mjs?v=3';
export const MADE='DEMO-SYNTHETIC';
const RAD=Math.PI/180,SEES=['left','front','right'],UP=.28,glide=k=>{const v=1/(1-UP);return k<UP?v*k*k/2/UP:k>1-UP?1-v*(1-k)*(1-k)/2/UP:v*(k-UP/2);};
// The middle of the maze, as mms has it: one cell when a side is odd, two when it is even
export const centre=(w,h)=>[(w-1)>>1,(h-1)>>1,w>>1,h>>1];
// The two files of M1: the maze as text, and the goal as "x0,y0,x1,y1"
export function openMaze(text,goalText=''){
 let m;try{m=parseMaze(text);}catch(e){throw Error('This is not a maze file: '+e.message);}
 const {w,h,cells}=m,raw=String(goalText).trim();let goal=centre(w,h);if(raw){if(!looksLikeGoal(raw))throw Error('Write the goal as x0,y0,x1,y1, for example '+goal.join(',')+'.');goal=parseGoalFile(raw);}
 if(goal[0]<0||goal[1]<0||goal[2]>=w||goal[3]>=h)throw Error('The goal '+goal.join(',')+' is outside this '+w+'×'+h+' maze.');
 let gaps=0;const shut=(x,y,d)=>{if(cells[key(x,y)][d]!=='1'){cells[key(x,y)][d]='1';gaps++;}};for(let x=0;x<w;x++){shut(x,0,2);shut(x,h-1,0);}for(let y=0;y<h;y++){shut(0,y,3);shut(w-1,y,1);}
 return {w,h,cells,goal,centre:!raw,note:gaps?'The outer wall had '+gaps+(gaps===1?' gap':' gaps')+'. It is closed here.':''};
}
// Which way to go: explore to the goal, the shortest known way back, then the shortest known way to the goal
function route({w,h,cells,goal}){
 const isGoal=(x,y)=>x>=goal[0]&&x<=goal[2]&&y>=goal[1]&&y<=goal[3],far=([x,y])=>Math.max(goal[0]-x,0,x-goal[2])+Math.max(goal[1]-y,0,y-goal[3]);
 if(!shortestPath(w,h,(x,y,d)=>cells[key(x,y)][d]==='0',[0,0],isGoal))throw Error('There is no way from the start (0, 0) to the goal '+goal.join(',')+' in this maze.');
 const run={w,h},know=blank(w,h),moves=[],been=new Set(['0,0']),back=[[0,0]];let at=[0,0],head=0;
 const look=()=>{for(const k in TURN){const d=(head+TURN[k])&3;setSide(run,know,...at,d,cells[key(...at)][d]);}},next=d=>[at[0]+DIRS[d][0],at[1]+DIRS[d][1]],go=(d,phase)=>{head=d;at=next(d);moves.push({to:at,dir:d,phase});},towards=c=>DIRS.findIndex(v=>v[0]===c[0]-at[0]&&v[1]===c[1]-at[1]);
 look();while(!isGoal(...at)){const open=[0,1,3,2].map(r=>(head+r)&3).filter(d=>know[key(...at)][d]==='0'&&!been.has(key(...next(d)))).sort((a,b)=>far(next(a))-far(next(b)));
  if(open.length){go(open[0],0);been.add(key(...at));back.push(at);}else{back.pop();go(towards(back.at(-1)),0);}look();}
 for(const [phase,end] of [[1,(x,y)=>!x&&!y],[2,isGoal]])while(!end(...at)){go(towards(shortestPath(w,h,knownOpen(know),at,end)[1]),phase);look();}
 return moves;
}
// Writes the moves as the robot would log them, with the second each line arrives. A slip is one wall that the sensor misses once.
export function writeLog({w,h,goal,cells:truth,moves,slip=null,seed=7}){
 const run={w,h},know=blank(w,h),out=[];let t=0,x=0,y=0,head=0;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,near=v=>Math.round(v+(rnd()-.5)*5),say=(l,dt=.002)=>{t+=dt;out.push(stamp(t)+l);};
 const far=d=>{let n=0,a=x,b=y;while(truth[key(a,b)][d]==='0'){a+=DIRS[d][0];b+=DIRS[d][1];n++;if(!inside(run,a,b))break;}return n;};
 const sense=i=>{const mm={},see={};for(const k in TURN){const d=(head+TURN[k])&3,n=far(d);mm[k]=near((k==='front'?16:39)+n*182);if(mm[k]>1300)mm[k]=-1;see[k]=n?'0':'1';if(slip?.i===i&&slip.k===k){mm[k]=131;see[k]='0';}setSide(run,know,x,y,d,see[k]);}
  say(`HAL sense L=${mm.left} F=${mm.front} R=${mm.right}`,.24);say(`Sensing cell (${x},${y}), heading=${head}`);for(const k of ['front','right','left'])say(k[0].toUpperCase()+k.slice(1)+': '+(see[k]==='1'?'WALL':'OPEN'));};
 // One piece of a move as the robot reports it on the way: speeding up, holding, slowing down
 const piece=(op,time,wheels,at)=>{const run=time-.05,n=Math.max(4,Math.round(run/.08));for(let i=1;i<=n;i++){const k=glide(i/n),[l,r]=wheels(k),[px,py,deg]=at(k),far=looks({w,h},truth,{x:px,y:py,deg}),mm=SEES.map(s=>{const v=far[s]+DRAWN[s]+(rnd()-.5)*4;return v>1300?-1:Math.max(3,Math.round(v));});t+=run/n;out.push(stamp(t)+`HAL live ${op} t=${Math.round(t*1000)} L=${l.toFixed(1)} R=${r.toFixed(1)} deg=${((l-r)/TRACK/RAD).toFixed(1)} l=${mm[0]} f=${mm[1]} r=${mm[2]}`);}return .05;};
 const dump=()=>{for(const l of dumpLines(know,w,h,MADE))say(l);};
 say(`mm: HAL ${MADE}, team T19, esp32, maze ${w}x${h}, goal (${goal[0]},${goal[1]})-(${goal[2]},${goal[3]})`,0);say('HAL ready; physical cutoff and supervision required.');say(`solver started: maze ${w}x${h}`);say('Initial position: x=0, y=0, heading=0');sense(0);
 moves.forEach((m,i)=>{
  if(i&&m.phase!==moves[i-1].phase)say(m.phase===1?'Starting return home':'Starting speed run');say(`---------- STEP ${i} ----------`);
  const q=(m.dir-head+4)&3,was=head;if(q){const a=q===3?-90:q*90,rest=piece('turn',(q===2?1.1:.62)*(m.phase===2?.7:1),k=>[a*k*TRACK/2*RAD,-a*k*TRACK/2*RAD],k=>[x,y,was*90+a*k]);say(`HAL turn ${q===3?-1:q} complete by encoder/sensor checks, not independent acceptance`,rest);}
  head=m.dir;const from=[x,y],L=near(182),R=near(182),way=1.1*(rnd()-.5)*2;[x,y]=m.to;
  // The robot steers a little on the way, so one wheel runs ahead and comes back
  const lean=k=>(L-R)/TRACK/RAD*k+way*Math.sin(2*Math.PI*k),rest=piece('forward',m.phase===2?.72:1.08,k=>{const s=(L+R)/2*k,d=lean(k)*RAD*TRACK/2;return [s+d,s-d];},k=>[from[0]+(x-from[0])*k,from[1]+(y-from[1])*k,head*90+lean(k)]);
  say(`HAL forward 1 cell(s), encoder L=${L}.0 R=${R}.0 mm`,rest);say(`Moved forward to (${x},${y}), heading=${head}`);sense(i+1);
  if(moves[i+1]?.phase!==m.phase){say(['Goal reached at','Returned home at','Race completed at'][m.phase]+` (${x},${y})`);dump();}
 });
 return out.join('\n');
}
export function drive(m,{seed}={}){
 const isGoal=(x,y)=>x>=m.goal[0]&&x<=m.goal[2]&&y>=m.goal[1]&&y<=m.goal[3];if(isGoal(0,0))throw Error('The goal is the start cell (0, 0), so there is nothing to drive.');
 return {text:writeLog({...m,moves:route(m),seed}),maze:mazeToAscii(m.cells,m.w,m.h)};
}
