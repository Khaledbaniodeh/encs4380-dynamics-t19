// The 2D view of the replay: the map from above with the same way, light and robot as the 3D view, drawn to scale.
// The maze is an SVG, drawn again only when the map changes. What moves is on a canvas over it, which is far cheaper to draw many times a second.
import {drawMap,C,L,T,B} from './map2d.mjs?v=5';
import {HUES} from './checks.mjs?v=5';
import {lightOf,ANGLE,RANGE} from './motion.mjs?v=5';
import {trailOf,chevrons} from './trail.mjs?v=5';
import {SENSORS as PLACE,AXLE,PITCH as P,TRACK,WHEEL} from '../robot/drive.mjs?v=3';
const rad=Math.PI/180,N=33,K=C/P,SHOW=700,f=v=>(Math.round(v*10)/10).toString();
const SOFT=[1,.88,.76,.63,.5,.36,.2]; // the light is a stack of narrower and narrower fans, so its sides are soft
const OPEN='#7fe0ff',WALL='#ff7d86',rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),blend=(a,b,k)=>{const [x,y]=[rgb(a),rgb(b)];return `rgb(${x.map((v,i)=>Math.round(v+(y[i]-v)*k)).join()})`;};
// In the robot's own picture: x to the right, y back, in mm from the point between the wheels
const spot=q=>[q.x,-(q.y+AXLE)],end=(q,i,n,d)=>{const a=(q.look+(i/(n-1)-.5)*ANGLE)*rad,[x,y]=spot(q);return f(x+Math.sin(a)*d)+' '+f(y-Math.cos(a)*d);};
export function fanPath(q,rays,part=1){const n=rays.length,cut=Math.round((n-1)*(1-part)/2);let d='M'+spot(q).map(f).join(' ');for(let i=cut;i<n-cut;i++)d+='L'+end(q,i,n,rays[i]);return d+'Z';}
function arcs(q,rays,time){const n=rays.length;let d='';for(let r=(time*110)%85+16;r<420;r+=85){let on=false;for(let i=3;i<n-3;i+=2){const ok=rays[i]>r+3;if(ok)d+=(on?'L':'M')+end(q,i,n,r);on=ok;}}return d;}
function landed(q,rays){const n=rays.length;let d='',on=false;for(let i=2;i<n-2;i++){const ok=rays[i]<RANGE&&Math.abs(rays[i]-rays[i-1])<40;if(ok)d+=(on?'L':'M')+end(q,i,n,rays[i]-3);on=ok;}return d;}
export class FlatMap{
 constructor(el){this.el=el;this.built=null;new ResizeObserver(()=>{this.fit();if(this.now&&this.pen)this.draw(this.now,this.time);}).observe(el);}
 build({run,cells,ref,title}){
  if(!this.canvas?.isConnected){this.el.innerHTML='<div></div><canvas aria-hidden="true"></canvas>';this.canvas=this.el.lastChild;this.pen=this.canvas.getContext('2d');this.shape??=this.robot();}
  this.el.firstChild.innerHTML=drawMap({w:run.w,h:run.h,goal:run.goal,cells,ref,title});this.box=[L+run.w*C+T,T+run.h*C+B];this.fit();
 }
 // The canvas lies exactly on the SVG, whatever its size on the page
 fit(){
  const s=this.el.querySelector('svg');if(!s||!this.box||!this.canvas)return;const w=s.clientWidth,h=s.clientHeight,d=Math.min(2,devicePixelRatio||1);if(!w||!h)return;const [W,H]=this.box,z=Math.min(w/W,h/H);
  Object.assign(this.canvas.style,{left:s.parentNode.offsetLeft+(this.el.clientWidth-w)/2+'px',top:s.parentNode.offsetTop+'px',width:w+'px',height:h+'px'});this.view=[z*d,(w-W*z)/2*d,(h-H*z)/2*d];const a=Math.round(w*d),b=Math.round(h*d);if(this.canvas.width!==a||this.canvas.height!==b){this.canvas.width=a;this.canvas.height=b;}
 }
 robot(){
  const p=d=>new Path2D(d),box=(x,y,w,h,r)=>{const q=new Path2D();q.roundRect(x,y,w,h,r);return q;},a=TRACK/2,e=new Path2D();for(const q of Object.values(PLACE)){const [x,y]=spot(q);e.roundRect(x-(q.look?3:7),y-(q.look?7:3),q.look?6:14,q.look?14:6,1.5);}
  return {wheels:[-1,1].map(s=>box(s*a-6,-WHEEL/2-2,12,WHEEL+4,3)),tread:[-1,1].map(s=>p(`M${s*a} ${-WHEEL/2}V${WHEEL/2}`)),plate:p('M-33 34.5L-55 20V-42L-26 -74.5H26L55 -42V20L33 34.5Z'),pack:box(-46,-40,17,52,3),board:box(-22,-44,44,62,3),chip:box(-9,-37,18,21,1.5),pins:p('M-19 -38V12M19 -38V12'),eyes:e,nose:p('M-8 -55L0 -64L8 -55')};
 }
 glow(c){const g=this.pen.createRadialGradient(0,-20,0,0,-20,SHOW);for(const [o,a] of [[0,.95],[.12,.62],[.35,.32],[.7,.10],[1,0]])g.addColorStop(o,`rgba(${rgb(c).join()},${a})`);return g;}
 // now: {run, legs, pose, cells, ref, reading, motion, title}
 set(now,time=0){
  const {run,cells,ref}=now,name=[run.w,run.h,run.goal,now.title].join();if(this.built?.cells!==cells||this.built.ref!==ref||this.built.name!==name||!this.canvas?.isConnected){this.build(now);this.built={cells,ref,name};}
  this.now=now;this.time=time;this.draw(now,time);
 }
 draw(now,time){
  if(!this.view)this.fit();if(!this.view)return;const g=this.pen,{run,cells,ref,pose,legs,reading,motion}=now,[z,ox,oy]=this.view,hue=HUES[pose.phase],X=x=>L+(x/P+.5)*C,Y=y=>T+(run.h-y/P-.5)*C;
  g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,this.canvas.width,this.canvas.height);g.setTransform(z,0,0,z,ox,oy);g.lineCap=g.lineJoin='round';
  const pieces=[];for(const p of trailOf(legs,pose)){if(!p.age)continue;if(p.from===0)pieces.push([]);pieces.at(-1)?.push(p);}
  for(const p of pieces){
   const way=new Path2D();p.forEach((q,i)=>i?way.lineTo(X(q.x),Y(q.y)):way.moveTo(X(q.x),Y(q.y)));g.strokeStyle=hue;g.lineWidth=5.4;g.stroke(way);g.strokeStyle=blend('#0d1620',hue,.42);g.lineWidth=4.2;g.stroke(way);
   g.strokeStyle=blend(hue,'#ffffff',.55);g.lineWidth=1.25;for(const {x,y,dx,dy,age} of chevrons(p,time)){const at=(u,v)=>[X(x+dx*u+dy*v),Y(y+dy*u-dx*v)];g.globalAlpha=.4+.6*age;g.beginPath();g.moveTo(...at(-3,-6.5));g.lineTo(...at(3.5,0));g.lineTo(...at(-3,6.5));g.stroke();}g.globalAlpha=1;
  }
  g.translate(L+(pose.x+.5)*C,T+(run.h-pose.y-.5)*C);g.rotate(pose.deg*rad);g.scale(K,K);
  const rays=lightOf(run,ref&&ref.w===run.w&&ref.h===run.h?ref.cells:cells,pose,reading,N);this.glows??={open:this.glow(OPEN),wall:this.glow(WALL)};g.globalCompositeOperation='lighter';
  for(const [k,q] of Object.entries(PLACE)){const r=rays[k],side=reading?.side?.[k],wall=side!==undefined&&side!==null?side==='1':r[N>>1]<110,paint=this.glows[wall?'wall':'open'];
   g.fillStyle=g.strokeStyle=paint;g.globalAlpha=pose.act==='look'?.21:.15;for(const s of SOFT)g.fill(new Path2D(fanPath(q,r,s)));g.globalAlpha=.5;g.lineWidth=4;g.stroke(new Path2D(arcs(q,r,time)));g.strokeStyle=wall?WALL:OPEN;g.globalAlpha=wall?.75:.5;g.lineWidth=7;g.stroke(new Path2D(landed(q,r)));}
  g.globalCompositeOperation='source-over';g.globalAlpha=.75;g.strokeStyle=hue;g.lineWidth=5;g.beginPath();g.arc(0,0,84,0,7);g.stroke();g.globalAlpha=1;
  const s=this.shape,put=(p,fill,line,w)=>{if(fill){g.fillStyle=fill;g.fill(p);}if(line){g.strokeStyle=line;g.lineWidth=w;g.stroke(p);}};
  g.lineCap='butt';s.wheels.forEach((w,i)=>{put(w,'#0c1116','#7b8c9c',2);g.setLineDash([2.5,5.5]);g.lineDashOffset=(motion?.roll?.[i]??0)%8;put(s.tread[i],null,'#93a4b3',9);g.setLineDash([]);});
  put(s.plate,'#2f4fe0','#8ea4ff',3);put(s.pack,'#1d2126','#ffb067',2);put(s.board,'#12181f','#4b5c6b',1.5);put(s.chip,'#c3ccd4');g.setLineDash([2.5,3]);put(s.pins,null,'#d8b45c',3);g.setLineDash([]);put(s.eyes,'#dff6ff');g.lineCap='round';put(s.nose,null,'#ffffff',5);
 }
}
