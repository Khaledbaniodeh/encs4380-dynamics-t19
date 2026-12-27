// WALL.E in 3D inside its corridor, moved only by the readings: telemetry of the robot, of the simulation, or of a saved run. It never sends anything.
// The robot, light, floor and labels come from robot/view.mjs. Between two readings the picture glides from one to the next; the numbers are always the last reading.
import {Robot} from '../robot/view.mjs?v=6';
import {AXLE,TRACK,SENSORS} from '../robot/drive.mjs?v=3';
import {BODY,PITCH,cellsFor,lateral,stopName} from './diagnose.mjs?v=10';
import {reached} from './stop.mjs?v=10';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,k)=>a+(b-a)*k,REACH=260,SEG=PITCH/7,LEAD=4,BACK=LEAD*SEG; // open floor behind the start line for the back half of the robot, four wall pieces long
const n=(v,d=0)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—',signed=(v,d=1)=>Number.isFinite(v)?(v>0&&n(v,d)!==n(0,d)?'+':'')+n(v,d):'—';

// Where to draw the robot for one reading. x: forward from the start line, side: to the left of the centre line, deg: turned to the left.
export function poseOf(t,c,calibrated,moving){
 const roll=(raw,sign,ticks)=>Number.isFinite(raw)&&ticks?raw*sign/ticks:0,clear=c.corridor/2-BODY/2;
 return {x:moving&&Number.isFinite(t.x)?t.x:0,side:clamp(lateral(t,c,calibrated).y||0,-clear,clear),deg:moving&&Number.isFinite(t.deg)?t.deg:0,left:roll(t.rawL,c.signL,c.ticksL),right:roll(t.rawR,c.signR,c.ticksR)};
}
// What the side sensors have seen of each wall, piece by piece: 0 not passed yet, 1 a wall, 2 an opening
export function wallMap(data,c,count){
 const out={left:new Uint8Array(count),right:new Uint8Array(count)};
 for(const side of ['left','right']){let before=null;for(const t of data){if(!Number.isFinite(t.x))continue;const at=clamp(Math.floor((t.x+SENSORS.left.y+BACK)/SEG),0,count-1),v=t[side];if(v>0)for(let i=before===null?at:Math.min(before+1,at);i<=at;i++)out[side][i]=v>c.wallThreshold?2:1;before=at;}}
 return out;
}
// How sharply the wheels are turning the robot now, per mm travelled. Plus is to the left.
export const bend=(t,c)=>{const v=(t.vl+t.vr)/2;return v>5?(t.vr-t.vl)/((c.track||TRACK)*v):0;};

const LOOKS={park:{glow:.08,rim:.6,near:0,low:0},run:{glow:.16,rim:1,near:14,low:2},done:{glow:.40,rim:2,near:14,low:2},fault:{glow:.50,rim:3,near:24,low:3}},TINT={park:'#7fe0ff',run:'#7fe0ff',done:'#8fe3b0',fault:'#ff5f77'};
const HOMES={normal:{yaw:167,pitch:32,dist:575},xray:{yaw:163,pitch:42,dist:605}}; // behind the robot, so the gap to each wall is easy to compare
const RIVAL='#c3a6ff',rad=Math.PI/180,CALM=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const seen=(k,name)=>s=>{const v=s.t?.[name];return !s.t?'—':v>0?Math.round(v)+' mm':s.t['ready'+k]?'No target':'Off';},wheel=k=>s=>n(s.t?.['v'+k],0)+' mm/s'+(s.over?' at stop':'');
const EYES=[
 {row:'top',name:'Left sensor',at:s=>[SENSORS.left.x-Math.min(s.see.left,110),13,26],rest:'VL53L1X',text:seen('L','left')},
 {row:'top',name:'Front sensor',at:s=>[0,45+Math.min(s.see.front,150)*.45,26],rest:'VL53L1X',text:seen('F','front')},
 {row:'top',name:'Right sensor',at:s=>[SENSORS.right.x+Math.min(s.see.right,110),13,26],rest:'VL53L1X',text:seen('R','right')},
];
const TAGS={
 normal:[...EYES,
  {row:'low',name:'Left wheel',at:[-49.6,-19.5,17],rest:'N20 gear motor',text:wheel('l')},
  {row:'low',name:'Right wheel',at:[49.6,-19.5,17],rest:'N20 gear motor',text:wheel('r')}],
 xray:[...EYES,
  {row:'top',name:'ESP32 steering',at:[-6,-10,68.6],rest:'DevKit V1',text:s=>'P '+signed(s.t?.p)+', I '+signed(s.t?.i)+', wall '+signed(s.t?.w),wide:true},
  {row:'low',name:'Left motor',at:[-19.5,-19.5,22],rest:'N20',text:s=>'PWM '+n(s.t?.pwmL)},
  {row:'low',name:'Encoders, right − left',at:[0,-12,28],rest:'A and B on each motor',text:s=>signed(s.t?.error,2)+' mm',wide:true},
  {row:'low',name:'Right motor',at:[19.5,-19.5,22],rest:'N20',text:s=>'PWM '+n(s.t?.pwmR)}],
};
// Close to the stop, the labels say how much room is left on each side
const gap=(s,sign)=>Math.max(0,(s.wide||168)/2-BODY/2+sign*(s.x||0)),ENDS=[
 {row:'top',name:'Target',at:s=>[-24,s.togo||0,70],rest:'',text:s=>s.goal+' mm'},
 {row:'low',name:'Gap on the left',at:s=>[-55-gap(s,1)/2,-18,20],rest:'',text:s=>n(gap(s,1))+' mm'},
 {row:'low',name:'Gap on the right',at:s=>[55+gap(s,-1)/2,-18,20],rest:'',text:s=>n(gap(s,-1))+' mm'}],STOP={normal:ENDS,xray:ENDS};
const NEAR='float near(vec3 q){return smoothstep(300.,120.,length(vec2(q.x,q.z<0.?q.z*.44:q.z*1.5)));}';

export class LiveRobot extends Robot{
 get homes(){return HOMES;}
 get looks(){return LOOKS;}
 get labels(){return this.near>.5?STOP:TAGS;}
 get parked(){return !this.st||!(this.st.live||this.st.data.length);}
 get worldOn(){return 1;}
 get reach(){return {span:1900,ahead:.44};}
 tint(){return TINT[this.st?.other?'run':this.mode];} // with two runs each keeps the colour of its line in the graphs
 failed(){this.box.dispatchEvent(new CustomEvent('no3d'));}
 lost(){super.lost();this.failed();}
 mark(){for(const b of this.tabs){const on=b.dataset.view===this.view;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}this.box.dataset.look=this.view;this.legend.hidden=this.view!=='xray';}
 words(){
  const {st}=this,t=st?.data.at(-1);if(this.parked)return 'Waiting for the robot';if(!t)return 'At the start line';
  const hit=st.events.at(-1);if(st.running&&hit&&t.elapsed-hit.until<350)return hit.side==='front'?'Touching something ahead':'Touching the '+hit.side+' wall';
  return st.running?'Driving, '+n(t.distance)+' of '+st.c.target+' mm':st.stop==='target'?'Stopped at '+n(t.distance)+' mm':stopName(st.stop||t.reason);
 }
 // The base class asks for the state to draw. Units follow robot/drive.mjs: x to the right, y forward from the axle, degrees to the right.
 read(){
  const p=this.soft||{x:0,side:0,deg:0,left:0,right:0},{st}=this,shown=st?.shown,t=st?.t||null,half=(st?.c.corridor||168)/2,limit=st?.c.wallThreshold||100,on=!this.parked&&t,over=!!st?.data.length&&!st.running,v=on&&!over?t:{};
  const side=(name,gap)=>!on||!(t[name]>0)?0:t[name]>limit?Math.min(t[name]+17,REACH):Math.max(6,gap);
  return this.s={wide:half*2,goal:st?.c.target,togo:st&&shown?st.c.target-shown.x:0,x:-p.side,y:p.x-AXLE,deg:-p.deg,left:p.left,right:p.right,vl:v.vl||0,vr:v.vr||0,over,kind:'go',t:on?t:null,see:{left:side('left',half-p.side+SENSORS.left.x),front:on&&t.front>0?Math.min(t.front,REACH):0,right:side('right',half+p.side-SENSORS.right.x)}};
 }
 // USB delivers the readings unevenly. Gliding for a little longer than the gap between two readings, and softening the result, keeps the speed on screen even.
 follow(dt){for(const [pose,soft] of [['pose','soft'],['pose2','soft2']]){if(!this[pose])continue;const g=this.glide(performance.now(),this[pose]),k=1-Math.exp(-dt/.045);if(!this[soft])this[soft]=g;else for(const q in g)this[soft][q]=mix(this[soft][q],g[q],k);}}
 glide(now,pose=this.pose){const {from,to,since,took}=pose,k=clamp((now-since)/took,0,1),o={};for(const q in to)o[q]=mix(from[q],to[q],k);return o;}
 // One reading, in the same form the top view gets (m5/robot.mjs). Called again with nothing new it does nothing.
 feed(st){
  const old=this.st,now=performance.now(),shown=st.data.at(-1)||st.t,same=old&&old.shown===shown&&old.live===st.live&&old.running===st.running&&old.stop===st.stop&&old.c.target===st.c.target&&old.c.corridor===st.c.corridor&&old.data.length===st.data.length&&old.other?.t===st.other?.t;
  if(same)return;this.st={...st,shown,t:st.data.length?shown:st.live?st.t:null};
  const moving=st.data.length>0,to=shown&&(moving||st.live)?poseOf(shown,st.c,st.calibrated,moving):{x:0,side:0,deg:0,left:this.pose?.to.left||0,right:this.pose?.to.right||0},from=this.pose?this.glide(now):to;
  if(this.fedAt)this.every=mix(this.every,clamp(now-this.fedAt,16,260),.3);this.fedAt=now;const jump=Math.abs(to.x-from.x)>120;for(const q of ['left','right'])if(Math.abs(to[q]-from[q])>120){from[q]=to[q];if(this.soft)this.soft[q]=to[q];}
  this.pose={from,to,since:now,took:jump?350:Math.max(30,this.every*1.6)};
  if(st.other){const to=poseOf(st.other.t,st.other.c,st.other.calibrated,true),from=this.pose2?this.glide(now,this.pose2):to;this.pose2={from,to,since:now,took:Math.abs(to.x-from.x)>120?350:this.pose.took};}else this.pose2=this.soft2=null;
  if(reached(st)&&!st.other){if(!this.stopAt){this.stopAt=now;this.close=true;}}else this.stopAt=0;
  const mode=st.fault?'fault':st.data.length&&!st.running&&st.stop==='target'?'done':st.running?'run':'park';this.mode=mode;this.accent?.set(this.tint());
  if(old&&(!!old.data.length||old.live)!==(moving||st.live)||!old)this.tagUp();
  if(this.r){this.lay();this.remember();}this.settle();if(this.stopAt===now)this.busy=2.4;
 }
 settle(){this.busy=.9;this.wake();}
 // Draws while something changes and the view is on screen, and rests otherwise
 wake(){
  if(this.looping||!this.r||!this.shown||this.dead)return;this.looping=true;let then=performance.now();
  const step=now=>{const dt=clamp((now-then)/1000,0,.05);then=now;if(!this.shown||this.dead){this.looping=false;return;}this.tick(dt);this.busy-=dt;if(this.busy>0||performance.now()-(this.fedAt||0)<900)requestAnimationFrame(step);else this.looping=false;};requestAnimationFrame(step);
 }
 async start(){
  this.every=100;this.quick=1;this.near=this.aside3=this.pair=0;this.stopAt=this.stopAt||0;new IntersectionObserver(e=>{this.shown=e.at(-1).isIntersecting;if(this.shown)this.settle();}).observe(this.stage);await super.start();
  for(const b of Object.values(this.beam))b.len=0;this.box.classList.add('ready');this.lay();this.remember();this.settle();this.box.dispatchEvent(new CustomEvent('ready3d'));
 }
 beams(T,root){super.beams(T,root);for(const b of Object.values(this.beam))b.own.uOn={value:0};} // each sensor lights up on its own

 // The corridor: walls in short pieces, so each can light up once a side sensor has seen it, and the floor with cells, start and target
 maze(T,scene){
  const w=this.world=new T.Group();scene.add(w);this.dim={value:.5};this.count=0;
  const shader=(o,vertexShader,fragmentShader)=>new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uDim:this.dim,uTint:this.U.tint,...o},vertexShader,fragmentShader});
  this.wallSkin=shader({uEye:{value:this.toEye=new T.Vector2()},uX:this.U.x},'attribute vec3 aWall;varying vec3 vW,vQ;varying float vTop,vY;void main(){vW=aWall;vTop=step(.5,normal.y);vY=position.y+.5;vec4 q=modelMatrix*instanceMatrix*vec4(position,1.);vQ=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
   'uniform float uDim,uX;uniform vec2 uEye;varying vec3 vW,vQ;varying float vTop,vY;'+NEAR+'void main(){float front=dot(vQ.xz,uEye)/90.,open=vW.x*mix(1.,.16,clamp(front*1.5,0.,1.))*mix(1.,.7,uX);vec3 c=mix(vec3(.62,.72,.82),vec3(.86,.24,.30),vTop);c=mix(c,vec3(1.,.32,.40),vW.z);float a=mix(mix(.04,.24,vY*vY),.62,vTop)*(.34+.66*vW.y)+vW.z*.35;gl_FragColor=vec4(c,max(a*open,vW.z*.8*(.35+.65*max(vTop,vY)))*near(vQ)*uDim);}');
  this.floorSkin=shader({uMap:{value:null}},'varying vec2 vUv;varying vec3 vQ;void main(){vUv=uv;vec4 q=modelMatrix*vec4(position,1.);vQ=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}','uniform sampler2D uMap;uniform float uDim;varying vec2 vUv;varying vec3 vQ;'+NEAR+'void main(){vec4 m=texture2D(uMap,vUv);gl_FragColor=vec4(m.rgb/max(m.a,.001),m.a*near(vQ)*mix(.6,1.,uDim));}');
  // The path driven so far, as a ribbon on the floor
  const N=this.steps=420,index=[],ribbon=(tint,dash)=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(new Float32Array(N*6),3));g.setAttribute('aAt',new T.BufferAttribute(new Float32Array(N*2),1));g.setAttribute('aSide',new T.BufferAttribute(Float32Array.from({length:N*2},(_,i)=>i%2?1:-1),1));if(!index.length)for(let i=0;i<N-1;i++)index.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);g.setIndex(index);g.setDrawRange(0,0);
  const m=new T.Mesh(g,shader({uTint:tint,uDash:{value:dash}},'attribute float aSide,aAt;varying float vS,vA;varying vec3 vQ;void main(){vS=aSide;vA=aAt;vec4 q=modelMatrix*vec4(position,1.);vQ=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}','uniform vec3 uTint;uniform float uDash;varying float vS,vA;varying vec3 vQ;'+NEAR+'void main(){float e=1.-abs(vS);gl_FragColor=vec4(mix(uTint,vec3(1.),smoothstep(.55,.9,e)*.5*(1.-uDash)),smoothstep(0.,.5,e)*.9*near(vQ)*mix(1.,step(.42,fract(vA/20.)),uDash));}'));
   m.material.side=T.DoubleSide;m.frustumCulled=false;m.renderOrder=-1;w.add(m);return g;};
  this.path=ribbon(this.U.tint,0);this.path2=ribbon({value:new T.Color(RIVAL).convertLinearToSRGB()},1);this.ghost(T,w,shader);this.gauge(T,scene,w,shader);
  // Where the wheels are taking it now, drawn from the two wheel speeds without exaggeration
  const a=new T.PlaneGeometry(2,1,1,30).translate(0,.5,0),ahead=this.ahead=new T.Mesh(a,shader({uBend:{value:0},uLen:{value:120},uOn:{value:0}},'uniform float uBend,uLen;varying vec2 vP;void main(){vP=position.xy;float s=74.+position.y*uLen;vec4 q=modelMatrix*vec4(-.5*uBend*s*s+position.x*30.,.6,19.5-s,1.);gl_Position=projectionMatrix*viewMatrix*q;}',
   'uniform vec3 uTint;uniform float uOn;varying vec2 vP;void main(){float e=abs(vP.x),edge=smoothstep(1.,.93,e)*smoothstep(.80,.93,e);gl_FragColor=vec4(uTint,(edge*.75+(1.-smoothstep(.0,1.,e))*.12)*smoothstep(1.,.25,vP.y)*smoothstep(0.,.05,vP.y)*uOn);}'));
  ahead.material.side=T.DoubleSide;ahead.frustumCulled=false;ahead.renderOrder=-1;scene.add(ahead);
  // What the front sensor sees
  const front=this.front=new T.Mesh(new T.PlaneGeometry(1,46).translate(0,23,0),shader({uOn:{value:0},uWarn:{value:0}},'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}','uniform float uOn,uWarn;varying vec2 vUv;void main(){float r=length((vUv-vec2(.5,.56))*vec2(1.7,1.));gl_FragColor=vec4(mix(mix(vec3(.62,.72,.82),vec3(.86,.24,.30),smoothstep(.90,.93,vUv.y)),vec3(1.,.62,.30),uWarn),(mix(.10,.34,vUv.y)+smoothstep(.93,1.,vUv.y)*.5+exp(-r*r*18.)*.35)*uOn);}'));front.material.side=T.DoubleSide;front.renderOrder=0;scene.add(front);
  this.aside.push(ahead,front);this.lay();
 }
 // Build the corridor for this distance and width. Only when they change.
 lay(){
  const T=this.T,c=this.st?.c||{target:910,corridor:168,wallThreshold:100},key=c.target+','+c.corridor;if(key===this.laid)return;this.laid=key;for(const o of [this.wallMesh,this.floorMesh])if(o){this.world.remove(o);o.geometry.dispose();o.dispose?.();}this.floorSkin.uniforms.uMap.value?.dispose();
  const cells=cellsFor(c),span=BACK+cells*PITCH,half=c.corridor/2,count=this.count=LEAD+cells*7,box=new T.BoxGeometry(1,1,1);box.setIndex([...box.index.array].slice(0,18)); // no end faces: the pieces have to look like one wall
  const state=this.wallState=new T.InstancedBufferAttribute(new Float32Array(count*6),3);box.setAttribute('aWall',state);const mesh=this.wallMesh=new T.InstancedMesh(box,this.wallSkin,count*2),M=new T.Matrix4();this.want={seen:new Float32Array(count*2),hit:new Float32Array(count*2)};
  for(let i=0;i<count*2;i++){const x=(i<count?-1:1)*(half+7);M.makeScale(14,50,SEG);M.setPosition(x,25,BACK-(i%count+.5)*SEG);mesh.setMatrixAt(i,M);state.array[i*3]=i%count<LEAD?0:1;}mesh.frustumCulled=false;mesh.renderOrder=-1;this.world.add(mesh);
  // Floor markings, painted once: cell borders and numbers, the centre line, start and target
  const k=Math.min(2,2000/span),cv=document.createElement('canvas');cv.width=Math.round(c.corridor*k);cv.height=Math.round(span*k);const p=cv.getContext('2d');p.scale(k,k);const y=mm=>span-BACK-mm,line=(mm,color,w,dash=[])=>{p.strokeStyle=color;p.lineWidth=w;p.setLineDash(dash);p.beginPath();p.moveTo(0,y(mm));p.lineTo(c.corridor,y(mm));p.stroke();};
  p.textBaseline='alphabetic';for(let i=0;i<cells;i++){if(i)line(i*PITCH,'#8fb2c955',1.6);p.fillStyle='#9fb6c84d';p.font='700 30px Antonio,"Arial Narrow",sans-serif';p.textAlign='right';p.fillText(String(i+1),c.corridor-9,y(i*PITCH)-10);}
  p.strokeStyle='#8fb2c966';p.lineWidth=1.4;p.setLineDash([5,9]);p.beginPath();p.moveTo(half,y(0));p.lineTo(half,0);p.stroke();line(0,'#c5d2dea0',2.4);
  p.fillStyle='#8fe3b02e';p.fillRect(0,y(c.target)-10,c.corridor,20);line(c.target,'#8fe3b0',3.4);p.textAlign='left';p.font='700 19px "Inter Tight",Arial,sans-serif';p.fillStyle='#8fe3b0';p.fillText(c.target+' mm',9,y(c.target)-15);p.fillStyle='#c5d2dea0';p.fillText('Start',9,y(0)-9);
  const map=new T.CanvasTexture(cv);map.anisotropy=8;map.premultiplyAlpha=true;this.floorSkin.uniforms.uMap.value=map;const floor=this.floorMesh=new T.Mesh(new T.PlaneGeometry(c.corridor,span).rotateX(-Math.PI/2).translate(0,.35,BACK-span/2),this.floorSkin);floor.renderOrder=-1;this.world.add(floor);this.front.scale.x=c.corridor;
 }
 // After every reading: which wall pieces have been seen, where contact was suspected, and the path so far
 remember(){
  const {st,count,want}=this;if(!count)return;const data=st?.data||[],c=st?.c,map=c?wallMap(data.length?data:st.t?[{...st.t,x:0}]:[],c,count):null;
  for(const [side,o] of [['left',0],['right',count]])for(let i=0;i<count;i++){const q=map?map[side][i]:0;want.seen[o+i]=i<LEAD||q===2?-1:q;want.hit[o+i]=0;}
  for(const e of st?.events||[]){if(e.side==='front')continue;const o=e.side==='left'?0:count,at=(e.x+BACK)/SEG;for(let i=0;i<count;i++)want.hit[o+i]=Math.max(want.hit[o+i],clamp(1.6-Math.abs(i+.5-at)/2.2,0,1));}
  this.line=this.route(data,c,st?.calibrated);this.line2=st?.other?this.route(st.other.data,st.other.c,st.other.calibrated):[];
 }
 route(data,c,calibrated){
  const step=Math.max(1,Math.ceil(data.length/(this.steps-2))),list=[];data.forEach((t,i)=>{if((i%step===0||i===data.length-1)&&Number.isFinite(t.x)){const p=poseOf(t,c,calibrated,true);list.push([-p.side,p.x-AXLE]);}});
  // The sensors tremble by a millimetre or two, so the ribbon runs through the mean of neighbouring points
  return list.map((_,i)=>{const a=list.slice(Math.max(0,i-2),i+3);return [a.reduce((v,q)=>v+q[0],0)/a.length,list[i][1]];});
 }
 lead(){this.strip(this.path,this.line,this.s);const p=this.soft2;this.rival.visible=!!p;if(p){this.strip(this.path2,this.line2,{x:-p.side,y:p.x-AXLE});this.rival.position.set(-p.side,0,AXLE-p.x);this.rival.rotation.y=p.deg*rad;}else this.path2.setDrawRange(0,0);}
 strip(path,L=[],s){
  const P=path.attributes.position.array,A=path.attributes.aAt.array,pts=L.filter(q=>q[1]<s.y);if(L.length)pts.push([s.x,s.y]);const m=pts.length>1?pts.length:0;let far=0;
  for(let i=0;i<m;i++){const a=pts[Math.max(0,i-1)],b=pts[Math.min(m-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;if(i)far+=Math.hypot(pts[i][0]-a[0],pts[i][1]-a[1]);A[i*2]=A[i*2+1]=far;for(const q of [0,1]){const o=(i*2+q)*3,w=q?3.6:-3.6;P[o]=pts[i][0]+dy/l*w;P[o+1]=.8;P[o+2]=-(pts[i][1]-dx/l*w);}}
  path.setDrawRange(0,Math.max(0,m-1)*6);path.attributes.position.needsUpdate=path.attributes.aAt.needsUpdate=true;
 }
 // Walls between the reader and the robot turn clear; pieces light up or open as the sensors pass them
 clear(vx,vz){
  const {count,want,wallState:{array:A},quick:k}=this;this.toEye.set(vx,vz);
  for(let i=0;i<count*2;i++){A[i*3]=mix(A[i*3],want.seen[i]<0?0:1,k);A[i*3+1]=mix(A[i*3+1],Math.max(0,want.seen[i]),k);A[i*3+2]=mix(A[i*3+2],want.hit[i],k);}
  this.wallState.needsUpdate=true;
 }
 tick(dt){
  this.follow(dt);const s=this.read(),{st}=this,t=s.t,run=!!st?.running;this.govern();this.quick=1-Math.exp(-dt*9);this.U.time.value+=dt;const lit=this.parked?0:1;this.on=Math.abs(lit-this.on)<.006?lit:mix(this.on,lit,1-Math.exp(-dt*4.5));this.dim.value=mix(.5,1,this.on);
  for(const [k,name] of [['L','left'],['F','front'],['R','right']]){const u=this.beam[name].own.uOn;u.value=mix(u.value,t&&t[name]>0?1:0,this.quick);}
  for(const side of ['left','right']){const v=side==='left'?s.vl:s.vr,a=Math.abs(v),pwm=Math.abs(t?.[side==='left'?'pwmL':'pwmR']||0),h=this.m.sides[side].heat;this.spin[side]+=Math.sign(v)*Math.min(a,100)*dt;h.uLoad.value=mix(h.uLoad.value,clamp(pwm/90,0,1),this.quick);h.uSpin.value=(h.uSpin.value+a*dt*.07)%(Math.PI*2);}
  const load=clamp((Math.abs(t?.pwmL||0)+Math.abs(t?.pwmR||0))/180,0,1),charge=this.m.charge.uLoad;charge.value=mix(charge.value,t?Math.max(.15,load):0,this.quick);
  for(const {kind,id,u} of this.m.wires){
   if(u.x>1000)u.x-=1000;const right=id.startsWith('right'),v=right?s.vr:s.vl,pwm=clamp(Math.abs(t?.[right?'pwmR':'pwmL']||0)/120,0,1);let want=0;
   if(kind==='wheel'){u.x+=Math.min(Math.abs(v),170)*dt/26;u.y=.5;u.w=id.endsWith('B')?(v<0?-.25:.25):0;want=t?1:0;}
   else if(kind==='command'){u.x+=dt*2.1;u.y=.08+.7*pwm;want=pwm?.55+.45*pwm:0;}
   else if(kind==='sensor'){u.x+=dt*1.9;u.y=.42;want=!t?0:id==='gyro'?(t.imu?.5:0):t[id]>0?1:.12;}
   else{const motor=id==='left'||id==='right';u.x+=dt*(motor?3.2*pwm:.7+2*load);u.y=.75;want=!t?0:motor?pwm:id==='reg'?.7:.3+.7*load;}
   u.z=mix(u.z,want,this.quick);
  }
  const ahead=this.ahead.material.uniforms,v=(s.vl+s.vr)/2;ahead.uOn.value=mix(ahead.uOn.value,run&&v>5?1:0,this.quick);ahead.uLen.value=mix(ahead.uLen.value,clamp(v*2.2,60,230),this.quick);ahead.uBend.value=mix(ahead.uBend.value,t?bend(t,st.c):0,this.quick);this.ahead.visible=ahead.uOn.value>.01;
  const far=t?.front>0?t.front:Infinity,f=this.front.material.uniforms.uOn;f.value=mix(f.value,far<520?clamp((520-far)/160,0,1):0,this.quick);if(far<9999)this.front.position.z=mix(this.front.position.z,-(SENSORS.front.y+far),this.quick*1.2>1?1:this.quick*1.2);this.front.position.x=-s.x;{const w=this.front.material.uniforms.uWarn;w.value=mix(w.value,st&&far<=(st.c.frontStop||0)+25||st?.stop==='front-obstacle'?1:0,this.quick);}this.front.visible=f.value>.01;
  this.out.classList.toggle('bad',this.mode==='fault'||run&&/^Touching/.test(this.said||''));this.ease(dt);this.nearer(dt);this.lead();if(!this.probe)this.draw();
 }
 // Once the run has ended at its target, the camera goes down to the stop line. Dragging, or the button, brings the whole corridor back.
 nearer(dt){
  const go=this.stopAt&&this.close&&performance.now()-this.stopAt>700?1:0,was=this.near>.5;this.near=CALM()?go:Math.abs(go-this.near)<.003?go:mix(this.near,go,1-Math.exp(-dt*4.2));
  // Room for the conditions on the right, and a look from higher up while two runs are on screen
  for(const [k,on] of [['aside3',this.stopAt],['pair',this.st?.other]]){const g=on?1:0;this[k]=CALM()||Math.abs(g-this[k])<.003?g:mix(this[k],g,1-Math.exp(-dt*4.2));if(this[k]!==g)this.busy=Math.max(this.busy,.3);}if(this.near!==go)this.busy=Math.max(this.busy,.3);
  if(this.near>.5!==was)this.tagUp();const c=this.st?.c,ok=this.st&&c&&Math.abs((this.st.shown?.distance??0)-c.target)<=(this.st.tolerance||10),u=this.limit;u.uOn.value=this.near;u.uGood.value=ok?1:0;this.band.visible=this.middle.visible=this.near>.01;if(c&&this.near){this.band.position.set(0,70,-c.target);this.band.scale.set(c.corridor+28,1,2*(this.st.tolerance||10));this.middle.scale.set(BODY+30,1,1.7);}
 }
 closer(on){this.close=on;if(on)this.turn={yaw:0,pitch:0};this.settle();this.busy=1.6;this.box.dispatchEvent(new CustomEvent('closer',{detail:on}));}
 orbit(yaw,pitch){if(this.near&&this.close)this.closer(false);super.orbit(yaw,pitch);}
 eye(){
  const a=this.w/this.h,k=a<1.7?mix(1,1.7/a,.62):1,left=D=>a>1.9&&(this.still||innerWidth>700)?this.aside3*this.w*.15*2*Math.tan(13*rad)*D/this.h:0,e={yaw:this.cam.yaw,pitch:clamp(this.cam.pitch+14*this.pair,5,70),dist:(this.cam.dist+25*this.pair)*k,at:[0,6,-64]},turned=(e.yaw-180)*rad;
  // The conditions stand on the right of a wide drawing, so there the robot moves to the left
  const wide=left(e.dist);e.at=[Math.cos(turned)*wide,6,-64-Math.sin(turned)*wide];if(!this.near)return e;
  // Seen straight from above, the line on the floor, the band and the middle of the robot stay on top of each other
  const f=this.near*this.near*(3-2*this.near),D=425*(a<1.7?mix(1,1.7/a,.5):1),side=left(D);
  return {yaw:mix(e.yaw,180+360*Math.round((e.yaw-180)/360),f),pitch:mix(e.pitch,88,f),dist:mix(e.dist,D,f),at:[mix(e.at[0],side,f),mix(6,34,f),mix(e.at[2],0,f)]};
 }
 // The other run: the outlines and plates of the same robot as one see-through shape, so it costs almost nothing to draw
 ghost(T,w,shader){
  const root=this.m.root,P=[],L=[],v=new T.Vector3(),size=new T.Vector3(),box=new T.Box3(),color={value:new T.Color(RIVAL).convertLinearToSRGB()};root.updateMatrixWorld(true);
  root.traverse(q=>{const g=q.geometry;if(!g||q.isInstancedMesh)return;g.computeBoundingBox();box.copy(g.boundingBox).applyMatrix4(q.matrixWorld).getSize(size);const a=g.attributes.position,put=(list,i)=>{v.fromBufferAttribute(a,i).applyMatrix4(q.matrixWorld);list.push(v.x,v.y,v.z);};
   if(q.isLineSegments){if(Math.max(size.x,size.z)>30)for(let i=0;i<a.count;i++)put(L,i);}else if(q.isMesh&&size.x>100&&size.z>100){const n=g.index?g.index.count:a.count;for(let i=0;i<n;i++)put(P,g.index?g.index.getX(i):i);}});
  const make=list=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(list,3));return g.translate(0,0,-AXLE);},place='varying vec3 vQ,vE;void main(){vec4 q=modelMatrix*vec4(position,1.);vQ=q.xyz;vec4 e=viewMatrix*q;vE=e.xyz;gl_Position=projectionMatrix*e;}';
  const body=new T.Mesh(make(P),shader({uC:color},place,'uniform vec3 uC;varying vec3 vQ,vE;'+NEAR+'void main(){vec3 N=normalize(cross(dFdx(vE),dFdy(vE)));float f=1.-abs(dot(N,normalize(vE)));gl_FragColor=vec4(uC,(.10+.34*f*f)*near(vQ));}')),edge=new T.LineSegments(make(L),shader({uC:color},place,'uniform vec3 uC;varying vec3 vQ,vE;'+NEAR+'void main(){gl_FragColor=vec4(uC,.62*near(vQ));}'));
  body.material.side=T.DoubleSide;edge.material.depthTest=false; // the outline shows through the other robot
  const g=this.rival=new T.Group();g.add(body,edge);for(const o of [body,edge]){o.frustumCulled=false;o.renderOrder=4;}g.visible=false;w.add(g);
 }
 // The stop seen close up: the allowed band round the target, and a line through the middle of the robot. Both float just above the robot, at one height, so nothing hides them.
 gauge(T,scene,w,shader){
  const flat=()=>new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),u=this.limit={uOn:{value:0},uGood:{value:1}},vert='varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
  const band=this.band=new T.Mesh(flat(),shader(u,vert,'uniform float uOn,uGood;varying vec2 vUv;void main(){float y=abs(vUv.y-.5)*2.,line=smoothstep(.07,.03,y),edge=smoothstep(.90,.97,y);gl_FragColor=vec4(mix(vec3(1.,.42,.50),vec3(.56,.89,.69),uGood),(.13+.75*line+.45*edge)*uOn);}')),mid=this.middle=new T.Mesh(flat(),shader(u,vert,'uniform float uOn;void main(){gl_FragColor=vec4(1.,1.,1.,.95*uOn);}'));
  mid.position.y=70;for(const m of [band,mid]){m.material.depthTest=false;m.renderOrder=m===mid?9:8;m.frustumCulled=false;m.visible=false;}w.add(band);scene.add(mid);this.aside.push(mid);
 }
 // A still of what is on screen, larger than the screen, for the report
 photograph(W=1600,H=640){
  const r=this.r;this.still=true;r.setPixelRatio(1);r.setSize(W,H,false);this.w=W;this.h=H;this.veil.uniforms.uSize.value.set(W,H);this.draw();const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;canvas.getContext('2d').drawImage(this.canvas,0,0);
  const labels=this.items.map(q=>({row:q.row,name:q.name,text:q.value.textContent,x:q.px,y:q.py}));this.still=false;this.size();return {canvas,labels};
 }
}
