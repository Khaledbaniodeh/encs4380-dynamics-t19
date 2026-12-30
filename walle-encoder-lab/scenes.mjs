// Moving drawings on the milestone page. They explain each task; nothing here talks to the robot or decides its moves.
import {practice4} from './maze-runs.mjs?v=9';
import {entrance} from './robot/open.mjs?v=2';
import {Robot} from './robot/view.mjs?v=7';
const TAU=Math.PI*2,DX=[0,1,0,-1],DY=[1,0,-1,0],clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),f=v=>v.toFixed(1);
const edge=(x,y,d)=>d===0?'h'+x+','+(y+1):d===2?'h'+x+','+y:d===1?'v'+(x+1)+','+y:'v'+x+','+y;
const PACE=[{F:.36,T:.21},{F:.25,T:.17},{F:.16,T:.13}];

// Turns a recorded run into times: where the robot is, which walls it has seen, which numbers it shows.
export function plan(run){
 const H=(run.rows.length-1)/2,W=(run.rows[0].length-1)/4,[gx0,gy0,gx1,gy1]=run.goal,goal=(x,y)=>x>=gx0&&x<=gx1&&y>=gy0&&y<=gy1;
 const wall=(x,y,d)=>{const r=(H-1-y)*2+1,c=x*4+2;return d===0?run.rows[r-1][c]==='-':d===2?run.rows[r+1][c]==='-':run.rows[r][c+(d===1?2:-2)]==='|';};
 const segs=[],numbers=[],starts=[0],moves=[0,0,0],seen=new Map();let t=0,x=0,y=0,h=0,deg=0,phase=0,cell=0;
 const see=()=>{for(const d of [3,0,1].map(q=>(h+q)%4))if(wall(x,y,d)&&!seen.has(edge(x,y,d)))seen.set(edge(x,y,d),t);if(run.numbers[cell])numbers.push({t,text:run.numbers[cell]});cell++;};
 const push=(dt,o)=>{segs.push({t,end:t+dt,x,y,deg,phase,n:moves[phase],...o});t+=dt;};
 for(let i=0;i<W;i++){seen.set(edge(i,0,2),0);seen.set(edge(i,H-1,0),0);}for(let j=0;j<H;j++){seen.set(edge(0,j,3),0);seen.set(edge(W-1,j,1),0);}
 see();
 for(const a of run.acts){
  if(a==='F'){push(PACE[phase].F,{dx:DX[h],dy:DY[h]});x+=DX[h];y+=DY[h];moves[phase]++;if(!goal(x,y)||phase<2)see();}
  else{const q=a==='R'?1:-1;push(PACE[phase].T,{dq:q*90});h=(h+q+4)%4;deg+=q*90;}
  if(a==='F'&&(phase===0&&goal(x,y)||phase===1&&!x&&!y)){push(1,{rest:true});phase++;starts.push(t);}
 }
 push(3,{rest:true,done:true});
 return {W,H,wall,goal,segs,numbers,starts,moves,seen,end:t};
}
export function at(p,t){
 let lo=0,hi=p.segs.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(p.segs[m].t<=t)lo=m;else hi=m-1;}
 const s=p.segs[lo],k=clamp((t-s.t)/(s.end-s.t),0,1);
 return {i:lo,phase:s.phase,x:s.x+(s.dx||0)*k,y:s.y+(s.dy||0)*k,deg:s.deg+(s.dq||0)*k,turning:!!s.dq,rest:!!s.rest,done:!!s.done,n:s.n+(s.dx||s.dy?k>=1?1:0:0)};
}
const PHASE=['Explore','Return','Race'];
class Maze {
 constructor(box,run,{cell,w,h,ox=0,oy=0,size}){
  this.box=box;this.p=plan(run);this.t=0;this.cell=cell;const {W,H,seen,goal}=this.p,X=this.X=x=>ox+(x+.5)*cell,Y=this.Y=y=>oy+(H-y-.5)*cell,th=cell*12/182;
  let o='<rect x="'+(ox-th/2)+'" y="'+(oy-th/2)+'" width="'+(W*cell+th)+'" height="'+(H*cell+th)+'" fill="#04060a"/>',lines='';
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)o+=(goal(x,y)?'<rect x="'+(X(x)-cell/2)+'" y="'+(Y(y)-cell/2)+'" width="'+cell+'" height="'+cell+'" fill="#8fe3b0" opacity=".17"/>':'')+'<text class="num" x="'+X(x)+'" y="'+(Y(y)+size*.36)+'" style="font-size:'+size+'px"></text>';
  const done=new Set();for(let y=0;y<H;y++)for(let x=0;x<W;x++)for(let d=0;d<4;d++){const k=edge(x,y,d);if(!this.p.wall(x,y,d)||done.has(k))continue;done.add(k);const cx=X(x)+DX[d]*cell/2,cy=Y(y)-DY[d]*cell/2,hz=d%2===0?1:0;lines+='<path class="mw" data-at="'+(seen.get(k)??1e9)+'" d="M'+(cx-hz*cell/2)+' '+(cy-(1-hz)*cell/2)+(hz?'h':'v')+cell+'"/>';}
  let posts='';for(let i=0;i<=W;i++)for(let j=0;j<=H;j++)posts+='<rect x="'+(ox+i*cell-th*.6)+'" y="'+(oy+j*cell-th*.6)+'" width="'+th*1.2+'" height="'+th*1.2+'"/>';
  const r=cell*120/182;
  box.querySelector('svg').innerHTML=o+'<g stroke-width="'+th+'">'+lines+'</g><g fill="#e9dcdc">'+posts+'</g>'+[0,1,2].map(i=>'<path class="trail t'+i+'" stroke-width="'+(i===2?th*1.25:th*.8)+'"/>').join('')+'<path class="rays" stroke-width="'+th*.6+'"/><g class="bot"><use href="#walle" x="'+-r/2+'" y="'+-r/2+'" width="'+r+'" height="'+r+'"/></g>';
  const all=q=>[...box.querySelectorAll(q)];this.nums=all('.num');this.walls=all('.mw').map(el=>({el,t:+el.dataset.at,on:null}));this.trails=all('.trail');this.rays=box.querySelector('.rays');this.bot=box.querySelector('.bot');this.out=box.querySelector('.readout');
  this.tabs=all('[data-phase]');for(const b of this.tabs)b.onclick=()=>{this.t=this.p.starts[+b.dataset.phase];this.once=true;this.draw();};
  this.draw();
 }
 tick(dt){this.t+=dt;if(this.t>=this.p.end){this.t=this.once?this.p.end-.01:0;this.once=false;}this.draw();}
 draw(){
  const {p,t,X,Y,cell}=this,s=at(p,t);this.bot.setAttribute('transform','translate('+f(X(s.x))+' '+f(Y(s.y))+') rotate('+f(s.deg-90)+')');
  for(const w of this.walls)if(w.on!==(w.t<=t)){w.on=w.t<=t;w.el.classList.toggle('on',w.on);}
  let i=p.numbers.length-1;while(i&&p.numbers[i].t>t)i--;if(i!==this.shown){this.shown=i;const v=p.numbers[i].text;this.nums.forEach((el,j)=>{el.textContent=v[j]==='.'?'?':parseInt(v[j],36);});}
  for(let q=0;q<3;q++){let d='';if(q===s.phase||q===0&&s.phase===1){let from=p.segs.findIndex(g=>g.phase===q);const to=q===s.phase?s.i:p.segs.findIndex(g=>g.phase===q+1)-1;d='M'+f(X(p.segs[from].x))+' '+f(Y(p.segs[from].y));for(let j=from;j<=to;j++){const g=p.segs[j];if(g.dx||g.dy)d+=j===s.i?'L'+f(X(s.x))+' '+f(Y(s.y)):'L'+f(X(g.x+g.dx))+' '+f(Y(g.y+g.dy));}}this.trails[q].setAttribute('d',d);this.trails[q].classList.toggle('old',q!==s.phase);}
  // Three beams, one per real sensor: they end at the first wall, or fade out where a side is open.
  let rays='';if(!s.turning){const h=((Math.round(s.deg/90)%4)+4)%4,cx=Math.round(s.x),cy=Math.round(s.y),along=(s.x-cx)*DX[h]+(s.y-cy)*DY[h];for(const [q,max] of [[3,0],[0,2],[1,0]]){const d=(h+q)%4;let k=0;while(k<max&&!p.wall(cx+DX[d]*k,cy+DY[d]*k,d))k++;if(!p.wall(cx+DX[d]*k,cy+DY[d]*k,d))continue;const a=.32,b=k+.46-(q?0:along);if(b>a)rays+='M'+f(X(s.x+DX[d]*a))+' '+f(Y(s.y+DY[d]*a))+'L'+f(X(s.x+DX[d]*b))+' '+f(Y(s.y+DY[d]*b));}}this.rays.setAttribute('d',rays);
  for(const [j,b] of this.tabs.entries())if(b.classList.contains('active')!==(j===s.phase)){b.classList.toggle('active',j===s.phase);b.setAttribute('aria-pressed',String(j===s.phase));}
  const n=s.n,total=p.moves[s.phase],text=s.done?'Goal in '+p.moves[2]+' moves, '+p.moves[0]+' the first time':s.rest?s.phase?'Back at the start':'Goal found after '+n+' moves':[n+(n===1?' move':' moves')+', mapping walls','Going home, '+n+' of '+total,'Shortest known way, '+n+' of '+total][s.phase];if(text!==this.text){this.text=text;this.out.textContent=text;}
 }
}

// Pointer position in the drawing's own units.
const local=(svg,e)=>{const m=svg.getScreenCTM();return [(e.clientX-m.e)/m.a,(e.clientY-m.f)/m.d];};
const drag=(el,svg,down,move,up)=>{el.addEventListener('pointerdown',e=>{el.setPointerCapture(e.pointerId);down(...local(svg,e));e.preventDefault();el.focus({preventScroll:true});});el.addEventListener('pointermove',e=>{if(el.hasPointerCapture(e.pointerId))move(...local(svg,e));});el.addEventListener('lostpointercapture',up);};

// M4: one 180 mm cell by counting pulses. A leads B going forward; the order flips going back.
export const TICKS=19.6422,PER_MM=1/21.5;
export const levels=turns=>{const m=v=>((v%1)+1)%1;return [m(turns)<.5,m(turns-.25)<.5];};
class Wheel {
 constructor(box){
  this.box=box;this.mm=0;this.dir=1;this.hold=0;this.v=0;const svg=box.querySelector('svg');this.hist=Array(157).fill(.75);
  svg.innerHTML='<g transform="translate(76 90)"><g class="grab" tabindex="0" role="slider" aria-label="Wheel, distance rolled in millimetres" aria-valuemin="0" aria-valuemax="180"><circle r="60" fill="#0a0c10" stroke="#5a6672" stroke-width="2"/><g class="spin"><circle r="53" fill="none" stroke="#3b4550" stroke-width="11" stroke-dasharray="5 5.41"/><circle r="39" fill="#f0f1ef"/>'+[0,60,120,180,240,300].map((a,i)=>'<path d="M0 -13V-33" transform="rotate('+a+')" stroke="'+(i?'#0e161f':'#2a48d0')+'" stroke-width="9" stroke-linecap="round"/>').join('')+'<circle r="9" fill="#d9b45b"/></g></g></g>'
   +'<text x="152" y="27">A</text><text x="152" y="77">B</text><path class="wa"/><path class="wb"/><path d="M160 152H306M160 146V158M306 146V158" stroke="#a5b3c2" stroke-width="1.5"/><path class="done" stroke="#8fe3b0" stroke-width="5"/><path class="mark" d="M0 141L-6 131H6Z" fill="#f0f1ef"/><text x="160" y="174" text-anchor="middle">0</text><text x="306" y="174" text-anchor="end">180 mm, one cell</text>';
  const q=s=>box.querySelector(s);[this.spin,this.wa,this.wb,this.done,this.mark,this.out,this.grab]=['.spin','.wa','.wb','.done','.mark','.readout','.grab'].map(q);
  const angle=(x,y)=>Math.atan2(y-90,x-76);let last=0;drag(this.grab,svg,(x,y)=>{last=angle(x,y);this.hold=1e9;},(x,y)=>{const a=angle(x,y);let d=a-last;if(d>Math.PI)d-=TAU;if(d<-Math.PI)d+=TAU;last=a;this.turn(d/PER_MM);},()=>{this.hold=2.5;});
  this.grab.onkeydown=e=>{const k={ArrowRight:3,ArrowUp:3,ArrowLeft:-3,ArrowDown:-3}[e.key];if(k){e.preventDefault();this.hold=2.5;this.turn(k);}};
  this.draw();
 }
 // Every small step is added to the scope, so a hand-turned wheel draws true edges too.
 turn(d){const next=clamp(this.mm+d,0,180);d=next-this.mm;if(d)this.last=d>0?1:-1;const steps=Math.max(1,Math.ceil(Math.abs(d)/1.2));for(let i=0;i<steps;i++){this.mm+=d/steps;if(this.hold>1)this.scope();}this.draw();}
 scope(){this.hist.push(.75+this.mm*PER_MM/TAU*6);this.hist.shift();}
 tick(dt){
  if(this.hold>0){this.hold-=dt;return;}
  const left=this.dir>0?180-this.mm:this.mm;this.v=Math.min(this.v+90*dt,46,left*2+5);this.turn(this.dir*this.v*dt);this.scoped=(this.scoped||0)+dt;while(this.scoped>.026){this.scoped-=.026;this.scope();}
  if(left<.15){this.mm=this.dir>0?180:0;this.v=0;this.hold=this.dir>0?1.6:1;this.dir*=-1;}
 }
 draw(){
  const wave=(ch,y)=>{let d='',old;this.hist.forEach((v,i)=>{const on=levels(v)[ch],Y=on?y:y+24,X=150+i;d+=i?on===old?'':'H'+X+'V'+Y:'M150 '+Y;old=on;});return d+'H306';};
  this.spin.setAttribute('transform','rotate('+f(this.mm*PER_MM*360/TAU)+')');this.wa.setAttribute('d',wave(0,34));this.wb.setAttribute('d',wave(1,84));
  const x=160+this.mm/180*146;this.mark.setAttribute('transform','translate('+f(x)+' 0)');this.done.setAttribute('d','M160 152H'+f(x));this.grab.setAttribute('aria-valuenow',Math.round(this.mm));
  this.out.textContent=Math.round(this.mm*TICKS).toLocaleString('en-US')+' ticks, '+Math.round(this.mm)+' mm'+(this.last<0?', B leads: backward':this.last?', A leads: forward':'');
 }
}

// M5: the same five cells, first without steering, then with it. The curve below shows the distance from the centre line.
export const SPAN=6*182,CLEAR=(168-110)/2;
export const reach=slope=>CLEAR-55*(Math.cos(slope)+Math.sin(Math.abs(slope))-1);
class Corridor {
 constructor(box){
  this.box=box;const svg=box.querySelector('svg'),S=this.S=308/SPAN;let o='<g transform="translate(6 58) scale('+S+')"><rect y="-84" width="'+SPAN+'" height="168" fill="#04060a"/>';for(let i=1;i<6;i++)o+='<path d="M'+i*182+' -84V84" stroke="#293747" stroke-width="4" stroke-dasharray="12 14"/>';
  o+='<path d="M0 0H'+SPAN+'" stroke="#42586b" stroke-width="4" stroke-dasharray="6 22"/><path d="M1001 -84V84" stroke="#8fe3b0" stroke-width="9"/><path class="side" data-side="1" d="M0 -91H'+SPAN+'"/><path class="side" data-side="-1" d="M0 91H'+SPAN+'"/><path class="rays" stroke-width="7"/><g class="bot"><use href="#walle" x="-60" y="-60" width="120" height="120"/></g></g>'
   +'<text x="32" y="25" text-anchor="middle">Start</text><text x="288" y="25" text-anchor="middle">910 mm</text><rect x="6" y="137" width="308" height="18" fill="#8fe3b0" opacity=".13"/><path d="M6 146H314" stroke="#5a6b7a" stroke-dasharray="3 4"/><text x="6" y="108">Distance from the centre line</text><path class="cv off"/><path class="cv on"/><circle class="dot" r="4"/>';
  svg.innerHTML=o;const q=s=>box.querySelector(s);[this.bot,this.rays,this.dot,this.out]=['.bot','.rays','.dot','.readout'].map(q);this.cv={off:q('.cv.off'),on:q('.cv.on')};this.pts={off:[],on:[]};this.sides=[...box.querySelectorAll('.side')];this.tabs=[...box.querySelectorAll('[data-mode]')];
  for(const b of this.tabs)b.onclick=()=>{this.keep=true;this.once=true;this.reset(b.dataset.mode);};
  q('[data-push]').onclick=()=>this.shove(Math.random()<.5?1:-1);svg.addEventListener('pointerdown',e=>{const [,y]=local(svg,e);if(y<90)this.shove(y>58-this.y*this.S?1:-1);});
  this.reset('off');
 }
 reset(mode){this.mode=mode;this.s=this.y=this.a=this.v=this.push=this.rest=0;this.hit=0;this.pts[mode]=[];for(const b of this.tabs){b.classList.toggle('active',b.dataset.mode===mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode));}this.draw();}
 shove(side){if(this.rest)this.reset(this.mode);this.once=true;this.push=side*21;}
 tick(dt){
  if(this.rest>0){this.rest-=dt;if(this.rest<=0){this.once=false;if(this.paused)this.rest=.01;else this.reset(this.keep?this.mode:this.mode==='off'?'on':'off');}return;}
  const left=910-this.s;this.v=Math.min(this.v+230*dt,185,left*1.9+6);const ds=Math.min(left,this.v*dt),n=Math.max(1,Math.ceil(ds));
  for(let i=0;i<n;i++){const d=ds/n;if(this.mode==='on')this.a+=(-this.y/2025-this.a*2/45+1.3e-4)*d;else this.a+=1.3e-4*d;this.y+=this.a*d;}
  const p=clamp(this.push,-150*dt,150*dt);this.push-=p;this.y+=p;this.s+=ds;
  const lim=reach(this.a);if(Math.abs(this.y)>=lim){this.y=Math.sign(this.y)*lim;this.hit=Math.sign(this.y);if(this.mode==='off'){this.rest=1.8;this.note='Touched the wall after '+Math.round(this.s)+' mm';}}else this.hit=0;
  this.pts[this.mode].push([this.s,this.y]);if(!this.rest&&left<.4){this.rest=2.2;this.note=Math.abs(this.y)<5?'Stopped on the 910 mm mark, centred':'Reached 910 mm, off centre';}
  this.draw();
 }
 draw(){
  const {s,y,a}=this,x=s+91;this.bot.setAttribute('transform','translate('+f(x)+' '+f(-y)+') rotate('+f(-a*180/Math.PI)+')');this.bot.classList.toggle('hit',!!this.hit);this.rays.setAttribute('d','M'+f(x+37)+' '+f(-y-50)+'V-86M'+f(x+37)+' '+f(-y+50)+'V86');for(const el of this.sides)el.classList.toggle('hit',+el.dataset.side===this.hit);
  for(const m of ['off','on'])this.cv[m].setAttribute('d',this.pts[m].length?'M'+this.pts[m].filter((_,i,l)=>i%3===0||i===l.length-1).map(([d,v])=>f(6+(d+91)*this.S)+' '+f(146-v*1.15)).join('L'):'');
  this.dot.setAttribute('cx',f(6+x*this.S));this.dot.setAttribute('cy',f(146-y*1.15));this.dot.setAttribute('class','dot '+this.mode);
  const text=this.rest?this.note:this.mode==='off'?'Equal power, so it drifts':Math.abs(y)>4?'Steering back to the centre':'Steering keeps it centred';if(text!==this.text)this.out.textContent=this.text=text;
 }
}

// M6: laps of a 2x2 block with right turns only, the way the pass test counts them.
export const offBy=deg=>{const q=((deg%90)+90)%90;return q>45?q-90:q;};
const LOOP=[[0,0],[0,1],[1,1],[1,0]];
class Turns {
 constructor(box){
  this.box=box;this.t=0;this.hand=null;const svg=box.querySelector('svg'),C=80,X=this.X=x=>54+x*C,Y=this.Y=y=>135-y*C;
  const arc=(r,a,b)=>{const p=d=>f(r*Math.sin(d*Math.PI/180))+' '+f(-r*Math.cos(d*Math.PI/180));return 'M'+p(a)+'A'+r+' '+r+' 0 '+(Math.abs(b-a)>180?1:0)+' '+(b>a?1:0)+' '+p(b);};this.arc=arc;
  svg.innerHTML='<rect x="14" y="15" width="160" height="160" fill="#04060a"/><path d="M14 15H174V175H14Z" class="mw on" stroke-width="5.3" fill="none"/><path d="M94 50V15M59 95H14M129 95H174M94 140V175" stroke="#293747" stroke-dasharray="4 5"/><rect x="90.500" y="91.500" width="7" height="7" fill="#e9dcdc"/><path class="trail t0" stroke-width="3"/><path class="turnarc" fill="none" stroke="#ffb067" stroke-width="3"/><g class="bot"><use href="#walle" x="-26.4" y="-26.4" width="52.800" height="52.800"/></g>'
   +'<g transform="translate(248 82)"><g class="grab" tabindex="0" role="slider" aria-label="Robot heading in degrees" aria-valuemin="0" aria-valuemax="359"><circle r="58" fill="#0a0f15" stroke="#42586b" stroke-width="2"/>'+[0,90,180,270].map(a=>'<path d="M0 0L'+arc(56,a-5,a+5).slice(1)+'Z" fill="#8fe3b0" opacity="'+(a?.2:.42)+'"/>').join('')+'<path class="sweep" fill="none" stroke="#ffb067" stroke-width="6"/><g class="needle"><path d="M0 14V-44" stroke="#f0f1ef" stroke-width="4" stroke-linecap="round"/><path d="M0 -54L-8 -38H8Z" fill="#f0f1ef"/></g><circle r="6" fill="#d9b45b"/></g></g><text class="count" x="248" y="168" text-anchor="middle"></text>';
  const q=s=>box.querySelector(s);[this.bot,this.trail,this.sweep,this.needle,this.count,this.out,this.grab]=['.bot','.trail','.sweep','.needle','.count','.readout','.grab'].map(q);
  const point=(x,y)=>{this.hand=(Math.atan2(x-248,82-y)*360/TAU+360)%360;this.hold=1e9;this.draw();};drag(this.grab,svg,point,point,()=>{this.hold=1.8;});
  this.grab.onkeydown=e=>{const k={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];if(k){e.preventDefault();this.hand=((this.hand??this.state().deg)+k*(e.shiftKey?10:1)+720)%360;this.hold=1.8;this.draw();}};
  this.draw();
 }
 state(){const step=1.45,i=Math.min(8,Math.floor(this.t/step)),u=this.t-i*step;if(i===8)return {i:8,x:0,y:0,deg:720};const [ax,ay]=LOOP[i%4],[bx,by]=LOOP[(i+1)%4],m=clamp(u/.7,0,1),k=m*m*(3-2*m),w=clamp((u-.75)/.65,0,1),turn=w<1?90*(1-Math.cos(w*5.2)*Math.exp(-4.6*w)):90;return {i,x:ax+(bx-ax)*k,y:ay+(by-ay)*k,deg:i*90+turn,turning:u>.75,w};}
 tick(dt){if(this.hold>0){this.hold-=dt;return;}if(this.hand!==null){const goal=this.state().deg%360;let d=goal-this.hand;d=((d+540)%360)-180;const step=clamp(d,-200*dt,200*dt);this.hand=Math.abs(d)<1?null:(this.hand+step+360)%360;this.draw();return;}this.t+=dt;if(this.t>8*1.45+2.4)this.t=0;this.draw();}
 draw(){
  const s=this.state(),deg=this.hand??s.deg,X=this.X,Y=this.Y;this.bot.setAttribute('transform','translate('+f(X(s.x))+' '+f(Y(s.y))+') rotate('+f(deg-90)+')');this.needle.setAttribute('transform','rotate('+f(deg)+')');
  let d='M'+X(0)+' '+Y(0);for(let j=1;j<=s.i;j++){const [x,y]=LOOP[j%4];d+='L'+X(x)+' '+Y(y);}this.trail.setAttribute('d',d+'L'+f(X(s.x))+' '+f(Y(s.y)));
  const from=s.i*90,show=this.hand===null&&s.turning&&s.deg-from>3;this.sweep.setAttribute('d',show?this.arc(50,from%360,from%360+Math.min(100,s.deg-from)):'');
  const off=offBy(deg);this.count.textContent=this.hand!==null?Math.round(deg)%360+'°':s.i===8?'8 of 8 turns':'Turn '+(s.i+1)+' of 8';this.grab.setAttribute('aria-valuenow',Math.round(deg)%360);
  const text=this.hand!==null?Math.abs(off)<=5?'Within 5° of a right angle':Math.round(Math.abs(off))+'° off, too much':s.i===8?'Two laps, same heading as the start':s.turning?'Turning right, '+Math.round(s.deg-from)+'°':'Next cell';if(text!==this.text)this.out.textContent=this.text=text;this.out.classList.toggle('bad',this.hand!==null&&Math.abs(off)>5);
 }
}

export function mount(doc=document){
 const el=id=>doc.querySelector('[data-scene='+id+']'),robot=new Robot(el('robot')),scenes=[robot,new Wheel(el('m4')),new Corridor(el('m5')),new Turns(el('m6')),new Maze(el('m7'),practice4,{cell:42,ox:76,oy:11,size:13})];
 // One switch stops the four milestone drawings; the 3D robot parks and its wheels stop too. Drawings off screen do not run, and people who prefer less motion start paused.
 let paused=matchMedia('(prefers-reduced-motion:reduce)').matches,then=0;const button=doc.getElementById('motion'),label=()=>{button.textContent=paused?'Play drawings':'Pause drawings';for(const s of scenes)if(s!==robot)s.paused=paused;robot.calm=paused;if(paused)robot.drive('park');};label();button.onclick=()=>{paused=!paused;for(const s of scenes)s.once=false;label();};
 const watch=new IntersectionObserver(list=>{for(const e of list)scenes.find(s=>s.box===e.target).visible=e.isIntersecting;});for(const s of scenes)watch.observe(s.box);
 const frame=now=>{const dt=Math.min(.05,(now-then)/1000);then=now;for(const s of scenes)if(robot.shot?s===robot:s.visible&&(s===robot||!paused||s.once))s.tick(dt);requestAnimationFrame(frame);};requestAnimationFrame(now=>{then=now;frame(now);});
 entrance(robot,doc);return scenes;
}
