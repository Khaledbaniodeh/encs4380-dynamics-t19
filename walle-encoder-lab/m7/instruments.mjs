// The panel under the maze: what each sensor sees, what each motor does, and what the robot is doing now.
import {SENSORS} from './log.mjs?v=5';
import {rpm,ANGLE} from './motion.mjs?v=5';
import {DIR_NAMES} from './analyzer.mjs?v=5';
const WIDE=Math.tan(ANGLE/2*Math.PI/180),TOP=350,px=(mm,room)=>8+Math.min(mm<0?300:mm,300)/300*room; // mm/s at the end of a motor bar; length of a beam in the drawing
const BEAM={left:{x:128,y:88,dx:-1,dy:0,room:84,tx:66,ty:124},front:{x:160,y:70,dx:0,dy:-1,room:46,tx:206,ty:32},right:{x:192,y:88,dx:1,dy:0,room:84,tx:254,ty:124}};
export const dash=()=>`<svg class="bot-view" viewBox="0 0 320 156" role="img" aria-label="WALL.E from above with its three distance sensors and two wheels">${SENSORS.map(k=>`<g class="beam" data-beam="${k}"><path class="fan"/><path class="wave"/><path class="end"/><text class="v" x="${BEAM[k].tx}" y="${BEAM[k].ty}"></text><text class="n" x="${BEAM[k].tx}" y="${BEAM[k].ty+15}"></text></g>`).join('')}
<path class="body" d="M146 70h28l18 16v44l-8 10h-48l-8-10V86z"/><rect class="chip" x="148" y="92" width="24" height="30" rx="2"/><rect class="wheel" x="121" y="100" width="10" height="30" rx="3"/><rect class="wheel" x="189" y="100" width="10" height="30" rx="3"/><path class="spin" data-spin="0"/><path class="spin" data-spin="1"/></svg>
<div class="motors">${['Left','Right'].map((t,i)=>`<div class="motor"><span>${t} motor</span><b data-speed-of="${i}"></b><div class="gauge" aria-hidden="true"><i data-bar="${i}"></i></div><small data-rpm="${i}"></small></div>`).join('')}</div>
<dl class="facts"><div><dt>Now</dt><dd data-f="now"></dd></div><div><dt>Facing</dt><dd data-f="face"></dd></div><div><dt>Driven</dt><dd data-f="far"></dd></div><div><dt>Time</dt><dd data-f="time"></dd></div></dl><p class="muted" data-f="note"></p>`;
export class Dash{
 constructor(el){el.innerHTML=dash();const q=s=>el.querySelector(s);this.el=el;this.beams=Object.fromEntries(SENSORS.map(k=>{const g=q(`[data-beam=${k}]`);return [k,{g,fan:g.querySelector('.fan'),wave:g.querySelector('.wave'),end:g.querySelector('.end'),v:g.querySelector('.v'),n:g.querySelector('.n')}];}));this.m=[0,1].map(i=>({v:q(`[data-speed-of="${i}"]`),bar:q(`[data-bar="${i}"]`),rpm:q(`[data-rpm="${i}"]`),spin:q(`[data-spin="${i}"]`)}));this.f=Object.fromEntries(['now','face','far','time','note'].map(k=>[k,q(`[data-f=${k}]`)]));this.was=new Map();this.wrote=0;}
 text(el,t){if(this.was.get(el)!==t){this.was.set(el,t);el.textContent=t;}}
 set(el,name,v){const k=name+'|';const m=this.was.get(el.dataset.id??=String(Math.random()))||{};if(m[k]!==v){m[k]=v;this.was.set(el.dataset.id,m);el.setAttribute(name,v);}}
 update({motion:m,reading:r,timed,made,flowing,clock=0},force=false){
  const now=performance.now(),slow=force||now-this.wrote>90;if(slow)this.wrote=now; // numbers change about ten times a second, slow enough to read
  for(const k of SENSORS){const b=this.beams[k],p=BEAM[k],mm=r?.mm?.[k],side=r?.side?.[k],has=mm!==undefined&&mm!==null,L=has?px(mm,p.room):px(side==='1'?40:side==='0'?220:0,p.room),w=4+L*WIDE,at=(d,s)=>(p.x+p.dx*d+(p.dy?s:0)).toFixed(1)+' '+(p.y+p.dy*d+(p.dx?s:0)).toFixed(1),near=side==='1',step=(clock*38)%14;
   this.set(b.g,'class','beam '+(side===undefined?'b-off':near?'b-wall':'b-open')+(m.act==='look'?' b-look':'')+(r?.from==='last'?' b-old':''));this.set(b.fan,'d',`M${at(0,-4)}L${at(L,-w)}L${at(L,w)}L${at(0,4)}Z`);let d='';for(let q=step;q<L-2;q+=14){const s=(4+q*WIDE)*.82;d+=`M${at(q,-s)}Q${at(q+s*.24,0)} ${at(q,s)}`;}this.set(b.wave,'d',d);this.set(b.end,'d',near?`M${at(L,-w-3)}L${at(L,w+3)}`:'');
   if(slow)this.text(b.v,!has?'—':mm<0?'nothing':mm+' mm');if(slow)this.text(b.n,k[0].toUpperCase()+k.slice(1)+(side===undefined?'':near?', wall':', open'));}
  [m.left,m.right].forEach((v,i)=>{const o=this.m[i],k=v===null?0:Math.max(-1,Math.min(1,v/TOP)),x=i?207:113,len=k*30;
   o.bar.style.transform=`scaleX(${k.toFixed(3)})`;o.bar.classList.toggle('back',k<0);this.set(o.spin,'d',Math.abs(len)<1?'':`M${x} ${115+Math.sign(len)*4}V${(115-len).toFixed(1)}M${x-4} ${(115-len+Math.sign(len)*5).toFixed(1)}L${x} ${(115-len).toFixed(1)}L${x+4} ${(115-len+Math.sign(len)*5).toFixed(1)}`);this.set(o.spin,'class','spin'+(k<0?' back':''));
   if(slow){this.text(o.v,v===null?'not in this log':Math.round(v)+' mm/s');this.text(o.rpm,v===null?'':v?Math.abs(rpm(v))+' rpm'+(v<0?', backwards':''):'stopped');}});
  if(!slow)return;const f=this.f;this.text(f.now,m.text);this.text(f.face,DIR_NAMES[m.pose.heading]);this.text(f.far,m.driven===null?'not in this log':(m.driven/1000).toFixed(2)+' m');this.text(f.time,m.second===null?'not in this log':m.second.toFixed(1)+' s');
  this.text(f.note,made?'This run is made up, and so are its readings and speeds.':flowing?'From the robot itself while it moves, about 16 times a second.':(timed?'A speed is the average of that part of the move: encoder distance over time.':'This log has no times, so it has no speeds. Connect the ESP32 to this page during a run to get them.')+' This robot sends its numbers only when it stops. Between two stops the way is drawn, not measured, and the last readings stay, dimmed.');
 }
}
