// Where the robot really was, from its own numbers and not from the middle of the cells.
// At a stop: the wall readings say how far it stands from the middle, and the encoders say how far it drove and which way it leans.
// On the way: the "HAL live" lines of the robot (about 16 a second) carry both wheels, the angle and the three sensors. A log without them has only the stops.
import {DIRS} from './analyzer.mjs?v=5';
import {PITCH as P,TRACK} from '../robot/drive.mjs?v=3';
const rad=Math.PI/180,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mid=v=>{const a=[...v].sort((x,y)=>x-y);return a[a.length>>1];};
const MIDDLE={left:39,front:16,right:39}; // what the sensors read in the middle of a cell in the drawing
// What a sensor reads in the middle of a cell: measured in Wall limits, or else its usual wall reading in this run
export function centresOf(senses,rows=[]){return Object.fromEntries(Object.entries(MIDDLE).map(([k,v])=>{const a=rows.filter(r=>r.sensor===k&&r.wall&&r.mm>0).map(r=>r.mm),b=senses.filter(s=>s.see[k]==='1'&&s.mm?.[k]>0).map(s=>s.mm[k]);return [k,a.length>=5?mid(a):b.length>=5?mid(b):v];}));}
// One place per stop: dx and dy in mm from the middle of the cell (east and north), dev in degrees clockwise from the way it faces
export function stops({run,senses},moved,centres=centresOf(senses)){
 const out=[];let dx=0,dy=0,head=run.init?.heading??0;const put=(d,v)=>{const [a,b]=DIRS[d],was=dx*a+dy*b;dx+=(v-was)*a;dy+=(v-was)*b;};
 for(let i=0;i<=run.moves.length;i++){
  let dev=0;if(i){const o=moved[i-1],m=run.moves[i-1];head=m.dir??head;if(!m.adjacent)dx=dy=0;else if(o.mmL!==null){dev=clamp((o.mmL-o.mmR)/TRACK/rad,-8,8);dx+=DIRS[head][0]*((o.mmL+o.mmR)/2-P);dy+=DIRS[head][1]*((o.mmL+o.mmR)/2-P);}}
  const s=senses.find(q=>q.moveIndex===i);if(s?.mm){const near=(k,sign,max)=>{const v=s.see[k]==='1'&&s.mm[k]>0?sign*(s.mm[k]-centres[k]):null;return v!==null&&Math.abs(v)<=max?v:null;},side=[near('left',1,28),near('right',-1,28)].filter(v=>v!==null),front=near('front',-1,40);
   if(side.length)put((s.heading+1)&3,side.reduce((a,b)=>a+b,0)/side.length);if(front!==null)put(s.heading,front);}
  dx=clamp(dx,-28,28);dy=clamp(dy,-28,28);out.push({dx,dy,dev});
 }
 return out;
}
// How far the robot turns to face a side, clockwise. A half turn goes to the right: that is how the robot does it (left wheel forward).
export const turnTo=(deg,dir)=>dir===null?0:180-((deg+180-dir*90)%360+360)%360;
// The points of one move, from the wheels: both distances and the angle since the last line, one small step at a time. x, y in mm of the maze.
function walk(from,deg,a,samples,t0){
 let x=from[0]*P+a.dx,y=from[1]*P+a.dy,d=deg+a.dev,l=0,r=0,gone=0,prev=null,was=null,opDeg=d;const pts=[{t:t0,x,y,deg:d,act:'look',vl:0,vr:0,mm:null,l,r,gone,turned:0}];
 for(const [i,s] of samples.entries()){const t=Math.max(s.t,pts.at(-1).t);
  if(!was||was.op!==s.op||t-prev.t>.4&&Math.abs(s.l)+Math.abs(s.r)<Math.abs(prev.l)+Math.abs(prev.r)){const n=samples[i+1],pace=n&&n.op===s.op&&n.t>s.t?(Math.abs(n.l-s.l)+Math.abs(n.r-s.r))/(n.t-s.t):0,still=Math.max(pts.at(-1).t,t-(pace>1?clamp((Math.abs(s.l)+Math.abs(s.r))/pace,.01,.15):.03)); // it began a moment before its first line
   pts.push({...pts.at(-1),t:still,act:'look',vl:0,vr:0});prev={l:0,r:0,deg:0,t:still};opDeg=d;if(s.op==='drive')gone=0;}
  const dl=s.l-prev.l,dr=s.r-prev.r,da=s.deg-prev.deg,ds=(dl+dr)/2,dt=t-prev.t,m=(d+da/2)*rad;x+=ds*Math.sin(m);y+=ds*Math.cos(m);d+=da;l+=dl;r+=dr;if(s.op==='drive')gone+=ds;
  pts.push({t,x,y,deg:d,act:s.op,vl:dt>.004?dl/dt:pts.at(-1).vl,vr:dt>.004?dr/dt:pts.at(-1).vr,mm:s.mm,l,r,gone,turned:d-opDeg});prev={...s,t};was=s;}
 return pts;
}
// Where the wheels say it ended is a little off from where the next stop finds it. The difference is spread over the way it drove, so nothing jumps.
export function pathOf(g,samples,t0,t1){
 if(!samples.length||t0===null||t1===null)return null;const pts=walk(g.from,g.deg,g.a,samples.map(s=>({...s,t:clamp(s.t,t0,t1)})),t0),e=pts.at(-1);pts.push({...e,t:t1,act:'look',vl:0,vr:0});
 const ex=g.to[0]*P+g.b.dx-e.x,ey=g.to[1]*P+g.b.dy-e.y;g.turn+=360*Math.round((e.deg-g.deg-g.turn-g.b.dev)/360);const ed=g.deg+g.turn+g.b.dev-e.deg; // the wheels know which way round it went
 let sum=0;const way=pts.map((p,i)=>i?sum+=Math.abs(p.l-pts[i-1].l)+Math.abs(p.r-pts[i-1].r):0);
 if(sum>1)pts.forEach((p,i)=>{const k=way[i]/sum;p.x+=ex*k;p.y+=ey*k;p.deg+=ed*k;});return pts;
}
export function onPath(pts,t){
 let lo=1,hi=pts.length-1;while(lo<hi){const m=(lo+hi)>>1;if(pts[m].t<t)lo=m+1;else hi=m;}const b=pts[lo]||pts[0],a=pts[lo-1]||b,k=b.t>a.t?clamp((t-a.t)/(b.t-a.t),0,1):1,f=n=>a[n]+(b[n]-a[n])*k,same=a.act===b.act;
 return {x:f('x')/P,y:f('y')/P,deg:f('deg'),act:b.act,part:clamp(f('gone')/P,0,1),live:{t,left:same?f('vl'):b.vl,right:same?f('vr'):b.vr,mm:b.act==='look'?a.mm:b.mm,roll:[f('l'),f('r')],gone:f('gone'),turned:f('turned')}};
}
const face=d=>((Math.round(d/90)%4)+4)%4;
// The move the robot is in now. Its "Moved forward" line has not come yet, so only the live lines know about it.
export function tailOf(log,moved,places,legs,extra=[]){
 const n=legs.length,samples=[...log.live.filter(s=>s.moveIndex===n),...extra];if(!samples.length)return null;const g=legs[n-1],from=log.run.moves[n-1]?.to??log.run.init.pos,deg=g?g.deg+g.turn:(log.run.init?.heading??0)*90,t0=clockOf(log).t(n)??samples[0].t,pts=walk(from,deg,places[n],samples,t0),t1=pts.at(-1).t,marks=log.run.markers.start,phase=marks[2]?2:marks[1]?1:g?.phase??0;
 return {t0,t1,pts,at(t){const p=onPath(pts,Math.min(t,t1));if(t>t1+.25){p.act='look';p.live.left=p.live.right=0;}return {...p,i:n,phase,cell:[Math.round(p.x),Math.round(p.y)],heading:face(p.deg),tail:true,way:pts};}};
}
// Seconds of the log and moves, both ways
export function clockOf({run,times}){
 const first=times.slice(run.range[0]-1,run.range[1]).find(t=>t!==null)??null,ends=[first,...run.moves.map(m=>times[m.line-1]??null)];
 return {ends,t(u){const i=clamp(Math.floor(u),0,ends.length-1),a=ends[i],b=ends[i+1];return a===null?null:b===undefined||b===null?a:a+(b-a)*(u-i);},u(t){let i=0;while(i<ends.length-1&&ends[i+1]!==null&&ends[i+1]<=t)i++;const a=ends[i],b=ends[i+1];return a===null||b===undefined||b===null||b<=a?i:i+clamp((t-a)/(b-a),0,1);}};
}
