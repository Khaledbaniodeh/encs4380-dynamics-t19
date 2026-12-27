// The corridor drawing of a run or a replay: WALL.E in 3D, or the flat top view (robot.mjs). Both draw the same readings and never talk to the robot.
import {CorridorView,sourceNote} from './robot.mjs?v=10';
import {reached,stopCheck,proof,poster} from './stop.mjs?v=10';
import {gainName} from './gains.mjs?v=10';
const KEY='walle-m5-corridor',hosts=new Set();
// Whoever asked their device for less motion starts with the top view
const first=()=>{let v=null;try{v=localStorage.getItem(KEY);}catch{}return v||(matchMedia('(prefers-reduced-motion: reduce)').matches?'top':'3d');};
let want='',shared=null; // one 3D robot for the whole page; it moves to the drawing that is in use
const BOX='<div class="art-bar"><div class="seg" role="group" aria-label="How to draw the robot"><button data-view="normal">Body</button><button data-view="xray">X-ray</button></div><span class="readout" role="status"></span></div>'
 +'<div class="stage" tabindex="0" role="group" aria-label="WALL.E in the corridor in 3D. Drag, or use the arrow keys, to look from another side."><canvas aria-hidden="true"></canvas><svg class="leads" aria-hidden="true"></svg><div class="tags" aria-hidden="true"></div><p class="loading">Loading the 3D view</p><button data-reset hidden>Reset view</button></div>'
 +'<ul class="legend" hidden><li class="power">Power</li><li class="command">Motor commands</li><li class="wheel">Encoder pulses</li><li class="sensor">Sensor readings</li></ul>';
// Loaded only when a 3D drawing is really on the page
function robot(){
 if(shared)return shared;const box=document.createElement('div');box.className='three';box.innerHTML=BOX;shared={box,owner:null,view:null,broken:false};
 const stop=()=>{shared.broken=true;shared.owner=null;box.remove();for(const h of hosts)h.redraw();};box.addEventListener('no3d',stop);box.addEventListener('closer',e=>shared.owner?.lens(e.detail));
 import('./robot3d.mjs?v=1').then(m=>{shared.view=new m.LiveRobot(box);for(const h of hosts)h.redraw();}).catch(e=>{console.warn('3D view not available:',e.message);stop();});return shared;
}
export class Corridor {
 constructor(el){
  want||=first();this.el=el;el.classList.add('corridor-box');el.innerHTML='<div class="corridor-bar"><div class="seg" role="group" aria-label="Corridor drawing"><button data-mode="3d">3D</button><button data-mode="top">Top view</button></div><span class="muted" data-part="why"></span></div><div data-part="room"></div><div class="corridor" data-part="flat"></div><p class="corridor-note"></p>';
  this.end=document.createElement('div');this.end.className='stop-panel';this.end.hidden=true;
  const q=s=>el.querySelector(s);this.room=q('[data-part=room]');this.flat=q('[data-part=flat]');this.note=q('.corridor-note');this.why=q('[data-part=why]');this.top=new CorridorView(this.flat);this.tabs=[...el.querySelectorAll('[data-mode]')];
  for(const b of this.tabs)b.onclick=()=>{want=b.dataset.mode;try{localStorage.setItem(KEY,want);}catch{}for(const h of hosts)h.redraw();};hosts.add(this);
 }
 // A replay opened later takes the 3D robot. It returns here once that replay is closed.
 update(state){
  // Loading the 3D view keeps the browser busy for a moment, and the ESP32 stops the motors if this page goes quiet. So it never starts loading during a run.
  this.state=state;const later=want==='3d'&&!shared&&state.running;let three=want==='3d'&&!shared?.broken&&!later;
  if(three){const r=robot();if(!r.owner||!r.owner.el.isConnected||this.first)r.owner=this;three=r.owner===this&&!r.broken;if(three){if(r.box.parentNode!==this.room)this.room.append(r.box);r.view?.feed(state);}}
  this.room.hidden=!three;this.flat.hidden=three;if(!three)this.top.update(state);
  this.finish(state,three);
  const now=three?'3d':'top';if(now!==this.now){this.now=now;for(const b of this.tabs){const on=b.dataset.mode===now;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}}
  const why=shared?.broken&&want==='3d'?'The 3D view needs a graphics card and an internet connection.':later?'The 3D view opens when this run ends.':'';if(this.why.textContent!==why)this.why.textContent=why;if(shared?.broken)this.tabs[0].disabled=true;
  const note=sourceNote(state);if(this.note.textContent!==note)this.note.textContent=note;
 }
 // How the run ended, next to the close-up. With two runs on screen the table below them says it instead.
 finish(state,three){
  const {end,room,flat}=this,on=!!state.run&&reached(state)&&!state.other;end.hidden=!on;shared?.box.classList.toggle('stopped',on&&three);if(!on){this.told='';return;}
  const home=three?shared.box:this.el;if(end.parentNode!==home)three?home.append(end):flat.after(end);
  const key=[state.run.id,state.data.length,state.tolerance,state.calibrated,three].join();if(key===this.told)return;this.told=key;const check=stopCheck(state),{run}=state;
  end.innerHTML='<ul>'+check.items.map(i=>'<li class="'+(i.ok===null?'':i.ok?'ok':'no')+'"><span>'+i.name+(i.more?', '+i.more.replace(/^[A-Z]/,x=>x.toLowerCase()):'')+'</span><b>'+(i.ok===null?'':'<i role="img" aria-label="'+(i.ok?'Passed':'Not passed')+'"></i>')+i.text+'</b></li>').join('')+'</ul><p>'+proof(run.source)+'</p>'+(three?'<div><button data-photo>Save picture</button><button data-lens></button></div>':'');if(!three)return;
  this.lens(shared.view?.close!==false);end.querySelector('[data-lens]').onclick=()=>shared.view?.closer(!shared.view.close);
  end.querySelector('[data-photo]').onclick=async()=>{if(!shared.view?.r)return;await document.fonts?.ready;const cv=poster({scene:shared.view.photograph(),check,run,data:state.data,c:state.c,gains:gainName({config:state.c})}),blob=await new Promise(r=>cv.toBlob(r)),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='m5-stop-'+(run.label||run.id).toString().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);};
 }
 lens(close){const b=this.end.querySelector('[data-lens]');if(b)b.textContent=close?'Wide view':'Close-up';}
 redraw(){if(this.state&&this.el.isConnected)this.update(this.state);}
 close(){hosts.delete(this);this.first=false;if(shared?.owner===this){shared.owner=null;shared.box.remove();for(const h of hosts)h.redraw();}}
}
