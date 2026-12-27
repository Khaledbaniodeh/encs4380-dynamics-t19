// Drawings of WALL.E. Units are millimetres and the robot faces +x; presentation only, no control.
import {SENSOR_MAP} from './safety.mjs?v=10';
import {sensorState} from './readings.mjs?v=10';
import {BODY,PITCH,cellsFor,lateral} from './diagnose.mjs?v=10';
const wheel=(side,y)=>'<g class="wheel"><rect x="-22" y="'+(y-9.5)+'" width="44" height="19" rx="5" fill="#0a0c10" stroke="#5a6672" stroke-width="1.5"/><path class="tread" data-wheel="'+side+'" d="M-21 '+y+'H21" stroke="#3b4550" stroke-width="16" stroke-dasharray="2.4 3.6"/></g>';
const motor=s=>'<path d="M0 '+s*8+'V'+s*33+'" stroke="#d9b45b" stroke-width="3"/><rect x="-6" y="'+(s>0?7:-21)+'" width="12" height="14" rx="2" fill="#aeb8c2"/><rect x="-9" y="'+(s>0?17:-29)+'" width="18" height="12" rx="2" fill="#f0f1ef"/>';
const tof=(id,x,y,a)=>'<g class="tof" data-tof="'+id+'" transform="translate('+x+' '+y+') rotate('+a+')"><rect x="-5" y="-10" width="10" height="20" rx="2" fill="#1c1430" stroke="#c3a6ff" stroke-width="1"/><circle cx="1.5" cy="-4.5" r="2.4" fill="#e9f8ff"/><circle cx="1.5" cy="4.5" r="2.4" fill="#e9f8ff"/></g>';
// Blue plate, cut front corners, treaded wheels and white motor brackets, as on the real robot.
const OUTLINE='M-55 -49Q-55 -55 -49 -55H-27V-30H27V-55H33L55 -33V33L33 55H27V30H-27V55H-49Q-55 55 -55 49Z';
export const robotArt=()=>'<path class="plate" d="'+OUTLINE+'" fill="#2a48d0" stroke="#8fa6ff" stroke-width="2" stroke-linejoin="round"/>'
 +wheel('L',-41)+wheel('R',41)+motor(-1)+motor(1)
 +'<rect x="-50" y="-15" width="38" height="30" rx="3" fill="#10161d" stroke="#42586b"/><rect x="-33" y="-10" width="18" height="20" rx="1.5" fill="#b9c4cd"/><circle class="led" cx="-43" cy="0" r="3.2" fill="#6c7c8a"/>'
 +'<path d="M14 -9L25 0L14 9" fill="none" stroke="#dfe6ff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
 +tof('F',45,0,0)+tof('L',37,-40,-90)+tof('R',37,40,90);
const beam=id=>'<g class="beam" data-beam="'+id+'"><path d="M0 0L1 -9V9Z"/></g>';
const LEAD=70,X=x=>x+LEAD; // room behind the start line for the back half of the robot
const place=(el,x,y,r=0,sx=1)=>{if(el)el.style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px) rotate('+r.toFixed(2)+'deg)'+(sx===1?'':' scaleX('+sx.toFixed(2)+')');};

// Where the drawn position comes from
export function sourceNote({c,data,live,t,calibrated}){
 const moving=!!data.length,shown=moving?data.at(-1):t;if(!shown||!(live||moving))return 'No position data yet. Connect the robot or start the simulation.';
 const {from}=lateral(shown,c,calibrated);return 'Forward position and heading: encoders. Side position: '+(from==='encoders'?'encoders, because the side sensors do not both see a wall.':from+'.');
}
export class CorridorView {
 constructor(el){this.el=el;this.key='';this.spin={L:0,R:0};}
 build(c){
  const cells=cellsFor(c),span=LEAD+cells*PITCH,half=c.corridor/2,cy=half+34,H=c.corridor+72;Object.assign(this,{span,half,cy});
  let o='<rect x="'+LEAD+'" y="'+(cy-half)+'" width="'+(span-LEAD)+'" height="'+c.corridor+'" fill="#0d151e"/>';
  for(let i=0;i<cells;i++)o+=(i?'<path d="M'+X(i*PITCH)+' '+(cy-half)+'V'+(cy+half)+'" stroke="#293747" stroke-width="1.5" stroke-dasharray="5 6"/>':'')+'<text class="cell" x="'+(X(i*PITCH)+8)+'" y="'+(cy+half-9)+'">Cell '+(i+1)+'</text>';
  o+='<path d="M'+LEAD+' '+cy+'H'+span+'" stroke="#42586b" stroke-width="1.5" stroke-dasharray="2 8"/><path d="M'+X(0)+' '+(cy-half)+'V'+(cy+half)+'" stroke="#6c7c8a" stroke-width="2"/><path d="M'+X(c.target)+' '+(cy-half)+'V'+(cy+half)+'" stroke="#8fe3b0" stroke-width="3"/>'
   +'<path class="wall" data-wall="left" d="M'+LEAD+' '+(cy-half-3)+'H'+span+'"/><path class="wall" data-wall="right" d="M'+LEAD+' '+(cy+half+3)+'H'+span+'"/><g data-part="gaps"></g>'
   +'<text class="mark-text" x="'+X(0)+'" y="'+(cy+half+27)+'" text-anchor="middle">Start</text><text class="mark-text good" x="'+Math.min(span-60,X(c.target))+'" y="'+(cy+half+27)+'" text-anchor="middle">Target '+c.target+' mm</text>'
   +'<path data-part="rivaltrail" fill="none" stroke="#c3a6ff" stroke-width="3" stroke-dasharray="8 6"/><path data-part="trail" fill="none" stroke="#7fe0ff" stroke-width="3" stroke-linejoin="round"/><g data-part="events"></g>'
   +'<path data-part="obstacle" class="obstacle" d="M0 '+(-half+4)+'V'+(half-4)+'"/>'
   +'<g data-part="robot" class="robot"><g class="shake">'+beam('L')+beam('F')+beam('R')+robotArt()+'</g></g><g data-part="rival" class="robot" style="opacity:0"><path d="'+OUTLINE+'" fill="#c3a6ff" fill-opacity=".1" stroke="#c3a6ff" stroke-width="2.5" stroke-dasharray="7 5"/></g>'
   +['left','front','right'].map(k=>'<text class="reading" data-read="'+k+'"></text>').join('');
  this.el.innerHTML='<svg viewBox="0 0 '+span+' '+H+'" role="img" aria-label="WALL.E in the corridor, seen from above">'+o+'</svg>';
  // Measured only when the size changes: asking on every reading makes the browser lay out the whole page each time
  this.svg=this.el.querySelector('svg');this.sizes?.disconnect();this.sizes=new ResizeObserver(()=>{const w=this.el.scrollWidth;this.view=this.el.clientWidth;this.wide=w>this.view+1?w:0;});this.sizes.observe(this.el);this.sizes.observe(this.svg);this.part=Object.fromEntries([...this.el.querySelectorAll('[data-part]')].map(n=>[n.dataset.part,n]));
 }
 update({c,data,live,t,running,fault,events=[],calibrated,stop,other}){
  const key=[c.target,c.corridor].join();if(key!==this.key){this.key=key;this.marks=this.gapText='';this.build(c);}
  const {cy,half,span,part,svg}=this,shown=data.length?data.at(-1):t,clear=half-BODY/2,moving=!!data.length;
  // Before a run the robot waits at the start line, but its sensors and wheels stay live.
  const at=shown?lateral(shown,c,calibrated):{y:0,from:'none'},x=X(moving?shown.x:0),lat=Math.max(-clear,Math.min(clear,at.y||0));
  const deg=moving?shown.deg||0:0;place(part.robot,Math.min(x,span+40),cy-lat,-deg);
  // On narrow screens the drawing scrolls sideways, so keep the robot in sight.
  if(moving&&this.wide)this.el.scrollLeft=x/span*this.wide-this.view/2;
  const src=t||shown;if(src)for(const [k,raw,sign,ticks] of [['L',src.rawL,c.signL,c.ticksL],['R',src.rawR,c.signR,c.ticksR]])if(Number.isFinite(raw))svg.querySelector('[data-wheel='+k+']').style.strokeDashoffset=(raw*sign/ticks).toFixed(1);
  const hit=events.at(-1),touching=running&&hit&&shown&&shown.elapsed-hit.until<350;
  svg.dataset.state=fault?'fault':touching?'hit':running?'running':live?'live':'idle';
  svg.classList.toggle('from-left',!!touching&&hit.side==='left');svg.classList.toggle('from-right',!!touching&&hit.side==='right');svg.classList.toggle('from-front',!!touching&&hit.side==='front');
  for(const [k,m] of Object.entries(SENSOR_MAP)){
   const name=m.name.toLowerCase(),v=shown?.[name],ok=v>0&&(live||moving),el=svg.querySelector('[data-beam='+k+']'),label=svg.querySelector('[data-read='+name+']');
   const inset=k==='F'?48:44,ref=k==='F'?0:Math.max(0,half-c['ref'+k]-inset),len=ok?Math.max(3,Math.min(v,c.wallThreshold+80)+ref):0;
   place(el,k==='F'?inset:37,k==='L'?-inset:k==='R'?inset:0,k==='L'?-90:k==='R'?90:0,len||.01);el.classList.toggle('far',k!=='F'&&v>c.wallThreshold);
   label.textContent=!shown||!(live||moving)?'':ok?Math.round(v)+' mm':shown['ready'+k]?'No target':'Sensor off';label.classList.toggle('bad',!!shown&&!ok);
   label.setAttribute('text-anchor',k==='F'?'start':'middle');place(label,k==='F'?Math.min(x+66,span-90):Math.max(50,Math.min(x+37,span-50)),k==='L'?cy-half-13:k==='R'?cy+half+27:cy-lat+6);
   label.style.opacity=events.some(e=>e.side===name&&Math.abs(e.x-(x-LEAD))<230)||k==='R'&&(Math.abs(x+37-X(0))<75||Math.abs(x+37-X(c.target))<115)?0:1;
  }
  const front=shown?.front>0&&(live||moving)?x+BODY/2+shown.front:Infinity;part.obstacle.style.opacity=front<span?1:0;if(front<span)place(part.obstacle,front,cy);
  const line=(data,c,cal)=>{const step=Math.max(1,Math.floor(data.length/200)),points=data.filter((_,i)=>i%step===0||i===data.length-1).map(f=>X(f.x).toFixed(1)+' '+(cy-Math.max(-clear,Math.min(clear,lateral(f,c,cal).y))).toFixed(1));return points.length>1?'M'+points.join('L'):'';};part.trail.setAttribute('d',line(data,c,calibrated));
  part.rivaltrail.setAttribute('d',other?line(other.data,other.c,other.calibrated):'');part.rival.style.opacity=other?1:0;if(other)place(part.rival,Math.min(X(other.t.x),span+40),cy-Math.max(-clear,Math.min(clear,lateral(other.t,other.c,other.calibrated).y||0)),-(other.t.deg||0));
  // A side reading beyond the wall threshold is an opening: erase that stretch of wall.
  let gaps='';for(const [k,y] of [['left',cy-half-3],['right',cy+half+3]]){let from=null;const cut=to=>{if(from!==null&&to-from>12)gaps+='<path d="M'+from.toFixed(0)+' '+y+'H'+to.toFixed(0)+'" class="gap"/><path d="M'+from.toFixed(0)+' '+y+'H'+to.toFixed(0)+'" class="gap-line"/>';from=null;};for(const f of data){const open=f[k]>c.wallThreshold;if(open&&from===null)from=X(f.x)+37;if(!open&&from!==null)cut(X(f.x)+37);}if(data.length)cut(X(data.at(-1).x)+37);}
  if(gaps!==this.gapText){this.gapText=gaps;part.gaps.innerHTML=gaps;}
  const marks=events.map(e=>{const px=X(e.x)+(e.side==='front'?BODY/2:20),py=e.side==='left'?cy-half:e.side==='right'?cy+half:cy;return '<g class="impact" transform="translate('+px.toFixed(0)+' '+py+')"><circle r="17"/><path d="M0 -13L4 -4L13 0L4 4L0 13L-4 4L-13 0L-4 -4Z"/></g><text class="impact-text" x="'+Math.max(80,Math.min(span-80,px))+'" y="'+(e.side==='left'?14:e.side==='right'?cy+half+27:py-24)+'" text-anchor="middle">Contact at '+Math.round(e.x)+' mm</text>';}).join('')
   +(stop&&fault?'<path class="stopline" d="M'+x+' '+(cy-half)+'V'+(cy+half)+'"/>':'');
  if(marks!==this.marks){this.marks=marks;part.events.innerHTML=marks;}
  svg.classList.toggle('has-impact',events.length>0);
 }
}

export class SensorView {
 constructor(el){this.el=el;this.seen={L:false,F:false,R:false};this.base={};
  el.innerHTML='<div class="sensor-stage"><svg viewBox="0 38 420 292" aria-hidden="true"><g transform="translate(210 226) rotate(-90) scale(1.35)">'+['L','F','R'].map(k=>'<g class="cone" data-cone="'+k+'" transform="translate('+(k==='F'?50:37)+' '+(k==='L'?-46:k==='R'?46:0)+') rotate('+(k==='L'?-90:k==='R'?90:0)+')"><path class="rings" d="M22 -8Q26 0 22 8M42 -14Q49 0 42 14M62 -20Q72 0 62 20"/><g class="ray"><path d="M0 0L1 -20V20Z"/></g><path class="target" d="M0 -26V26"/></g>').join('')+robotArt()+'</g></svg>'
   +Object.entries(SENSOR_MAP).map(([k,m])=>'<div class="sensor-read '+m.name.toLowerCase()+'" id="sensor-'+k+'"></div>').join('')+'</div>';}
 resetSeen(){this.seen={L:false,F:false,R:false};this.base={};}
 update(t,c,live){
  t=t||{};const near=[];
  for(const [k,m] of Object.entries(SENSOR_MAP)){const v=t[m.name.toLowerCase()];if(live&&v>0){this.base[k]=Math.max(v,(this.base[k]||v)*.995);if(v<this.base[k]*.6&&this.base[k]-v>25)near.push(k);}}
  if(near.length===1)this.seen[near[0]]=true;
  for(const [k,m] of Object.entries(SENSOR_MAP)){
   const v=t[m.name.toLowerCase()],[state,cls]=sensorState(t,k,c.age,live),ok=cls==='pass',cone=this.el.querySelector('[data-cone='+k+']'),len=ok?8+Math.min(v,400)/400*76:84;
   cone.dataset.state=!live?'idle':ok?'ok':t['ready'+k]?'empty':'off';cone.classList.toggle('near',near.includes(k));place(cone.querySelector('.ray'),0,0,0,len);place(cone.querySelector('.target'),len,0);
   const tofEl=this.el.querySelector('[data-tof='+k+']');tofEl.classList.toggle('off',live&&!t['ready'+k]);
   const html='<span class="who">'+m.name+'</span><strong class="'+cls+'">'+(ok?Math.round(v)+'<small> mm</small>':state)+'</strong>'+(live?'<small>':'<small hidden>')+(ok?(t['rate'+k]||0).toFixed(0)+' readings per second':!live?'':t['ready'+k]?'Working, but nothing in range':'Check its XSHUT wire, then press EN')+'</small><small>XSHUT GPIO '+m.gpio+', address '+m.address+'</small><small class="seen '+(this.seen[k]?'pass':'')+'">'+(this.seen[k]?'✓ Reacted alone to your hand':'Hand test not done')+'</small>';
   const card=this.el.querySelector('#sensor-'+k);if(card.innerHTML!==html)card.innerHTML=html;card.classList.toggle('near',near.includes(k));
  }
 }
}
