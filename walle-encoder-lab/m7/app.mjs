// The M7 page: which run is open, where the replay is, and what each button does. It listens to the robot and reads logs. It never sends a move.
import {parseMaze,looksLikeMaze,looksLikeGoal,parseGoalFile,mazeToAscii,DIRS,key,opp} from './analyzer.mjs?v=5';
import {readLog,liveLine,mapAt,blank,SENSORS} from './log.mjs?v=5';
import {legsOf,poseAt,lengths,step} from './replay.mjs?v=5';
import {motions,motionAt,readingAt} from './motion.mjs?v=5';
import {stops,centresOf,tailOf,clockOf} from './path.mjs?v=5';
import {Dash} from './instruments.mjs?v=5';
import {Graph,rowsOf} from './graph.mjs?v=5';
import {openMaze,drive} from './simulate.mjs?v=5';
import {drawMap,esc} from './map2d.mjs?v=5';
import {FlatMap} from './flat.mjs?v=5';
import {passChecks,phases,NAMES} from './checks.mjs?v=5';
import {summary,threshold,typed,fromRun,toCsv,wrongReadings,ENOUGH} from './sensors.mjs?v=5';
import {markdown} from './report.mjs?v=5';
import {openStore,nameFor} from './store.mjs?v=5';
import {LogSerial} from './live.mjs?v=5';
import {example} from './example.mjs?v=5';
import * as P from './panels.mjs?v=5';
const $=i=>document.getElementById(i),load=(k,f)=>{try{return JSON.parse(localStorage.getItem('walle-m7-v1-'+k))??f;}catch{return f;}},save=(k,v)=>{try{localStorage.setItem('walle-m7-v1-'+k,JSON.stringify(v));}catch{say('This browser is full, so this change will be lost when the page closes.',true);}};
const SECTIONS=[['walls','Wall limits',0],['ready','Readiness',0],['maze','Maze & replay',1],['race','Explore and race',1],['real','Real maze',2],['wrong','Wrong readings',2],['report','Report & export',2]],GROUPS=['1. Prepare','2. Run','3. Prove'];
const EX={id:'example',...example()},st={runs:[],run:null,log:null,ref:null,rows:load('walls',[]).filter(r=>SENSORS.includes(r?.sensor)&&Number.isFinite(r.mm)),answers:load('answers',{}),probe:{on:false,left:0,see:{left:'',front:'',right:''},say:''},layers:{p0:true,p1:false,p2:true,best:false,visits:false},pick:null,draft:null,dumpAt:null,filter:'',find:'',section:'maze',u:0,playing:false,speed:1,flat:false,live:false};
let store,robot=null,no3d=false,legs=[],times=[],moved=[],dash=null,clock=0,limits={},cells=null,drawnAt='';
let places=[],watch=null,tail=null,onTail=null,graph=null,rows=null,map=null,extra=[];const slip={x:0,y:0,deg:0}; // real motion: where it stood at each stop, the clock of the log, and the move that is still going on
const say=(t,warn=false)=>{$('notice').textContent=t;$('notice').classList.toggle('warn',warn);};

/* Runs */
function pickRuns(){const o=[EX,...st.runs];$('runs').innerHTML=o.map(r=>`<option value="${r.id}" ${r.id===st.run?.id?'selected':''}>${esc(r.name)}</option>`).join('');const n=st.log?.run.runs.length||1;if(n>1)$('runs').insertAdjacentHTML('beforeend','<optgroup label="Runs inside this log">'+st.log.run.runs.map((_,i)=>`<option value="part:${i}">Run ${i+1} of ${n}${i===st.log.run.runIndex?' (open)':''}</option>`).join('')+'</optgroup>');}
function open(run,{part,at='end',keep=false}={}){
 if(!keep){st.playing=false;st.draft=null;st.dumpAt=null;st.pick=null;st.mazeError='';}
 st.run=run;st.log=readLog(run.text,part===undefined?undefined:{run:part});refresh();if(!keep){st.u=at==='end'?legs.length:0;save('last',run.id);}pickRuns();simBar();if(keep&&document.activeElement?.closest('#panel'))top();else render(); // lines keep arriving while somebody types
}
// After the log or the real maze changed
function refresh(){st.ref=null;if(st.run.maze)try{st.ref=parseMaze(st.run.maze);}catch{}moved=st.log.run.ok?motions(st.log):[];places=st.log.run.ok?stops(st.log,moved,centresOf(st.log.senses,st.rows)):[];legs=st.log.run.ok?legsOf(st.log.run,moved,{log:st.log,stops:places}):[];times=st.log.run.ok?lengths(st.log):[];watch=st.log.run.ok?clockOf(st.log):null;extra=[];onTail=null;regrow();cells=null;const s=summary(st.rows);limits=Object.fromEntries(SENSORS.map(k=>[k,threshold(s[k])]));}
const keepRun=async()=>{if(st.run.id==='example')return;try{await store.put({...st.run});}catch{say('This run could not be saved in this browser. Save its log from Report & export.',true);}};
async function add(name,text,more={}){const r={id:Date.now(),name:nameFor(st.runs,name),text,maze:null,photo:null,...more};while(st.runs.some(x=>x.id===r.id))r.id++;st.runs.push(r);st.run=r;await keepRun();return r;}
async function files(list){
 let log=null,maze=null,goal=null,mazeName='';for(const f of list){if(f.size>12e6){say(f.name+' is too big for a robot log.',true);return;}const t=await f.text();if(looksLikeGoal(t))goal=t;else if(looksLikeMaze(t)){maze=t;mazeName=f.name;}else log={name:f.name,text:t};}
 if(log){if(!readLog(log.text).run.ok){say(log.name+': '+readLog(log.text).run.fatal,true);return;}const same=st.runs.find(r=>r.text===log.text&&!r.sim),r=same||await add(log.name,log.text);open(r);show('maze');say(same?'This log is already saved as "'+r.name+'".':'Opened '+r.name+'.'+(store.lasting?'':' It stays only until the page closes.'));}
 if(maze&&!log&&!(st.section==='real'&&!st.run.sim&&st.run.id!=='example')){await simulate(mazeName,maze,goal||'');return;}
 if(maze)useMaze(maze);if(goal&&!maze&&st.run.sim){await simulate(st.run.sim.file,st.run.maze,goal);return;}if(goal&&st.log.run.ok){const g=parseGoalFile(goal);say(String(g)===String(st.log.run.goal)?'The goal file has the same goal as the log.':'The goal file says cell ('+g[0]+', '+g[1]+') to ('+g[2]+', '+g[3]+'), the log says otherwise.',String(g)!==String(st.log.run.goal));}
}
// A maze file from the team, driven by the page's own simple driver (simulate.mjs), the way M1 opened mazes in mms
async function simulate(file,text,goal){
 let m,d;try{m=openMaze(text,goal);d=drive(m);}catch(e){say((file?file+': ':'')+e.message,true);return false;}
 const base=String(file||'Maze').replace(/\.(txt|maze?|num)$/i,''),same=st.runs.find(r=>r.sim&&r.text===d.text&&r.sim.file===file),r=same||await add(base+', simulated',d.text,{maze:d.maze,sim:{file,goal:m.goal.join(',')}});
 open(r,{at:0});show('maze');say('Simulated run in '+base+', '+m.w+'×'+m.h+', goal '+m.goal.join(',')+(m.centre?' (the middle, as in mms).':'.')+(m.note?' '+m.note:''));play(true);return true;
}
function simBar(){
 const s=st.run.sim;$('sim').hidden=!s;if(s)$('sim').innerHTML='<label>Goal <input id="goal-text" value="'+esc(s.goal)+'" size="9" spellcheck="false" aria-describedby="sim-note"></label><button data-do="sim-goal">Drive again</button><span class="muted" id="sim-note">Driven by a simple test driver, not by your solver. For your solver, run it in mms, save its output, and open that text together with this maze.</span>';
}
function useMaze(text){
 try{const m=parseMaze(text);if(st.run.id==='example'||st.run.sim){st.mazeError='This made-up run has its own maze. Open a run of the robot to add its maze.';}else{st.run.maze=text;st.mazeError='';void keepRun();say('Real maze added, '+m.w+'×'+m.h+'.');}}catch(e){st.mazeError='This is not a maze text: '+e.message;}
 refresh();render();
}

/* Replay. The 3D view, the 2D map and the numbers all follow st.u, the number of moves driven so far. */
const now=()=>{const p=onTail||poseAt(st.log.run,legs,st.u);return st.live&&st.playing?{...p,x:p.x+slip.x,y:p.y+slip.y,deg:p.deg+slip.deg}:p;};
// The move that is still going on, from the live lines that came after the last finished move
function regrow(){const {log}=st;tail=log.run.ok&&st.live?tailOf(log,moved,places,legs,extra):null;rows=log.run.ok&&log.timed?rowsOf(log,legs,moved,tail):null;}
function words(p){return st.live&&st.playing?'Live, '+['exploring','returning','speed run'][p.phase]:p.i<0?'At the start':st.u>=legs.length&&st.log.run.markers.done[2]?'Second run reached the goal':['Exploring','Returning to the start','Speed run'][p.phase];}
const where=p=>{$('st-now').textContent=p.i<0?'At the start':NAMES[p.phase]+', cell ('+p.cell.join(', ')+')';};
function draw(){
 const {log}=st;if(!log.run.ok)return;const p=now(),at=Math.floor(st.u+1e-6);if(!cells||cells.at!==at){cells=mapAt(log.run,log.senses,at);Object.defineProperty(cells,'at',{value:at});}
 const real=st.ref&&st.ref.w===log.run.w&&st.ref.h===log.run.h?st.ref.cells:cells,motion=motionAt(log,legs,moved,st.u,p),reading=readingAt(log,legs,st.u,real,p,limits),w=words(p);dash??=new Dash($('dash'));dash.update({motion,reading,limits,timed:log.timed,flowing:log.live.length>0||extra.length>0,made:!!log.run.synthetic,clock},!st.playing);
 if(robot&&!no3d)robot.set({run:log.run,legs,pose:p,cells,ref:st.ref,motion,reading,words:w});if(st.flat||no3d){(map??=new FlatMap($('flat-map'))).set({run:log.run,legs,pose:p,cells,ref:st.ref,motion,reading,title:'Maze at move '+at},clock);document.querySelector('#three .readout').textContent=w;}
 $('graph').hidden=!rows?.speed.length;if(rows?.speed.length){graph??=new Graph($('graph-lines'),{onPick:t=>go(watch.u(t)),onSay:t=>{$('graph-say').textContent=t;}});graph.set(rows,p.live?.t??watch.t(st.u));}
 $('at').value=st.u;$('at-text').textContent=legs.length?'Move '+Math.min(legs.length,Math.ceil(st.u-1e-6))+' of '+legs.length:'No moves yet';where(p);$('play').textContent=st.playing?(st.live?'Stop following':'Pause'):st.live?'Follow live':st.u>=legs.length?'Play again':'Play';
 const k=[p.cell,at,p.phase,log.lines.length,!!st.ref].join();if(k!==drawnAt){drawnAt=k;$('here').innerHTML=P.hereText({run:log.run,senses:log.senses},p,limits,cells,st.ref);$('mini').innerHTML=P.miniMap(log,st.u,st.ref);for(const b of $('phases').children)b.classList.toggle('on',+b.dataset.phase===p.phase);}
}
let then=0;function frame(t){const dt=Math.min(.05,(t-then)/1000);then=t;clock+=dt;if(!st.playing)return;const before=st.u;if(st.live&&(st.log.live?.length||extra.length)){follow(dt);requestAnimationFrame(frame);return;}st.u=st.live?Math.min(legs.length,st.u+dt*Math.max(1.4,(legs.length-st.u)*2.5)):step(times,st.u,dt*st.speed);if(!st.live&&st.u>=legs.length)st.playing=false;if(st.section==='maze'&&(st.u!==before||!st.playing))draw();requestAnimationFrame(frame);}
// Live, with a robot that sends live lines: the page shows the robot as it was 0.15 s ago, so the next line is already here and the motion has no gaps
// The shown moment runs like a clock. When lines come late the robot waits and then catches up a little faster, so it never jumps.
let shown=null;const heard=()=>(performance.now()-usb.t0)/1000-.15,tick=dt=>{const late=heard()-shown;shown=shown===null||Math.abs(late)>1.5?heard():shown+dt*Math.max(.5,Math.min(2,1+late*4));return shown;},place=t=>{st.u=Math.min(legs.length,Math.max(st.u,watch.u(t)));onTail=st.u>=legs.length&&tail&&t>tail.t0?tail.at(t):null;};
function follow(dt){const fade=Math.exp(-dt*5);for(const k in slip)slip[k]*=fade;if(!watch)return;place(tick(dt));if(st.section==='maze')draw();}
function play(on=!st.playing){if(on===st.playing||!legs.length&&!st.live)return;onTail=null;if(on&&!st.live&&st.u>=legs.length)st.u=0;st.playing=on;if(on){then=performance.now();requestAnimationFrame(frame);}draw();}
function go(u){st.playing=false;onTail=null;st.u=Math.max(0,Math.min(legs.length,u));if(st.section!=='maze')show('maze');else draw();}
function moments(){
 const {run,faults}=st.log,out=[['Start',0]];run.markers.done.forEach((m,i)=>{if(m)out.push([['Goal reached','Back at the start','Second run done'][i],m.moveIndex]);});for(const w of wrongReadings(st.log,st.ref).slice(0,4))out.push(['Wrong reading',w.moveIndex,1]);for(const f of faults.slice(0,2))out.push(['Robot stopped itself',f.moveIndex,1]);
 return '<span class="muted">Jump to</span>'+out.map(([t,u,bad])=>`<button data-jump="${u}" class="${bad?'bad':''}">${t}</button>`).join('');
}
async function start3d(){
 if(robot||no3d)return;robot={set(){}};let M;try{M=await import('./maze3d.mjs?v=5');}catch{lost();return;}
 $('stage-slot').innerHTML=M.stage();const box=$('three');box.addEventListener('no3d',lost);robot=new M.MazeRobot(box,{run:st.log.run,legs,pose:now(),cells:cells||blank(st.log.run.w,st.log.run.h),ref:st.ref,words:''});draw();
}
function lost(){no3d=true;robot=null;$('stage-slot').hidden=true;$('flat-map').hidden=false;for(const b of $('three').querySelectorAll('[data-view]'))b.disabled=true;$('flat').classList.add('active');say('The 3D view needs a graphics card and an internet connection. The 2D map shows the same run.');draw();}
function flat(on){if(no3d)return;st.flat=on;$('stage-slot').hidden=on;$('flat-map').hidden=!on;$('flat').classList.toggle('active',on);$('flat').setAttribute('aria-pressed',String(on));for(const b of $('three').querySelectorAll('[data-view]'))if(on)b.classList.remove('active');if(!on)robot?.mark?.();draw();}

/* Page */
function top(){
 const {run}=st.log,ok=run.ok,c=ok?passChecks(st.log,st.ref):[],met=c.filter(x=>x.state==='pass').length,ex=st.run.id==='example';$('connection').textContent=st.live?'Live from the ESP32':ex?'Example run':st.run.sim?'Simulated run':'Saved run';$('connection').className=st.live?'live':ex||st.run.sim?'example':'saved';
 if(ok)where(now());else $('st-now').textContent='—';$('st-maze').textContent=ok?run.w+' × '+run.h+(run.goal?', goal ('+run.goal[0]+', '+run.goal[1]+')':''):'Not known yet';const bad=run.dumps.filter(d=>!d.valid).length;$('st-log').textContent=!run.dumps.length?'No map yet':run.dumps.length+(run.dumps.length===1?' map, ':' maps, ')+(bad?bad+' damaged':'CRC right');
 $('pips').innerHTML=[0,1,2,3].map(i=>`<i class="${c[i]?.state==='pass'?'on':''}"></i>`).join('');$('pips').setAttribute('aria-label',met+' of 4 checks met');$('met').textContent=met+' of 4 checks met'+(run.synthetic?' in this made-up run':'')+(ok?'':'. Waiting for the first line of the log.');
 $('connect').textContent=st.live?'Disconnect':'Connect ESP32';$('connect').classList.toggle('primary',!st.live);$('runs').disabled=$('open').disabled=$('open-maze').disabled=st.live;
}
function render(){
 top();const maze=st.section==='maze';$('maze').hidden=!maze;$('panel').hidden=maze;for(const b of $('nav').querySelectorAll('button')){const on=b.dataset.go===st.section;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 $('section-title').textContent=SECTIONS.find(s=>s[0]===st.section)[1];
 if(maze){const ok=st.log.run.ok;for(const i of ['play','prev','next','at'])$(i).disabled=!ok||!legs.length&&!st.live;$('at').max=legs.length;$('passes').innerHTML=P.passList(st.log,st.ref);$('phases').innerHTML=P.phaseCards(st.log,ok?now().phase:null);$('moments').innerHTML=ok&&legs.length?moments():'';drawnAt='';$('stage-slot').hidden=!ok||st.flat||no3d;$('flat-map').hidden=ok&&!st.flat&&!no3d;$('three').classList.toggle('empty',!ok);if(ok){draw();void start3d();}else{$('flat-map').innerHTML='<p class="blank">'+(st.live?'Waiting for the first lines of the robot. Press its start switch.':esc(st.log.run.fatal))+'</p>';$('here').textContent='';$('mini').innerHTML='<p class="muted">No map yet.</p>';document.querySelector('#three .readout').textContent='';$('at-text').textContent='No moves yet';}return;}
 if(st.section==='ready'&&m6due){m6due=false;void readM6();}
 $('panel').innerHTML={walls:()=>P.wallsPanel(st),ready:()=>P.readyPanel(st),race:()=>P.racePanel(st),real:()=>P.realPanel(st),wrong:()=>P.wrongPanel(st),report:()=>P.reportPanel(st)}[st.section]();
}
// Readiness also reads the M6 page's own saved attempts. That code is only loaded when somebody opens the section.
let m6due=true;addEventListener('storage',e=>{if(e.key?.startsWith('walle-m6'))void readM6();});
async function readM6(){
 try{const M=await import('../m6/physical.mjs?v=4'),s=M.physicalSummary(M.readPhysicalRecords()),c=s.calibration;st.m6={track:c?.completed&&Number.isFinite(c.track)?c.track:null,tests:Object.fromEntries(['eight','loop','dead'].map(k=>[k,s.latest(k)?.status??null]))};}catch{st.m6=null;}
 const box=$('m6-state');if(box)box.outerHTML=P.m6Panel(st.m6);
}
function show(id,push=true){if(!SECTIONS.some(s=>s[0]===id))id='maze';st.section=id;m6due=true;st.playing=st.playing&&(id==='maze'||st.live);if(push&&location.hash!=='#'+id)history.pushState(null,'','#'+id);render();$('nav').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'});}
for(const [i,g] of GROUPS.entries()){const d=document.createElement('div');d.className='nav-group';const own=SECTIONS.filter(s=>s[2]===i);d.innerHTML=`<span style="grid-column:span ${own.length}">${g}</span>`+own.map(s=>`<button data-go="${s[0]}">${s[1].replace('&','&amp;')}</button>`).join('');$('nav').append(d);}
// The instruments stand beside the maze when there is room, and right under it when there is not
const wide=matchMedia('(min-width:1001px)'),seat=()=>{$('dash-side').hidden=!wide.matches;$(wide.matches?'dash-side':'dash-under').append($('dash'));};wide.onchange=seat;seat();
$('speeds').innerHTML=[.5,1,2,4].map(v=>`<button data-speed="${v}" class="${v===1?'active':''}" aria-pressed="${v===1}">${v}×</button>`).join('');

/* Live run over USB: only reading */
let due=0,lines=[];
const usb=new LogSerial({onLines(got){
 const fresh=[];let other=false;lines.push(...got);for(const l of got){const s=liveLine(l);if(s)fresh.push({...s,t:s.s+(st.log?.live?.length?st.log.shift:parseFloat(l.slice(1))-s.s)});else other=true;}
 // Live lines alone only move the robot. Anything else in the log is read as a whole.
 if(fresh.length&&st.live&&st.log?.run.ok){const end=tail?.t1;extra.push(...fresh);regrow();if(shown>end&&fresh[0].t-end<.4)shown=end;}if((other||!st.log?.run.ok)&&!due)due=setTimeout(arrive,220);
},onState(k,t){
 if(k==='on'){lines=[];void add('Live run, '+new Date().toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),'',{live:true}).then(r=>{st.live=usb.connected;open(r,{at:0});show('maze');if(st.live)play(true);arrive(!st.live);});}
 if(k==='off'&&st.live){st.live=false;st.playing=false;clearTimeout(due);due=0;arrive(true);}say(t,k==='off'&&t!=='Disconnected.');top();}});
let kept=0;function arrive(last){
 due=0;if(!st.run?.live||!lines.length){if(last===true&&st.run?.live&&!lines.length){const r=st.run;st.runs=st.runs.filter(x=>x!==r);void store.remove(r.id);open(EX);}return;}
 const was=st.log?.run.ok&&st.playing&&now(),u=st.u;st.run.text=lines.join('\n');open(st.run,{keep:true});st.u=Math.min(u,legs.length);
 // The stop has now been measured, which moves the robot by some millimetres. It glides there.
 if(was&&st.log.run.ok&&(st.log.live.length||extra.length)){for(const k in slip)slip[k]=0;place(shown??heard());const is=now();for(const k in slip){const d=was[k]-is[k];slip[k]=Math.abs(d)<(k==='deg'?40:.4)?d:0;}}
 if(last===true){st.u=legs.length;render();}if(last===true||Date.now()-kept>2000){kept=Date.now();void keepRun();}
}

/* Sensors, live, through the M6 read-only sketch */
let probe=null;const shownNow={};
async function connectProbe(){
 if(probe){await probe.disconnect?.();if(probe?.session)await probe.close(probe.session,'Disconnected.');return;}if(st.live){st.probe.say='The robot is connected for a run. Disconnect it first.';render();return;}
 const {M6Serial}=await import('../m6/transport.mjs?v=1');probe=new M6Serial({serial:navigator.serial,onState(k,t){st.probe.on=k==='verified';st.probe.say=t;if(k==='disconnected'){probe=null;st.probe.left=0;st.probe.on=false;}if(st.section==='walls')render();},onFrame(f){if(f.kind!=='telemetry')return;SENSORS.forEach((k,i)=>{shownNow[k]=f.ranges[i];const o=document.querySelector('[data-now='+k+']');if(o)o.textContent=f.ranges[i]<0?'nothing':f.ranges[i]+' mm';});
  if(st.probe.left){SENSORS.forEach((k,i)=>{if(st.probe.see[k])st.rows.push({sensor:k,wall:st.probe.see[k]==='1',mm:f.ranges[i]});});if(!--st.probe.left){save('walls',st.rows);refresh();st.probe.say='Recorded. Change what stands in front of the sensors and record again.';render();}else{const b=document.querySelector('[data-do=record]');if(b)b.textContent='Recording, '+st.probe.left+' left';}}}});
 await probe.connect();
}

/* Buttons */
function give(name,data,type='text/plain'){const a=document.createElement('a');a.href=typeof data==='string'&&data.startsWith('data:')?data:URL.createObjectURL(new Blob([data],{type}));a.download=name.replace(/[\\/:*?"<>|]+/g,'-');a.click();setTimeout(()=>{if(a.href.startsWith('blob:'))URL.revokeObjectURL(a.href);},4000);}
const PAINT='.ground{fill:#0b131b}.c{fill:#0f1822}.some{fill:#17232f}.full{fill:#1f2c3a}.goal{fill:#17503a}.start{fill:#1a3f54}.hatch{stroke:#8fe3b0;stroke-opacity:.16;stroke-width:3;fill:none}.shade{display:none}.rim{stroke:#f5a3a9;stroke-width:5.4;stroke-linecap:square;fill:none}.w{stroke:#d9414e;stroke-width:4;stroke-linecap:square}.q{stroke:#7f93a6;stroke-width:1.3;stroke-dasharray:4 5}.clash{stroke:#ffb067;stroke-width:4}.post{fill:#d9414e;stroke:#f5a3a9;stroke-width:.8}.bad line{stroke:#ffb067;stroke-width:4}.bad circle{fill:#38281a;stroke:#ffb067}.bad path{stroke:#ffcf9f;stroke-width:2;fill:none}text{font:500 11px Arial,sans-serif;fill:#a9bac9;text-anchor:middle}.name{font-size:9px;font-weight:650;fill:#d6ecf5}';
function mapFile(){const {run}=st.log,d=run.dumps.at(-1),s=drawMap({w:run.w,h:run.h,goal:run.goal,cells:d.cells,ref:st.ref,title:'Last map the robot sent'}),[,w,h]=s.match(/viewBox="0 0 (\S+) (\S+)"/);return {svg:s.replace('<svg ',`<svg xmlns="http://www.w3.org/2000/svg" width="${w*3}" height="${h*3}" `).replace('>',`><style>${PAINT}</style><rect width="100%" height="100%" fill="#0e161f"/>`),w:w*3,h:h*3};}
const picture=(src,W,H,fill)=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const k=W?1:Math.min(1,1400/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=W||Math.round(i.naturalWidth*k);c.height=H||Math.round(i.naturalHeight*k);const g=c.getContext('2d');if(fill){g.fillStyle=fill;g.fillRect(0,0,c.width,c.height);}g.drawImage(i,0,0,c.width,c.height);ok(c);};i.onerror=()=>no(Error('This file is not a picture this browser can open.'));i.src=src;});
const choose=(accept,done)=>{const i=document.createElement('input');i.type='file';i.accept=accept;i.onchange=()=>i.files[0]&&done(i.files[0]);i.click();},own=()=>{if(st.run.id!=='example'&&!st.run.sim)return true;st.mazeError=st.run.sim?'This run is simulated in this maze. Open or record a run of the robot first.':'This is the example run. Open or record a run of the robot first.';render();return false;};
let undo=null;const DO={
 'sim-goal':()=>void simulate(st.run.sim.file,st.run.maze,$('goal-text').value),
 csv:()=>give('m7-sensor-readings.csv',toCsv(st.rows),'text/csv'),
 'clear-walls':()=>{const was=st.rows;st.rows=[];save('walls',[]);refresh();render();undo=()=>{st.rows=was;save('walls',was);refresh();render();say('Readings are back.');};$('notice').innerHTML=was.length+' readings deleted. <button data-do="undo">Undo</button>';},
 undo:()=>{undo?.();undo=null;},probe:()=>void connectProbe().catch(e=>{st.probe.say=e.message;probe=null;render();}),
 record:()=>{for(const s of document.querySelectorAll('[data-side-of]'))st.probe.see[s.dataset.sideOf]=s.value;if(!SENSORS.some(k=>st.probe.see[k])){st.probe.say='First choose what stands in front of at least one sensor.';render();return;}st.probe.left=ENOUGH;st.probe.say='Keep the robot still.';render();},
 'from-run':()=>{const r=fromRun(st.log.senses,st.ref);st.rows.push(...r);save('walls',st.rows);refresh();render();say(r.length+' readings added from '+st.run.name+'.');},
 type:()=>{try{const v=typed($('type-mm').value),sensor=$('type-sensor').value,wall=$('type-wall').value==='1';st.rows.push(...v.map(mm=>({sensor,wall,mm})));save('walls',st.rows);refresh();render();$('type-sensor').value=sensor;$('type-wall').value=wall?'1':'0';say(v.length+(v.length===1?' reading':' readings')+' added.');}catch(e){$('type-error').textContent=e.message;}},
 draw:()=>{if(!own())return;const {w,h}=st.ref||st.log.run,c=blank(w,h);for(const k in c)c[k]=c[k].map((v,d)=>st.ref?st.ref.cells[k][d]:v==='?'?'0':v);st.draft={w,h,cells:c};st.mazeError='';render();},
 'draw-done':()=>{const d=st.draft;st.draft=null;useMaze(mazeToAscii(d.cells,d.w,d.h));},'draw-stop':()=>{st.draft=null;render();},
 'maze-open':()=>own()&&choose('.txt,.maz,text/plain',async f=>useMaze(await f.text())),'maze-paste':()=>own()&&useMaze($('maze-text').value),'maze-save':()=>give('maze.txt',st.run.maze),'maze-none':()=>{if(!own())return;st.run.maze=null;void keepRun();refresh();render();},
 photo:()=>own()&&choose('image/*',async f=>{const u=URL.createObjectURL(f);try{st.run.photo=(await picture(u)).toDataURL('image/jpeg',.82);st.mazeError='';void keepRun();}catch(e){say(e.message,true);}URL.revokeObjectURL(u);render();}),'photo-none':()=>{st.run.photo=null;void keepRun();render();},
 md:()=>give('m7-report.md',markdown({name:st.run.name,log:st.log,ref:st.ref,maze:st.run.maze,rows:st.rows,answers:st.answers}),'text/markdown'),log:()=>give(st.run.name.replace(/\.(txt|log)$/i,'')+'.txt',st.run.text),svg:()=>give('m7-map.svg',mapFile().svg,'image/svg+xml'),
 png:async()=>{const m=mapFile(),c=await picture('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(m.svg),m.w,m.h);give('m7-map.png',c.toDataURL('image/png'));},
 'delete-run':()=>{const r=st.run;st.runs=st.runs.filter(x=>x!==r);void store.remove(r.id);open(EX);undo=async()=>{st.runs.push(r);st.run=r;await keepRun();open(r);say(r.name+' is back.');};$('notice').innerHTML=esc(r.name)+' deleted. <button data-do="undo">Undo</button>';},
};
function press(side){const [x,y,d]=side.split(',').map(Number),c=st.draft.cells,v=c[key(x,y)][d]==='1'?'0':'1';c[key(x,y)][d]=v;c[key(x+DIRS[d][0],y+DIRS[d][1])][opp(d)]=v;render();document.querySelector('[data-side="'+side+'"]')?.focus();}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href="#real"]');if(a){e.preventDefault();show('real');return;}
 const s=e.target.closest('[data-side]');if(s){press(s.dataset.side);return;}const c=e.target.closest('.pickable [data-cell]');if(c){const p=c.dataset.cell.split(',').map(Number);st.pick=String(p)===String(st.pick)?null:p;render();return;}
 const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
 if(d.go)show(d.go);else if(d.jump!==undefined)go(+d.jump);else if(d.phase!==undefined)go(st.log.run.markers.start[d.phase]?.moveIndex??0),play(true);else if(d.dump!==undefined){st.dumpAt=+d.dump;render();}else if(d.filter!==undefined){st.filter=d.filter;render();}
 else if(d.speed){st.speed=+d.speed;for(const q of $('speeds').children){const on=q===b;q.classList.toggle('active',on);q.setAttribute('aria-pressed',String(on));}}
 else if(d.line){st.find='';render();const box=document.querySelector('.logbox').parentElement;box.querySelector('.muted').remove();box.querySelector('.logbox').outerHTML=P.logLines(st.log,{line:+d.line});$('line-'+d.line)?.scrollIntoView({block:'center'});}
 else if(d.view){if(st.flat)flat(false);}else if(d.do)void DO[d.do]?.();
});
document.addEventListener('input',e=>{const t=e.target,d=t.dataset;
 if(t.id==='at'){st.playing=false;st.u=+t.value;draw();}else if(d.answer){st.answers[d.answer]=t.value;save('answers',st.answers);}else if(d.tick){st.answers.ready={...st.answers.ready,[d.tick]:t.checked};save('answers',st.answers);}else if(d.layer){st.layers[d.layer]=t.checked;render();document.querySelector('[data-layer='+d.layer+']').focus();}
 else if(d.sideOf)st.probe.see[d.sideOf]=t.value;else if(t.id==='find'){st.find=t.value;const box=document.querySelector('.logbox').parentElement;box.querySelector(':scope>.muted').remove();box.querySelector('.logbox').outerHTML=P.logLines(st.log,{find:st.find,u:st.u});}});
document.addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey)return;const side=e.target.dataset?.side;if(side&&(e.key===' '||e.key==='Enter')){e.preventDefault();press(side);return;}
 if(st.section!=='maze'||e.target.closest('input:not(#at),textarea,select,button,a'))return;if(e.key===' '){e.preventDefault();play();}else if(e.key===','||e.key==='.'){e.preventDefault();go((e.key==='.'?Math.floor(st.u+1e-6):Math.ceil(st.u-1e-6))+(e.key==='.'?1:-1));}});
$('play').onclick=()=>play();$('prev').onclick=()=>go(Math.ceil(st.u-1e-6)-1);$('next').onclick=()=>go(Math.floor(st.u+1e-6)+1);$('flat').onclick=()=>flat(true);
$('open').onclick=()=>$('file').click();$('file').onchange=async()=>{const f=[...$('file').files];$('file').value='';await files(f);};$('open-maze').onclick=()=>$('maze-file').click();$('maze-file').onchange=async()=>{const f=[...$('maze-file').files];$('maze-file').value='';if(st.section==='real')show('maze');await files(f);};$('connect').onclick=()=>void(usb.connected?usb.close():probe?(say('The sensors are connected. Disconnect them in Wall limits first.',true)):usb.connect());
$('runs').onchange=()=>{const v=$('runs').value;say('');if(v.startsWith('part:'))open(st.run,{part:+v.slice(5)});else open(v==='example'?EX:st.runs.find(r=>String(r.id)===v));};
addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();document.body.classList.add('dropping');}});addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('dropping');});addEventListener('drop',e=>{document.body.classList.remove('dropping');if(e.dataTransfer.files.length&&!st.live){e.preventDefault();void files([...e.dataTransfer.files]);}});
addEventListener('popstate',()=>show(location.hash.slice(1)||'maze',false));addEventListener('beforeunload',e=>{if(st.live)e.preventDefault();});
store=await openStore();try{st.runs=(await store.all()).filter(r=>typeof r?.text==='string'&&r.text);}catch{}
st.section=SECTIONS.some(s=>s[0]===location.hash.slice(1))?location.hash.slice(1):'maze';open(st.runs.find(r=>r.id===load('last'))||EX);if(st.run===EX)say('The page made up this 4×4 maze and the run in it. Open your maze, open a saved log, or connect the ESP32 before a run.');
