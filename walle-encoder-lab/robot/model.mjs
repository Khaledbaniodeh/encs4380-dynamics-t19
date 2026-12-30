// Builds WALL.E for the 3D view. It is a tidied version of the real robot, not a copy of it: motors straight on the lower plate, 34 mm wheels,
// 30 mm between the plates, the battery on the left and the ESP32 beside it. The deck, motors, sensors and small boards use shapes from the
// team's M2 CAD assembly (walle.bin); everything else is drawn here, after photos of the parts. All sizes are in mm, with the floor at height 0.
// The robot is made of units (plates, boards, sensors, drives) that can move apart. Inside a unit everything is melted into one or two shapes,
// so the graphics card gets few orders: that is what keeps the page smooth on small devices.
import {AREA,rest,sheet,uv} from './print.mjs?v=1';
export const HUE={power:'#ffb067',command:'#ae8dff',wheel:'#8fe3b0',sensor:'#7fe0ff'};

export async function unpack(url){
 const res=await fetch(url);if(!res.ok)throw Error('Model file: '+res.status);
 let b=await res.arrayBuffer();const m=new Uint8Array(b,0,2);if(m[0]===31&&m[1]===139)b=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 const n=new DataView(b).getUint32(0,true),head=JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,n))),parts={};let o=4+n;
 for(const [name,v,t] of head){
  const d=new Int16Array(b,o,v*3),q=new Int16Array(b,o+v*6,t*3),pos=new Float32Array(v*3),tri=new Uint16Array(t*3);o+=v*6+t*6;
  for(let a=0;a<3;a++)for(let i=0,s=0;i<v;i++){s+=d[a*v+i];pos[i*3+a]=s/100;}for(let i=0,s=0;i<t*3;i++){s+=q[i];tri[i]=s;}
  parts[name]={pos,tri};
 }
 return parts;
}
// Smooth shading over curved faces, sharp corners where two faces meet at more than 32 degrees. Also returns those sharp edges as lines.
export function shade({pos,tri}){
 const n=tri.length/3,face=new Float32Array(n*3),P=new Float32Array(n*9),N=new Float32Array(n*9),near=Array.from({length:pos.length/3},()=>[]),edges=new Map(),lines=[],cut=Math.cos(32*Math.PI/180);
 for(let f=0;f<n;f++){const [a,b,c]=[tri[f*3]*3,tri[f*3+1]*3,tri[f*3+2]*3],u=[0,1,2].map(k=>pos[b+k]-pos[a+k]),v=[0,1,2].map(k=>pos[c+k]-pos[a+k]);face.set([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],f*3);for(let k=0;k<3;k++)near[tri[f*3+k]].push(f);}
 const len=f=>Math.hypot(face[f*3],face[f*3+1],face[f*3+2])||1,dot=(f,g)=>(face[f*3]*face[g*3]+face[f*3+1]*face[g*3+1]+face[f*3+2]*face[g*3+2])/len(f)/len(g);
 for(let f=0;f<n;f++)for(let k=0;k<3;k++){
  const v=tri[f*3+k],o=f*9+k*3;let x=0,y=0,z=0;for(const g of near[v])if(g===f||dot(f,g)>cut){x+=face[g*3];y+=face[g*3+1];z+=face[g*3+2];}const l=Math.hypot(x,y,z)||1;N[o]=x/l;N[o+1]=y/l;N[o+2]=z/l;for(let q=0;q<3;q++)P[o+q]=pos[v*3+q];
  const w=tri[f*3+(k+1)%3],id=Math.min(v,w)*65536+Math.max(v,w);if(!edges.has(id))edges.set(id,f);else if(dot(f,edges.get(id))<cut)lines.push(pos[v*3],pos[v*3+1],pos[v*3+2],pos[w*3],pos[w*3+1],pos[w*3+2]);
 }
 return {P,N,lines:new Float32Array(lines)};
}
export const LEVEL={plate:12,axle:17,deck:46,sensor:25.8};
// How far each unit moves when the robot comes apart: right, up, forward. Then how much further it leaves when the camera goes to another part.
const APART={base:[0,0,0,0,-150,0],deck:[0,36,0,0,170,0],pack:[-30,62,0,-60,190,0],brain:[8,80,0,40,210,0],reg:[0,13,16,40,190,60],gyro:[0,18,0,0,200,0],driver:[0,13,-20,40,190,-60],eyeF:[0,3,34,0,0,170],eyeL:[-36,3,8,-170,20,60],eyeR:[36,3,8,170,20,60],driveL:[-17,0,0,-300,0,60],driveR:[17,0,0,300,0,60]};
export const UNITS=Object.keys(APART);
const ease=x=>{x=Math.min(1,Math.max(0,x));return x<.5?4*x*x*x:1-Math.pow(2-2*x,3)/2;};
// Light and shade every surface shares. Drawn straight to screen colours, so the picture and its mirror image use the same program.
const TONE=`
vec3 toScreen(vec3 c){c=max(c,0.)*1.05;float x=min(c.r,min(c.g,c.b));c-=x<.08?x-6.25*x*x:.04;float p=max(c.r,max(c.g,c.b));if(p>.76){float n=1.-.0576/(p-.52);c=mix(c*n/p,vec3(n),1.-1./(.15*(p-n)+1.));}return mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(.41667))-.055,step(.0031308,c));}
float gap(vec2 p,vec4 r){vec2 q=max(abs(p-r.xy)-r.zw,0.);return length(q);}
// Less sky reaches a point between the plates or right beside a bigger part
float shelter(vec3 p,vec3 n){float a=1.,d=min(55.-abs(p.x),55.-abs(p.z));if(p.y<42.2&&p.y>8.)a=mix(1.,.36+.16*max(n.y,0.),smoothstep(-3.,30.,d));else if(p.y<=8.)a=mix(1.,.4,smoothstep(-4.,26.,d));
 if(p.y>11.&&p.y<12.8)a*=mix(.55,1.,smoothstep(0.,9.,gap(p.xz,vec4(0.,19.5,28.,7.))))*mix(.6,1.,smoothstep(0.,7.,gap(p.xz,vec4(0.,8.,10.5,49.))));
 if(p.y>45.&&p.y<47.4)a*=mix(.42,1.,smoothstep(0.,10.,gap(p.xz,vec4(-45.2,13.5,7.6,30.4))))*mix(.42,1.,smoothstep(-2.,10.,gap(p.xz,vec4(4.,10.,34.,27.))));
 if(p.y>52.&&p.y<53.4)a*=mix(.5,1.,smoothstep(0.,8.,gap(p.xz,vec4(4.,10.,19.,15.))));return a;}
`;
export async function build(T,parts,U,{sharp=8}={}){
 const root=new T.Group(),Q=Math.PI/2,C=(x,f,h)=>new T.Vector3(x,h,-f); // right, forward, height above the floor
 Object.assign(U,{mirror:{value:0},packed:{value:1},thin:{value:0},move:{value:UNITS.map(()=>new T.Vector3())}});
 // What a surface is made of. "shell" parts turn to glass in the x-ray view, "inner" parts stay solid and pick up a coloured rim.
 const hex=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)),look=(color,rough,metal,{shell=false,rim='#7f9bb8',low=.05,glow=0,ridged=0}={})=>({shell,tint:[...hex(color),ridged*255],rim:[...hex(rim),255],how:[rough,metal,low,glow].map(v=>Math.round(v*255))});
 const S=(c,r,m,o)=>look(c,r,m,{shell:true,...o}),{power,command,wheel,sensor}=HUE;
 const M={
  blue:S('#2036b4',.46,0,{rim:'#6d8bff',low:.045,ridged:1}),mark:S('#dfe6ff',.6,0,{rim:'#dfe6ff',low:.3}),nylon:S('#22252a',.5,0,{rim:'#8398ad'}),steel:S('#c4cad1',.26,1,{rim:'#a9b8c6',low:.1}),rubber:S('#26282c',.72,0,{rim:'#8ba0b4',low:.05}),tread:S('#26282c',.72,0,{rim:'#b4c7d8',low:.2}),hub:S('#eeeae0',.42,0,{rim:'#dfe8f0',low:.1}),
  mount:S('#eeeeea',.42,0,{rim:'#c9d3dc',low:.05}),can:S('#cdd0d4',.24,1,{rim:'#dbe6f0',low:.08}),cap:S('#1a1c20',.42,0,{rim:'#8398ad',low:.08}),wrap:S('#1c2836',.36,0,{rim:power,low:.08}),label:S('#ffffff',.34,0,{rim:power,low:.12}),strap:S('#17181c',.9,0,{rim:'#8398ad',low:.08}),
  brass:look('#e6b551',.26,.85,{rim:power}),shaft:look('#cfd4da',.22,1,{rim:'#cfd8e0'}),gear:look('#8d949c',.34,1,{rim:'#cfd8e0'}),dark:look('#1b1e23',.46,.05,{rim:'#6c8093'}),plug:look('#efeee8',.42,0,{rim:wheel}),magnet:look('#202227',.36,.25,{rim:wheel}),pcb:look('#ffffff',.42,0,{rim:wheel}),
  copper:look('#d07a3c',.3,1,{rim:power}),iron:look('#6b727b',.45,.85,{rim:'#8f9aa6'}),window:look('#c79a2f',.14,.25,{rim:sensor}),lens:look('#0a0c10',.12,.1,{rim:sensor}),gold:look('#e3bd63',.3,.72,{rim:power}),solder:look('#c9ced2',.24,1,{rim:'#cfd8e0'}),
  printed:look('#ffffff',.4,.02,{rim:sensor}),driver:look('#ffffff',.4,.02,{rim:command}),reg:look('#ffffff',.42,.02,{rim:power}),shield:S('#ffffff',.42,.02,{rim:'#8fb2c9',low:.16}),chip:look('#17191d',.5,0,{rim:sensor}),amber:look('#e2a733',.38,0,{rim:power}),tan:look('#a9794f',.45,0,{rim:sensor}),
  yellow:look('#e8b51c',.38,0,{rim:power}),red:look('#d3272d',.34,0,{rim:power}),white:look('#eef0ee',.45,0,{rim:sensor}),socket:S('#eef0ee',.42,0,{rim:power,low:.1}),metal:look('#d3d8dd',.26,1,{rim:sensor}),lid:look('#ffffff',.3,.75,{rim:sensor}),led:look('#ff3b30',.4,0,{glow:.6}),
 };
 const art=new T.CanvasTexture(await sheet());art.colorSpace=T.SRGBColorSpace;art.anisotropy=sharp;
 // One material for the whole robot (kind: shell, inner, cable or haze). Colour, roughness and metal travel with the points of each shape.
 const solid=(kind,more={})=>{const shell=kind==='shell'||kind==='cable',m=new T.MeshStandardMaterial({map:art,...more});m.userData.shell=shell;if(kind==='cable')m.defines={...m.defines,CABLE:1};
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,{uX:U.x,uMirror:U.mirror,uPacked:U.packed,uThin:U.thin,uMove:U.move});
   s.vertexShader='attribute vec4 aTint,aRim,aHow;varying vec4 vTint,vRim,vHow;varying vec3 vW;\n#ifdef CABLE\nattribute vec3 aLink;uniform vec3 uMove['+UNITS.length+'];uniform float uThin;\n#endif\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTint=vec4(pow(aTint.rgb,vec3(2.2)),aTint.a);vRim=aRim;vHow=aHow;\n#ifdef CABLE\ntransformed+=mix(uMove[int(aLink.x+.5)],uMove[int(aLink.y+.5)],smoothstep(0.,1.,aLink.z))-objectNormal*.64*uThin;\n#endif').replace('#include <project_vertex>','#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
   s.fragmentShader='uniform float uX,uMirror,uPacked;varying vec4 vTint,vRim,vHow;varying vec3 vW;\n'+TONE+s.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb*=vTint.rgb;')
    .replace('#include <roughnessmap_fragment>','float roughnessFactor=vHow.x;').replace('#include <metalnessmap_fragment>','float metalnessFactor=vHow.y;').replace('#include <emissivemap_fragment>','totalEmissiveRadiance+=vTint.rgb*vHow.w*4.4;')
    // Printed plastic: fine lines from the 3D printer, which fade away before they could flicker
    .replace('#include <normal_fragment_maps>','if(vTint.a>.5){vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);float flat_=abs(dot(normal,up)),q=flat_>.7?(vW.x+vW.z)*1.25:vW.y*3.3,w=fwidth(q);vec3 way=flat_>.7?normalize((viewMatrix*vec4(1.,0.,1.,0.)).xyz):up;normal=normalize(normal+way*cos(q*6.2832)*(flat_>.7?.03:.10)*smoothstep(.36,.10,w));}')
    .replace('#include <aomap_fragment>','{float a=mix(1.,shelter(vW,inverseTransformDirection(normal,viewMatrix)),uPacked);reflectedLight.indirectDiffuse*=a;reflectedLight.indirectSpecular*=a*a;reflectedLight.directDiffuse*=mix(1.,a,.35);}')
    .replace('#include <dithering_fragment>','gl_FragColor.rgb=toScreen(gl_FragColor.rgb)+(fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/255.;float rimK=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),'+(shell?'2.4':'2.')+');'
     +(kind==='haze'?'':shell?'gl_FragColor=mix(gl_FragColor,vec4(mix(gl_FragColor.rgb*.5+vRim.rgb*.18,vRim.rgb,rimK),mix(vHow.z,.62,rimK)),uX);':'gl_FragColor.rgb=mix(gl_FragColor.rgb,gl_FragColor.rgb*.85+vRim.rgb*(.1+rimK*.75),uX);')
     +'if(uMirror>.5){float f=exp(-max(vW.y,0.)*.03);'+(shell?'if(uX>.002)gl_FragColor.a*=f;else gl_FragColor=vec4(gl_FragColor.rgb*f,f);':'gl_FragColor=vec4(gl_FragColor.rgb*f,f);')+'}');};
  m.customProgramCacheKey=()=>kind;return m;};
 const skin={shell:solid('shell'),inner:solid('inner')},xray=[],inks=[],shells=[skin.shell];
 // Sharp edges of the parts, drawn as fine lines in the x-ray view
 const pen=()=>{const m=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uX:U.x,uFade:{value:1}},vertexShader:'attribute vec4 aTint;varying vec4 vC;void main(){vC=aTint;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float uX,uFade;varying vec4 vC;void main(){gl_FragColor=vec4(vC.rgb,vC.a*uX*uFade);}'});inks.push(m);return m;},ink=pen(),hubInk=pen();
 const plateLine=[...hex('#7f9cff'),191],softLine=[...hex('#9fb4c8'),77],wheelLine=[...hex('#dfe8f0'),153],amberLine=[...hex(power),128],boardLine=[...hex('#8fd0ea'),115];
 // Melt a list of [shape, look] into one shape per kind. The list is made once and can be used for both sides of the robot.
 const flatten=g=>g.index?g.toNonIndexed():g,melt=list=>{const out={};for(const kind of ['shell','inner']){const l=list.filter(([,m])=>m.shell===(kind==='shell')).map(([g,m])=>[flatten(g),m]);if(!l.length)continue;const n=l.reduce((a,[g])=>a+g.attributes.position.count,0),P=new Float32Array(n*3),N=new Float32Array(n*3),V=new Float32Array(n*2),A=new Uint8Array(n*4),R=new Uint8Array(n*4),H=new Uint8Array(n*4),plain=uv('plain',.5,.5);let o=0;
   for(const [g,m] of l){const k=g.attributes.position.count;P.set(g.attributes.position.array,o*3);N.set(g.attributes.normal.array,o*3);if(g.userData.art)V.set(g.attributes.uv.array,o*2);for(let i=o;i<o+k;i++){if(!g.userData.art)V.set(plain,i*2);A.set(m.tint,i*4);R.set(m.rim,i*4);H.set(m.how,i*4);}o+=k;}
   const g=out[kind]=new T.BufferGeometry();for(const [name,a,size,norm] of [['position',P,3],['normal',N,3],['uv',V,2],['aTint',A,4,true],['aRim',R,4,true],['aHow',H,4,true]])g.setAttribute(name,new T.BufferAttribute(a,size,norm));}return out;};
 const cast=(to,melted,shadow=true)=>Object.entries(melted).map(([kind,g])=>{const o=new T.Mesh(g,skin[kind]);o.castShadow=shadow;o.receiveShadow=true;to.add(o);return o;});
 const trace=(to,list,m=ink)=>{const n=list.reduce((a,[g])=>a+g.attributes.position.count,0),P=new Float32Array(n*3),A=new Uint8Array(n*4);let o=0;for(const [g,c] of list){P.set(g.attributes.position.array,o*3);for(let i=0;i<g.attributes.position.count;i++)A.set(c,(o+i)*4);o+=g.attributes.position.count;}const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(P,3));g.setAttribute('aTint',new T.BufferAttribute(A,4,true));const l=new T.LineSegments(g,m);l.renderOrder=1;to.add(l);xray.push(l);return l;};
 const edges=(g,angle=40)=>new T.EdgesGeometry(g,angle);
 // Shapes: x right, height, forward, then turns
 const at=(g,x=0,h=0,f=0,rx=0,ry=0,rz=0)=>g.clone().applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz))).translate(x,h,-f),box=(w,h,d)=>new T.BoxGeometry(w,h,d),rod=(r,l,n=24)=>new T.CylinderGeometry(r,r,l,n),spin=(pts,n=40)=>new T.LatheGeometry(pts.map(p=>new T.Vector2(...p)),n);
 // A flat part cut from an outline with rounded corners and softened edges
 const slab=(pts,r,thick,soft=.5)=>{const s=new T.Shape(),n=pts.length;pts.forEach(([x,y],i)=>{const [ax,ay]=pts[(i+n-1)%n],[bx,by]=pts[(i+1)%n],u=Math.hypot(ax-x,ay-y),v=Math.hypot(bx-x,by-y),k=Math.min(r,u/2,v/2);s[i?'lineTo':'moveTo'](x+(ax-x)/u*k,y+(ay-y)/u*k);s.quadraticCurveTo(x,y,x+(bx-x)/v*k,y+(by-y)/v*k);});s.closePath();return new T.ExtrudeGeometry(s,{depth:thick-soft*2,bevelEnabled:soft>0,bevelThickness:soft,bevelSize:soft,bevelOffset:-soft,bevelSegments:2,curveSegments:6}).translate(0,0,soft);};
 const lie=(g,h)=>g.rotateX(-Q).translate(0,h,0),rect=(w,d,x=0,f=0)=>[[x-w/2,f-d/2],[x+w/2,f-d/2],[x+w/2,f+d/2],[x-w/2,f+d/2]],brick=(w,h,d,r=.4,soft=.18)=>lie(slab(rect(w,d),r,h,soft),-h/2);
 // Shapes from the CAD file, moved to their place once
 const smooth={};for(const n in parts){smooth[n]=shade(parts[n]);await rest();}
 const cad=(name,dx=0,dh=0,df=0,squeeze)=>{const s=smooth[name],make=a=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(a.slice(),3));g.translate(dx,dh,-df);if(squeeze)squeeze(g);return g;},g=make(s.P);g.setAttribute('normal',new T.BufferAttribute(s.N,3));if(squeeze)g.normalizeNormals();g.lines=()=>make(s.lines);return g;};
 // Wrap printed artwork over a shape: place(x, height, z, normal x) gives the spot on the artwork, 0 to 1
 const wrap=(g,name,place)=>{g=flatten(g);const p=g.attributes.position.array,n=g.attributes.normal.array,a=new Float32Array(p.length/3*2);for(let i=0,j=0;i<p.length;i+=3,j+=2)a.set(uv(name,...place(p[i],p[i+1],p[i+2],n[i])),j);g.setAttribute('uv',new T.BufferAttribute(a,2));g.userData.art=true;return g;};
 const above=(g,name,cx,cf)=>{const [,,,w,d]=AREA[name];return wrap(g,name,(x,h,z)=>[(x-cx)/w+.5,(z+cf)/d+.5]);},facing=(w,h,right,up,x,height,f)=>{const r=new T.Vector3(...right),u=new T.Vector3(...up);return new T.PlaneGeometry(w,h).applyMatrix4(new T.Matrix4().makeBasis(r,u,r.clone().cross(u))).translate(x,height,-f);};
 const unit={};for(const n of UNITS)root.add(unit[n]=new T.Group());
 const head=spin([[0,1.35],[.9,1.35],[.95,1.75],[1.6,1.6],[2.5,1],[2.8,0]],20),nut=rod(2.3,1.6,6);

 // Two plates, four 30 mm spacers with screws, and a ball under the front
 const lower=lie(slab([[-20,55],[-55,20],[-55,1],[-35.5,1],[-35.5,-40],[-55,-40],[-55,-55],[55,-55],[55,-40],[35.5,-40],[35.5,1],[55,1],[55,20],[20,55]],3,4),8),posts=[[-49,-49],[49,-49],[-35,29],[35,29]],hexRod=rod(3.1,30,6);
 cast(unit.base,melt([[lower,M.blue],...posts.map(([x,f])=>[at(hexRod,x,27,f),M.nylon]),...posts.map(([x,f])=>[at(head,x,8,f,Math.PI),M.steel]),[at(box(24,1.5,12),0,7.2,31),M.nylon],[at(spin([[5.2,6.6],[5.6,3.4],[4.4,2.2],[3.6,2.2]],32),0,0,31),M.nylon],[at(new T.SphereGeometry(4,32,20),0,4,31),M.steel]]));
 trace(unit.base,[[edges(lower),plateLine],...posts.map(([x,f])=>[edges(at(hexRod,x,27,f)),softLine])]);
 await rest();
 // Upper plate with the power switch and the battery connector
 const deck=cad('deck',0,-11,0),half=lie(slab(rect(7.4,8.1),1,5,.5),0);
 cast(unit.deck,melt([[deck,M.blue],[cad('mark',0,-10.42,0),M.mark],...posts.map(([x,f])=>[at(head,x,46,f),M.steel]),[lie(slab(rect(15,10.5,20,26),1.2,2.2,.4),46),M.dark],[at(brick(11.6,2.6,7.4,.7,.35),20,49.2,26,0,0,-.13),M.red],[at(box(.5,.08,3),17.6,50.17,26,0,0,-.13),M.white],[at(new T.TorusGeometry(1.1,.2,6,20).rotateX(Q),22.6,50.86,26,0,0,-.13),M.white],
  [at(half,-30.9,46.1,28),M.yellow],[at(half,-23.1,46.1,28),M.yellow],[at(box(1,4.4,7.2),-27,48.5,28),M.yellow],...[-1.1,1.1].flatMap(d=>[-32,-22].map(x=>[at(box(3.4,.5,1),x,51,28+d*1.6),M.amber]))]));
 trace(unit.deck,[[deck.lines(),plateLine]]);

 await rest();
 // Battery along the left, held by a strap. The label is one print, on top and on the outer side.
 const BX=-45.2,BF=-13.5,pack=lie(slab(rect(15.4,61,BX,BF),2.4,13,.9),46.6),label=(g,side)=>wrap(g,'pack',(x,h,z)=>[(z-13.5)/58+.5,side?.5-(h-53.1)/13.4:.5-(x-BX)/13.4]);
 cast(unit.pack,melt([[pack,M.wrap],[label(facing(58,13.4,[0,0,1],[1,0,0],BX,59.63,BF)),M.label],[label(facing(58,11,[0,0,1],[0,1,0],BX-7.73,53.1,BF),true),M.label],[at(brick(16.6,1,8,.4,.2),BX,60,-34),M.strap],[at(box(.9,14,8),BX-7.95,53,-34),M.strap],[at(box(.9,14,8),BX+7.95,53,-34),M.strap],[at(box(5.4,1.5,8.6),BX+1,60.9,-34),M.strap],
  [at(brick(7.6,4,5,.4),BX+3.2,56.4,20.6),M.socket],...[-2.4,0,2.4].map(d=>[at(rod(.55,3.4,8),BX+3.2+d,56.4,17.9,Q),[M.nylon,M.nylon,M.red][Math.round(d/2.4)+1]])]));
 trace(unit.pack,[[edges(pack),amberLine]]);
 // The two cells, only drawn in the x-ray view: light runs towards the lead while the robot draws power
 const charge={uTime:U.time,uLoad:{value:0},uX:U.x,uColor:{value:new T.Color(power).convertLinearToSRGB()}},cells=new T.Mesh(box(12.6,10,54).translate(BX,53.1,-BF),new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:charge,vertexShader:'varying vec3 vP,vN,vV;void main(){vP=position;vN=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);vV=-p.xyz;gl_Position=projectionMatrix*p;}',
  fragmentShader:'uniform float uTime,uLoad,uX;uniform vec3 uColor;varying vec3 vP,vN,vV;void main(){float s=.5+.5*sin(-vP.z*.16-uTime*3.2),gap=smoothstep(.2,.7,abs(vP.y-53.1)),rim=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.);gl_FragColor=vec4(mix(uColor*.62,uColor,s*uLoad),(.30+.38*s*uLoad+.35*rim)*gap*uX);}'}));cells.renderOrder=4;unit.pack.add(cells);xray.push(cells);

 await rest();
 // ESP32 DevKit in the sockets of its expansion board: antenna to the left, USB to the right
 const SX=4,SF=-10,PY=51,EX=SX,EF=SF,EY=64.3,pin=i=>EX+(i-7)*2.54,board=lie(slab(rect(68,54,SX,SF),2.5,1.6,.15),PY),plugs=[[-10.4,1],[-6.2,1],[-2,1],[2.2,1],[7,1],[-3,-1],[1.4,-1],[-13,-1],[-16.4,-1],[13,-1],[16.4,-1]],taken=f=>plugs.filter(p=>p[1]===f).map(p=>p[0]),corner=[-30,30].flatMap(x=>[-23,23].map(f=>[SX+x,SF+f]));
 const legs=[];for(const side of [1,-1])for(let i=0;i<15;i++){const x=pin(i);if(!taken(side).some(p=>Math.abs(p-x)<2.6))legs.push([at(box(.64,.64,7),x,54.2,SF+side*27.4),M.gold]);legs.push([at(box(.62,1.1,.62),x,64,EF+side*12.7),M.gold]);}
 cast(unit.brain,melt([[above(board,'shield',SX,SF),M.shield],...corner.flatMap(([x,f])=>[[at(rod(2.3,5,6),x,48.5,f),M.nylon],[at(head,x,PY+1.6,f),M.steel]]),...legs,...[-12.7,12.7].flatMap(f=>[[at(brick(38.4,8.5,2.5,.2,.1),EX,56.9,EF+f),M.dark],[at(brick(38.4,2.4,2.5,.2,.1),EX,62.3,EF+f),M.dark]]),...[24.6,-24.6].map(f=>[at(brick(38.4,2.5,2.4,.2,.1),EX,53.9,SF+f),M.dark]),
  [at(brick(9,10.5,13.5,.5,.3),SX+28.6,57.9,SF+20),M.dark],[at(rod(3.1,.4),SX+28.6,58.4,SF+26.9,Q),M.metal],[at(rod(2.5,.5),SX+28.6,58.4,SF+26.95,Q),M.lens],[at(rod(1,.8),SX+28.6,58.4,SF+27.1,Q),M.gold],[at(brick(3.5,1.6,6.5),SX+27,53.4,SF+3),M.dark],[at(brick(2.4,1.2,1.2),SX+29,53.2,SF-7),M.led],
  [above(at(box(51.5,1.6,28.3),EX,EY,EF),'esp',EX,EF),M.printed],[at(brick(5.4,1.1,5.4,.2),EX+10.5,EY+1.3,EF-4),M.chip],[at(brick(3.4,1.8,6.4),EX+14.2,EY+1.6,EF+5),M.chip],...[9.3,-9.3].flatMap(f=>[[at(brick(4,1.9,3),EX+21.6,EY+1.7,EF+f),M.metal],[at(rod(1,.5,16),EX+21.6,EY+2.8,EF+f),M.dark]]),
  [at(box(25.5,1,18),EX-13.6,EY+1.3,EF),M.dark],[at(brick(17.6,2.4,15.8,.5,.25),EX-10.2,EY+3,EF),M.metal],[above(facing(17,15.2,[1,0,0],[0,0,-1],EX-10.2,EY+4.22,EF),'lid',EX-10.2,EF),M.lid],...Array.from({length:5},(_,i)=>[[at(box(.6,.2,4.4),EX-25.2+i*1.15,EY+1.9,EF+3.2-(i%2)*2),M.gold],[at(box(1.15,.2,.6),EX-24.6+i*1.15,EY+1.9,EF+(i%2?1:-1)+2.2-(i%2)*2),M.gold]]).flat(),
  // Micro USB socket: a folded steel sleeve with a dark mouth
  [at(brick(6.4,2.7,8,.6,.3),EX+23.4,EY+2.2,EF),M.metal],[at(box(.3,1.5,6.2),EX+26.6,EY+2.2,EF),M.lens],[at(box(.6,.4,4),EX+26.5,EY+2.3,EF),M.white],[at(box(1.6,.8,.9),EX+5.4,EY+1.2,EF+6),M.led],
  ...plugs.flatMap(([x,s])=>[[at(brick(2.6,2.6,7.4,.25,.15),x,54.2,s>0?20.8:-40.8),M.dark],[at(box(.7,.4,2.6),x,55.5,s>0?21.4:-41.4),M.metal]])]));
 trace(unit.brain,[[edges(board),boardLine]]);

 await rest();
 // On the lower plate, front to back in one line: regulator, gyro, motor driver
 const cap=(x,h,f,w=3.4,d=1.7,turn=0)=>[[at(brick(w*.8,1.5,d,.15,.1),x,h+.8,f,0,turn),M.amber],[at(box(w,.7,d*.7),x,h+.4,f,0,turn),M.solder],[at(box(w*.12,.05,d),x+(turn?0:w*.28),h+1.56,f+(turn?w*.28:0),0,turn),M.tan]],bits=list=>list.flatMap(([x,h,f,turn,c])=>[[at(box(1.7,.6,.85),x,h+.32,f,0,turn),M.solder],[at(box(.95,.64,.88),x,h+.33,f,0,turn),c?M.tan:M.chip]]);
 {const f=19.5,h=14.6;cast(unit.reg,melt([[above(cad('regboard',0,4,6.5),'reg',0,f),M.reg],[at(brick(5.4,3,5.4,1,.3),-2.3,h+1.5,f),M.dark],[above(facing(4.9,4.9,[1,0,0],[0,0,-1],-2.3,h+3.02,f),'coil',-2.3,f),M.reg],[at(brick(3.9,1.4,4.9,.2,.12),4.8,h+.8,f),M.chip],[at(rod(.3,.06,10),3.4,h+1.52,f-1.8),M.white],[at(brick(3.2,1.5,3.2,.3),9.2,h+.75,f-3.4),M.white],[at(rod(1.05,.5,20),9.2,h+1.7,f-3.4),M.brass],[at(box(1.7,.12,.3),9.2,h+1.95,f-3.4,0,.6),M.dark],...bits([[-7.6,h,f+3.8,0,1],[-7.6,h,f-3.8,0,1],[9.2,h,f+2.6,Q,1]]),...[-10,10].flatMap(x=>[-7.2,7.2].map(d=>[at(rod(.75,.7,14),x,h+.2,f+d),M.solder]))]));}
 {const f=1.2,h=16.6;cast(unit.gyro,melt([[above(cad('gyroboard',0,4,20.7),'gyro',0,f),M.printed],[cad('gyrostand',0,4,20.7),M.nylon],[at(brick(4,.9,4,.15,.1),0,h+.5,f+1.25),M.chip],[above(facing(3.8,3.8,[1,0,0],[0,0,-1],0,h+.97,f+1.25),'mpu',0,f+1.25),M.printed],...cap(6.6,h,f+1.2,3.2,1.6,Q),[at(brick(1.6,1,2.9,.1,.08),-6.6,h+.55,f+4.6),M.chip],...[-7.7,-5.5].flatMap(x=>[-.95,.95].map(d=>[at(box(.8,.16,.4),x,h+.12,f+4.6+d),M.solder])),...bits([[-5.4,h,f+1.1,0,1],[-5.4,h,f-.7,0,0],[4.4,h,f-.9,0,0],[-2.9,h,f+5.8,0,0]]),...Array.from({length:8},(_,i)=>[at(rod(.32,1.6,8),(i-3.5)*2.54,h+.6,f-6.25),M.gold])]));}
 await rest();
 {const f=-44,h=15.1;cast(unit.driver,melt([[above(cad('driverboard',0,4,0),'driver',0,f),M.driver],[cad('driverbase',0,4,0),M.dark],[cad('driverpin',0,4,0),M.gold],[at(brick(8.4,1.2,5.4,.2,.12),-2.2,h+.7,f),M.chip],[above(facing(8.2,5.2,[1,0,0],[0,0,-1],-2.2,h+1.32,f),'tb',-2.2,f),M.driver],...Array.from({length:12},(_,i)=>[1,-1].map(d=>[at(box(.28,.5,1.1),-5.8+i*.65,h+.3,f+d*3.1),M.solder])).flat(),...cap(8.2,h,f-.4,5,2.4,Q),...bits([[4.15,h,f+2.35,Q,1],[4.15,h,f-2.35,Q,1]])]));}

 await rest();
 // Drive. The left side; the right side is the same shapes turned half way round. The motor lies straight on the plate, split into the pieces
 // it comes apart into: magnet, encoder board, end cap, rotor, can, gearbox and wheel.
 const fit=(name,squeeze)=>cad(name,0,-22,19.5,squeeze),small=g=>g.scale(1,17/22,17/22).translate(46.5,0,0).scale(11/17,1,1).translate(-44,0,0),side=(g,x)=>g.rotateY(Q).translate(x,0,0);
 const D={mount:fit('mount'),can:fit('can'),shaft:fit('shaft'),hub:fit('hub',small)},encoder=wrap(side(slab([[-6,-4.8],[6,-4.8],[6,12],[-6,12]],.6,1.2,.08),-9.8),'encoder',(x,h,z,n)=>[n>.3?.5-z/12:.5+z/12,(12-h)/16.8]);
 // A gear with real teeth, lying along the axle
 const cog=(r,w,n)=>{const s=new T.Shape();for(let i=0;i<n;i++)for(const [q,d] of [[.84,-.62],[1,-.26],[1,.26],[.84,.62]]){const a=(i+d/2)/n*Math.PI*2;s[i||d>-.6?'lineTo':'moveTo'](Math.cos(a)*r*q,Math.sin(a)*r*q);}s.closePath();const hole=new T.Path();hole.absarc(0,0,r*.2,0,7,true);s.holes.push(hole);return side(new T.ExtrudeGeometry(s,{depth:w,bevelEnabled:false,curveSegments:8}).translate(0,0,-w/2),0);};
 const plateOf=(x,w,h,d)=>[side(slab([[-d/2,-h/2],[d/2,-h/2],[d/2,h/2],[-d/2,h/2]],1.6,w,.12),x),M.brass],along=(r,l,x,h=0,z=0,n=20)=>at(rod(r,l,n),x,h,-z,0,0,Q);
 const tyre=spin([[12.4,-4.6],[13.1,-5.2],[13.9,-5.05],[14.3,-5.4],[15.2,-5.4],[16.1,-4.2],[16.1,4.2],[15.2,5.4],[14.3,5.4],[13.9,5.05],[13.1,5.2],[12.4,4.6],[12.4,-4.6]],64).rotateZ(Q).translate(-44,0,0),lugs=[];for(let i=0;i<14;i++)for(const s of [0,1]){const a=(i+s/2)/14*Math.PI*2;lugs.push([at(brick(5,1.8,4.5,.5,.2),-44+(s?2.65:-2.65),Math.cos(a)*16.15,Math.sin(a)*16.15,-a),M.tread]);}
 const ringLine=(r,x)=>{const p=[];for(let i=0;i<64;i++)for(const k of [i,i+1]){const a=k/64*Math.PI*2;p.push(x,Math.cos(a)*r,Math.sin(a)*r);}const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));return g;};
 // Only the lines on the outer face of the hub: two faces of lines behind each other read as a tangle once they turn
 const outside=g=>{const a=g.attributes.position.array,p=[];let far=0;for(let i=0;i<a.length;i+=3)far=Math.min(far,a[i]);for(let i=0;i<a.length;i+=6)if(a[i]<far+1.6&&a[i+3]<far+1.6)p.push(...a.slice(i,i+6));const o=new T.BufferGeometry();o.setAttribute('position',new T.Float32BufferAttribute(p,3));return o;};
 // Inside the can: iron core with three copper coils
 const core=[[along(1.1,15,-19.2),M.shaft]];for(let i=0;i<3;i++){const a=i*Math.PI*2/3,c=Math.cos(a),s=Math.sin(a);core.push([at(box(9,1.5,1.6),-19.5,c*2.1,-s*2.1,a),M.iron],[at(box(9,.9,5.2),-19.5,c*3.9,-s*3.9,a),M.iron]);for(let k=0;k<6;k++){const q=1.35+k*.38;core.push([at(brick(10.7-Math.abs(k-2.5)*.25,.36,3.15,.5,.12),-19.5,c*q,-s*q,a),M.copper]);}}core.push([along(2.1,2.2,-13.2),M.copper]);
 const kit={};for(const [name,make] of Object.entries({
  mount:()=>melt([[D.mount,M.mount],...[9.75,-9.75].map(z=>[at(head,-22.5,-3,z),M.steel])]),
  can:()=>melt([[D.can,M.can],...[4.95,-4.95].flatMap(h=>[-2.6,2.6].map(z=>[at(box(2.2,.14,1.1),-13.4,h,-z),M.cap]))]),
  cap:()=>melt([[side(slab([[-5.6,-4.6],[5.6,-4.6],[5.6,4.6],[-5.6,4.6]],3,1.5,.2),-11.35),M.cap],...[-3.6,3.6].map(z=>[at(box(2.6,2,.4),-9.9,3.2,-z),M.brass])]),
  board:()=>melt([[encoder,M.pcb],...Array.from({length:6},(_,i)=>[at(new T.SphereGeometry(.55,10,6),-9.85,10.8,(i-2.5)*1.64),M.solder]),
   // White six-pin socket, wires in from the top, and the two magnetic sensors that read the disc
   [at(box(.7,5,11.4),-8.3,9.3,0),M.plug],[at(box(3.8,.7,11.4),-6.8,7,0),M.plug],...[-5.5,5.5].map(z=>[at(brick(3.8,5,.7,.1,.08),-6.8,9.3,-z),M.plug]),[at(brick(2.5,4.4,9.8,.2,.12),-6.7,10,0),M.plug],...Array.from({length:6},(_,i)=>[at(box(.5,.5,.5),-5.4,10.6,(i-2.5)*1.64),M.solder]),...[-4.9,4.9].map(z=>[at(brick(1,2.9,1.5,.15,.1),-8.1,-.6,-z),M.chip])]),
  magnet:()=>melt([[spin([[0,-1.3],[3.6,-1.3],[4,-.9],[4,.9],[3.6,1.3],[2.2,1.3],[2,1],[0,1]],40).rotateZ(-Q).translate(-6.9,0,0),M.magnet],[along(.75,2.4,-6.6),M.shaft],[along(.42,.12,-5.6,0,2.9,12),M.white]]),
  rotor:()=>melt(core),
  // Open brass gearbox, as in the photo: three plates, two posts, a bush for the shaft
  box:()=>melt([plateOf(-28,.9,10,12),plateOf(-36,.9,10,12),[along(1.05,8,-31.5,3.6,-4.6),M.brass],[along(1.05,8,-31.5,-3.6,4.6),M.brass],[along(1.35,.5,-36.2,3.6,-4.6),M.steel],[along(1.35,.5,-36.2,-3.6,4.6),M.steel],[along(2,1.4,-36.6),M.brass],[along(.45,7.4,-31.6,0,2.5,10),M.shaft],[along(.45,7.4,-31.6,0,-2.3,10),M.shaft]]),
  shaft:()=>melt([[D.shaft,M.shaft],[along(1.2,6,-33.6),M.shaft]]),tyre:()=>melt([[tyre,M.rubber],[D.hub,M.hub]]),lugs:()=>melt(lugs),band:()=>melt([[new T.CylinderGeometry(17.03,17.03,10.3,72,1,true).rotateZ(Q).translate(-44,0,0),M.rubber]]),
  gears:()=>[[3.4,1.5,-34.3,0,20,1],[2.7,1.4,-32.5,2.5,16,-1.4],[2.7,1.4,-31,-2.3,16,1.9],[2.3,1.3,-29.6,2.5,14,-2.6]].map(([r,w,x,z,n,k])=>({g:melt([[cog(r,w,n),M.gear],[along(r*.42,w+.7,0),M.gear]]),x,z,k})),
 })){kit[name]=make();await rest();}
 // At speed the eye no longer sees single blocks and holes. A smooth band grows over the tread and a smeared disc covers the hub holes.
 D.hub.computeBoundingBox();const smear=document.createElement('canvas');{const w=smear.width=smear.height=256,c=smear.getContext('2d'),g=c.createConicGradient?c.createConicGradient(0,w/2,w/2):null;if(g)for(let i=0;i<=40;i++){const k=.5+.5*Math.cos(i/40*Math.PI*10),v=q=>Math.round(q*(.52+.2*k));g.addColorStop(i/40,'rgb('+v(238)+','+v(236)+','+v(230)+')');}c.fillStyle=g||'#96948f';c.fillRect(0,0,w,w);c.globalCompositeOperation='destination-in';const a=c.createRadialGradient(w/2,w/2,w*.15,w/2,w/2,w*.5);a.addColorStop(0,'#0000');a.addColorStop(.18,'#000');a.addColorStop(.86,'#000');a.addColorStop(1,'#0000');c.fillStyle=a;c.fillRect(0,0,w,w);}
 const smearArt=new T.CanvasTexture(smear);smearArt.colorSpace=T.SRGBColorSpace;const blur=solid('haze',{map:smearArt,transparent:true,opacity:0,depthWrite:false}),disc=new T.CircleGeometry(11,48).rotateY(-Q).translate(D.hub.boundingBox.min.x-.12,0,0);disc.userData.art=true;const discs=(()=>{const g=disc.toNonIndexed();g.userData.art=true;return melt([[g,look('#ffffff',.55,0)]]).inner;})();
 await rest();
 const hubLines=outside(D.hub.lines()),circles=[[17,-49.2],[17,-38.8],[12.4,-49.2],[12.4,-38.8]].map(q=>[ringLine(...q),wheelLine]),bodyLines=[[D.can.lines(),softLine],[D.mount.lines(),softLine]],sides={};
 for(const [name,u,turn] of [['left',unit.driveL,0],['right',unit.driveR,Math.PI]]){
  const g=new T.Group(),bit=k=>{const o=new T.Group();g.add(o);cast(o,kit[k]);return o;};g.position.set(0,LEVEL.axle,19.5);g.rotation.y=turn;u.add(g);
  const p={mount:bit('mount'),can:bit('can'),cap:bit('cap'),board:bit('board'),box:bit('box'),magnet:new T.Group(),rotor:new T.Group(),wheel:new T.Group()};g.add(p.magnet,p.rotor,p.wheel);trace(p.can,bodyLines);
  const motor=new T.Group(),turning=new T.Group(),roll=new T.Group();p.magnet.add(motor);p.rotor.add(turning);p.wheel.add(roll);cast(motor,kit.magnet);cast(turning,kit.rotor,false);turning.visible=false;
  cast(roll,kit.shaft);cast(roll,kit.tyre);const [blocks]=cast(roll,kit.lugs),[tread]=cast(roll,kit.band),haze=new T.Mesh(discs,blur);haze.renderOrder=3;roll.add(haze);trace(roll,[[hubLines,wheelLine]],hubInk);trace(roll,circles);
  const gears=kit.gears.map(({g:shape,x,z,k})=>{const o=new T.Group();o.position.set(x,0,z);cast(o,shape,false);p.box.add(o);return [o,k];});
  const heat={uLoad:{value:0},uSpin:{value:0},uX:U.x,uColor:{value:new T.Color(power).convertLinearToSRGB()}},hg=new T.CylinderGeometry(7.4,7.4,17,40,1,true).rotateZ(Q).translate(-19.2,0,0);
  const glow=new T.Mesh(hg,new T.ShaderMaterial({transparent:true,depthWrite:false,depthTest:false,blending:T.AdditiveBlending,uniforms:heat,vertexShader:'varying vec3 vN,vV,vP;void main(){vP=position;vN=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);vV=-p.xyz;gl_Position=projectionMatrix*p;}',
   fragmentShader:'uniform float uLoad,uSpin,uX;uniform vec3 uColor;varying vec3 vN,vV,vP;void main(){float f=max(dot(normalize(vN),normalize(vV)),0.),a=atan(vP.y,vP.z),band=.5+.5*sin(a*3.+uSpin),end=smoothstep(8.6,4.,abs(vP.x+19.2));gl_FragColor=vec4(uColor,f*f*end*(.10+uLoad*(.30+.34*band*band))*uX);}'}));glow.renderOrder=7;g.add(glow);xray.push(glow);
  sides[name]={heat,blocks,tread,haze,wheel:roll,motor,rotor:turning,gears,pieces:p,sign:turn?-1:1};
 }

 await rest();
 // Distance sensors: a board on a small upright, looking left, ahead and right. Nothing reaches past the plate.
 const eye=n=>cad(n,0,4,0),upright=slab([[-12,0],[12,0],[12,18],[-12,18]],2.5,2,.3).translate(0,12,-51),foot=lie(slab(rect(24,9,0,45.5),1,2,.3),12),face=wrap(eye('tofboard'),'tof',(x,h,z)=>[.5-x/20,(30.03-h)/12]),eyes={};
 const lens={stand:melt([[upright,M.blue],[foot,M.blue]]),screws:melt([[eye('tofscrew'),M.steel]]),
  board:melt([[face,M.printed],[eye('tofplug'),M.dark],[eye('tofpin'),M.gold],...Array.from({length:6},(_,i)=>[at(new T.SphereGeometry(.72,12,8),(i-2.5)*2.54,19.2,52.6),M.solder]),[at(slab(rect(4.9,2.5),.25,1.5,.12),0,25.78,52.55,0,Math.PI),M.lens],
   // The two windows of the VL53L1X: one sends the light, one catches it
   ...[-1.18,1.18].flatMap(x=>[[at(box(1.75,1.85,.1),x,25.78,54.08),M.dark],[at(box(1.42,1.5,.1),x,25.78,54.13),M.window]]),[at(rod(.17,.1,10),-2.15,26.65,54.07,Q),M.white]])};
 for(const [name,x,z,turn] of [['eyeF',0,9,0],['eyeL',22,-13,Q],['eyeR',-22,-13,-Q]]){
  const g=new T.Group();g.position.set(x,0,z);g.rotation.y=turn;unit[name].add(g);const p=eyes[name]={};for(const k in lens){p[k]=new T.Group();g.add(p[k]);cast(p[k],lens[k]);}trace(p.stand,[[edges(upright),plateLine],[edges(foot),plateLine]]);
 }

 await rest();
 // Wires, tidied into two bundles: sensors and power through the front slot, motors through the back slot. Each is a real cable in the normal view
 // and a lit path in the x-ray view, always from sender to receiver. "inside" is the part on the circuit board, only drawn in the x-ray view.
 // The two units a cable joins come first, so it can stretch between them when the robot comes apart.
 const F=SF+12.7,B=SF-12.7,chip=[EX-10.2,SF,67.6];
 const up=x=>[[x,41.5,43],[x,40,50],[x,33,54],[x,25,54.2],[x,17.5,54.2]],inFront=(x,i)=>[[x,12,53],[pin(i),F+2,53],[pin(i),F,57],[pin(i),F-1.5,65.6],chip];
 const back=x=>[[x,-47.6,43],[x,-47.6,50],[x,-45,54],[x,-41,54.2],[x,-37.5,54.2]],inBack=(x,i)=>[[x,-32,53],[pin(i),B-2,53],[pin(i),B,57],[pin(i),B+1.5,65.6],chip];
 const routes=[
  ['pack','deck','power','bat','#c9252b',[[-43,17.5,53],[-43,22,52],[-39,27,49.5],[-34,28,48.7],[-20,28,48.7],[-6,28,47.6],[6,27.5,47.6],[13,26,48]]],
  ['pack','driver','power','bat','#24262a',[[-47.4,17.5,53],[-47.4,24,52],[-42,30.4,49.5],[-34,30.6,48.7],[-20,30.6,48.7],[-6,30.6,47.6],[4,31.4,47.6],[10,36,48.2],[11.2,41,44],[11.2,37,34],[12.6,28,27],[14,20,18],[12.8,8,13.6],[12.4,-3,13.6],[4,-8.6,13.6],[0,-14,13.6],[0,-29,13.6],[5,-34.4,16],[8.7,-36,20]]],
  ['deck','reg','power','reg','#c9252b',[[17,31.5,47.6],[15.6,36.5,48.2],[14.6,41,44],[14.6,39,33],[13.6,34,22],[11.6,28.5,16.4],[10,26.7,15.4]]],
  ['reg','brain','power','reg','#c9252b',[[-10,26.7,15.4],[-6,32.5,20],[4,38,32],...up(7)],inFront(7,14).slice(0,3)],
  ['driver','driveL','power','left','#c9252b',[[-8.6,-36,20],[-8.6,-32.4,27],[-7.6,-28,32.6],[-6.8,-24,32],[-6.7,-23.6,28.6]]],['driver','driveR','power','right','#c9252b',[[8.6,-36.4,21],[8.6,-32.4,27],[7.6,-28,32.6],[6.8,-24,32],[6.7,-23.6,28.6]]],
  ['brain','driver','command','left','#3b6fd6',[...back(-3).reverse(),[-4,-48.6,34],[-5.4,-50.6,27],[-5.4,-51.8,21]],inBack(-3,7).reverse()],
  ['brain','driver','command','right','#e07b2a',[...back(1.4).reverse(),[1.6,-48.6,34],[2.2,-50.6,27],[2.2,-51.8,21]],inBack(1.4,10).reverse()],
  // Encoder wires in the colours of the motor's own lead: A is green, B is yellow
  ['driveL','brain','wheel','leftA','#2e9e57',[[-6.7,-18.7,28.6],[-6.9,-19.6,32.4],[-10,-33,34.6],[-12.6,-44,37],...back(-13)],inBack(-13,3)],['driveL','brain','wheel','leftB','#e0c21f',[[-6.7,-20.3,28.6],[-7.3,-21.6,33.4],[-12,-34,35.8],[-16,-44,37.6],...back(-16.4)],inBack(-16.4,4)],
  ['driveR','brain','wheel','rightA','#2e9e57',[[6.7,-20.3,28.6],[6.9,-21.2,32.4],[10,-33,34.6],[12.6,-44,37],...back(13)],inBack(13,5)],['driveR','brain','wheel','rightB','#e0c21f',[[6.7,-18.7,28.6],[7.3,-20,33.4],[12,-34,35.8],[16,-44,37.6],...back(16.4)],inBack(16.4,6)],
  ['eyeL','brain','sensor','left','#7d53b8',[[-17.6,13,19.2],[-13,13.6,20.4],[-11,20,23.6],[-10.4,32,30],...up(-10.4)],inFront(-10.4,4)],
  ['eyeF','brain','sensor','front','#e9e9e4',[[0,30.6,19.2],[-2,28.4,21.5],[-5.4,31,29],...up(-6.2)],inFront(-6.2,4)],
  ['eyeR','brain','sensor','right','#7d53b8',[[17.6,13,19.2],[13,13.6,20.4],[9,20,23.6],[2,33,31],...up(-2)],inFront(-2,4)],
  ['gyro','brain','sensor','gyro','#3b6fd6',[[2.4,-4.4,18.6],[3,-2.6,24],[3.4,16,27],[2.8,33,33.6],...up(2.2)],inFront(2.2,1)],
 ];
 // Where each point of a cable belongs while the robot comes apart: its first unit, the slot in the upper plate it runs through, its last unit
 const HIGH=['pack','deck','brain'],follow=(curve,from,to)=>{const stops=[[from,0]],n=120,p=Array.from({length:n+1},(_,i)=>curve.getPointAt(i/n));if(from==='pack')stops.push(['deck',p.findIndex(q=>q.x>-33)/n]);if(HIGH.includes(from)!==HIGH.includes(to)){const i=p.findIndex((q,i)=>i&&(q.y>44)!==(p[i-1].y>44))/n;stops.push(['deck',i-.03],['deck',i+.03]);}stops.push([to,1]);return u=>{let i=1;while(i<stops.length-1&&u>stops[i][1])i++;const [a,s]=stops[i-1],[b,e]=stops[i];return [UNITS.indexOf(a),UNITS.indexOf(b),e>s?(u-s)/(e-s):1];};};
 const wires=[],tubes=[],paths=[],halo=[],live=[],run=pts=>new T.CatmullRomCurve3(pts.map(p=>C(...p)),false,'centripetal'),steps=c=>Math.max(16,Math.round(c.getLength()/2)),mark=(g,values)=>{const n=g.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++)a.set(values(g.attributes.uv.array[i*2]),i*3);return a;};
 for(const [from,to,kind,id,color,cable,inside=[]] of routes){await rest();
  const real=run(cable),t=flatten(new T.TubeGeometry(real,steps(real),.62,8));tubes.push([t,S(color,.42,0,{rim:HUE[kind],low:.12}),mark(t,follow(real,from,to))]);
  const curve=run(kind==='command'?[...inside,...cable]:[...cable,...inside]),n=steps(curve),repeat=Math.max(1,Math.round(curve.getLength()/(kind==='wheel'?15:26))),square=kind==='wheel'||kind==='command'?1:0,rgb=[...hex(HUE[kind]),255];
  for(const [list,r,sides_] of [[paths,.72,8],[halo,2.7,10]]){const g=flatten(new T.TubeGeometry(curve,n,r,sides_));list.push([g,rgb,mark(g,u=>[wires.length,u*repeat,square])]);}
  const u=new T.Vector4(0,.4,0,0);live.push(u);wires.push({kind,id,u}); // phase, length of a pulse, brightness, shift
 }
 await rest();
 const join=(list,fill)=>{const n=list.reduce((a,[g])=>a+g.attributes.position.count,0),g=new T.BufferGeometry(),L=new Float32Array(n*3);let o=0;for(const [,,a] of list){L.set(a,o);o+=a.length;}fill(g,n);return [g,new T.BufferAttribute(L,3)];};
 const [cg,link]=join(tubes,()=>{}),cable=melt(tubes).shell;cable.setAttribute('aLink',link);cg.dispose();const cableSkin=solid('cable'),cables=new T.Mesh(cable,cableSkin);cables.castShadow=cables.receiveShadow=true;cables.frustumCulled=false;root.add(cables);shells.push(cableSkin);
 const lit=(list,isHalo)=>{const [g,a]=join(list,(g,n)=>{const P=new Float32Array(n*3),N=new Float32Array(n*3),A=new Uint8Array(n*4);let o=0;for(const [q,rgb] of list){P.set(q.attributes.position.array,o*3);N.set(q.attributes.normal.array,o*3);for(let i=0;i<q.attributes.position.count;i++)A.set(rgb,(o+i)*4);o+=q.attributes.position.count;}g.setAttribute('position',new T.BufferAttribute(P,3));g.setAttribute('normal',new T.BufferAttribute(N,3));g.setAttribute('aTint',new T.BufferAttribute(A,4,true));});g.setAttribute('aWire',a);
  const m=new T.Mesh(g,new T.ShaderMaterial({transparent:true,depthWrite:false,depthTest:!isHalo,blending:isHalo?T.AdditiveBlending:T.NormalBlending,uniforms:{uWire:{value:live},uX:U.x},defines:isHalo?{HALO:1}:{},
   vertexShader:'uniform vec4 uWire['+routes.length+'];attribute vec4 aTint;attribute vec3 aWire;varying vec4 vWire;varying vec3 vN,vV,vC;varying vec2 vS;void main(){vWire=uWire[int(aWire.x+.5)];vS=aWire.yz;vC=aTint.rgb;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-p.xyz;gl_Position=projectionMatrix*p;}',
   fragmentShader:'uniform float uX;varying vec4 vWire;varying vec3 vN,vV,vC;varying vec2 vS;void main(){float s=fract(vS.x-vWire.x+vWire.w),w=1.-vWire.y,comet=smoothstep(w,1.,s)*smoothstep(1.,.93,s),block=smoothstep(w-.08,w+.04,s)*smoothstep(1.,.92,s),p=mix(comet,block,vS.y)*vWire.z;float f=abs(dot(normalize(vN),normalize(vV)));\n#ifdef HALO\ngl_FragColor=vec4(vC,p*f*f*f*.34*uX);\n#else\ngl_FragColor=vec4(mix(vC*.5,mix(vC,vec3(1.),.22),p),mix(.3,1.,p)*uX);\n#endif\n}'}));m.renderOrder=isHalo?9:8;m.frustumCulled=false;root.add(m);xray.push(m);return m;};
 lit(paths,false);const halos=[lit(halo,true)];
 await rest();
 // Gyro ring: it keeps pointing the same way in the maze while the robot turns under it
 const ring=new T.Group(),round=[new T.TorusGeometry(14,.26,8,72).rotateX(Q),new T.ConeGeometry(1.8,4.4,3).rotateX(-Q).scale(1,.3,1).translate(0,0,-17)];for(let i=0;i<12;i++){const a=i*Math.PI/6,r=i%3?13:12.2;round.push(box(.45,.45,i%3?1.4:3).rotateY(-a).translate(Math.sin(a)*r,0,-Math.cos(a)*r));}
 const ringMat=new T.MeshBasicMaterial({color:new T.Color(sensor).convertLinearToSRGB(),transparent:true,opacity:0,depthTest:false,depthWrite:false}),ringMesh=new T.Mesh(melt(round.map(g=>[g,M.dark])).inner,ringMat);ringMesh.renderOrder=10;ring.position.copy(C(0,1.4,24));ring.add(ringMesh);root.add(ring);xray.push(ring);

 // Take the robot apart. open: 0 whole, 1 all units apart. dive: 0 to 1, the chosen unit comes apart as well and the others leave the picture.
 const LATE={brain:0,pack:.05,deck:.1,eyeF:.16,eyeL:.2,eyeR:.2,gyro:.2,reg:.24,driver:.24,driveL:.26,driveR:.26,base:.1},move=(open=0,dive=0,part='',far=1)=>{
  // M6 keeps the two complete drives, then brings their wheels back onto the original axles.
  // All original single-part and whole-robot paths keep their existing motion.
  const pair=part==='drivePair',isDrive=n=>n==='driveL'||n==='driveR',join=pair?ease(dive):0;
  UNITS.forEach((n,i)=>{const [x,h,f,fx,fh,ff]=APART[n],e=ease((open*1.3-LATE[n])/1.04),keep=n===part||(pair&&isDrive(n)),d=keep?0:dive*dive*(3-2*dive)*far,k=pair&&isDrive(n)?1-join:1,v=U.move.value[i].set(x*e*k+fx*d,h*e+fh*d,-(f*e+ff*d));unit[n].position.copy(v);});
  for(const [name,u] of [['left','driveL'],['right','driveR']]){const p=sides[name].pieces,e=ease((open*1.3-LATE[u]-.1)/1.04),d=u===part?ease(dive*1.15):0;p.wheel.position.x=-15*e*(1-join)-46*d;p.box.position.x=-32*d;p.can.position.x=-17*d;p.cap.position.x=7*d;p.rotor.position.x=1.5*d;p.board.position.x=15*d;p.magnet.position.x=26*d;p.mount.position.y=-170*d*d*far;sides[name].rotor.visible=U.x.value>.01||d>.01;if(u===part)unit[u].position.y+=26*d;}
  for(const n of ['eyeF','eyeL','eyeR']){const p=eyes[n],d=n===part?ease(dive*1.15):0;p.stand.position.set(0,0,16*d);p.board.position.z=-3*d;p.screws.position.z=-9*d;if(n===part)unit[n].position.y+=10*d;}
  U.packed.value=1-Math.min(1,open*2.2);U.thin.value=ease(dive*2.4);cables.visible=dive<.45;cables.castShadow=open<.01;
 };
 move();
 return {root,M,skin,shells,blur,hubInk,xray,sides,eyes,unit,wires,halos,ring,ringMat,charge,cables,move,C};
}
