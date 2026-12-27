// A short made-up drive for the 3D robot on the milestone page: a closed loop of maze cells, and what the robot would measure on it.
// It is an illustration. It does not choose a way through a maze and it does not talk to the robot.
const rad=Math.PI/180;
export const PITCH=182,FREE=168,TRACK=88,AXLE=19.5,WHEEL=34; // mm: cell to cell, inside width, wheel to wheel, axle behind the plate centre, wheel diameter (all as drawn)
export const PATH=[[0,0],[0,1],[0,2],[0,3],[1,3],[1,2],[2,2],[2,1],[2,0],[1,0]];
const DX=[0,1,0,-1],DY=[1,0,-1,0],SPEED=90,ACCEL=190,TURN=1.7,REST=.35;
// Driving modes. The loop is one timed drive at SPEED; a mode plays it slower or faster, so every curve stays smooth.
// Sport is 320 mm/s: the fastest speed both wheels have reached in our motor tests so far (left 321, right 347, at PWM 180 of 255).
export const MODES={park:{speed:0},eco:{speed:60},normal:{speed:SPEED},sport:{speed:320}},TURNING=2.2;
export const pace=(mode,kind)=>{const k=MODES[mode].speed/SPEED;return kind==='turn'?Math.min(k,TURNING):k;}; // turns stay slow enough to follow by eye
const key=(x,y,d)=>d===0?'h'+x+','+(y+1):d===2?'h'+x+','+y:d===1?'v'+(x+1)+','+y:'v'+x+','+y;
const headingTo=([ax,ay],[bx,by])=>DX.findIndex((_,d)=>ax+DX[d]===bx&&ay+DY[d]===by);

// Every side of the loop is a wall unless the path goes through it. Cell 1,1 is a side room, open on three sides, so a side sensor sometimes sees far.
export function track(){
 const cells=new Set(PATH.map(String)),open=new Set(),walls=new Map(),n=PATH.length;
 PATH.forEach((c,i)=>open.add(key(...c,headingTo(c,PATH[(i+1)%n]))));for(const d of [1,2,3])open.add(key(1,1,d));
 for(const c of [...PATH,[1,1]])for(let d=0;d<4;d++){const k=key(...c,d);if(!open.has(k))walls.set(k,{x:c[0]*PITCH+DX[d]*PITCH/2,y:c[1]*PITCH+DY[d]*PITCH/2,across:d%2===0});}
 return {cells,walls:[...walls.values()].map(w=>{const a=PITCH/2+(PITCH-FREE)/2,b=(PITCH-FREE)/2;return {...w,hx:w.across?a:b,hy:w.across?b:a};})};
}
// The loop as timed pieces: straight runs that speed up and slow down, quarter turns on the spot, and a short stop between them.
export function pieces(){
 const n=PATH.length,way=PATH.map((c,i)=>headingTo(c,PATH[(i+1)%n])),out=[];let t=0,deg=0,left=0,right=0;
 const push=(dt,o)=>{out.push({t,end:t+dt,deg,left,right,...o});t+=dt;};
 for(let i=0;i<n;){
  let k=1;while(i+k<n&&way[i+k]===way[i])k++;const mm=k*PITCH,top=Math.min(SPEED,Math.sqrt(mm*ACCEL)),ramp=top/ACCEL,dt=mm/top+ramp;
  push(dt,{kind:'go',x:PATH[i][0]*PITCH,y:PATH[i][1]*PITCH,h:way[i],mm,top,ramp});left+=mm;right+=mm;i+=k;
  const at=PATH[i%n],q=((way[i%n]-way[i-1]+5)%4)-1;push(REST,{kind:'rest',x:at[0]*PITCH,y:at[1]*PITCH});
  if(q){push(TURN,{kind:'turn',x:at[0]*PITCH,y:at[1]*PITCH,q});deg+=q*90;left+=q*90*rad*TRACK/2;right-=q*90*rad*TRACK/2;push(REST,{kind:'rest',x:at[0]*PITCH,y:at[1]*PITCH});}
 }
 return {list:out,end:t,deg,left,right};
}
const LOOP=pieces(),WALLS=track().walls;
export const lap=LOOP.end;
// Where the robot is after t seconds: position of the middle of the axle, heading in degrees (right is plus), wheel travel in mm.
export function state(t){
 const laps=Math.floor(t/LOOP.end),u=t-laps*LOOP.end;let lo=0,hi=LOOP.list.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(LOOP.list[m].t<=u)lo=m;else hi=m-1;}
 const p=LOOP.list[lo],s=u-p.t,o={kind:p.kind,x:p.x,y:p.y,deg:p.deg+laps*LOOP.deg,left:p.left+laps*LOOP.left,right:p.right+laps*LOOP.right,vl:0,vr:0,turned:0,to:p.q||0};
 if(p.kind==='go'){
  const T=p.end-p.t,r=T-s,v=Math.min(p.top,ACCEL*s,ACCEL*r),d=s<p.ramp?ACCEL*s*s/2:r<p.ramp?p.mm-ACCEL*r*r/2:p.top*(s-p.ramp/2);
  o.x+=DX[p.h]*d;o.y+=DY[p.h]*d;o.left+=d;o.right+=d;o.vl=o.vr=v;o.slowing=r<p.ramp;
 }else if(p.kind==='turn'){
  const k=s/TURN,a=90*(k*k*(3-2*k)),w=90*6*k*(1-k)/TURN*rad*TRACK/2;o.turned=p.q*a;o.deg+=p.q*a;o.left+=p.q*a*rad*TRACK/2;o.right-=p.q*a*rad*TRACK/2;o.vl=p.q*w;o.vr=-p.q*w;
 }
 return o;
}
// Distance along a ray to the nearest wall, in mm (Infinity when nothing is there).
export function ray(x,y,dx,dy,walls=WALLS){
 let best=Infinity;
 for(const w of walls){
  let a=-Infinity,b=Infinity;
  for(const [p,d,c,h] of [[x,dx,w.x,w.hx],[y,dy,w.y,w.hy]]){
   if(Math.abs(d)<1e-9){if(Math.abs(p-c)>h){a=Infinity;break;}continue;}
   const q=(c-h-p)/d,r=(c+h-p)/d;a=Math.max(a,Math.min(q,r));b=Math.min(b,Math.max(q,r));
  }
  if(a<=b&&a>0&&a<best)best=a;
 }
 return best;
}
// The three sensors, placed as drawn: right and forward of the plate centre, and which way they look.
export const SENSORS={left:{x:-31.6,y:13,look:-90},front:{x:0,y:44.8,look:0},right:{x:31.6,y:13,look:90}};
export function sense(s,walls=WALLS){
 const a=s.deg*rad,sn=Math.sin(a),cs=Math.cos(a),out={};
 for(const [name,q] of Object.entries(SENSORS)){const f=q.y+AXLE,b=a+q.look*rad;out[name]=ray(s.x+q.x*cs+f*sn,s.y-q.x*sn+f*cs,Math.sin(b),Math.cos(b),walls);}
 return out;
}
// Side by side labels: each wants to sit over its part (x), none may overlap, all stay inside the drawing.
export function spread(items,width,gap=14){
 const l=items.map((q,i)=>({i,w:q.w,x:q.x-q.w/2})).sort((a,b)=>a.x+a.w/2-b.x-b.w/2);
 for(let n=0;n<40;n++){let moved=false;for(let k=1;k<l.length;k++){const over=l[k-1].x+l[k-1].w+gap-l[k].x;if(over>.05){l[k-1].x-=over/2;l[k].x+=over/2;moved=true;}}for(const q of l){const x=Math.max(0,Math.min(width-q.w,q.x));if(Math.abs(x-q.x)>.05){q.x=x;moved=true;}}if(!moved)break;}
 for(let k=0,min=0;k<l.length;k++){l[k].x=Math.max(l[k].x,min);min=l[k].x+l[k].w+gap;}
 const out=[];for(const q of l)out[q.i]=q.x;return out;
}
