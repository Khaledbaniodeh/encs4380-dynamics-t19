// Explains a run from its own telemetry: what happened, where, which part, and what to check. Never commands the robot.
import {fields} from './model.mjs?v=10';
export const PITCH=182,BODY=110; // cell pitch; the robot measures 110 x 110 mm
const mm=(v,d=0)=>Number.isFinite(v)?v.toFixed(d)+' mm':'unknown',sec=v=>Number.isFinite(v)?(v/1000).toFixed(1)+' s':'unknown';
// The middle of the robot starts on the line where cell 1 begins, so 910 mm ends on the line between cells 5 and 6.
export const cellName=x=>{const k=Math.round(x/PITCH);return k>0&&Math.abs(x-k*PITCH)<=12?'end of cell '+k:'cell '+Math.max(1,Math.floor(x/PITCH)+1);};
export const cellsFor=c=>Math.max(5,Math.ceil((c.target+BODY/2)/PITCH)); // cells to draw: past the front of the robot at the target
export function lateral(t,c,calibrated){
 const L=t.left>0&&t.left<=c.wallThreshold,R=t.right>0&&t.right<=c.wallThreshold;
 if(L&&R)return {y:((t.right-c.refR)-(t.left-c.refL))/2,from:'both side sensors'};
 if(calibrated&&L)return {y:c.refL-t.left,from:'left sensor'};
 if(calibrated&&R)return {y:t.right-c.refR,from:'right sensor'};
 return {y:Number.isFinite(t.y)?t.y:0,from:'encoders'};
}
// There is no bump sensor, so contact is inferred from the gap left between the chassis and each wall.
export function contacts(data,c,calibrated){
 const clear=(c.corridor-BODY)/2-2,out=[];let count=0,side='';
 for(const t of data){
  if(!t.running&&t!==data.at(-1))continue;
  const p=lateral(t,c,calibrated),a=Math.abs(t.heading||0),extra=BODY/2*(Math.cos(a)+Math.sin(a)-1);
  const s=t.front>0&&t.front<=12?'front':Math.abs(p.y)+extra>=clear?(p.y>0?'left':'right'):'';
  count=s&&s===side?count+1:s?1:0;side=s;if(count<2)continue;
  const prev=out.at(-1);if(prev&&prev.side===s&&t.elapsed-prev.until<1000)prev.until=t.elapsed;else out.push({side:s,x:t.x,elapsed:t.elapsed,until:t.elapsed,from:s==='front'?'front sensor':p.from});
 }
 return out;
}
const SHORT={target:'Reached the target','manual-stop':'Stopped by you',timeout:'Ran out of time','no-motion':'A wheel stopped turning','front-obstacle':'Obstacle in front','encoder-direction':'A wheel counted backwards',heartbeat:'Lost contact with this page','loop-stall':'ESP32 control loop froze','loop-overrun':'ESP32 control loop too slow','encoder-read':'Encoder counter failed','pwm-fault':'Motor PWM failed','bad-frame':'Corrupted USB command',reconnect:'The page reconnected','serial-loss':'USB connection lost','serial-disconnect':'You disconnected','communication-error':'ESP32 did not answer','page-interrupted':'Page closed or reloaded'};
export const stopName=s=>SHORT[s]||('Stopped: '+s);
function cause(run,c,last,hit){
 const d=run.data,since=d.filter(t=>last.elapsed-t.elapsed<=1000),dl=last.l-(since[0]?.l??0),dr=last.r-(since[0]?.r??0),avg=last.elapsed>0?last.distance/last.elapsed*1000:0;
 const S=(part,what,fix,go)=>({part,what,fix,go});
 switch(run.stop){
 case 'target':return S('None','WALL.E covered the distance you set.',[]);
 case 'manual-stop':return run.stale?S('USB link','Readings stopped arriving, so the page sent STOP.',['Check the USB cable and that the ESP32 is still powered.','Keep this tab in front during a run.']):S('You','STOP was pressed, so the run is incomplete.',['Clear the run and start again when ready.']);
 case 'no-motion':{const both=dl<1.5&&dr<1.5,side=dl<dr?'Left':'Right',start=last.distance<5;
  if(!both)return Object.assign(S(side+' wheel or its encoder',side+' counted '+mm(Math.min(dl,dr),1)+' in the last second while the other wheel moved '+mm(Math.max(dl,dr),1)+'.',['Lift the wheels and run "'+side+' forward" in the motor test.','Wheel turns but no count: check the '+side.toLowerCase()+' encoder A and B wires and its power.','Wheel does not turn: check that motor, its wires and the driver channel.'],{section:1,text:'Open motor tests'}),{title:side+' wheel stopped counting'});
  if(hit)return Object.assign(S('Robot against the '+(hit.side==='front'?'wall ahead':hit.side+' wall'),'Contact looks likely at '+mm(hit.x)+', then both wheels stopped turning.',['Move the robot back to the start line, centred between the walls.',run.config.mode===0?'Open loop cannot steer. Record this drift, then use P or PI.':'Check the side references, then raise Kp in small steps.']),{title:'Hit the '+(hit.side==='front'?'wall ahead':hit.side+' wall')});
  return start?Object.assign(S('Motor power, driver or both motors','Neither wheel moved after Start.',['Check the motor power switch and the battery.','Check STBY on GPIO 19 and the driver supply.','If the wheels only hum, raise Base PWM above the dead zone you measured in M4.'],{section:1,text:'Open motor tests'}),{title:'The robot did not move'}):Object.assign(S('Both wheels','Both wheels stopped after '+mm(last.distance)+'.',['Look for something blocking the robot.','Check the battery under load. A weak battery stops both motors.','Raise PWM a little if it stopped while slowing down.']),{title:'Both wheels stopped turning'});}
 case 'encoder-direction':{const bad=[last.l<0?'Left':'',last.r<0?'Right':''].filter(Boolean),name=bad.join(' and ')||'One';return S(name+' wheel direction',name+' wheel counted backwards ('+mm(last.l,1)+' left, '+mm(last.r,1)+' right).',['Lift the wheels and test "'+(bad[0]||'Left')+' forward".','Wheel turns forward: flip its encoder sign in Settings, Robot.','Wheel turns backward: swap its two motor wires.'],{section:1,text:'Open motor tests'});}
 case 'timeout':return S('Time limit','It covered '+mm(last.distance)+' of '+c.target+' mm in '+sec(last.elapsed)+', about '+avg.toFixed(0)+' mm/s.',[avg>5?'At this speed the run needs about '+Math.ceil(c.target/avg)+' s. Raise the time limit above that, or raise PWM.':'The robot barely moved. Check motor power and PWM.'],{group:'safety',text:'Open time limit'});
 case 'front-obstacle':return S('Front sensor','Something was '+mm(last.front>0?last.front:d.findLast?.(t=>t.front>0)?.front)+' ahead. The limit is '+c.frontStop+' mm.',['Clear the corridor in front of the robot.','Nothing there? Check that the front sensor does not see the floor or its own wires.','For a planned stop at an end wall, lower Front stop.'],{group:'safety',text:'Open front stop'});
 case 'heartbeat':return S('USB link or this browser tab','The ESP32 heard nothing from this page for 0.75 s, so it cut the motors.',['Keep this tab visible during the run. Browsers slow down hidden tabs.','Use a short USB data cable and keep it from pulling.']);
 case 'loop-stall':case 'loop-overrun':return S('ESP32 program','The control loop took '+(last.period>0?last.period+' ms':'too long')+'. It should take 20 ms.',['Press EN and repeat once.','If it returns, note the loop time and check what was added to the sketch.']);
 case 'encoder-read':return S('Encoder counter (PCNT)','The ESP32 could not read its pulse counter.',['Press EN. If it returns, upload the M5 sketch again.']);
 case 'pwm-fault':return S('Motor PWM output','The ESP32 could not set the motor PWM.',['Press EN. If it returns, check GPIO 26 and 18 are used only for PWM.']);
 case 'bad-frame':return S('USB cable','The ESP32 received a damaged command.',['Close Serial Monitor and any other program using the port.','Try another USB cable or port.']);
 case 'serial-loss':return /reset/i.test(run.loss||'')?Object.assign(S('ESP32 power','The ESP32 restarted in the middle of the run.',['This is often a voltage drop when the motors start. Measure 3.3 V and the battery under load.','Check the GND connection between battery, driver and ESP32.']),{title:'The ESP32 restarted'}):S('USB connection','The USB connection dropped during the run.',['Check the cable, then connect again.','Close Serial Monitor. Only one program can use the port.']);
 case 'communication-error':return S('USB link or sketch',run.loss||'The ESP32 did not confirm a command.',['Close Serial Monitor.','Make sure the M5 sketch is uploaded, not M4.','Press EN and connect again.']);
 case 'serial-disconnect':return S('You','The robot was disconnected during the run.',['Connect again and repeat.']);
 case 'page-interrupted':return S('Browser','The page was closed or reloaded during the run.',['The readings up to that point were kept. Repeat the run.']);
 default:return S('ESP32 program','The firmware reported "'+run.stop+'".',['Press EN and repeat. If it returns, search for this word in the sketch.']);
 }
}
export function diagnose(run,{calibrated=false}={}){
 const c=run.config,d=run.data||[],last=d.at(-1);
 if(!last)return {level:'fail',title:info.title||stopName(run.stop),where:'Before the first reading',part:'USB link or sketch',what:'The run ended before any reading arrived.',fix:['Check the USB cable, then press EN and connect again.'],checks:[],events:[]};
 const events=contacts(d,c,calibrated||run.source==='simulation'),info=cause(run,c,last,events.at(-1)),moving=d.filter(t=>t.running),share=f=>moving.length?moving.filter(f).length/moving.length:0;
 const walls=[3,5].includes(c.mode),gap=d.reduce((m,t,i)=>i?Math.max(m,t.ms-d[i-1].ms):m,0),lost=k=>share(t=>!(t[k]>0)),sat=share(t=>t.saturated),slow=Math.max(...d.map(t=>t.period||0)),turned=Math.max(...d.map(t=>Math.abs(t.deg||0)));
 const check=(name,ok,value,fix)=>({name,ok,value,fix});
 const checks=[check('Target',run.stop==='target',mm(last.distance,1)+' of '+c.target+' mm'),
  check('Wall contact',!events.length,events.length?events.map(e=>(e.side==='front'?'Front':e.side==='left'?'Left wall':'Right wall')+' at '+mm(e.x)+' ('+e.from+')').join(', '):'None seen. Look at the robot too.','Look at the robot and the wall there, then record the contact below.'),
  check('Heading, 5° or less',turned<=5,'Largest '+turned.toFixed(1)+'°',c.mode===0?'Expected in open loop. This is the drift you measure.':'Check ticks per mm for each wheel, then Kp.'),
  check('Steering limit',sat<=.2,(sat*100).toFixed(0)+'% of the run spent at the limit','Raise Steering limit, or leave more space between Base PWM and Maximum PWM.'),
  check('Readings',gap<=350,'Longest gap '+gap.toFixed(0)+' ms','Use a shorter USB cable and keep this tab in front.'),
  check('Control loop',slow<=40,'Slowest '+slow+' ms, nominal 20','Press EN and repeat.')];
 if(walls||lost('left')>.05||lost('right')>.05)checks.splice(2,0,check('Side sensors',lost('left')<=.05&&lost('right')<=.05,'Left missing '+(lost('left')*100).toFixed(0)+'%, right missing '+(lost('right')*100).toFixed(0)+'%',walls?'Wall steering switches off when a side is missing. Check that sensor.':'Not used in this test, but fix it before wall centring.'));
 const bad=checks.filter(k=>!k.ok),failed=!['target','manual-stop'].includes(run.stop)||run.stale;
 const level=failed?'fail':run.stop==='manual-stop'?'stopped':bad.length?'warn':'pass';
 const fix=[...info.fix];if(run.stop==='target')for(const k of bad)if(k.fix)fix.push(k.name+': '+k.fix);
 return {level,title:level==='warn'?'Reached the target, with '+(bad.length===1?'one problem':bad.length+' problems'):info.title||stopName(run.stop),where:run.stop==='target'&&!bad.length?'':mm(last.distance)+' from the start, '+cellName(last.x)+', after '+sec(last.elapsed),part:run.stop==='target'?(bad.length?bad.map(k=>k.name).join(', '):'None'):info.part,what:info.what,fix,go:info.go,checks,events};
}
export function motorCheck(command,data,c){
 const [L,R]=command.split(' ').map(Number),last=data.at(-1);if(!last)return {ok:false,text:'No reading arrived during the test. Check USB.'};
 const out=[['Left',L,last.l],['Right',R,last.r]].map(([n,want,got])=>{if(!want)return Math.abs(got)>3?{ok:false,text:n+' was off but counted '+mm(got,1)+'. The encoders or motors may be swapped.'}:null;if(Math.abs(got)<2)return {ok:false,text:n+' did not count. If the wheel turned, check its encoder wires. If not, check the motor and driver.'};return Math.sign(got)===Math.sign(want)?{ok:true,text:n+' moved '+mm(got,1)+', correct direction.'}:{ok:false,text:n+' counted the wrong way ('+mm(got,1)+'). If the wheel really turned '+(want>0?'forward':'backward')+', flip its sign in Settings, Robot. Otherwise swap its motor wires.'};}).filter(Boolean);
 return {ok:out.every(o=>o.ok),text:out.map(o=>o.text).join(' ')};
}
// Errors that happen outside a run.
export function explain(message){
 const m=String(message),x=(title,where,fix,go)=>({title,where,fix,go});
 if(/No port selected|NotFoundError/i.test(m))return x('No USB port chosen','Browser','Click Connect ESP32 again and choose the CP210x or CH340 port.');
 if(/Failed to open|already open|NetworkError/i.test(m))return x('The USB port is busy','USB port','Close Serial Monitor in Arduino IDE and other tabs of this lab, then connect again.');
 if(/Web Serial unavailable/i.test(m))return x('This browser cannot use USB','Browser','Open the lab in Chrome or Edge on a computer.');
 if(/PCNT\/PWM initialization/i.test(m))return x('Motor or encoder setup failed inside the ESP32','ESP32 program','Press EN. If it returns, upload the M5 sketch again.');
 if(/Missing acknowledgement/i.test(m))return x('The ESP32 did not answer','USB link or sketch','Close Serial Monitor, check that the M5 sketch is uploaded (not M4), press EN and connect again.');
 if(/Unexpected ESP32 reset/i.test(m))return x('The ESP32 restarted by itself','ESP32 power','Check the battery, 3.3 V and GND under load, then connect again.');
 if(/Serial (disconnected|writer)|device has been lost/i.test(m))return x('USB connection lost','USB cable or port','Check the cable, then connect again. The ESP32 stops the motors by itself after 0.75 s.');
 if(/rejected: configuration/i.test(m))return x('The ESP32 refused the settings','Settings','One value is outside what the sketch allows. Restore defaults, then change one value at a time.');
 if(/rejected: not-ready/i.test(m))return x('The ESP32 was not ready to start','USB link or encoders','Wait for fresh readings and start again. If it returns, press EN.');
 if(/rejected: busy/i.test(m))return x('A run is already active on the ESP32','ESP32','Press STOP, wait a second, then start again.');
 if(/rejected: bad-command/i.test(m))return x('The ESP32 did not understand the command','Sketch version','Upload the M5 sketch that comes with this lab.');
 return null;
}
export function configProblems(c){
 const out=[],add=(keys,text)=>out.push({keys,text});
 for(const [k,,min,max,,label] of fields)if(k!=='mode'&&(!Number.isFinite(c[k])||c[k]<min||c[k]>max))add([k],label.replace(/ \(.*/,'')+' must be between '+min+' and '+max+'.');
 if(out.length)return out;
 for(const k of ['signL','signR'])if(Math.abs(c[k])!==1)add([k],'Encoder sign must be 1 or -1.');
 if(c.pwm>c.maxPWM)add(['pwm','maxPWM'],'Base PWM is above Maximum PWM.');
 if(c.cruise>c.maxPWM)add(['cruise','maxPWM'],'Cruise PWM is above Maximum PWM.');
 if(c.startPWM>c.cruise)add(['startPWM','cruise'],'Starting PWM is above Cruise PWM.');
 for(const k of ['minL','minR'])if(c[k]>Math.min(c.pwm,c.startPWM))add([k,c.pwm<c.startPWM?'pwm':'startPWM'],'Minimum PWM is above Base or Starting PWM.');
 if(c.comp>=c.target/2)add(['comp','target'],'Early stop must be less than half the distance.');
 for(const k of ['refL','refR'])if(c[k]>=c.wallThreshold)add([k,'wallThreshold'],'Wall detection distance must be larger than both side references.');
 return out;
}
