// The way behind the robot as one smooth ribbon: straight where it drove straight, round where it turned. It keeps to the points of path.mjs.
import {PITCH as P} from '../robot/drive.mjs?v=3';
const LEAST=2,ROUND=24,TOLERANCE=1;
// Leaves out points that lie on the line between their neighbours, within a millimetre
function thin(p){
 if(p.length<3)return p;const [a,b]=[p[0],p.at(-1)],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;let most=0,at=0;
 for(let i=1;i<p.length-1;i++){const d=Math.abs((p[i][0]-a[0])*dy-(p[i][1]-a[1])*dx)/l;if(d>most){most=d;at=i;}}
 return most<=TOLERANCE?[a,b]:[...thin(p.slice(0,at+1)).slice(0,-1),...thin(p.slice(at))];
}
// legs: [{pts:[[x, y], …] in mm, age: 1 new … 0 old}]. Returns the middle line: x, y, nx, ny (to the right of travel), far (mm along the whole way), from (mm since this piece began), age (0 = not drawn).
export function ribbon(legs){
 const out=[],pieces=[];let piece=null;
 for(const {pts,age} of legs){const p=[];for(const q of pts){const l=p.at(-1);if(!l||Math.hypot(q[0]-l[0],q[1]-l[1])>=LEAST)p.push(q);}if(p.length<2)continue;
  const t=thin(p),e=piece?.at(-1),b=e&&piece.at(-2);let fresh=!e||Math.hypot(t[0][0]-e[0],t[0][1]-e[1])>40;
  if(!fresh){const ux=e[0]-b[0],uy=e[1]-b[1],vx=t[1][0]-t[0][0],vy=t[1][1]-t[0][1];if((ux*vx+uy*vy)/(Math.hypot(ux,uy)*Math.hypot(vx,vy)||1)<-.8)fresh=true;}
  if(fresh)pieces.push(piece=t.map(q=>[q[0],q[1],age]));else piece.push(...t.slice(1).map(q=>[q[0],q[1],age]));}
 let far=0;const add=(x,y,age,from)=>out.push({x,y,age,far,from,nx:0,ny:0});
 for(const p of pieces){const line=[[...p[0]]];
  for(let i=1;i<p.length-1;i++){const [a,b,c]=[p[i-1],p[i],p[i+1]],ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-b[0],vy=c[1]-b[1],l=Math.hypot(ux,uy),m=Math.hypot(vx,vy),bend=Math.acos(Math.max(-1,Math.min(1,(ux*vx+uy*vy)/(l*m))));
   if(bend<.12){line.push(b);continue;}const r=Math.min(ROUND,l*.48,m*.48),s=[b[0]-ux/l*r,b[1]-uy/l*r],e=[b[0]+vx/m*r,b[1]+vy/m*r],n=Math.max(3,Math.ceil(bend/.2));
   for(let j=0;j<=n;j++){const k=j/n,h=1-k;line.push([s[0]*h*h+2*b[0]*k*h+e[0]*k*k,s[1]*h*h+2*b[1]*k*h+e[1]*k*k,b[2]+(c[2]-b[2])*k]);}}
  line.push([...p.at(-1)]);const first=out.length;if(first){const z=out.at(-1);out.push({...z,age:0});add(line[0][0],line[0][1],0,0);out.at(-1).from=-1;}
  const start=out.length,zero=far;line.forEach((q,i)=>{if(i)far+=Math.hypot(q[0]-line[i-1][0],q[1]-line[i-1][1]);add(q[0],q[1],Math.max(.02,q[2]),far-zero);});
  for(let i=start;i<out.length;i++){const a=out[Math.max(start,i-1)],b=out[Math.min(out.length-1,i+1)],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1;out[i].nx=dy/l;out[i].ny=-dx/l;}
  if(first){out[start-1].nx=out[start].nx;out[start-1].ny=out[start].ny;}}
 return out;
}
// The way of one move on the floor, in mm: its real points when the robot sent them, otherwise from stop to stop. The third number is when it was there.
const ways=new WeakMap();
function wayOf(g){
 const key=g.path||g;let w=ways.get(key);if(w)return w;const s=g.a||{dx:0,dy:0},e=g.b||s;
 if(g.path){w=[];for(const p of g.path){const l=w.at(-1);if(!l||Math.hypot(p.x-l[0],p.y-l[1])>=30)w.push([p.x,p.y,p.t]);}const z=g.path.at(-1);if(w.length>1)w.pop();w.push([z.x,z.y,z.t]);}
 else w=[[g.from[0]*P+s.dx,g.from[1]*P+s.dy,-1],[g.to[0]*P+e.dx,g.to[1]*P+e.dy,Infinity]];
 ways.set(key,w);return w;
}
// The ribbon at one moment: the finished moves of this part of the run, and the move the robot is in up to where it is
export function trailOf(legs,pose){
 const i=pose.i,out=[];for(let j=0;j<Math.min(i,legs.length);j++)if(legs[j].phase===pose.phase&&!legs[j].jump)out.push({pts:wayOf(legs[j]),age:Math.exp(-(i-j)/9)});
 if(i>=0){const g=legs[i],way=pose.tail?wayOf({path:pose.way}):g&&!g.jump?wayOf(g):[],t=pose.live?.t??Infinity;if(way.length)out.push({pts:[...way.filter(p=>p[2]<t),[pose.x*P,pose.y*P]],age:1});}
 return ribbon(out);
}
// Arrows on the ribbon, one every 40 mm, running the way the robot went
export const GAP=40,FLOW=34;
export function chevrons(line,time){
 const out=[];for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i];if(!a.age||!b.age||b.far<=a.far)continue;
  for(let n=Math.ceil((a.far-time*FLOW)/GAP-.5);;n++){const at=(n+.5)*GAP+time*FLOW;if(at>=b.far)break;if(at<a.far)continue;const k=(at-a.far)/(b.far-a.far),l=Math.hypot(b.x-a.x,b.y-a.y)||1;if(b.from-b.far+at<9)continue;out.push({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,dx:(b.x-a.x)/l,dy:(b.y-a.y)/l,age:b.age});}}
 return out;
}
