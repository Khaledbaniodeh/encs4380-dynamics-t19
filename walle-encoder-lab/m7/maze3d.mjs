// The maze of a log in 3D, with the site's own robot driving in it. It only draws: the page tells it where the robot is, what it knew and what it read.
import {Robot} from '../robot/view.mjs?v=7';
import {AXLE,PITCH as P} from '../robot/drive.mjs?v=3';
import {edgesOf,edgeState,refSide,key} from './analyzer.mjs?v=5';
import {HUES} from './checks.mjs?v=5';
import {lightOf,ANGLE,RANGE} from './motion.mjs?v=5';
import {trailOf} from './trail.mjs?v=5';
const rad=Math.PI/180,WALL=12,HIGH=50,FOV=26,FAR=900,RAYS=33,LANE=11,LOOKS={park:{glow:.1,rim:.8,near:0,low:0}},clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,k)=>a+(b-a)*k;
export const SEEN={wall:'#ff7d86',open:'#7fe0ff'}; // a sensor that sees a wall, and one that sees an open side
const speed=v=>v===null?'not in this log':Math.round(v)+' mm/s';
export const stage=()=>`<div class="stage" tabindex="0" role="group" aria-label="The maze in 3D. Drag, or use the arrow keys, to turn it."><canvas></canvas><svg class="leads" aria-hidden="true"></svg><div class="tags" aria-hidden="true"></div><p class="loading">Loading the 3D maze…</p><button type="button" data-reset hidden>Reset view</button></div>`;
// The cells the moving camera shows, first and last. It takes in more of the maze on the side where there is more, so the picture is not half empty.
export function around({w,h},legs,pose,wide){
 const most=[w-1,h-1];if(pose.i<0||!pose.tail&&pose.i>=legs.length-1&&pose.act==='look')return {lo:[0,0],hi:most,edge:46};
 const near=[[pose.x,pose.y],...legs.slice(Math.max(0,pose.i-1),pose.i+3).filter(l=>l.phase===pose.phase).map(l=>l.to)],room=pose.tail?1.1:.6,lo=[],hi=[];for(const k of [0,1]){const v=near.map(n=>n[k]);lo[k]=Math.max(0,Math.min(...v)-room);hi[k]=Math.min(most[k],Math.max(...v)+room);}
 const span=k=>hi[k]-lo[k]+1;for(const [k,want] of [[0,span(1)*wide*.82],[1,span(0)/wide]]){const n=Math.min(most[k],Math.max(span(k),want)-1);lo[k]=Math.max(0,Math.min(most[k]-n,(lo[k]+hi[k]-n)/2));hi[k]=lo[k]+n;}
 return {lo,hi,edge:20};
}
// The nearest place from which every point fits in a picture: camera direction given, sideways and up shift solved exactly
export function frame(points,yaw,pitch,aspect,pad=.05){
 const y=yaw*rad,p=pitch*rad,f=[Math.sin(y)*Math.cos(p),-Math.sin(p),Math.cos(y)*Math.cos(p)],r=[-Math.cos(y),0,Math.sin(y)],u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],ty=Math.tan(FOV/2*rad)*(1-pad),tx=Math.tan(FOV/2*rad)*aspect*(1-pad);
 const m=points[0],q=points.map(v=>{const d=[v[0]-m[0],v[1]-m[1],v[2]-m[2]];return [dot(d,r),dot(d,u),dot(d,f)];}),side=(i,t)=>{const a=Math.max(...q.map(v=>v[i]/t-v[2])),b=Math.max(...q.map(v=>-v[i]/t-v[2]));return [t*(a-b)/2,(a+b)/2];},[X,dx]=side(0,tx),[Y,dy]=side(1,ty);
 return {at:[0,1,2].map(i=>m[i]+r[i]*X+u[i]*Y),dist:Math.max(dx,dy)};
}
const GRAIN='float grain(){return (fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/210.;}';
export class MazeRobot extends Robot{
 // now: {run, legs, pose, cells, ref, motion, reading, words}. The page changes it with set().
 constructor(box,now){box.now=now;super(box);this.on=1;this.clock=0;}
 get now(){return this.box.now;}
 get follow(){return this.view==='follow';}
 get homes(){const h={yaw:180,pitch:40,dist:900};return {normal:h,follow:h,xray:h};}
 get looks(){return LOOKS;}
 get labels(){
  const read=k=>s=>{const r=s.show;return !r?.mm?'not in this log':(r.mm[k]<0?'nothing seen':r.mm[k]+' mm')+(r.from==='last'?', last stop':'');};
  return {normal:[],xray:[],follow:[{row:'top',name:'Left sensor',at:[-45,13,26],text:read('left')},{row:'top',name:'Front sensor',at:[0,58,26],text:read('front')},{row:'top',name:'Right sensor',at:[45,13,26],text:read('right')},{row:'low',name:'Left motor',at:[-50,-19.5,17],text:s=>speed(s.vlog[0])},{row:'low',name:'Right motor',at:[50,-19.5,17],text:s=>speed(s.vlog[1])}]};
 }
 get parked(){return false;}
 get resting(){return true;} // the page's own replay moves the robot; this class only eases the camera and draws
 get worldOn(){return 1;}
 get reach(){return {span:420,ahead:1};}
 tint(){return HUES[this.now.pose.phase];}
 words(){return this.now.words;}
 read(){const {pose:p,motion:m,reading:r}=this.now,see={};for(const k of ['left','front','right'])see[k]=Math.min(FAR,r?.see[k]??FAR);return this.s={x:p.x*P,y:p.y*P,deg:p.deg,cell:p.cell,heading:p.heading,left:m?.roll[0]??0,right:m?.roll[1]??0,vl:m?.left??0,vr:m?.right??0,vlog:[m?m.left:0,m?m.right:0],act:p.act,show:r,see};}
 mark(){for(const b of this.tabs){const on=b.dataset.view===this.view;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}}
 failed(){this.dead=true;this.box.classList.remove('live');this.box.dispatchEvent(new CustomEvent('no3d'));}
 lost(){super.lost();this.failed();}
 set(now){this.box.now=now;this.read();if(!this.r||this.dead)return;this.on=1;if(this.accent)this.accent.set(this.tint());if(!this.same(this.built,now.run)){this.build();this.tagUp();this.here=null;}else this.paint();this.settle();}
 same(a,b){return !!a&&a.w===b.w&&a.h===b.h&&String(a.goal)===String(b.goal);}
 clear(){} // walls keep their full colour: the camera looks over them
 ink(c){return new this.T.Color(c).convertLinearToSRGB();} // the page writes screen colours straight to the canvas

 // The maze floor draws its own light, wall shadows and the shadow under the robot, so the mirror picture of the robot page is not needed here
 floor(T,scene){
  const none={value:null};this.veil={uniforms:{uTwin:none,uShow:{value:0},uSoft:{value:new T.Vector2()},uSize:{value:new T.Vector2()},uFar:{value:1}}};this.ground=new T.Group();
  const s=this.shade=new T.Mesh(new T.PlaneGeometry(this.reach.span,this.reach.span).rotateX(-Math.PI/2),new T.ShadowMaterial({opacity:.5}));s.position.y=.6;s.receiveShadow=true;s.renderOrder=-2;scene.add(s);this.sun=this.key.position.clone();
 }
 size(){super.size();if(this.twin){this.twin.dispose();this.twin=null;}this.here=null;}

 maze(T,scene){this.world=new T.Group();scene.add(this.world);const c=v=>({value:this.ink(v)}),U=this.W={time:this.U.time,bot:{value:new T.Vector3()},tint:this.U.tint,sides:{value:null},size:{value:new T.Vector2()},goal:{value:new T.Vector4()},halo:{value:1},hues:{value:HUES.map(h=>this.ink(h))},now:{value:0},red:c('#e0424f'),odd:c('#ffb067'),born:c(SEEN.wall)};
  // Floor: known cells are lighter, walls throw a soft shadow, a side that nobody has seen yet is a dashed line
  this.paper=new T.ShaderMaterial({uniforms:U,transparent:true,vertexShader:'varying vec2 vP;void main(){vP=vec2(position.x,-position.z);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`uniform sampler2D sides;uniform vec2 size;uniform vec3 bot,tint;uniform vec4 goal;uniform float time,halo;varying vec2 vP;${GRAIN}
   float line(float d,float w,float px){return smoothstep(w+px,w,d);}
   void main(){vec2 q=vP/${P}.,c=floor(q+.5),f=(q-c)*${P}.;float px=max(length(fwidth(vP))*.7,.2),there=1.;vec3 col;
    if(c.x<0.||c.y<0.||c.x>=size.x||c.y>=size.y){vec2 e=max(max(-vP-${P/2}.,vP-(size-.5)*${P}.),0.);col=vec3(.050,.078,.108);there=1.-smoothstep(22.,58.,length(e));col*=1.-.5*exp(-max(max(e.x,e.y)-6.,0.)/10.);}
    else{vec4 s=texture2D(sides,(c+.5)/size),d=vec4(91.-f.y,91.-f.x,91.+f.y,91.+f.x),wall=step(.75,s),blank=step(.25,s)*(1.-wall);float known=1.-dot(blank,vec4(.25));
     col=mix(vec3(.054,.083,.116),vec3(.138,.194,.252),known*known);
     vec2 mid=(vP/((size-1.)*${P}.+${P}.)-.35);col*=1.10-.34*dot(mid,mid);
     vec2 gq=step(goal.xy-.5,q)*step(q,goal.zw+.5);float ing=gq.x*gq.y;if(ing>0.){vec2 b=min(q-goal.xy+.5,goal.zw+.5-q)*${P}.;float e=min(b.x,b.y),hatch=smoothstep(.42,.5,abs(fract((vP.x+vP.y)/34.)-.5));col=mix(col,vec3(.085,.33,.23),.72)+vec3(.02,.07,.045)*hatch+vec3(.16,.62,.42)*(.42+.12*sin(time*2.2))*exp(-max(e-6.,0.)/13.);}
     if(c.x==0.&&c.y==0.)col=mix(col,vec3(.10,.28,.38),.55);
     vec4 k=wall*exp(-max(d-6.,0.)/19.);col*=(1.-.58*k.x)*(1.-.46*k.y)*(1.-.40*k.z)*(1.-.58*k.w);
     vec2 p=${P/2}.-abs(f);col*=1.-.34*exp(-max(length(p)-8.,0.)/9.);
     float seam=max(line(d.x,.7,px)*(1.-wall.x)*(1.-blank.x),max(line(d.y,.7,px)*(1.-wall.y)*(1.-blank.y),max(line(d.z,.7,px)*(1.-wall.z)*(1.-blank.z),line(d.w,.7,px)*(1.-wall.w)*(1.-blank.w))));col+=vec3(.045,.065,.085)*seam;
     vec2 dash=smoothstep(.20,.26,abs(fract(f/26.)-.5));float lost=max(max(line(d.x,1.3,px)*blank.x,line(d.z,1.3,px)*blank.z)*dash.x,max(line(d.y,1.3,px)*blank.y,line(d.w,1.3,px)*blank.w)*dash.y);col=mix(col,vec3(.36,.47,.58),.62*lost);}
    vec2 r=vP-bot.xy;float sn=sin(bot.z),cs=cos(bot.z);vec2 o=vec2(r.x*cs-r.y*sn,r.x*sn+r.y*cs-${AXLE});float l=length(o);
    col+=tint*(.15*exp(-l*l/15000.));vec2 b=max(abs(o)-40.,0.);col*=mix(.30,1.,smoothstep(0.,30.,length(b)));
    float R=max(84.,15.*px),ring=line(abs(l-R),max(1.6,1.1*px),px);col=mix(col,tint,ring*.75*halo);
    gl_FragColor=vec4(col+grain(),there);}`});
  // Walls: white sides and red tops, like the lab maze. The red cap comes a little down the sides, every panel ends in a thin seam at its post, and the edges catch the light.
  // A wall the robot just found grows out of the floor. A side the robot got wrong is orange.
  this.brick=glass=>new T.ShaderMaterial({uniforms:U,transparent:glass,depthWrite:!glass,vertexShader:'attribute float aOdd,aBorn;uniform float now;varying vec3 vN,vL,vS;varying vec2 vG;varying float vOdd,vNew;void main(){vN=normal;vOdd=aOdd;float t=clamp((now-aBorn)/.42,0.,1.),up=1.-pow(1.-t,3.);vNew=exp(-max(now-aBorn,0.)*2.6);vS=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));vL=(position+.5)*vS;vec4 q=instanceMatrix*vec4(position,1.);q.y*=mix(.04,1.,up);vG=vec2(q.x,-q.z);gl_Position=projectionMatrix*modelViewMatrix*q;}',
   fragmentShader:`uniform vec3 bot,tint,red,odd,born;varying vec3 vN,vL,vS;varying vec2 vG;varying float vOdd,vNew;${GRAIN}void main(){float top=step(.5,vN.y),wide=step(.5,abs(vN.x)),s=vN.x<-.5?.90:vN.x>.5?.70:vN.z>.5?1.:.74;
    float px=max(length(fwidth(vL)),.05),down=vS.y-vL.y,along=mix(vL.x,vL.z,wide),e=min(along,mix(vS.x,vS.z,wide)-along);vec2 m=min(vL.xz,vS.xz-vL.xz);float rim=min(m.x,m.y);
    vec3 paint=mix(red,odd,vOdd),cap=paint*.96;cap=mix(cap,mix(paint,vec3(1.),.42),smoothstep(1.7+px,1.7-px*.5,rim));
    vec3 side=mix(vec3(.93,.955,.985),odd*1.05,vOdd*.6)*s*mix(.60,1.,smoothstep(0.,26.,vL.y));side*=1.-.42*smoothstep(1.3+px,.5,e);side*=1.-.45*smoothstep(2.6+px,.6,vL.y);
    side=mix(side*(1.-.30*smoothstep(9.,6.,down)),paint*s*.82,smoothstep(6.+px*.5,6.-px*.5,down));
    vec2 r=vG-bot.xy;float near=exp(-dot(r,r)/21000.);side+=tint*.16*near*(1.-vL.y/90.);cap+=tint*.05*near;vec3 c=mix(mix(side,cap,top),born,vNew*.55);
    gl_FragColor=${glass?'vec4(mix(odd*.8,odd,top),mix(.36+.004*vL.y,.82,top))':'vec4(c+grain(),1.)'};}`});
  // The way driven so far: a smooth ribbon with clear arrows that run the way the robot went. Older parts fade.
  this.track=new T.ShaderMaterial({uniforms:U,transparent:true,depthWrite:false,side:T.DoubleSide,vertexShader:'attribute vec3 aWay;attribute vec2 aTone;varying vec3 vW;varying float vAge;varying vec3 vC;uniform vec3 hues[3];void main(){vW=aWay;vC=aTone.x<.5?hues[0]:aTone.x<1.5?hues[1]:hues[2];vAge=aTone.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`uniform float time;varying vec3 vW;varying float vAge;varying vec3 vC;void main(){float x=abs(vW.x),px=max(fwidth(vW.x),.05),cap=vW.z<${LANE}.?length(vec2(x,${LANE}.-vW.z)):x,in1=smoothstep(${LANE}.,${LANE}.-px*1.3,cap);
    float y=mod(vW.y-time*34.,40.)-20.,v=max(abs(y+x*.85-2.)*.76-2.9,x-7.),arrow=smoothstep(px*.7,-px*.7,v),edge=smoothstep(${LANE}.-2.4-px,${LANE}.-2.4+px,cap);
    vec3 c=mix(vC*.44,vC*.95,edge);c=mix(c,mix(vC,vec3(1.),.55),arrow);gl_FragColor=vec4(mix(vec3(.13,.18,.23),c,mix(.42,1.,vAge)),in1*.95*smoothstep(0.,.02,vAge));}`});
  this.build();}
 build(){
  const {T,world:w,W:U}=this,{run}=this.now,W=run.w,H=run.h;for(const q of [...w.children]){w.remove(q);q.geometry?.dispose();if(q.userData.own){q.material.map?.dispose();q.material.dispose();}q.dispose?.();}this.data?.dispose();
  this.data=new T.DataTexture(new Uint8Array(W*H*4),W,H);U.sides.value=this.data;U.size.value.set(W,H);U.goal.value.set(...(run.goal||[-9,-9,-9,-9]));
  const rim=58,g=new T.PlaneGeometry(W*P+rim*2,H*P+rim*2).rotateX(-Math.PI/2).translate((W-1)*P/2,0,-(H-1)*P/2),floor=new T.Mesh(g,this.paper);floor.renderOrder=-9;w.add(floor);w.add(this.writing(W,H,run.goal));
  const E=this.E=edgesOf(W,H),many=(geo,m,n,o)=>{const q=new T.InstancedMesh(geo,m,n);q.frustumCulled=false;q.renderOrder=o;w.add(q);return q;},own=(q,name,n,k)=>q.geometry.setAttribute(name,q[name]=new T.InstancedBufferAttribute(new Float32Array(n*k),k)),box=()=>new T.BoxGeometry(1,1,1);this.M=new T.Matrix4();
  this.brown??=[this.brick(false),this.brick(true)];{const n=this.most=Math.min(30000,W*H*60),g=new T.BufferGeometry(),q=new Uint32Array(n*6);for(let i=0;i<n-1;i++)q.set([i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2],i*6);g.setIndex(new T.BufferAttribute(q,1));for(const [k,m] of [['position',3],['aWay',3],['aTone',2]]){const a=new T.BufferAttribute(new Float32Array(n*2*m),m);a.setUsage(T.DynamicDrawUsage);g.setAttribute(k,a);}g.setDrawRange(0,0);this.trail=new T.Mesh(g,this.track);this.trail.frustumCulled=false;this.trail.renderOrder=-6;w.add(this.trail);}
  this.solid=many(box(),this.brown[0],E.length,0);this.ghost=many(box(),this.brown[1],E.length,3);const posts=many(box(),this.brown[0],(W+1)*(H+1),0);
  for(const [q,n] of [[this.solid,E.length],[this.ghost,E.length],[posts,(W+1)*(H+1)]]){own(q,'aOdd',n,1);own(q,'aBorn',n,1);q.aBorn.array.fill(-9);}
  for(let x=0;x<=W;x++)for(let y=0;y<=H;y++)this.put(posts,y*(W+1)+x,(x-.5)*P,HIGH/2+.7,(y-.5)*P,WALL+1.6,HIGH+1.4,WALL+1.6);
  this.stood=new Uint8Array(E.length);this.built=run;this.drawn=null;this.paint(); // the run can change while the 3D is still loading, so remember which one was built
 }
 // Cell numbers along two sides, and the words Start and Goal on the floor, as one picture
 writing(W,H,goal){
  const {T}=this,k=Math.min(150,1700/(Math.max(W,H)+1)),z=clamp(Math.max(W,H)/7,1,1.8),m=.32,c=document.createElement('canvas');c.width=Math.round((W+m*2)*k);c.height=Math.round((H+m*2)*k);const map=new T.CanvasTexture(c);map.anisotropy=4;map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;
  const draw=()=>{const g=c.getContext('2d'),X=x=>(x+.5+m)*k,Y=y=>c.height-(y+.5+m)*k,put=(t,x,y,s,col)=>{g.font=`650 ${s*z*k}px "Inter Tight",Arial,sans-serif`;g.fillStyle=col;g.fillText(t,X(x),Y(y));};g.clearRect(0,0,c.width,c.height);g.textAlign='center';g.textBaseline='middle';
   for(let x=0;x<W;x++)put(x,x,-.66,.17,'#a9bac9');for(let y=0;y<H;y++)put(y,-.66,y,.17,'#a9bac9');put('Start',0,-.29,.15,'rgba(190,232,250,.9)');if(goal)put('Goal',(goal[0]+goal[2])/2,(goal[1]+goal[3])/2+(goal[1]===goal[3]?.3:0),goal[0]===goal[2]?.15:.26,'rgba(190,255,222,.92)');map.needsUpdate=true;if(this.r)this.settle();};
  draw();document.fonts?.load?.('650 20px "Inter Tight"').then(draw,()=>{});
  const q=new T.Mesh(new T.PlaneGeometry((W+m*2)*P,(H+m*2)*P).rotateX(-Math.PI/2).translate((W-1)*P/2,.3,-(H-1)*P/2),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));q.userData.own=true;q.renderOrder=-8;return q;
 }
 put(q,i,x,h,y,sx,sy,sz){this.M.makeScale(sx,sy,sz);this.M.setPosition(x,h,-y);q.setMatrixAt(i,this.M);q.instanceMatrix.needsUpdate=true;}
 // Only what changed since the last picture: the walls when the map changes, the trail when the robot moves
 paint(){
  const {E}=this,{run,cells,ref,legs,pose}=this.now,W=run.w,H=run.h;
  if(this.drawn!==cells||this.drawnRef!==ref){const first=!this.drawn;this.drawn=cells;this.drawnRef=ref;const same=ref&&ref.w===W&&ref.h===H,fresh=[];
   E.forEach((e,i)=>{const s=edgeState(cells,e).state,flat=e.o==='h',x=flat?e.lx*P:(e.lx-.5)*P,y=flat?(e.ly-.5)*P:e.ly*P,wrong=same&&s!=='?'&&s!==refSide(ref,e),solid=s==='1'||s==='x',ghost=wrong&&s==='0',size=on=>on?[flat?P-WALL:WALL,HIGH,flat?WALL:P-WALL]:[0,0,0];
    this.put(this.solid,i,x,HIGH/2,y,...size(solid));this.put(this.ghost,i,x,HIGH/2,y,...size(ghost));this.solid.aOdd.array[i]=this.ghost.aOdd.array[i]=wrong?1:0;if(solid&&!this.stood[i])fresh.push(i);if(!solid)this.solid.aBorn.array[i]=-9;this.stood[i]=solid?1:0;});
   for(const i of fresh)this.solid.aBorn.array[i]=!first&&fresh.length<4?this.clock:-9;for(const q of [this.solid,this.ghost])q.aOdd.needsUpdate=q.aBorn.needsUpdate=true;
   const d=this.data.image.data;for(let x=0;x<W;x++)for(let y=0;y<H;y++)for(let i=0;i<4;i++){const v=(cells[key(x,y)]||'????')[i];d[(y*W+x)*4+i]=v==='1'?255:v==='0'?0:128;}this.data.needsUpdate=true;}
  // The ribbon is laid again whenever the robot has moved
  const line=trailOf(legs,pose),n=Math.min(line.length,this.most),g=this.trail.geometry,{position:A,aWay:B,aTone:C}=g.attributes;
  for(let j=0;j<n;j++){const p=line[j];for(let k=0;k<2;k++){const s=k?1:-1,o=j*2+k;A.array.set([p.x+p.nx*s*LANE,.9,-(p.y+p.ny*s*LANE)],o*3);B.array.set([s*LANE,p.far,p.from],o*3);C.array.set([pose.phase,p.age],o*2);}}
  for(const a of [A,B,C]){a.clearUpdateRanges();a.addUpdateRange(0,n*2*a.itemSize);a.needsUpdate=true;}g.setDrawRange(0,Math.max(0,n-1)*6);
 }
 // Each sensor: the light it sends, 27° wide like the real one, cut off where a wall or a post stops it, and the patch it lights on that wall.
 // Coral when a wall is there, blue when the side is open.
 beams(T,root){
  super.beams(T,root);const fan=new T.BufferGeometry(),patch=new T.BufferGeometry(),grid=(g,rows,y0)=>{const p=[],q=[];for(let j=0;j<=rows;j++)for(let i=0;i<RAYS;i++)p.push(i,j/rows,y0);for(let j=0;j<rows;j++)for(let i=0;i<RAYS-1;i++){const a=j*RAYS+i;q.push(a,a+1,a+RAYS,a+1,a+RAYS+1,a+RAYS);}g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(q);};grid(fan,12,0);grid(patch,8,0);
  const spread=`uniform float uRay[${RAYS}];varying float vU,vD,vL,vHit;const float N=${RAYS-1}.;float turn(float i){return (i/N-.5)*${(ANGLE*rad).toFixed(5)};}vec3 out3(float i,float d,float y){float a=turn(i);return vec3((i/N-.5)*7.+sin(a)*d,y,-cos(a)*d);}`,
   shape='float side(float u){return (1.-smoothstep(.70,1.,abs(u)))*(.62+.38*exp(-u*u*2.6));}';
  for(const b of Object.values(this.beam)){b.c.material=new T.MeshBasicMaterial({visible:false});b.spot.material=b.c.material;b.own.uColor.value=new T.Color(SEEN.open).convertLinearToSRGB();b.own.uLook={value:0};b.own.uRay={value:new Float32Array(RAYS).fill(60)};b.hues={1:this.ink(SEEN.wall),0:this.ink(SEEN.open)};
   const make=(g,vertexShader,fragmentShader,order)=>{const q=new T.Mesh(g,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:b.own,vertexShader,fragmentShader}));q.frustumCulled=false;q.renderOrder=order;b.c.add(q);return q;};
   make(fan,spread+'void main(){int i=int(position.x+.5);vL=uRay[i];vD=position.y*vL;vU=position.x/N*2.-1.;vHit=0.;gl_Position=projectionMatrix*modelViewMatrix*vec4(out3(position.x,vD,-7.),1.);}',
    `uniform float uTime,uLook;uniform vec3 uColor;varying float vU,vD,vL,vHit;${GRAIN}${shape}void main(){float far=exp(-vD/330.)*(1.-smoothstep(${FAR-350}.,${FAR}.,vD)),flow=.5+.5*sin((vD-uTime*120.)/13.),pulse=flow*flow*(3.-2.*flow),near=smoothstep(0.,10.,vD),glow=exp(-(vL-vD)/9.)*step(vL,${RANGE-1}.);
     float a=side(vU)*near*far*(.30+.10*uLook+pulse*(.08+.14*uLook)+glow*.22);gl_FragColor=vec4(uColor,max(a+grain(),0.));}`,4);
   make(patch,spread+`varying float vY;void main(){int i=int(position.x+.5);vL=uRay[i];float w=max(abs(vL-uRay[max(i-1,0)]),abs(vL-uRay[min(i+1,${RAYS-1})]));vHit=step(vL,${RANGE-1}.)*(1.-smoothstep(22.,60.,w));vD=vL;vU=position.x/N*2.-1.;vY=(position.y*2.-1.)*20.;gl_Position=projectionMatrix*modelViewMatrix*vec4(out3(position.x,max(vL-1.2,0.),vY),1.);}`,
    `uniform float uLook;uniform vec3 uColor;varying float vU,vD,vL,vHit,vY;${shape}void main(){float r=9.+vD*.06;gl_FragColor=vec4(uColor,side(vU)*vHit*exp(-vY*vY/(r*r))*exp(-vD/420.)*(.44+.22*uLook));}`,6);}
 }
 // The rays the drawing should show now
 cast(){
  const {run,cells,ref,pose,reading}=this.now,all=lightOf(run,ref&&ref.w===run.w&&ref.h===run.h?ref.cells:cells,pose,reading,RAYS);for(const [k,b] of Object.entries(this.beam))b.want=all[k];
 }
 async start(){await super.start();if(this.dead)return;for(const c of [this.camera,this.under]){c.far=26000;c.near=60;}this.set(this.now);}
 settle(){super.settle();this.busy=this.follow?1.3:2.4;}
 ease(dt){
  super.ease(dt);this.clock+=dt;this.U.time.value+=dt;if(!this.r)return;const s=this.s,seen=s.show?.side;
  this.cast();const out=1-Math.exp(-dt*11),back=1-Math.exp(-dt*45);
  for(const [k,b] of Object.entries(this.beam)){const wall=seen?.[k]!==undefined?seen[k]==='1':s.see[k]<110,is=b.own.uRay.value;for(let i=0;i<RAYS;i++)is[i]+=(b.want[i]-is[i])*(b.want[i]<is[i]?back:out);b.own.uColor.value.lerp(b.hues[wall?1:0],1-Math.exp(-dt*8));b.own.uLook.value=mix(b.own.uLook.value,s.act==='look'?1:0,1-Math.exp(-dt*5));}
  this.here=this.glide(this.here,this.aimFor(),dt);
 }
 // Where the camera wants to be, in the maze and not on the robot, so the maze stands still while the robot turns.
 // Moving camera: the robot, where it was and where it goes next stay in the picture. At the start and at the end the whole maze is shown.
 aimFor(){
  const s=this.s,{run,legs,pose}=this.now,W=run.w,H=run.h,t=this.turn,wide=this.w/this.h;
  if(this.follow)return {yaw:180-s.deg+t.yaw,pitch:clamp(37+t.pitch,10,86),dist:(wide<1.15?1.15/wide:1)*860,at:[s.x,30,-s.y]};
  const {lo,hi,edge}=around(run,legs,pose,wide);
  const pts=[lo[0]*P-P/2-edge,hi[0]*P+P/2+12].flatMap(x=>[lo[1]*P-P/2-edge,hi[1]*P+P/2+12].flatMap(y=>[[x,0,-y],[x,HIGH,-y]])),yaw=180-9*((pose.x+.5)/W-.5)*2+t.yaw,pitch=clamp(52+t.pitch,12,88);
  return {yaw,pitch,...frame(pts,yaw,pitch,wide)};
 }
 glide(c,to,dt){
  if(!c)return {...to,at:[...to.at]};const f=this.follow,slow=f?null:this.turn.yaw||this.turn.pitch?6:1.7,k=v=>1-Math.exp(-dt*(slow??v)),turn=((to.yaw-c.yaw)%360+540)%360-180;
  return {yaw:c.yaw+turn*k(3.4),pitch:mix(c.pitch,to.pitch,k(8)),dist:mix(c.dist,to.dist,k(7)),at:c.at.map((v,i)=>mix(v,to.at[i],k(11)))};
 }
 eye(){const s=this.s,c=this.here??this.aimFor(),a=s.deg*rad,sn=Math.sin(a),cs=Math.cos(a),x=c.at[0]-s.x,z=c.at[2]+s.y;return {yaw:c.yaw+s.deg,pitch:c.pitch,dist:c.dist,at:[x*cs+z*sn,c.at[1],-x*sn+z*cs+AXLE]};}
 draw(){
  if(!this.r||this.dead||!this.w)return;const s=this.s,a=s.deg*rad,sn=Math.sin(a),cs=Math.cos(a),q=this.sun;this.W.bot.value.set(s.x,s.y,a);this.W.now.value=this.clock;this.W.halo.value=this.follow?0:1;
  this.key.position.set(q.x*cs+q.z*sn,q.y,-q.x*sn+q.z*cs);if(this.scene.environmentRotation)this.scene.environmentRotation.y=a; // the lamp stays with the maze, not with the robot
  super.draw();
 }
}
