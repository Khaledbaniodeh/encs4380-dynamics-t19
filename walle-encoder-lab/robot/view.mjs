// The 3D WALL.E on the milestone page: parked with its wheels turning when the page opens, then driving in the mode the reader picks, as a solid body or in x-ray. Nothing here talks to the robot.
import {state,sense,lap,track,spread,pace,MODES,SENSORS,AXLE,PITCH,WHEEL} from './drive.mjs?v=3';
import {build,unpack,HUE,LEVEL} from './model.mjs?v=5';
import {rest} from './print.mjs?v=1';
const THREE='https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js',rad=Math.PI/180,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,k)=>a+(b-a)*k,REACH=260;
// What each mode does to the light in the scene, how close the camera sits, and the line under the drawing
const LOOK={park:{glow:.12,rim:.7,near:18,low:0},eco:{glow:.30,rim:1.3,near:10,low:0},normal:{glow:.18,rim:.9,near:10,low:0},sport:{glow:.62,rim:3.4,near:28,low:5}};
// Picture quality: 2 full, 1 light, 0 lightest. It starts from what the device says about itself and only ever steps down, when frames come late.
const GRADES=[{ratio:1,pixels:.8e6,twin:0,shade:12},{ratio:1.35,pixels:1.6e6,twin:.34,shade:5},{ratio:2,pixels:3.4e6,twin:.5,shade:3}];
const IDLE=70; // mm/s: how fast the wheels turn in Park. The robot itself stays where it is.
const NOTE={
 still:'A tidied drawing of our robot, not an exact copy.',
 park:'A tidied drawing of our robot, not an exact copy. Pick a mode to drive, or drag to turn it.',
 eco:'Eco drives at '+MODES.eco.speed+' mm/s. Saving battery power is still to come. Readings are made up, not live.',
 normal:'Normal drives at '+MODES.normal.speed+' mm/s. The drive and its readings are made up, not live.',
 sport:'Sport drives at '+MODES.sport.speed+' mm/s, our fastest motor test so far. Readings are made up, not live.',
};
const HOME={normal:{yaw:38,pitch:20,dist:452},xray:{yaw:50,pitch:31,dist:425}},short=v=>v<40?'<40':Math.round(v),mm=v=>v<40?'under 40 mm':v>1300?'nothing near':Math.round(v)+' mm';
// While parked, a label names the part (rest). While driving, it shows what the part is doing (text).
// Labels marked near jump to whichever side of the robot faces the reader
const LABELS={
 normal:[
  {row:'top',name:'Front sensor',at:[0,45,26],rest:'VL53L1X',text:s=>mm(s.see.front),low:true},
  {row:'top',name:'ESP32',at:[-6,-10,68.6],rest:'DevKit V1',text:()=>'DevKit V1',wide:true},
  {row:'top',name:'Side sensors',at:[-32,13,26],near:true,rest:'2 × VL53L1X',text:s=>'L '+short(s.see.left)+', R '+short(s.see.right)+' mm'},
  {row:'low',name:'Drive wheels',at:[-49.6,-19.5,17],near:true,rest:'N20 gear motors',text:s=>s.kind==='turn'?'opposite ways':Math.round(Math.abs(s.vl))+' mm/s'},
 ],
 xray:[
  {row:'top',name:'Distance sensors',at:[0,45,26],rest:'3 × VL53L1X',text:s=>'L '+short(s.see.left)+', F '+short(s.see.front)+', R '+short(s.see.right)+' mm',wide:true},
  {row:'top',name:'Gyro',at:[0,1.4,20],rest:'MPU6050',text:s=>s.kind==='turn'?'turned '+Math.round(Math.abs(s.turned))+'°':'heading '+(((Math.round(s.deg)%360)+360)%360)+'°'},
  {row:'top',name:'ESP32',at:[-6,-10,68.6],rest:'DevKit V1',text:()=>'decides every 20 ms'},
  {row:'top',name:'Battery',at:[-45,-22,60],rest:'2S LiPo, 450 mAh',text:()=>'2S LiPo, 7.4 V',wide:true},
  {row:'low',name:'Right motor',at:[19.5,-19.5,22],rest:'N20',text:s=>rpm(s.vr)},
  {row:'low',name:'Regulator',at:[0,19.5,17],rest:'MP1584',text:()=>'3.3 V to the ESP32',wide:true},
  {row:'low',name:'Motor driver',at:[0,-44,17],rest:'TB6612FNG',text:s=>s.kind==='rest'?'waiting':'feeds both motors',wide:true},
  {row:'low',name:'Left motor',at:[-19.5,-19.5,22],rest:'N20',text:s=>rpm(s.vl)},
 ],
};
const rpm=v=>{const n=Math.round(Math.abs(v)/(Math.PI*WHEEL)*60);return n?n+' rpm'+(v<0?', back':''):'stopped';};
const say=s=>s.kind==='go'?s.slowing&&s.see.front<100?'Wall ahead, slowing down':s.see.right>70||s.see.left>70?'Passing an opening':'Driving straight':s.kind==='turn'?'Turning '+(s.to>0?'right':'left')+', '+Math.round(Math.abs(s.turned))+'°':'Stopped in the middle of a cell';

// m5/robot3d.mjs builds its live view on this class. It swaps the parts below marked with *.
export class Robot{
 // * Camera places, light, labels and words of this view
 get homes(){return HOME;}
 get looks(){return LOOK;}
 get labels(){return LABELS;}
 get parked(){return this.mode==='park';}
 get worldOn(){return this.on;}
 get reach(){return {span:900,ahead:1};} // floor size, and how much slower it fades out ahead of the robot
 words(s){return this.parked?(this.rate>.05?'Stopping':this.calm?'Parked':'Parked, wheels turning'):say(s);}
 constructor(box){
  this.box=box;box.scene=this;this.gaps=[];this.seen=0;this.wait=1500;this.calmest=0;this.pace=0;this.probe=this.inShot=false;this.t=0;this.view='normal';this.mode='park';this.rate=0;this.on=0;this.idle=0;this.ran=0;this.calm=false;this.spin={left:0,right:0};this.light3={...this.looks.park};this.k=0;this.cam={...this.homes.normal};this.turn={yaw:0,pitch:0};this.travel={left:0,right:0};this.sharp=1;this.grade=2;this.beat=0;this.shot=null;this.aside=[];
  const q=s=>box.querySelector(s);this.stage=q('.stage');this.canvas=q('canvas');this.out=q('.readout');this.tags=q('.tags');this.lines=q('.leads');this.back=q('[data-reset]');this.legend=q('.legend');this.photo=q('.still-xray');this.note=q('[data-note]');this.gears=[...box.querySelectorAll('[data-drive]')];for(const b of this.gears)b.onclick=()=>this.drive(b.dataset.drive);
  this.tabs=[...box.querySelectorAll('[data-view]')];for(const b of this.tabs)b.onclick=()=>this.show(b.dataset.view);
  this.read();this.mark();this.back.onclick=()=>{this.turn={yaw:0,pitch:0};this.settle();};
  this.ready=this.start().catch(e=>{console.warn('3D view not available:',e.message);this.failed(e);});
 }
 failed(){this.box.classList.add('still');this.mark();this.photo.src=this.photo.dataset.src;this.out.textContent='Still picture. The moving 3D view needs a graphics card and an internet connection.';} // *
 lost(){this.dead=true;this.box.classList.remove('live');} // *
 read(){const s=this.s=state(this.t);s.base=Math.abs(s.vl);s.vl*=this.rate;s.vr*=this.rate;s.see=sense(s);return s;}
 // Park, Eco, Normal or Sport. The page takes its colours from data-mode (home.css); the 3D light follows the same accent colour.
 drive(mode){if(!MODES[mode]||mode===this.mode)return;const was=this.mode;this.mode=mode;document.documentElement.dataset.mode=mode;this.mark();this.said=null;if(this.accent)this.accent.set(this.tint());if((was==='park')!==(mode==='park'))this.tagUp();this.settle();}
 tint(){return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#7fe0ff';}
 // calm: the reader asked for less motion, so the wheels stand still in Park too
 get resting(){return !this.shot&&this.mode==='park'&&this.calm&&!this.rate&&!this.on&&!this.idle;}
 mark(){for(const b of this.tabs){const on=b.dataset.view===this.view;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}for(const b of this.gears){const on=b.dataset.drive===this.mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}this.note.textContent=this.box.classList.contains('still')?NOTE.still:NOTE[this.mode];this.box.dataset.look=this.view;this.legend.hidden=this.view!=='xray';}
 show(view){if(view===this.view)return;this.view=view;this.mark();this.tagUp();this.settle();}
 async start(){
  const T=this.T=await import(THREE),parts=await unpack(new URL('./walle.bin?v=2',import.meta.url));
  const r=new T.WebGLRenderer({canvas:this.canvas,antialias:true,alpha:true,powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});this.judge(r);
  r.toneMapping=T.NoToneMapping;r.outputColorSpace=T.LinearSRGBColorSpace; // the robot's own material turns light into screen colours (model.mjs)
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.shadowMap.autoUpdate=false;r.autoClear=false;r.setClearColor(0,0);
  this.U={x:{value:0},time:{value:0},on:{value:0},tint:{value:new T.Color(this.tint())},glow:{value:this.looks.park.glow}};this.accent=new T.Color(this.tint());const m=this.m=await build(T,parts,this.U,{sharp:this.grade>1?8:4}),scene=this.scene=new T.Scene();scene.add(m.root);
  this.camera=new T.PerspectiveCamera(26,1,12,2600);this.under=new T.PerspectiveCamera(26,1,12,2600);this.light(T,scene,r);await rest();this.floor(T,scene);this.maze(T,scene);this.beams(T,m.root);
  this.canvas.addEventListener('webglcontextlost',()=>this.lost());
  for(const w of m.wires)w.u.z=0; // parked: the wires are dark until it drives
  // Until here the page shows the still picture and stays free to use. this.r tells the rest of the class that the robot is ready.
  if(r.compileAsync)await r.compileAsync(scene,this.camera);this.r=r;
  this.hold();new ResizeObserver(()=>this.size()).observe(this.stage);this.size();this.tagUp();
  if(document.fonts?.ready)document.fonts.ready.then(()=>this.settle());
  this.draw();this.box.classList.add('live');
 }
 // What the device can carry. A guess at first; the real frame times decide later (tick). Without a graphics card it gets the still picture.
 judge(r){const n=navigator,g=r.getContext(),e=g.getExtension('WEBGL_debug_renderer_info'),name=e?String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)):'';if(/swiftshader|llvmpipe|basic render|software/i.test(name)){r.dispose();throw Error('no graphics card');}if((n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4)this.grade=1;}
 // Studio light: soft panels that show up as highlights on plastic and metal, and one lamp for the shadow
 light(T,scene,r){
  const room=new T.Scene(),panel=(w,h,x,y,z,v,c='#ffffff')=>{const p=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(v),side:T.DoubleSide}));p.position.set(x,y,z);p.lookAt(0,0,0);room.add(p);};
  const sky=new T.SphereGeometry(20,24,16),tone=new Float32Array(sky.attributes.position.count*3);for(let i=0;i<tone.length;i+=3){const h=sky.attributes.position.array[i+1]/20,v=h>0?.13+.20*h:.13+.09*h;tone.set([v*.9,v,v*1.18],i);}sky.setAttribute('color',new T.BufferAttribute(tone,3));room.add(new T.Mesh(sky,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide})));
  panel(13,6,-1,11,-4,5.6);panel(2.2,12,-12,5,-7,9.5,'#e4f0ff');panel(2,11,13,5,-1,7.5,'#fff0de');panel(15,1.8,0,6,14,6);panel(12,4,2,3,-15,2.6,'#e6f0ff');panel(1.2,8,-13,4,8,5,'#dcebff');
  const p=new T.PMREMGenerator(r);scene.environment=p.fromScene(room,.02).texture;scene.environmentIntensity=.95;p.dispose();
  const key=this.key=new T.DirectionalLight('#fff8f0',2.2);key.position.set(-150,330,-120);key.target.position.set(0,20,0);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.radius=5;key.shadow.bias=-.0006;key.shadow.normalBias=.5;Object.assign(key.shadow.camera,{left:-120,right:120,top:120,bottom:-120,near:100,far:560});scene.add(key,key.target);
  const rim=this.rim=new T.DirectionalLight('#ffffff',0);rim.target.position.set(0,20,0);scene.add(rim,rim.target); // mode colour from behind the robot
 }
 // Dark satin floor. The robot is drawn once more from below into a small picture (twin); the floor shows it, sharp at the wheels and softer higher up.
 floor(T,scene){
  const mat=this.veil=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uX:this.U.x,uTint:this.U.tint,uGlow:this.U.glow,uTwin:{value:null},uSize:{value:new T.Vector2(1,1)},uSoft:{value:new T.Vector2()},uShow:{value:0},uFar:{value:1},uAhead:{value:this.reach.ahead}},vertexShader:'varying vec2 vP;void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`uniform float uX,uGlow,uShow,uFar,uAhead;uniform vec3 uTint;uniform sampler2D uTwin;uniform vec2 uSize,uSoft;varying vec2 vP;void main(){float d=length(vec2(vP.x,vP.y<0.?vP.y*uAhead:vP.y)),pool=smoothstep(210.,10.,d);vec3 c=mix(vec3(.030,.048,.072),mix(vec3(.115,.155,.205),vec3(.045,.080,.115),uX),pool)+uTint*uGlow*.42*exp(-d*d/11000.);
    vec2 b=max(abs(vP)-46.,0.);c*=mix(1.,mix(.42,.75,uX),smoothstep(26.,0.,length(b))*uFar);
    if(uShow>0.){vec2 q=gl_FragCoord.xy/uSize;q.y=1.-q.y;vec4 m=texture2D(uTwin,q);float r=mix(5.5,1.1,m.a);vec4 s=m*2.;for(int i=0;i<10;i++){float a=float(i)*2.39996;s+=texture2D(uTwin,q+vec2(cos(a),sin(a))*sqrt(float(i)+.6)*r*uSoft);}s/=12.;c=c*(1.-s.a*.42*uShow)+s.rgb*.40*uShow;}
    c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/255.;gl_FragColor=vec4(c,smoothstep(330.,120.,d)*mix(1.,.9,uX)*uFar);}`});
  const g=new T.PlaneGeometry(this.reach.span,this.reach.span);g.rotateX(-Math.PI/2);const f=this.ground=new T.Mesh(g,mat);f.renderOrder=-3;scene.add(f);
  const s=this.shade=new T.Mesh(g.clone(),new T.ShadowMaterial({opacity:.6}));s.position.y=.15;s.receiveShadow=true;s.renderOrder=-2;scene.add(s);
 }
 // * The maze slides and turns around the robot, so the robot and its labels stay in place
 maze(T,scene){
  const t=track(),w=this.world=new T.Group(),H=50;this.walls=t.walls;const g=new T.BoxGeometry(1,1,1),fade=this.fade=new T.InstancedBufferAttribute(new Float32Array(t.walls.length),1);g.setAttribute('aFade',fade);
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uOn:this.U.on},vertexShader:'attribute float aFade;varying float vF,vTop,vY,vD;void main(){vF=aFade;vTop=step(.5,normal.y);vY=position.y+.5;vec4 q=modelMatrix*instanceMatrix*vec4(position,1.);vD=length(q.xz);gl_Position=projectionMatrix*viewMatrix*q;}',
   fragmentShader:'uniform float uOn;varying float vF,vTop,vY,vD;void main(){float near=smoothstep(255.,95.,vD);vec3 c=mix(vec3(.62,.72,.82),vec3(.82,.25,.31),vTop);float a=mix(mix(.03,.15,vY*vY),.46,vTop)*near*vF*uOn;gl_FragColor=vec4(c,a);}'});
  const mesh=new T.InstancedMesh(g,mat,t.walls.length),M4=new T.Matrix4();t.walls.forEach((q,i)=>{M4.makeScale(q.across?168:14,H,q.across?14:168);M4.setPosition(q.x,H/2,-q.y);mesh.setMatrixAt(i,M4);});mesh.frustumCulled=false;mesh.renderOrder=-1;w.add(mesh);
  // A line across the floor at every cell border shows the speed
  const L=[];for(const c of t.cells){const [x,y]=c.split(',').map(v=>v*PITCH);for(const [ax,ay,bx,by] of [[-84,-91,84,-91],[-84,91,84,91],[-91,-84,-91,84],[91,-84,91,84]])L.push(x+ax,.3,-y-ay,x+bx,.3,-y-by);}
  const lg=new T.BufferGeometry();lg.setAttribute('position',new T.Float32BufferAttribute(L,3));const lm=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uOn:this.U.on,uTint:this.U.tint},vertexShader:'varying float vD;void main(){vec4 q=modelMatrix*vec4(position,1.);vD=length(q.xz);gl_Position=projectionMatrix*viewMatrix*q;}',fragmentShader:'uniform float uOn;uniform vec3 uTint;varying float vD;void main(){gl_FragColor=vec4(mix(vec3(.55,.68,.80),uTint,.45),.34*uOn*smoothstep(260.,70.,vD));}'});
  const lines=new T.LineSegments(lg,lm);lines.renderOrder=-1;w.add(lines);scene.add(w);
 }
 // The light each distance sensor sends to the wall, and the spot where it lands
 beams(T,root){
  this.beam={};const sheet=new T.PlaneGeometry(2,1,1,28).translate(0,.5,0);
  for(const [name,p] of Object.entries(SENSORS)){
   const g=new T.Group();g.position.set(p.x,LEVEL.sensor,-p.y);g.rotation.y=-p.look*rad;root.add(g);
   const own={uLen:{value:50},uOn:this.U.on,uTime:this.U.time,uColor:{value:new T.Color(HUE.sensor).convertLinearToSRGB()}},grain='float grain(vec2 p){return (fract(sin(dot(p,vec2(12.99,78.23)))*43758.5)-.5)/160.;}';
   // One sheet of light that always faces the camera: bright in the middle, melting away to the sides and towards the wall
   const c=new T.Mesh(sheet,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:own,vertexShader:'uniform float uLen;varying vec3 vP;void main(){float d=position.y*uLen,w=2.6+d*.15;vP=vec3(position.x*w,d,w);vec4 q=modelViewMatrix*vec4(0.,0.,-d,1.);vec3 along=normalize((modelViewMatrix*vec4(0.,0.,-1.,0.)).xyz);q.xyz+=normalize(cross(along,normalize(-q.xyz)))*position.x*w;gl_Position=projectionMatrix*q;}',
    fragmentShader:'uniform float uLen,uTime,uOn;uniform vec3 uColor;varying vec3 vP;'+grain+'void main(){float u=vP.x/vP.z,d=vP.y,soft=max(exp(-u*u*3.4)-.034,0.),core=exp(-u*u*22.)*exp(-d/46.),flow=.86+.14*sin((d-uTime*52.)/8.5),ends=smoothstep(0.,7.,d)*smoothstep(-1.,20.,uLen-d);gl_FragColor=vec4(uColor,max((soft*.50*exp(-d/105.)*flow+core*.42)*ends+grain(gl_FragCoord.xy),0.)*uOn);}'}));
   const spot=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:own,vertexShader:'varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float uLen,uTime,uOn;uniform vec3 uColor;varying vec2 vUv;void main(){float d=dot(vUv,vUv);gl_FragColor=vec4(uColor,max(exp(-d*4.5)-.012,0.)*(.42+.06*sin(uTime*2.4))*smoothstep(230.,90.,uLen)*uOn);}'}));
   c.frustumCulled=false;c.renderOrder=5;spot.renderOrder=6;g.add(c,spot);this.beam[name]={c,spot,own,len:Math.min(this.s.see[name],REACH)};
  }
 }
 // Drag, or use the left and right keys, to turn the robot the same way as the mouse goes
 hold(){
  const el=this.stage;let from=null;el.addEventListener('pointerdown',e=>{if(e.button||e.target.closest('button'))return;from={x:e.clientX,y:e.clientY,...this.turn};el.setPointerCapture(e.pointerId);});
  el.addEventListener('pointermove',e=>{if(!from)return;this.orbit(from.yaw-(e.clientX-from.x)*.42,e.pointerType==='touch'?from.pitch:from.pitch+(e.clientY-from.y)*.22);});
  for(const n of ['pointerup','pointercancel'])el.addEventListener(n,()=>{from=null;});
  el.addEventListener('keydown',e=>{const k={ArrowLeft:[8,0],ArrowRight:[-8,0],ArrowUp:[0,5],ArrowDown:[0,-5]}[e.key];if(k){e.preventDefault();this.orbit(this.turn.yaw+k[0],this.turn.pitch+k[1]);}else if(e.key==='Home'){e.preventDefault();this.back.click();}});
 }
 orbit(yaw,pitch){this.turn={yaw,pitch:clamp(pitch,-14,46)};this.back.hidden=false;this.settle();}
 size(){
  const o=this.shot,w=o?o.W:this.stage.clientWidth,h=o?o.H:this.stage.clientHeight,g=GRADES[this.grade],T=this.T;if(!w||!this.r)return;this.r.setPixelRatio(Math.min(devicePixelRatio||1,w<500?Math.min(1.75,g.ratio):g.ratio,Math.sqrt(g.pixels/w/h))*this.sharp);this.r.setSize(w,h,false);
  const a=Math.round(this.canvas.width*g.twin),b=Math.round(this.canvas.height*g.twin),u=this.veil.uniforms;if(a){if(!this.twin)this.twin=new T.WebGLRenderTarget(a,b,{samples:0});else this.twin.setSize(a,b);u.uSoft.value.set(1/a,1/b);}u.uTwin.value=a?this.twin.texture:null;u.uShow.value=a?1:0;u.uSize.value.set(this.canvas.width,this.canvas.height);
  if(o)return;this.w=w;this.h=h;this.lines.setAttribute('viewBox','0 0 '+w+' '+h);this.tagUp();this.settle();
 }

 tagUp(){
  if(!this.r)return;const small=this.w<520;this.items=this.labels[this.view].filter(l=>!(small&&l.wide));this.tags.innerHTML=this.items.map(l=>'<div class="tag '+l.row+'">'+l.name+'<b></b></div>').join('');this.lines.innerHTML=this.items.map(()=>'<path/><circle r="2.6"/>').join('');
  this.items=this.items.map((l,i)=>({...l,w:0,h:0,el:this.tags.children[i],value:this.tags.children[i].lastChild,path:this.lines.children[i*2],dot:this.lines.children[i*2+1],shown:null}));
 }
 // Keeps drawing for a moment after a change, even while the robot is parked
 settle(){this.busy=.9;if(!this.running&&this.r){let then=performance.now();this.running=true;const step=now=>{const dt=Math.min(.05,(now-then)/1000);then=now;this.busy-=dt;if(!this.visible||this.resting)this.ease(dt),this.draw();if(this.busy>0)requestAnimationFrame(step);else this.running=false;};requestAnimationFrame(step);}}
 ease(dt){if(this.beam)for(const [n,b] of Object.entries(this.beam))b.len=mix(b.len,Math.min(this.s.see[n],REACH),1-Math.exp(-dt*(1+this.rate)*(b.len>this.s.see[n]?16:7)));const go=this.view==='xray'&&!this.shot?1:0,f=1-Math.exp(-dt*(this.shot?16:6.5));this.k=Math.abs(go-this.k)<.004?go:mix(this.k,go,f);const home=this.homes[this.view],a=this.cam,l=this.looks[this.mode],q=this.light3;for(const n in l)q[n]=mix(q[n],l[n],1-Math.exp(-dt*5));if(this.accent)this.U.tint.value.lerp(this.accent,1-Math.exp(-dt*5));a.yaw=mix(a.yaw,home.yaw+this.turn.yaw,f*1.3>1?1:f*1.3);a.pitch=mix(a.pitch,clamp(home.pitch-q.low+this.turn.pitch,5,70),f);a.dist=mix(a.dist,home.dist-q.near,f);if(!this.turn.yaw&&!this.turn.pitch)this.back.hidden=true;}
 tick(dt){
  if(this.resting)return;const park=this.mode==='park'||!!this.shot;
  // Speed up or brake towards the mode's pace. While the wheels stand still anyway, the new pace applies at once.
  const go=park?0:pace(this.mode,this.s.kind),up=go>this.rate;this.rate=this.s.base||park?mix(this.rate,go,1-Math.exp(-dt*(up?3.2:7))):go;if(park&&this.rate<.012)this.rate=0;
  const lit=park?0:1;this.on=Math.abs(lit-this.on)<.006?lit:mix(this.on,lit,1-Math.exp(-dt*(lit?4.5:3.2)));
  // In Park both wheels turn on the spot. As the drive takes over, that turning fades out, and back in once the robot has stopped.
  const turn=park&&(!this.calm||this.shot)?Math.max(0,IDLE-Math.abs(this.s.vl)):0;this.idle=Math.abs(turn-this.idle)<.5?turn:mix(this.idle,turn,1-Math.exp(-dt*(turn>this.idle?3:9)));this.ran+=this.idle*dt;
  this.t=(this.t+dt*this.rate)%(lap*1000);const s=this.read();if(!this.r||this.dead)return;this.U.time.value+=dt;
  this.govern();
  for(const side of ['left','right']){const w=(side==='left'?s.vl:s.vr)+this.idle,v=Math.abs(w);this.travel[side]+=v*dt;this.spin[side]+=Math.sign(w)*Math.min(v,100)*dt;const h=this.m.sides[side].heat;h.uLoad.value=mix(h.uLoad.value,clamp(v/80,0,1),1-Math.exp(-dt*9));h.uSpin.value=(h.uSpin.value+v*dt*.07)%(Math.PI*2);}
  const idle=this.idle,live=Math.max(this.on,idle/IDLE);
  {const c=this.m.charge.uLoad;c.value=mix(c.value,clamp((Math.abs(s.vl)+Math.abs(s.vr)+idle*2)/150,.15,1)*live,1-Math.exp(-dt*6));}
  for(const {kind,id,u} of this.m.wires){
   const v=idle+(id.startsWith('left')?Math.abs(s.vl):id.startsWith('right')?Math.abs(s.vr):(Math.abs(s.vl)+Math.abs(s.vr))/2),load=clamp(v/90,0,1);if(u.x>1000)u.x-=1000;
   if(kind==='wheel'){u.x+=Math.min(v,170)*dt/26;u.z=live;u.y=.5;u.w=id.endsWith('B')?((id[0]==='l'?s.vl:s.vr)<0?-.25:.25):0;}
   else if(kind==='command'){u.x+=dt*2.1;u.y=.1+.62*load;u.z=(.55+.45*load)*live;}
   else if(kind==='sensor'){u.x+=dt*1.9;u.y=.42;u.z=(id==='gyro'&&s.kind==='turn'?1.35:1)*this.on;}
   else{const motor=id==='left'||id==='right',on=id==='reg'?.4:motor?load:.25+.75*load;u.x+=dt*(motor?3.2*load:.7+2*on);u.y=.75;u.z=(id==='reg'?.7:on)*live;}
  }
  this.ease(dt);this.shot?.step?.();if(!this.probe)this.draw();
 }
 // A device that cannot keep up gets a lighter picture instead of a jerky one. Some browsers run every page at 30 frames a second, to save the
 // battery for one, and a lighter picture would not help there. So before any step down the drawing rests for a few frames: if the page is
 // no quicker without it, that is the browser's own pace (calmest) and the picture stays as it is.
 govern(){
  const now=performance.now(),gap=now-this.seen,g=this.gaps,shot=!!this.shot;this.seen=now;
  if(gap>400||shot!==this.inShot){this.inShot=shot;this.gaps=[];this.probe=false;return;} // hidden for a while, or a new size
  if((this.wait-=gap)>0)return;g.push(gap);if(g.length<(this.probe?9:shot?14:40))return;
  this.gaps=[];const pace=(this.probe?g.slice(3):g).sort((a,b)=>a-b)[Math.floor((this.probe?6:g.length)*.6)];
  if(this.probe){this.probe=false;if(pace>this.pace*.85){this.calmest=pace;return;}}
  else{if(pace<this.calmest*.7)this.calmest=0;if(pace<=Math.max(this.grade?24:36,this.calmest*1.2)||!this.grade&&this.sharp<=.5)return;if(!shot){this.pace=pace;this.probe=true;return;}}
  if(this.grade)this.grade--;else this.sharp*=.8;this.wait=400;this.size();
 }
 eye(x){const k=this.w/this.h<1.15?1.15/(this.w/this.h):1;return {yaw:this.cam.yaw,pitch:this.cam.pitch,dist:this.cam.dist*k,at:[0,30,0]};}
 // Put the camera in place: round the robot on the page, or where the opening wants it
 aim(){
  const c=this.camera,x=this.U.x.value,o=this.shot,eye=o||this.eye(x),yaw=eye.yaw*rad,pitch=eye.pitch*rad,D=eye.dist,[ax,ay,az]=eye.at;this.look=[ax,ay-(o?0:2*x),az];
  c.position.set(ax-Math.sin(yaw)*Math.cos(pitch)*D,ay+Math.sin(pitch)*D,az-Math.cos(yaw)*Math.cos(pitch)*D);c.lookAt(...this.look);if(o){c.aspect=o.rect[2]/o.rect[3];c.setViewOffset(o.rect[2],o.rect[3],-o.rect[0],-o.rect[1],o.W,o.H);}else{c.aspect=this.w/this.h;c.clearViewOffset();}c.updateMatrixWorld();return D;
 }
 clear(vx,vz,sn,cs,x){const s=this.s;this.walls.forEach((w,i)=>{const dx=w.x-s.x,dy=w.y-s.y,X=dx*cs-dy*sn,Z=-(dx*sn+dy*cs)+AXLE,front=Math.max(X*vx,Z*vz)/90;this.fade.array[i]=mix(1,.07,clamp(front*1.6,0,1))*mix(1,.62,x);});this.fade.needsUpdate=true;}
 draw(){
  if(!this.r||this.dead||!this.w)return;const {m,s,U,camera:c,r}=this,x=U.x.value=this.k*this.k*(3-2*this.k),a=s.deg*rad;
  for(const q of m.shells){q.transparent=x>.002;q.depthWrite=x<.35;}
  m.ringMat.opacity=.9*x;const fast=clamp((Math.abs(s.vl)-115)/120,0,1),blur=fast*fast*(3-2*fast);m.hubInk.uniforms.uFade.value=1-.6*blur;m.blur.opacity=blur*mix(.95,.2,x);U.on.value=this.on*this.on*(3-2*this.on);U.glow.value=this.light3.glow;for(const o of m.xray)o.visible=x>.01;
  this.world.rotation.y=a;this.world.position.set(0,0,0);{const sn=Math.sin(a),cs=Math.cos(a);this.world.position.set(-(s.x*cs-s.y*sn),0,(s.x*sn+s.y*cs)+AXLE);}
  const pairShot=this.shot?.unit==='drivePair'&&this.shot.turnTime>0?this.shot:null;
  for(const side of ['left','right']){
   const g=m.sides[side];let roll=-((side==='left'?s.left:s.right)+this.ran)/(WHEEL/2)*g.sign,inner=-this.spin[side]/(WHEEL/2)*g.sign;
   // The two drive groups are mirrored. Equal local rotation therefore gives opposite logical wheel travel.
   // Capture the existing phase once to avoid a jump when the visual demonstration starts.
   if(pairShot){const start=pairShot.driveStart??={};const phase=start[side]??={roll,inner,time:pairShot.turnTime};const delta=(pairShot.turnTime-phase.time)*2.15;roll=phase.roll-delta;inner=phase.inner-delta;}
   g.wheel.rotation.x=roll;g.motor.rotation.x=-inner*3.5;for(const [o,k] of g.gears)o.rotation.x=inner*k;const w=.94+.06*blur;g.tread.scale.set(1,w,w);g.tread.visible=blur>.01;g.haze.visible=blur>.01;g.blocks.visible=blur<.99;
  }
  m.ring.rotation.y=a;m.ring.visible=x>.01;for(const side of ['left','right'])m.sides[side].rotor.rotation.x=m.sides[side].motor.rotation.x;
  for(const [name,b] of Object.entries(this.beam)){const d=b.len;b.own.uLen.value=d;b.spot.position.z=-d+.6;b.spot.scale.setScalar(12+d*.26);b.spot.visible=d<230&&this.on>.01;b.c.visible=this.on>.01;}
  // Camera, and walls that would hide the robot turn almost clear
  const o=this.shot,D=this.aim(),[ax,ay,az]=this.look,flip=this.under;
  const vx=c.position.x/D,vz=c.position.z/D,sn=Math.sin(a),cs=Math.cos(a);this.clear(vx,vz,sn,cs,x);
  this.shade.material.opacity=mix(.46,.14,x);this.key.intensity=mix(2.2,1.1,x);this.rim.color.copy(U.tint.value);this.rim.intensity=this.light3.rim*mix(1,.5,x);this.rim.position.set(-c.position.x*.6-c.position.z*.55,95,-c.position.z*.6+c.position.x*.55);this.world.visible=this.worldOn>.01;this.scene.environmentIntensity=mix(.95,.5,x);
  // First the robot as the floor sees it: the same camera, mirrored below the floor. Then the real thing.
  const far=this.veil.uniforms.uFar.value=o?o.floor:1;this.ground.visible=this.shade.visible=far>.01;this.shade.material.opacity*=far;this.beat++;
  if(this.twin&&GRADES[this.grade].twin&&far>.01){const extras=[this.world,this.ground,this.shade,...this.aside,...m.xray,...Object.values(this.beam).flatMap(b=>[b.c,b.spot])],were=extras.map(q=>q.visible);for(const q of extras)q.visible=false;flip.position.set(c.position.x,-c.position.y,c.position.z);flip.lookAt(ax,-ay,az);flip.projectionMatrix.copy(c.projectionMatrix);flip.projectionMatrix.elements[9]*=-1;flip.projectionMatrixInverse.copy(flip.projectionMatrix).invert();U.mirror.value=1;r.setRenderTarget(this.twin);r.clear();r.render(this.scene,flip);r.setRenderTarget(null);U.mirror.value=0;extras.forEach((q,i)=>{q.visible=were[i];});}
  // The robot stands still in its own picture and only the wheels turn, so the shadow does not need to be redrawn every time
  r.shadowMap.needsUpdate=x<.99&&far>.01&&(!!o||this.beat%GRADES[this.grade].shade===1);r.clear();r.render(this.scene,c);
  if(!o)this.write();
 }
 write(){
  const {w,h,s}=this,now=performance.now(),parked=this.parked,text=this.words(s);if(text!==this.said&&(parked||!this.said||now-(this.saidAt||0)>(this.mode==='sport'?350:0))){this.said=text;this.saidAt=now;this.out.textContent=text;}
  const fresh=parked||now-(this.wrote||0)>90;if(fresh)this.wrote=now; // numbers change ten times a second, slow enough to read
  const v=this.v||(this.v=new this.T.Vector3()),low=this.view==='xray'&&this.w>=520;
  for(const row of ['top','low']){
   const l=(this.items||[]).filter(q=>q.row===row);if(!l.length)continue;
   for(const q of l){const t=parked?q.rest:q.text(s);if(t!==q.shown&&(fresh||q.shown===null)){q.value.textContent=t;q.shown=t;q.stale=true;}const [px,...rest]=typeof q.at==='function'?q.at(s):q.at;v.copy(this.m.C(q.near&&this.camera.position.x>0?-px:px,...rest)).project(this.camera);q.px=(v.x+1)/2*w;q.py=(1-v.y)/2*h;}
   // Measuring makes the browser lay the page out again, so do it only for labels whose text changed
   for(const q of l)if(q.stale){q.w=Math.max(q.w,q.el.offsetWidth);q.h=q.el.offsetHeight;q.stale=false;}
   const X=spread(l.map(q=>({w:q.w,x:q.px})),w,10);
   l.forEach((q,i)=>{const x=X[i],top=row==='top',y=top?q.h+5:h-q.h-5,cx=clamp(q.px,x+7,x+q.w-7);q.el.style.transform='translateX('+x.toFixed(1)+'px)';q.path.setAttribute('d','M'+cx.toFixed(1)+' '+y.toFixed(1)+'L'+q.px.toFixed(1)+' '+q.py.toFixed(1));q.dot.setAttribute('cx',q.px.toFixed(1));q.dot.setAttribute('cy',q.py.toFixed(1));});
  }
 }
}
