// Plays a recorded run back from its saved readings. It never talks to the robot.
import {contacts,stopName} from './diagnose.mjs?v=9';
import {CorridorView} from './robot.mjs?v=9';
import {graph} from './chart.mjs?v=9';
const n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—',esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
// Last reading at or before a moment, so playback never shows data that had not arrived yet.
export function frameAt(data,ms){let lo=0,hi=data.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(data[mid].elapsed<=ms)lo=mid;else hi=mid-1;}return lo;}
export function moments(run,calibrated){
 const d=run.data||[],out=[],add=(t,label,bad)=>t&&out.push({ms:t.elapsed,label,bad:!!bad});if(!d.length)return out;
 for(const e of contacts(d,run.config,calibrated))add(e,e.side==='front'?'Contact ahead':'Contact, '+e.side+' wall',true);
 for(const k of ['left','right'])add(d.find(t=>t.running&&!(t[k]>0)),(k==='left'?'Left':'Right')+' sensor lost',true);
 add(d.find(t=>t.running&&t.saturated),'Steering at its limit',true);
 const peak=d.reduce((a,t)=>Math.abs(t.error)>Math.abs(a.error)?t:a);if(Math.abs(peak.error)>.5)add(peak,'Largest mismatch, '+n(Math.abs(peak.error))+' mm');
 add(d.at(-1),stopName(run.stop),!['target','manual-stop'].includes(run.stop));
 return out.sort((a,b)=>a.ms-b.ms);
}
// The pass test counts attempts in order, so removing one would change the streak.
export const deletable=(run,series)=>!(run.section==='Final Acceptance'&&run.series===series.id&&run.source!=='imported-review');

export class Replay {
 constructor(el,{onFrame,onClose,onDelete,onExport,result}){Object.assign(this,{el,onFrame,onClose,onDelete,onExport,result,run:null,frame:null,speed:1,timer:null});}
 get playing(){return this.timer!==null;}
 open(run,{calibrated,canDelete,saved}){
  this.pause();this.run=run;this.calibrated=calibrated;this.data=run.data||[];this.end=this.data.at(-1)?.elapsed||0;this.begin=this.data[0]?.elapsed||0;this.i=-1;
  const c=run.config,p=run.physical||{},marks=moments(run,calibrated),source=run.source==='simulation'?'Simulation':run.source==='hardware'?'Robot run':'Imported run',measured=[['Distance',p.distance,'mm'],['Drift',p.drift,'mm'],['Heading',p.heading,'°']].filter(([,v])=>Number.isFinite(v)).map(([k,v,u])=>k+' '+v+(u==='°'?u:' '+u));
  if(p.contact)measured.push(p.contact==='yes'?'Touched wall':'No wall contact');if(p.centre)measured.push(p.centre==='yes'?'Reached the centre':'Missed the centre');
  this.el.hidden=false;
  this.el.innerHTML='<div class="bar"><h2>Replay: '+esc(run.label||'this run')+'</h2><button data-do="close">Close replay</button></div><p class="muted">'+source+', '+esc(run.section)+', '+c.target+' mm, '+(c.mode>=4?'cruise PWM '+c.cruise:'PWM '+c.pwm)+(c.mode?', Kp '+c.kp:'')+(c.mode>1?', Ki '+c.ki:'')+(run.started?', '+new Date(run.started).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'')+'</p>'
   +(this.data.length?'<div class="player"><button data-do="play" class="primary">Play</button><input type="range" aria-label="Moment in the run" min="'+this.begin+'" max="'+this.end+'" step="any"><output></output><div class="seg" role="group" aria-label="Replay speed">'+[.5,1,2,4].map(s=>'<button data-speed="'+s+'">'+s+'×</button>').join('')+'</div></div><div class="moments"><span class="muted">Jump to</span>'+marks.map((m,j)=>'<button data-moment="'+j+'" class="'+(m.bad?'bad':'')+'">'+esc(m.label)+' <small>'+n(m.ms/1000)+' s</small></button>').join('')+'</div><div class="travel" data-part="numbers"></div><div class="corridor"></div><div class="grid charts"></div>':'<p class="empty">This run has no saved readings to replay.</p>')
   +'<div data-part="result"></div>'+(saved?'<p class="muted">Measured by ruler: '+(measured.length?esc(measured.join(', ')):'nothing entered')+'.'+(p.notes?' Notes: '+esc(p.notes):'')+'</p>':'')
   +'<div class="actions"><button data-do="export">Export this run (CSV)</button>'+(saved?'<button data-do="delete" class="danger" '+(canDelete?'':'disabled')+'>Delete this run</button>'+(canDelete?'':'<span class="muted">Attempts in the current pass series stay, because passes must be in a row.</span>'):'')+'</div>';
  this.result(this.el.querySelector('[data-part=result]'),run);
  for(const b of this.el.querySelectorAll('[data-do]'))b.onclick=()=>({close:()=>this.close(),play:()=>this.toggle(),export:()=>this.onExport(run),delete:()=>this.onDelete(run)})[b.dataset.do]();
  if(!this.data.length){this.frame=null;this.onFrame();return;}
  this.range=this.el.querySelector('input');this.range.oninput=()=>{this.pause();this.seek(Number(this.range.value));};
  for(const b of this.el.querySelectorAll('[data-speed]'))b.onclick=()=>this.setSpeed(Number(b.dataset.speed));this.setSpeed(this.speed);
  for(const b of this.el.querySelectorAll('[data-moment]'))b.onclick=()=>{this.pause();this.seek(marks[b.dataset.moment].ms);};
  const line=(name,k)=>({name,points:this.data.map(t=>[t.elapsed/1000,t[k]])});
  this.el.querySelector('.charts').innerHTML=graph('Wheel mismatch: right minus left',[line('Right − left','error')],{yLabel:'mm',band:2,playhead:true})+graph('Wheel speed',[line('Left','vl'),line('Right','vr')],{yLabel:'mm/s',playhead:true});
  this.heads=[...this.el.querySelectorAll('.playhead')];
  for(const svg of this.el.querySelectorAll('.charts svg')){const go=e=>{const m=svg.getScreenCTM(),h=svg.querySelector('.playhead').dataset,x=(e.clientX-m.e)/m.a;this.pause();this.seek((+h.min+(x-h.left)/h.width*(h.max-h.min))*1000);};svg.onpointerdown=e=>{svg.setPointerCapture(e.pointerId);go(e);};svg.onpointermove=e=>{if(e.buttons)go(e);};}
  this.view=new CorridorView(this.el.querySelector('.corridor'));this.seek(this.begin);
 }
 setSpeed(s){this.speed=s;for(const b of this.el.querySelectorAll('[data-speed]')){const on=Number(b.dataset.speed)===s;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}}
 seek(ms){
  this.ms=Math.max(this.begin,Math.min(this.end,ms));this.range.value=this.ms;this.range.setAttribute('aria-valuetext',n(this.ms/1000)+' seconds');this.el.querySelector('output').textContent=n(this.ms/1000)+' / '+n(this.end/1000)+' s';
  for(const h of this.heads){const d=h.dataset;h.style.transform='translateX('+((this.ms/1000-d.min)/(d.max-d.min)*d.width).toFixed(1)+'px)';}
  const i=frameAt(this.data,this.ms);if(i===this.i)return;this.i=i;const t=this.frame=this.data[i],c=this.run.config,seen=this.data.slice(0,i+1),done=i===this.data.length-1;
  this.view.update({c,data:seen,live:true,t,running:!done,fault:done&&!['target','manual-stop'].includes(this.run.stop),stop:done&&this.run.stop,events:contacts(seen,c,this.calibrated),calibrated:this.calibrated});
  this.el.querySelector('[data-part=numbers]').innerHTML=[['Travelled',n(t.distance),'mm'],['Mismatch R − L',n(t.error,2),'mm'],['Steering',n(t.correction,2),'PWM'],['Drift, + is left',n(t.y),'mm']].map(([k,v,u],j)=>'<div class="'+(j?'':'key')+'">'+k+'<b>'+v+'<small>'+u+'</small></b></div>').join('');
  this.onFrame();
 }
 toggle(){if(this.playing){this.pause();return;}if(this.ms>=this.end)this.seek(this.begin);let at=performance.now();this.timer=setInterval(()=>{const now=performance.now();this.seek(this.ms+(now-at)*this.speed);at=now;if(this.ms>=this.end)this.pause();},50);this.label();}
 pause(){clearInterval(this.timer);this.timer=null;this.label();}
 label(){const b=this.el.querySelector('[data-do=play]');if(b)b.textContent=this.playing?'Pause':this.data.length&&this.ms>=this.end?'Play again':'Play';}
 close(){if(!this.run)return;this.pause();this.run=this.frame=null;this.el.hidden=true;this.el.innerHTML='';this.onClose();}
}
