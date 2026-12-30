// What the wheels and the sensors do during a run, worked out from the log only: the encoder distance of each move and the second each line arrived.
// A speed is the average of that piece of the move. A log without times gives no speeds.
import {key,DIRS} from './analyzer.mjs?v=5';
import {SENSORS} from './log.mjs?v=5';
import {poseAt} from './replay.mjs?v=5';
import {turnTo} from './path.mjs?v=5';
import {SENSORS as PLACE,AXLE,PITCH as P,TRACK,WHEEL} from '../robot/drive.mjs?v=3';
const rad=Math.PI/180,FWD=/HAL forward \d+ cell\(s\), encoder L=(-?[\d.]+) R=(-?[\d.]+)/,WAY=/HAL turn (-?\d)/,SAW=/(?:^|\s)(?:Front|Right|Left): (?:WALL|OPEN)\b/;
export const rpm=v=>v===null?null:Math.round(v/(Math.PI*WHEEL)*60);
export function motions({run,lines,times}){
 const a=run.range[0]-1,first=times.slice(a,run.range[1]).find(t=>t!==null)??null;let from=a,last=first,deg=(run.init?.heading??0)*90;
 const out=run.moves.map(m=>{
  let look=null,turn=null,drive=null,mmL=null,mmR=null;const q=turnTo(deg,m.dir);deg+=q;
  for(let i=from;i<m.line;i++){const l=lines[i]||'',t=times[i];let f;if(SAW.test(l)&&t!==null)look=t;else if(WAY.test(l)&&t!==null)turn=t;else if((f=FWD.exec(l))){mmL=+f[1];mmR=+f[2];drive=t;}}
  const end=times[m.line-1]??null,start=last,timed=start!==null&&end!==null,cut1=look??start,cut2=turn??cut1;from=m.line;if(end!==null)last=end;
  const o={start:timed?start-first:null,look:timed?cut1-start:null,turn:timed&&turn!==null?turn-cut1:null,drive:timed?(drive??end)-cut2:null,mmL,mmR,left:null,right:null,turnLeft:null,turnRight:null};
  if(o.drive>.02&&mmL!==null){o.left=mmL/o.drive;o.right=mmR/o.drive;}if(o.turn>.02&&q){o.turnLeft=q*rad*TRACK/2/o.turn;o.turnRight=-o.turnLeft;}
  return o;
 });out.first=first;return out;
}
const at=c=>'('+c[0]+', '+c[1]+')';
// Everything the page says about one moment of the run. Wheels are in mm/s, forward is plus, null is not known.
// pose: where the robot is, when the page already knows (the move that is still going on)
export function motionAt(l,legs,m,u,pose){
 const p=pose||poseAt(l.run,legs,u),i=p.i,g=legs[i],o=m[i],out={act:p.act,left:0,right:0,second:null,driven:0,text:'',pose:p,roll:[0,0]},arc=TRACK/2*rad;
 for(let j=0;j<i;j++){const e=legs[j].path?.at(-1),t=legs[j].turn*arc;out.roll[0]+=e?e.l:P+t;out.roll[1]+=e?e.r:P-t;}
 for(let j=0;j<i;j++)out.driven=m[j].mmL===null||out.driven===null?null:out.driven+(m[j].mmL+m[j].mmR)/2;
 if(p.live&&(p.tail||u-i<1)){const v=p.live;out.left=v.left;out.right=v.right;out.roll[0]+=v.roll[0];out.roll[1]+=v.roll[1];if(out.driven!==null)out.driven+=v.gone;out.second=m.first===null?null:v.t-m.first;
  out.text=p.act==='turn'?(Math.abs(g?g.turn:0)>135?'Turning round, ':'Turning '+(v.turned>=0?'right, ':'left, '))+Math.round(Math.abs(v.turned))+'°'+(g?' of '+Math.round(Math.abs(g.turn))+'°':''):p.act==='align'?'Straightening to the wall in front':p.act==='drive'?(g?'Driving to cell '+at(g.to):'Driving on from cell '+at(l.run.moves[i-1]?.to??l.run.init.pos)):'Reading the walls of cell '+at(v.mm&&p.part>.5&&g?g.to:g?g.from:p.cell);return out;}
 if(!g){out.second=m[0]?.start??null;out.text='Standing at the start, reading the walls';return out;}
 const k=Math.min(1,u-i),[a,b]=g.cut,done=k>=1,spun=(p.deg-g.deg)*arc,gone=p.part*P;out.roll[0]+=gone+spun;out.roll[1]+=gone-spun;const part=p.act==='turn'?(k-a)/(b-a):k<=a?0:(k-b)/(1-b);
 if(out.driven!==null)out.driven=o.mmL===null?null:out.driven+(done?1:p.act==='drive'?p.part:0)*(o.mmL+o.mmR)/2;
 if(o.start!==null){const t=o.turn??0;out.second=o.start+(k<a?k/a*o.look:k<b?o.look+(k-a)/(b-a)*t:o.look+t+(k-b)/(1-b)*o.drive);}
 if(done){out.text=u>=legs.length?'Stopped in cell '+at(g.to):'Reading the walls of cell '+at(g.to);return out;}
 if(p.act==='turn'){out.left=o.turnLeft;out.right=o.turnRight;out.text=(Math.abs(g.turn)>135?'Turning round, ':'Turning '+(g.turn>0?'right, ':'left, '))+Math.round(Math.abs(g.turn)*Math.min(1,part))+'° of '+Math.round(Math.abs(g.turn))+'°';}
 else if(p.act==='drive'){out.left=o.left;out.right=o.right;out.text='Driving to cell '+at(g.to);}
 else out.text='Reading the walls of cell '+at(g.from);
 return out;
}
// How far each sensor is from the nearest wall the robot knows, along the line it looks, in mm of the drawing. Infinity when no known wall is there.
export function looks(run,cells,{x,y,deg}){
 const s=deg*rad,sn=Math.sin(s),cs=Math.cos(s),out={};
 for(const k of SENSORS){const q=PLACE[k],f=q.y+AXLE,b=s+q.look*rad,dx=Math.sin(b),dy=Math.cos(b),px=x*P+q.x*cs+f*sn,py=y*P-q.x*sn+f*cs;let cx=Math.round(px/P),cy=Math.round(py/P),best=Infinity;
  for(let n=0;n<run.w+run.h;n++){const tx=Math.abs(dx)<1e-6?Infinity:((cx+Math.sign(dx)/2)*P-px)/dx,ty=Math.abs(dy)<1e-6?Infinity:((cy+Math.sign(dy)/2)*P-py)/dy,side=tx<ty,d=side?(dx>0?1:3):(dy>0?0:2),t=side?tx:ty,here=cells[key(cx,cy)];if(!here||t===Infinity)break;
   if(here[d]==='1'){best=Math.max(1,t-6/Math.abs(side?dx:dy));break;}if(here[d]!=='0')break;cx+=DIRS[d][0];cy+=DIRS[d][1];}
  out[k]=best;}
 return out;
}
// The whole light of each sensor and not only its middle line: how far each of n rays gets, from the left edge to the right one.
// The VL53L1X sees 27° when its receiving area is not made smaller, and the robot code does not make it smaller. Walls and the posts in the corners stop the light.
export const ANGLE=27,RANGE=1300;
export function sweep(run,cells,{x,y,deg},n=33){
 const s=deg*rad,sn=Math.sin(s),cs=Math.cos(s),out={};
 for(const k of SENSORS){const q=PLACE[k],f=q.y+AXLE,px=x*P+q.x*cs+f*sn,py=y*P-q.x*sn+f*cs,rays=out[k]=new Float32Array(n);
  for(let r=0;r<n;r++){const b=s+(q.look+(r/(n-1)-.5)*ANGLE)*rad,dx=Math.sin(b),dy=Math.cos(b),gx=Math.sign(dx),gy=Math.sign(dy);let cx=Math.round(px/P),cy=Math.round(py/P),best=RANGE;
   for(let i=0;i<run.w+run.h;i++){const tx=Math.abs(dx)<1e-6?Infinity:((cx+gx/2)*P-gx*6-px)/dx,ty=Math.abs(dy)<1e-6?Infinity:((cy+gy/2)*P-gy*6-py)/dy,side=tx<ty,t=side?tx:ty,here=cells[key(cx,cy)];if(!here||t>=RANGE)break;
    const d=side?(dx>0?1:3):(dy>0?0:2),on=side?py+dy*t-cy*P:px+dx*t-cx*P;if(here[d]==='1'||Math.abs(on)>P/2-6){best=Math.max(2,t);break;}cx+=DIRS[d][0];cy+=DIRS[d][1];}
   rays[r]=best;}}
 return out;
}
// The light as it should look now. The walls give it its shape; when the reading says something else than the drawn walls, the reading wins.
export function lightOf(run,cells,pose,reading,n=33){
 const all=sweep(run,cells,pose,n),turn=i=>Math.cos((i/(n-1)-.5)*ANGLE*rad);
 for(const k of SENSORS){const rays=all[k],c=rays[n>>1],see=reading?.see?.[k]??(c<RANGE?c:Infinity),off=see-c;if(see>=RANGE){if(c<RANGE)rays.fill(RANGE);}else if(Math.abs(off)>45)for(let i=0;i<n;i++)rays[i]=Math.min(RANGE,see/turn(i));else for(let i=0;i<n;i++)if(rays[i]<RANGE)rays[i]=Math.max(3,rays[i]+off);}
 return all;
}
// The number to show for each sensor. At a stop it is the reading in the log. On the way the log has none, so a real run keeps the last one and says so,
// and a made-up run gets a made-up one from the drawing.
export const DRAWN={left:-14,right:-14,front:-5};
export function readingAt(l,legs,u,cells,pose=poseAt(l.run,legs,u),limits){
 const now=pose.live?.mm;if(now&&(pose.tail||u-pose.i<1)){const see={},side={};for(const k of SENSORS){see[k]=now[k]<0?Infinity:Math.max(4,now[k]-DRAWN[k]);side[k]=now[k]>=0&&now[k]<(limits?.[k]?.at??110)?'1':'0';}return {from:'live',mm:now,side,see};}
 const stop=pose.act==='look'?pose.i+(u-pose.i>=1||pose.i<0?1:0):-1;let s=null,last=null;for(const q of l.senses){if(q.moveIndex>pose.i+(u-pose.i>=1?1:0)&&q.moveIndex>0)break;last=q;if(q.moveIndex===stop)s=q;}
 const see=looks(l.run,cells,pose);if(s?.mm)for(const k of SENSORS)see[k]=s.mm[k]<0?Infinity:Math.max(4,s.mm[k]-DRAWN[k]);if(s||!last)return {from:s?'log':'none',mm:s?.mm??null,side:s?.see??null,see};
 if(!l.run.synthetic||!last.mm)return {from:'last',mm:last.mm,side:last.see,see};
 const mm={},side={};for(const k of SENSORS){const v=see[k]+DRAWN[k];mm[k]=v>1300?-1:Math.max(3,Math.round(v));side[k]=see[k]<110?'1':'0';}return {from:'made',mm,side,see};
}
