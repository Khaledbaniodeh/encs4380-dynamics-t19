export const fields=[
 ['mode',0,0,5,1,'Controller mode'],['target',910,20,1500,1,'Target (mm)'],['pwm',55,35,180,1,'Equal/base PWM'],
 ['kp',.6,0,10,.05,'Kp (PWM/mm)'],['ki',.1,0,5,.02,'Ki (PWM/mm·s)'],['maxCorrection',25,0,90,1,'Max steering (PWM)'],['integralLimit',60,0,500,1,'Integral clamp (mm·s)'],
 ['ticksL',19.6422,1,100,.0001,'Left ticks/mm'],['ticksR',19.5134,1,100,.0001,'Right ticks/mm'],['signL',1,-1,1,2,'Left sign'],['signR',-1,-1,1,2,'Right sign'],['track',82,30,200,.1,'Track (mm)'],['diameter',43,10,100,.1,'Wheel diameter (mm)'],
 ['minL',35,0,100,1,'Left min PWM'],['minR',35,0,100,1,'Right min PWM'],['refL',35,10,150,.1,'Left centred reference (mm)'],['refR',35,10,150,.1,'Right centred reference (mm)'],['wallGain',.5,0,5,.05,'Wall gain (mm/mm)'],['wallMax',12,0,40,1,'Max wall target (mm)'],['wallThreshold',100,20,300,1,'Wall presence (mm)'],['hysteresis',8,0,30,1,'Wall hysteresis (mm)'],['filter',.35,.01,1,.01,'Wall filter α'],['age',250,100,1000,1,'Sensor valid age (ms)'],['frontStop',45,0,150,1,'Front stop (mm; 0 = off)'],
 ['startPWM',40,35,180,1,'Starting PWM'],['cruise',65,35,180,1,'Cruise PWM'],['maxPWM',90,35,180,1,'Maximum PWM'],['accel',150,0,1500,1,'Acceleration (mm)'],['decel',200,0,1500,1,'Deceleration (mm)'],['comp',0,0,749,1,'Stop compensation (mm)'],['timeout',25000,1000,60000,100,'Timeout (ms)'],['corridor',168,80,300,1,'Corridor width (mm)']
];
export const defaults=Object.fromEntries(fields.map(([k,v])=>[k,v]));
export const modes=['Open loop','Encoder P','Encoder PI','PI + wall','PI + profile','Combined'];
export const keys='ms,id,running,reason,rawL,rawR,l,r,vl,vr,x,y,heading,pwmL,pwmR,error,p,i,w,base,left,front,right,wall,phase,saturated,imu,period,countL,countF,countR,adc,elapsed,battery,readyL,readyF,readyR,ageL,ageF,ageR'.split(',');
export function parse(line){
 const [tag,...parts]=line.trim().split(',');
 if(tag==='M5H'&&parts.length===3&&parts[0]==='1'&&/^[01]$/.test(parts[1])&&parts[2]==='PCNT-TOF')return {tag,ready:parts[1]==='1'};
 if(tag==='M5A'&&parts.length===2&&/^(START|STOP|CONFIG)$/.test(parts[0])&&/^\d+$/.test(parts[1]))return {tag,command:parts[0],id:+parts[1]};
 if(tag==='M5X'&&parts.length===1&&/^[a-z-]+$/.test(parts[0]))return {tag,reason:parts[0]};
 if(tag==='M5BOOT'&&parts[0]==='1')return {tag};
 if(tag!=='M5T'||parts.length!==keys.length)return null;
 let t={tag};for(let j=0;j<keys.length;j++){const k=keys[j],v=parts[j];if(k==='reason'){if(!/^[a-z-]+$/.test(v))return null;t[k]=v;}else{if(!/^-?\d+(\.\d+)?$/.test(v)||!Number.isFinite(+v))return null;t[k]=+v;}}
 if(![0,1].includes(t.running)||Math.abs(t.pwmL)>180||Math.abs(t.pwmR)>180||t.id<0||t.elapsed<0)return null;
 t.distance=(t.l+t.r)/2;t.deg=t.heading*180/Math.PI;t.rawDifference=t.rawR-t.rawL;t.correction=t.p+t.i+t.w;return t;
}
export function validate(c){
 for(const [k,,min,max] of fields)if(!Number.isFinite(c[k])||c[k]<min||c[k]>max)throw Error('Out of range: '+k);
 if(!Number.isInteger(c.mode)||Math.abs(c.signL)!==1||Math.abs(c.signR)!==1||c.pwm>c.maxPWM||c.startPWM>c.cruise||c.cruise>c.maxPWM||Math.max(c.minL,c.minR)>Math.min(c.pwm,c.startPWM)||c.comp>=c.target/2||Math.max(c.refL,c.refR)>=c.wallThreshold)throw Error('Inconsistent limits, encoder signs, or wall references.');
 return c;
}
export function status(r,series){
 if(r.source!=='hardware')return 'Not live hardware';
 if(r.section!=='Final Acceptance'||r.series!==series.id)return 'Different acceptance series';
 if(r.config.target!==series.target||r.config.mode!==5)return 'Wrong target or controller';
 if(!Array.isArray(r.data)||r.data.length<2||!r.data.some(t=>t.running===1)||r.data.at(-1)?.running!==0)return 'Insufficient real telemetry';
 if(r.stop!=='target')return 'Incomplete: '+r.stop;
 if(!Number.isFinite(r.physical.distance))return 'Missing physical distance';
 if(Math.abs(r.physical.distance-series.target)>series.tolerance)return 'Outside physical tolerance';
 if(r.physical.contact!=='no')return 'Wall contact or unverified';
 if(r.physical.centre!=='yes')return 'Centre unverified';
 return 'PASS';
}
// The series in use. It must survive a reload, or earlier attempts would stop counting towards three in a row.
export function currentSeries(stored,runs,now=Date.now()){if(stored)return stored;const r=runs.filter(r=>r.section==='Final Acceptance'&&r.series&&r.source!=='imported-review').at(-1);return r?{target:910,tolerance:10,...r.seriesConfig,id:r.series}:{id:now,target:910,tolerance:10};}
export function streak(runs,series){let n=0;for(const r of runs.filter(r=>r.section==='Final Acceptance'&&r.series===series.id))n=status(r,series)==='PASS'?n+1:0;return n;}
export function metrics(run){
 const a=run.data,last=a.at(-1)||{},e=a.map(t=>t.error),mean=f=>e.length?e.reduce((s,v)=>s+f(v),0)/e.length:null;
 let crossings=0,previous=0;for(const v of e){if(Math.abs(v)<.5)continue;let s=Math.sign(v);if(previous&&s!==previous)crossings++;previous=s;}
 let settled=null;for(let j=0;j<a.length;j++)if(a.at(-1).elapsed-a[j].elapsed>=500&&a.slice(j).every(t=>Math.abs(t.error)<=2)){settled=a[j].elapsed/1000;break;}
 return {max:e.length?Math.max(...e.map(Math.abs)):null,mae:mean(Math.abs),rms:e.length?Math.sqrt(mean(v=>v*v)):null,final:last.error,heading:last.deg,lateral:last.y,physicalDrift:run.physical.drift,stopError:Number.isFinite(run.physical.distance)?run.physical.distance-run.config.target:null,crossings,settled};
}
export function csv(rows){if(!rows.length)return '';const k=[...new Set(rows.flatMap(Object.keys))],q=x=>'"'+String(x??'').replaceAll('"','""')+'"';return [k.map(q).join(','),...rows.map(r=>k.map(x=>q(r[x])).join(','))].join('\r\n');}
export const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
export function profile(c,d){const rem=c.target-c.comp-d;if(rem<=0)return 0;return c.startPWM+(c.cruise-c.startPWM)*Math.min(c.accel?clamp(d/c.accel,0,1):1,c.decel?clamp(rem/c.decel,0,1):1);}
