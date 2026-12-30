// Motor speeds and wall distances over time, as on the M6 page: the robot's own numbers, never filled in. A thin line marks the moment the maze shows.
import {SENSORS} from './log.mjs?v=5';
export const INK={left:'#7fe0ff',right:'#ffb067',front:'#8fe3b0'};
const SPAN=20,FONT='500 11.5px "Inter Tight",Arial,sans-serif',TOP=600;
// speed: {t, l, r} in mm/s, joined by lines. walls: {t, left, front, right} in mm. dot: read while standing still, so not joined to its neighbours.
export function rowsOf(log,legs,moved,tail){
 const speed=[],walls=[],way=pts=>{for(const p of pts){speed.push({t:p.t,l:p.vl,r:p.vr});if(p.mm&&p.act!=='look')walls.push({t:p.t,...p.mm});}};
 legs.forEach((g,i)=>{if(g.path){way(g.path);return;}const o=moved[i];if(o.start===null||moved.first===null)return;let t=moved.first+o.start;for(const [d,l,r] of [[o.look,0,0],[o.turn,o.turnLeft,o.turnRight],[o.drive,o.left,o.right]])if(d){speed.push({t,l,r},{t:t+d,l,r});t+=d;}});
 if(tail)way(tail.pts);for(const s of log.senses){const t=log.times[s.line-1];if(s.mm&&t!==null)walls.push({t,...s.mm,dot:true});}walls.sort((a,b)=>a.t-b.t);return {speed,walls,from:speed[0]?.t??0,to:Math.max(speed.at(-1)?.t??0,walls.at(-1)?.t??0)};
}
// The part of the run in the picture: all of it when it is short, otherwise 20 seconds around now
export function windowOf({from,to},now){if(to-from<=SPAN)return [from,Math.max(to,from+4)];const a=Math.max(from,Math.min(now-SPAN*.7,to-SPAN));return [a,a+SPAN];}
const near=(rows,t)=>{let lo=0,hi=rows.length-1;while(lo<hi){const m=(lo+hi)>>1;if(rows[m].t<t)lo=m+1;else hi=m;}return rows[lo];};
export function saying(rows,t){const v=near(rows.speed,t),w=near(rows.walls,t),n=k=>k===null||k===undefined?'—':Math.round(k);return (t-rows.from).toFixed(1)+' s: motors '+n(v?.l)+' and '+n(v?.r)+' mm/s'+(w&&Math.abs(w.t-t)<.4?', walls '+SENSORS.map(k=>w[k]<0?'nothing':n(w[k])).join(', ')+' mm':'');}
export class Graph{
 constructor(canvas,{onPick,onSay}){this.c=canvas;this.g=canvas.getContext('2d');this.rows=null;this.now=0;this.point=null;
  const t=e=>{const [a,b]=this.span,k=(e.offsetX-this.x0)/(this.x1-this.x0);return a+Math.max(0,Math.min(1,k))*(b-a);};
  canvas.addEventListener('pointermove',e=>{if(!this.span)return;this.point=t(e);onSay(saying(this.rows,this.point));this.draw();});canvas.addEventListener('pointerleave',()=>{this.point=null;onSay('');this.draw();});canvas.addEventListener('click',e=>{if(this.span)onPick(t(e));});
  new ResizeObserver(()=>{this.w=0;this.draw();}).observe(canvas);}
 set(rows,now){this.rows=rows;this.now=now;this.draw();}
 draw(){
  const {c,g,rows}=this;if(!rows||!c.clientWidth)return;const dpr=Math.min(2,devicePixelRatio||1);if(this.w!==c.clientWidth){this.w=c.clientWidth;c.width=this.w*dpr;c.height=c.clientHeight*dpr;}
  const W=this.w,H=c.clientHeight,x0=this.x0=46,x1=this.x1=W-10,[a,b]=this.span=windowOf(rows,this.now),X=t=>x0+(t-a)/(b-a)*(x1-x0),half=(H-22)/2;g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W,H);g.font=FONT;g.textBaseline='middle';
  const line=(x,y,q,z,col,w=1)=>{g.strokeStyle=col;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(q,z);g.stroke();},say=(t,x,y,col='#a9bac9',at='left')=>{g.fillStyle=col;g.textAlign=at;g.fillText(t,x,y);};
  let most=200;for(const r of rows.speed)most=Math.max(most,Math.abs(r.l??0),Math.abs(r.r??0));most=Math.ceil(most/100)*100;
  const plots=[{top:18,name:'Motor speed, mm/s',lo:-most,hi:most,ticks:[-most,0,most]},{top:half+24,name:'Distance each sensor reads, mm',lo:0,hi:TOP,ticks:[0,300,600]}].map(p=>({...p,h:half-24,Y:v=>p.top+(p.hi-Math.max(p.lo,Math.min(p.hi,v)))/(p.hi-p.lo)*(half-24)}));
  for(const p of plots){say(p.name,x0,p.top-9);for(const v of p.ticks){line(x0,p.Y(v),x1,p.Y(v),v?'#1c2b38':'#3a5061');say(v,x0-8,p.Y(v),'#a9bac9','right');}}
  for(let s=Math.ceil((a-rows.from)/5)*5;s<=b-rows.from+1e-6;s+=5)say(s+' s',Math.min(x1-8,Math.max(x0+8,X(rows.from+s))),H-7,'#a9bac9','center');
  g.save();g.beginPath();g.rect(x0,0,x1-x0,H-16);g.clip();
  const curve=(list,key,Y,col,gap)=>{g.strokeStyle=col;g.lineWidth=2;g.lineJoin='round';g.beginPath();let was=null;for(const r of list){const v=r[key];if(r.t<a-1||r.t>b+1||v===null||v===undefined||r.dot||v<0&&gap){was=null;continue;}const x=X(r.t),y=Y(v);was!==null&&(!gap||r.t-was<gap)?g.lineTo(x,y):g.moveTo(x,y);was=r.t;}g.stroke();};
  curve(rows.speed,'l',plots[0].Y,INK.left);curve(rows.speed,'r',plots[0].Y,INK.right);
  for(const k of SENSORS){curve(rows.walls,k,plots[1].Y,INK[k],.35);g.fillStyle=INK[k];for(const r of rows.walls)if(r.dot&&r[k]>=0&&r.t>a-1&&r.t<b+1){g.beginPath();g.arc(X(r.t),plots[1].Y(r[k]),3,0,7);g.fill();}}
  for(const [t,col] of [[this.now,'#edf2f7'],[this.point,'#7b8c9c']])if(t!==null)line(X(t),8,X(t),H-18,col,1.4);
  g.restore();
 }
}
