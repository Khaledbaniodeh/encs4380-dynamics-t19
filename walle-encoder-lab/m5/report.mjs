import {motionData,postStopNote} from './poststop.mjs?v=2';
// Builds the printable M5 report from what the lab saved in this browser. It reports; it never fills in a missing number.
import {defaults,metrics,status,streak,modes} from './model.mjs?v=10';
import {evidence} from './readings.mjs?v=10';
import {diagnose,stopName,BODY,PITCH} from './diagnose.mjs?v=10';
import {gainName,fairness} from './gains.mjs?v=10';
import {graph} from './chart.mjs?v=11';
import {MAPPING} from './safety.mjs?v=10';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—';
export const palette=['#1f6fd0','#c4500f','#00876c','#8a4fd0','#b8326f','#7a6a00'];
const PAPER={'#0b131c':'#ffffff','#edf6ff':'#14202b','#22303d':'#e1e6ea','#a5b3c2':'#4c5a66','#bdcbd8':'#7b8893','#d5dfe7':'#25323d','#8fe3b0':'#1f9d62'};
const paper=(title,series,opt)=>graph(title,series.map((s,i)=>({...s,color:s.color||palette[i%palette.length]})),opt).replace(/#[0-9a-f]{6}/g,c=>PAPER[c]||c);
const u=(v,unit,d=1)=>Number.isFinite(v)?n(v,d)+unit:'—';
const gainKey=r=>r.config.mode+'/'+r.config.kp+'/'+(r.config.mode===1?0:r.config.ki);

// Chooses what goes in. Only robot runs count; the practice copy swaps in simulation runs and says so.
export function collect({runs=[],series,calibration=null,preference='',config=defaults},{practice=false,gainIds=null}={}){
 const from=runs.filter(r=>r.source===(practice?'simulation':'hardware')&&r.config&&Array.isArray(r.data)&&r.data.length),done=r=>r.stop==='target',latest=a=>a.at(-1)||null;
 const open=from.filter(r=>r.config.mode===0&&done(r)),full=open.filter(r=>r.config.target>=900),measured=full.filter(r=>Number.isFinite(r.physical?.drift));
 const candidates=from.filter(r=>[1,2].includes(r.config.mode)&&done(r));let gains;
 if(gainIds)gains=candidates.filter(r=>gainIds.includes(r.id));else{const by=new Map();for(const r of candidates)by.set(gainKey(r),r);gains=[...by.values()].slice(-6);}
 const attempts=from.filter(r=>r.section==='Final Acceptance'&&(practice||r.series===series.id)),passes=practice?0:streak(runs,series),usable=!!calibration&&calibration.mapping===MAPPING;
 return {practice,series,preference,calibration:usable?calibration:null,open,baseline:latest(measured)||latest(full)||latest(open),gains,candidates,wall:latest(from.filter(r=>r.config.mode===3&&done(r))),profile:latest(from.filter(r=>r.config.mode===4&&done(r))),attempts,passes,passed:passes>=3,
  failed:from.filter(r=>!done(r)&&r.section!=='Final Acceptance'),config:latest(attempts)?.config||latest(from)?.config||config,
  needs:evidence(runs,{calibrated:usable,streak:streak(runs,series),preference})};
}
export function driftText(r){
 if(!r)return '';const d=r.physical?.drift,far=Number.isFinite(r.physical?.distance)?r.physical.distance:r.config.target,base='With PWM '+r.config.pwm+' on both motors, WALL.E ';
 if(!Number.isFinite(d))return base+'drove '+r.config.target+' mm. The drift was not measured with a ruler.';
 return base+(d===0?'ended on the centre line after ':'ended '+n(Math.abs(d))+' mm to the '+(d>0?'left':'right')+' after ')+n(far,0)+' mm.';
}
export function wallShare(r){const m=r.data.filter(t=>t.running),ok=m.filter(t=>t.left>0&&t.right>0&&t.left<=r.config.wallThreshold&&t.right<=r.config.wallThreshold);return m.length?ok.length/m.length:0;}

const table=(head,rows)=>'<table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
const missing=(text,go)=>'<p class="missing">Not recorded yet. <span class="screen">'+text+(go!==undefined?' <a href="index.html#section-'+go+'">Open that step</a>':'')+'</span></p>';
const line=(name,data,y,x=t=>t.elapsed/1000,color)=>({name,color,points:data.map(t=>[x(t),y(t)])}),travelled=t=>t.distance,seen=k=>t=>t[k]>0?t[k]:NaN;
const video=v=>/^https?:\/\//.test(v||'')?'<a href="'+esc(v)+'">'+esc(v)+'</a>':esc(v)||'—';
export function render(d){
 const c=d.config,m=d.gains.map(r=>[r,metrics(r)]),b=d.baseline,tol=d.series.tolerance;
 const found={'Centre calibration':d.calibration?'Left '+n(d.calibration.refL)+' mm, right '+n(d.calibration.refR)+' mm':'','Open loop':b&&Number.isFinite(b.physical?.drift)?n(Math.abs(b.physical.drift))+' mm drift':'','Balance the wheels':d.gains.length?new Set(d.gains.map(gainKey)).size+' settings'+(d.preference?', choice explained':', choice not explained'):'','Centre between walls':d.wall?'Done, both walls seen '+Math.round(wallShare(d.wall)*100)+'% of the run':'','Speed profile':d.profile?'PWM '+d.profile.config.startPWM+' to '+d.profile.config.cruise+' and back':'','Final acceptance':d.practice?'Simulation never counts':d.passes+' of 3 in a row'};
 let o='<section><h2>Result</h2>'+table(['Part','What M5 asks for','What we have','Status'],d.needs.map(e=>[esc(e.title),esc(e.need.replace(/, then write why you chose one/,', with a reason')),esc(found[e.title])||'—',d.practice?'Practice':e.done?'<b class="ok">Done</b>':'<b class="no">Missing</b>']))+'</section>';
 o+='<section><h2>Robot and corridor</h2><div class="pairs">'+[['Robot footprint',BODY+' × '+BODY+' mm'],['Track width',n(c.track)+' mm'],['Wheel diameter',n(c.diameter)+' mm'],['Ticks per mm','left '+n(c.ticksL,4)+', right '+n(c.ticksR,4)],['Corridor inside width',c.corridor+' mm'],['Room on each side',n((c.corridor-BODY)/2,0)+' mm'],['Post spacing',PITCH+' mm'],['Target',d.series.target+' ± '+tol+' mm']].map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('')+'</div>'
  +(d.calibration?'<p>Side sensors with the robot centred: left '+n(d.calibration.refL)+' mm (spread '+n(d.calibration.sdL,2)+'), right '+n(d.calibration.refR)+' mm (spread '+n(d.calibration.sdR,2)+'), from '+d.calibration.samples.length+' fresh pairs. Spread is one standard deviation.</p>':'')+'</section>';
 o+='<section><h2>1. Open loop, before any control</h2>'+(b?'<p class="lead">'+esc(driftText(b))+'</p><figure>'+paper('Sideways drift, estimated from encoders',d.open.slice(-4).map(r=>line(r.label||'Run',r.data,t=>t.y,travelled)),{xLabel:'Distance (mm)',yLabel:'mm, + is left',W:720,H:230})+'</figure>'
  +table(['Run','PWM','Distance by ruler','Drift by ruler','Heading by ruler','Drift by encoders'],d.open.slice(-6).map(r=>[esc(r.label),r.config.pwm,u(r.physical?.distance,' mm'),u(r.physical?.drift,' mm'),u(r.physical?.heading,'°'),n(metrics(r).lateral)+' mm'])):missing('Run Open Loop for 910 mm and measure the drift with a ruler.',2))+'</section>';
 o+='<section><h2>2. P and PI on the wheel difference</h2>'+(m.length?'<div class="screen">'+fairness(d.gains)+'</div><figure>'+paper('Right wheel minus left wheel',m.map(([r])=>line(gainName(r),r.data,t=>t.error)),{yLabel:'mm',band:2,W:720,H:290})+'</figure>'
  +table(['Gains','Distance','PWM','Largest','At the end','Settled in ±2 mm','Swings','Drift by ruler'],m.map(([r,k])=>['<b>'+gainName(r)+'</b>',r.config.target+' mm',r.config.pwm,n(k.max)+' mm',n(k.final)+' mm',k.settled===null?'Never':n(k.settled)+' s',k.crossings,u(k.physicalDrift,' mm')])):missing('Record P or PI at three gain settings on the robot.',3))
  +'<h3>Our choice and reason</h3>'+(d.preference?'<p class="said">'+esc(d.preference)+'</p>':missing('Write it in Gain Comparison and press Save justification.',5))+'</section>';
 const w=d.wall;o+='<section><h2>3. Centring between walls</h2>'+(w?'<p class="lead">'+gainName(w)+', wall gain '+w.config.wallGain+'. Both walls were in range for '+Math.round(wallShare(w)*100)+'% of the run. For the rest, steering used the encoders alone.</p><div class="two"><figure>'+paper('Side sensors',[line('Left',w.data,seen('left'),travelled),line('Right',w.data,seen('right'),travelled)],{xLabel:'Distance (mm)',yLabel:'mm'})+'</figure><figure>'+paper('Steering from the walls',[line('Wall part',w.data,t=>t.w,travelled),line('Total',w.data,t=>t.correction,travelled)],{xLabel:'Distance (mm)',yLabel:'PWM'})+'</figure></div>':missing('Finish one Wall Centering run on the robot.',6))+'</section>';
 const p=d.profile;o+='<section><h2>4. Speed profile</h2>'+(p?'<p class="lead">Starts at PWM '+p.config.startPWM+', cruises at '+p.config.cruise+', and slows down over the last '+p.config.decel+' mm. Stopped at '+(Number.isFinite(p.physical?.distance)?n(p.physical.distance)+' mm by ruler':n(p.data.at(-1).distance)+' mm by encoders')+' for a '+p.config.target+' mm target.</p><div class="two"><figure>'+paper('Base PWM along the corridor',[line('Base PWM',p.data,t=>t.base,travelled)],{xLabel:'Distance (mm)',yLabel:'PWM'})+'</figure><figure>'+(p.postStop?.length?paper('Wheel speed over time',[line('Left',motionData(p),t=>t.vl),line('Right',motionData(p),t=>t.vr)],{yLabel:'mm/s'}):paper('Wheel speed along the corridor',[line('Left',p.data,t=>t.vl,travelled),line('Right',p.data,t=>t.vr,travelled)],{xLabel:'Distance (mm)',yLabel:'mm/s'}))+'</figure></div>'+(postStopNote(p)?'<p>'+esc(postStopNote(p))+'</p>':''):missing('Finish one Speed Profile run on the robot.',7))+'</section>';
 o+='<section><h2>5. Acceptance test</h2>'+(d.attempts.length?'<p class="lead">'+(d.practice?'Simulation attempts, shown only to preview the layout.':d.passed?'Passed: '+d.passes+' runs in a row within '+tol+' mm, with no wall contact.':'Not passed yet: '+d.passes+' of 3 runs in a row.')+' Every attempt in this series is listed, failures included.</p>'
  +table(['#','Distance by ruler','Error','Wall contact','In the centre','Result','Video'],d.attempts.map((r,i)=>{const s=status(r,d.series),q=r.physical||{};return [i+1,u(q.distance,' mm'),Number.isFinite(q.distance)?n(q.distance-d.series.target)+' mm':'—',q.contact==='no'?'None':q.contact==='yes'?'Touched':'Not checked',q.centre==='yes'?'Yes':q.centre==='no'?'No':'Not checked',s==='PASS'?'<b class="ok">Pass</b>':'<b class="no">'+esc(r.stop!=='target'?stopName(r.stop):s)+'</b>',video(q.video)];})):missing('Do three Final Acceptance runs in a row and film them.',8))+'</section>';
 if(d.failed.length)o+='<section><h2>Problems we met</h2>'+table(['Run','What happened','Where','Part'],d.failed.slice(-8).map(r=>{const x=diagnose(r,{calibrated:r.calibrated??false});return [esc(r.label)+'<br><small>'+modes[r.config.mode]+'</small>',esc(x.title),esc(x.where)||'—',esc(x.part)];}))+'</section>';
 return o;
}
