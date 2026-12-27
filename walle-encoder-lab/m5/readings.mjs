// Presentation only: turns the latest M5T frame into the engineer's readings panel.
import {SENSOR_MAP} from './safety.mjs?v=10';
const n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—';
const esc=s=>String(s??'—').replaceAll('&','&amp;').replaceAll('<','&lt;');
const WALLS=['Both walls','Left open','Right open','Both open','Sensor invalid'],PHASES=['Idle','Accelerating','Cruising','Decelerating'];
const pairs=a=>'<div class="pairs">'+a.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>';
const lr=(name,unit,l,r,diff)=>'<tr><th>'+name+(unit?' <span class="unit">'+unit+'</span>':'')+'</th><td class="L">'+l+'</td><td class="R">'+r+'</td><td>'+diff+'</td></tr>';
export function sensorState(t,k,limit,live){
 if(!live)return ['No data',''];
 if(!t['ready'+k])return ['Not started','fail'];
 if(!(t[SENSOR_MAP[k].name.toLowerCase()]>0))return ['No target','fail'];
 return t['age'+k]<=limit?['Valid','pass']:['Stale','fail'];
}
export function sensorHelp(t,live){
 if(!live)return '';
 const off=['L','F','R'].filter(k=>!t['ready'+k]);
 if(!off.length)return '';
 if(off.length===3)return 'No distance sensor started'+(t.imu?', but the IMU answers. Check the XSHUT wires on GPIO 23, 14 and 13':' and the IMU is silent. Check 3.3 V, GND, SDA 21 and SCL 22')+', then press EN. The firmware checks sensors only once, at power-up.';
 return off.map(k=>SENSOR_MAP[k].name+' (XSHUT GPIO '+SENSOR_MAP[k].gpio+')').join(' and ')+' did not start. Check that wiring, then press EN.';
}
// The panel shows the latest reading, but only twice a second, so the numbers can be read. A change of state (key) shows at once.
export class Calm{
 constructor(every=500){this.every=every;this.at=-Infinity;this.key=null;}
 due(key,now){if(key===this.key&&now-this.at<this.every)return false;this.key=key;this.at=now;return true;}
}
export function readings({t,c,live,sim,age,controller,target,runId,bad,firmware}){
 t=t||{};const has=Number.isFinite(t.ms),rpm=v=>n(v*60/(Math.PI*c.diameter),1),fl=t.rawL*c.signL,fr=t.rawR*c.signR;
 const bothWalls=t.left>0&&t.right>0&&t.left<=c.wallThreshold&&t.right<=c.wallThreshold,wallError=bothWalls?((t.right-c.refR)-(t.left-c.refL))/2:NaN;
 const tof=Object.entries(SENSOR_MAP).map(([k,m])=>{const v=t[m.name.toLowerCase()],[s,cls]=sensorState(t,k,c.age,live);
  return '<tr><th>'+m.name+'</th><td>'+(has&&v>0?n(v,0):'—')+'</td><td>'+n(t['rate'+k],1)+'</td><td>'+(has&&t['count'+k]>0?n(t['age'+k],0):'—')+'</td><td>'+(t['count'+k]??'—')+'</td><td class="'+cls+'">'+s+'</td></tr>';}).join('');
 return '<section><table><tr><th>Wheels</th><th>Left</th><th>Right</th><th>R − L</th></tr>'
  +lr('Speed','mm/s',n(t.vl),n(t.vr),n(t.vr-t.vl))+lr('Speed','rpm',rpm(t.vl),rpm(t.vr),rpm(t.vr-t.vl))
  +lr('Distance','mm',n(t.l),n(t.r),n(t.error,2))+lr('Forward ticks','',n(fl,0),n(fr,0),n(fr-fl,0))
  +lr('Raw ticks','',n(t.rawL,0),n(t.rawR,0),'')+lr('PWM','0–255',n(t.pwmL,0),n(t.pwmR,0),n(t.pwmR-t.pwmL,0))+'</table></section>'
  +'<section><h3>Controller <span class="unit">PWM</span></h3>'+pairs([['P',n(t.p,2)],['I',n(t.i,2)],['Wall',n(t.w,2)],['Total',n(t.correction,2)],['Base',n(t.base)],['Limited',has?(t.saturated?'Yes':'No'):'—'],['Mismatch',n(t.error,2)+' mm'],['Wall error',n(wallError)+' mm']])+'</section>'
  +'<section><h3>Position <span class="unit">from encoders</span></h3>'+pairs([['Forward X',n(t.x)+' mm'],['Left Y',n(t.y)+' mm'],['Heading',n(t.deg,2)+'°'],['Travelled',n(t.distance)+' mm'],['Target',target+' mm'],['Run time',n(t.elapsed/1000,2)+' s']])+'</section>'
  +'<section><table><tr><th>Distance</th><th>mm</th><th>Hz</th><th>Age ms</th><th>Count</th><th>State</th></tr>'+tof+'</table>'+(sensorHelp(t,live&&!sim)?'<p class="help">'+esc(sensorHelp(t,live&&!sim))+'</p>':'')+'</section>'
  +'<section><h3>System</h3>'+pairs([['Controller',controller],['Phase',has?(t.running?PHASES[t.phase]:'Stopped'):'—'],['Walls',WALLS[t.wall]],['Last stop',has&&!t.running?t.reason:'—'],['Packets',n(t.hz)+' Hz'],['Packet age',Number.isFinite(age)?age+' ms':'—'],['Loop',n(t.period,0)+' ms'],['Bad packets',bad],['Battery',!sim&&t.battery>0?n(t.battery,2)+' V':'—'],['ADC raw',sim?'—':t.adc],['IMU 0x68',sim||!has?'—':t.imu?'Found':'Not found'],['Firmware',firmware],['Run ID',runId]])+'</section>';
}
// Evidence required by the M5 milestone plan. Only stopped hardware runs count.
export function evidence(runs,{calibrated,streak,preference}){
 const hw=runs.filter(r=>r.source==='hardware'&&r.stop==='target'),full=r=>r.config.target>=900;
 const gains=new Set(hw.filter(r=>[1,2].includes(r.config.mode)).map(r=>r.config.kp+'/'+(r.config.mode===1?0:r.config.ki))).size;
 return [
  {task:'Setup',title:'Centre calibration',need:'20 valid pairs from the left and right sensors',have:calibrated?1:0,of:1,section:1},
  {task:'Task 1',title:'Open loop',need:'Five cells at equal PWM, with the drift measured by ruler',have:Math.min(1,hw.filter(r=>r.config.mode===0&&full(r)&&Number.isFinite(r.physical.drift)).length),of:1,section:2},
  {task:'Task 2',title:'Balance the wheels',need:'P then PI at three gain settings'+(preference?'':', then write why you chose one'),have:Math.min(3,gains),of:3,section:3,extra:!!preference},
  {task:'Task 3',title:'Centre between walls',need:'One completed run with wall correction',have:Math.min(1,hw.filter(r=>r.config.mode===3).length),of:1,section:6},
  {task:'Task 4',title:'Speed profile',need:'One completed run: accelerate, cruise, slow down',have:Math.min(1,hw.filter(r=>r.config.mode===4).length),of:1,section:7},
  {task:'Pass test',title:'Final acceptance',need:'Three runs in a row, 910 ± 10 mm, no wall contact',have:Math.min(3,streak),of:3,section:8}
 ].map(e=>({...e,done:e.have>=e.of&&e.extra!==false}));
}
