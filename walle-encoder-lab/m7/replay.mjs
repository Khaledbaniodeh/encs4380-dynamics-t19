// Where the robot is at any moment of a run. u counts moves: 3.4 is 40 % into the fourth move. x and y are in cells, deg is clockwise from north.
import {pathOf,onPath,clockOf,turnTo} from './path.mjs?v=5';
const soft=v=>v*v*(3-2*v),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// One leg per move the robot recorded: read the walls, turn on the spot, then drive one cell. A jump in the log stays a jump.
// real: {log, stops} puts the robot where its own numbers say it was (path.mjs) instead of the middle of the cells.
// cut: where in the leg the reading ends and where the turn ends, from the times in the log when it has them (motion.mjs).
export function legsOf(run,motions,real){
 const ends=real?clockOf(real.log).ends:null,by=real?Map.groupBy(real.log.live,s=>s.moveIndex):null;let deg=(run.init?.heading??0)*90;return run.moves.map((m,i)=>{const turn=turnTo(deg,m.dir),q=motions?.[i],all=q&&q.look!==null?q.look+(q.turn??0)+q.drive:0,a=all>0?clamp(q.look/all,.04,.4):.1,b=!turn?a:all>0&&q.turn?clamp(a+q.turn/all,a+.1,.85):a+.3,l={from:m.from,to:m.to,deg,turn,phase:m.phase,jump:!m.adjacent,cut:[a,b]};if(real){l.a=real.stops[i];l.b=real.stops[i+1];if(m.adjacent&&by.has(i)){l.t0=ends[i];l.t1=ends[i+1];l.path=pathOf(l,by.get(i),l.t0,l.t1);}}deg+=l.turn;return l;});
}
export function poseAt(run,legs,u){
 const face=d=>((Math.round(d/90)%4)+4)%4;if(!legs.length||u<=0){const g=legs[0],deg=(g?.deg??(run.init?.heading??0)*90)+(g?.a?.dev??0),cell=g?.from??run.init.pos,x=cell[0]+(g?.a?.dx??0)/182,y=cell[1]+(g?.a?.dy??0)/182;return {x,y,deg,i:-1,phase:0,cell:[...cell],heading:face(deg),act:'look',part:0};}
 const i=clamp(Math.ceil(u)-1,0,legs.length-1),l=legs[i],k=clamp(u-i,0,1);if(l.path){const o=onPath(l.path,l.t0+k*(l.t1-l.t0));return {...o,act:k>=1?'look':o.act,i,phase:l.phase,cell:o.part>.5?l.to:l.from,heading:face(o.deg)};}
 const [p,q]=l.cut,a=l.turn?clamp((k-p)/(q-p),0,1):1,b=l.jump?(k<1?0:1):soft(clamp((k-q)/(1-q),0,1)),s=l.a||{dx:0,dy:0,dev:0},e=l.b||s,deg=l.deg+l.turn*soft(a)+s.dev+(e.dev-s.dev)*b;
 return {x:l.from[0]+(l.to[0]-l.from[0])*b+(s.dx+(e.dx-s.dx)*b)/182,y:l.from[1]+(l.to[1]-l.from[1])*b+(s.dy+(e.dy-s.dy)*b)/182,deg,i,phase:l.phase,cell:b>.5?l.to:l.from,heading:face(deg),act:k<p||k>=1?'look':k<q?'turn':'drive',part:b,...(l.jump?{jump:true}:{})};
}
// Seconds to spend on each move: what the log says it took, or the same for all
export function lengths({run,times,live}){
 const most=live?.length?60:4;
 const at=m=>times[m.line-1]??null;if(!times.some(t=>t!==null))return run.moves.map(()=>.9);
 return run.moves.map((m,i)=>{const t=at(m),was=i?at(run.moves[i-1]):null;return t===null||was===null?1:clamp(t-was,.25,most);});
}
export function step(len,u,dt){let i=Math.min(len.length,Math.floor(u)),left=dt,at=u;while(left>1e-9&&i<len.length){const need=(i+1-at)*len[i];if(need>left)return at+left/len[i];left-=need;at=++i;}return Math.min(at,len.length);}
