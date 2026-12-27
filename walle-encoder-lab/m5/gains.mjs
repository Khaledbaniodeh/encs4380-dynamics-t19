// Teaching text and reading aids for the gain comparison. It describes numbers; the team still chooses and justifies.
import {metrics} from './model.mjs?v=10';
import {stopName} from './diagnose.mjs?v=10';
const n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—',esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
export const gainName=r=>r.config.mode===0?'Open loop':'Kp '+r.config.kp+(r.config.mode===1?'':', Ki '+r.config.ki);
const key=r=>r.config.mode+'/'+r.config.kp+'/'+(r.config.mode===1?0:r.config.ki);
export function verdict(r){
 const m=metrics(r),ki=r.config.mode===1?0:r.config.ki;
 if(r.stop!=='target')return ['warn','Did not finish ('+stopName(r.stop).toLowerCase()+'). Leave it out.'];
 if(r.config.mode===0)return ['','No steering. Use it as the "before" line.'];
 if(m.crossings>=4)return ['warn','Swings side to side '+m.crossings+' times. A lower Kp'+(ki?' or Ki':'')+' should calm it.'];
 if(Math.abs(m.final)>2)return ['warn','Still '+n(Math.abs(m.final))+' mm apart at the end. '+(ki?'A little more Ki should close it.':'More Kp, or some Ki, should close it.')];
 if(m.settled===null)return ['warn','Not steady inside ±2 mm for the last half second.'];
 return ['good','Settles after '+n(m.settled)+' s and ends '+n(Math.abs(m.final))+' mm apart.'];
}
const sketch=(d,title,text)=>'<figure><svg viewBox="0 0 220 84" aria-hidden="true"><rect y="32" width="220" height="20" fill="#8fe3b0" opacity=".14"/><path d="M0 42H220" stroke="#6c7c8a" stroke-dasharray="3 4"/><path d="'+d+'" fill="none" stroke="#7fe0ff" stroke-width="2.5"/></svg><figcaption><b>'+title+'</b>'+text+'</figcaption></figure>';
export const lesson='<div class="lesson"><div><h3>What you are choosing</h3><p>One wheel is always a little faster, so WALL.E drifts. The mismatch is right wheel travel minus left wheel travel. Zero means straight.</p><dl><dt>Kp</dt><dd>Pushes back in proportion to the mismatch right now.</dd><dt>Ki</dt><dd>Adds up a mismatch that does not go away, and removes it slowly.</dd></dl></div><div><h3>How to read the curve</h3><div class="sketches">'
 +sketch('M0 42C30 20 60 14 100 13S180 12 220 12','Gain too low','Mismatch stays. Raise Kp, then add Ki.')
 +sketch('M0 42C16 16 30 14 46 28S70 44 90 43S160 42 220 42','Good','Small bump, returns to the green zone, stays there.')
 +sketch('M0 42C10 8 20 8 32 42S54 76 66 42S88 8 100 42S122 74 134 42S156 12 168 42S190 70 202 42S214 24 220 30','Gain too high','Swings left and right. Lower Kp or Ki.')
 +'</div><p class="muted">These three curves are sketches, not your data.</p></div></div>';
export function steps(runs,picked,preference){
 const usable=runs.filter(r=>[1,2].includes(r.config.mode)&&r.stop==='target'&&r.source!=='simulation'),sets=new Set(usable.map(key)).size,p=new Set(picked.filter(r=>[1,2].includes(r.config.mode)).map(key)).size;
 const list=[['Record three settings','Run P or PI with three different Kp or Ki values. Keep distance and Base PWM the same.',sets>=3,Math.min(sets,3)+' of 3 on the robot'],['Tick them in the table','Pick the runs you want to put on one graph.',p>=3,Math.min(p,3)+' of 3 ticked'],['Compare the curves','Best: enters the green zone early, stays there, and does not swing.',p>=3,''],['Choose and explain','Write which one you chose and the number that convinced you.',!!preference,preference?'Saved':'Not written']];
 return '<ol class="steps">'+list.map(([t,d,ok,s])=>'<li class="'+(ok?'done':'')+'"><b>'+t+'</b><span>'+d+'</span>'+(s?'<small>'+s+'</small>':'')+'</li>').join('')+'</ol>';
}
export function fairness(picked){
 if(!picked.length)return '';
 const out=[],same=f=>new Set(picked.map(f)).size===1,sets=new Set(picked.filter(r=>[1,2].includes(r.config.mode)).map(key)).size;
 if(!same(r=>r.config.target))out.push('The distances differ: '+[...new Set(picked.map(r=>r.config.target))].join(', ')+' mm.');
 if(!same(r=>r.config.pwm))out.push('Base PWM differs: '+[...new Set(picked.map(r=>r.config.pwm))].join(', ')+'.');
 if(!same(r=>r.source==='simulation'))out.push('Simulation and robot runs are mixed.');
 else if(picked[0].source==='simulation')out.push('These are simulation runs. They are fine for practice, but you cannot submit them.');
 const cut=picked.filter(r=>r.stop!=='target').length;if(cut)out.push(cut+(cut===1?' run':' runs')+' did not reach the target.');
 if(sets<3)out.push('Only '+sets+' of the 3 gain settings the milestone asks for '+(sets===1?'is':'are')+' ticked.');
 return out.length?'<div class="fair warn"><b>Before you compare</b><ul>'+out.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul></div>':'<div class="fair good"><b>Fair comparison</b> Same distance, same Base PWM, all finished, three gain settings.</div>';
}
export const columns=[['Largest','mm','Biggest mismatch during the run. Smaller is better.','max'],['At the end','mm','Mismatch when it stopped. Close to 0 is better.','final'],['Settled after','s','When it entered ±2 mm and stayed. Sooner is better. A dash means never.','settled'],['Swings','','How many times it crossed from one side to the other. 0 to 3 is calm.','crossings'],['Heading','°','Which way it pointed at the end, from encoders.','heading']];
export function table(runs,selected,colorOf){
 if(!runs.length)return '<p class="empty">No saved runs here yet. Do a run in P Controller or PI Controller and save it, then come back.</p>';
 const fair=runs.filter(r=>selected.has(r.id)&&r.stop==='target'&&r.config.mode!==0),best={};
 if(fair.length>1)for(const [,,,k] of columns){const v=fair.map(r=>metrics(r)[k]).filter(Number.isFinite).map(Math.abs);if(new Set(v.map(x=>x.toFixed(1))).size>1)best[k]=Math.min(...v);}
 return '<table class="gain-table"><thead><tr><th>Pick</th><th>Watch</th><th>Run</th><th>Gains</th>'+columns.map(([t,u,h])=>'<th title="'+h+'">'+t+(u?' <span class="unit">'+u+'</span>':'')+'</th>').join('')+'<th>What it suggests</th></tr></thead><tbody>'+runs.map(r=>{const m=metrics(r),[cls,text]=verdict(r),on=selected.has(r.id);return '<tr class="'+(on?'chosen':'')+'"><td><label class="pick"><input type="checkbox" aria-label="Select '+esc(r.label)+'" data-pick="'+r.id+'" '+(on?'checked':'')+'>'+(on?'<i style="background:'+colorOf(r.id)+'"></i>':'')+'</label></td><td><button data-replay="'+r.id+'" aria-label="Replay '+esc(r.label)+'">Replay</button><button data-compare="'+r.id+'" aria-label="Compare '+esc(r.label)+' with another run">Compare</button></td><td>'+esc(r.label)+'<br><small>'+(r.source==='simulation'?'simulation':r.source==='hardware'?'robot':'imported')+', '+r.config.target+' mm, PWM '+r.config.pwm+'</small></td><td><b>'+gainName(r)+'</b></td>'+columns.map(([,,,k])=>{const win=on&&fair.includes(r)&&Number.isFinite(m[k])&&Math.abs(m[k])===best[k];return '<td class="num'+(win?' best':'')+'">'+n(m[k],k==='crossings'?0:1)+(win?'<small>best</small>':'')+'</td>';}).join('')+'<td class="says '+cls+'">'+esc(text)+'</td></tr>';}).join('')+'</tbody></table>';
}
export const glossary='<dl class="glossary">'+columns.map(([t,u,h])=>'<div><dt>'+t+(u?' ('+u+')':'')+'</dt><dd>'+h+'</dd></div>').join('')+'</dl>';
export const facts=picked=>picked.filter(r=>r.stop==='target').map(r=>{const m=metrics(r);return gainName(r)+': largest '+n(m.max)+' mm, end '+n(m.final)+' mm, settled '+(m.settled===null?'never':n(m.settled)+' s')+', '+m.crossings+' swings.';}).join('\n');
