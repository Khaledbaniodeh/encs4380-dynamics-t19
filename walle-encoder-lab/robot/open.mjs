// Opens a lab from the drawing: the 3D robot leaves the page, comes apart, the camera goes to the part that lab is about, and the lab page
// grows out of it. Purely visual: it never talks to the robot. A click or Enter skips it, Esc cancels it, and Back finds the page as it was.
// Links keep working as plain links for new tabs, without the 3D view, and without script. Less motion: a short fade.
const TOTAL=3.25,clamp=v=>Math.max(0,Math.min(1,v)),mix=(a,b,k)=>a+(b-a)*k,ease=v=>{v=clamp(v);return v<.5?4*v*v*v:1-Math.pow(2-2*v,3)/2;},soft=v=>{v=clamp(v);return v*v*(3-2*v);};
// unit: the piece of the robot (model.mjs). wide: how many mm have to fit across the screen. from: the point the page grows out of.
const PARTS={
 m4:{unit:'driveL',wide:166,least:188,cam:{yaw:24,pitch:15,at:[-58,45,19.5]},from:[-12.6,43,19.5],name:'N20 motor and encoder',more:'Magnet, encoder board, rotor, gearbox and wheel'},
 m5:{unit:'eyeF',wide:53,least:88,cam:{yaw:27,pitch:11,at:[0,38,-83]},from:[0,38.8,-82.2],name:'VL53L1X distance sensor',more:'One window sends the light, the other catches it'},
 // M6 shows both assembled drive units. The original CAD is illustrative, not a measured track width.
 m6:{unit:'drivePair',wide:136,least:170,cam:{yaw:8,pitch:48,at:[0,17,19.5]},from:[0,17,19.5],name:'Differential drive &amp; turning',more:'Equal and opposite wheel travel turns WALL.E in place'},
 // M7 is about what the robot decides, so it opens from the ESP32.
 m7:{unit:'brain',wide:112,least:150,cam:{yaw:158,pitch:46,at:[12,144,10]},from:[12,147,10],name:'ESP32 DevKit V1',more:'Keeps the map and chooses every move'},
};
const between=(a,b,k)=>({yaw:mix(a.yaw,b.yaw,k),pitch:mix(a.pitch,b.pitch,k),dist:Math.exp(mix(Math.log(a.dist),Math.log(b.dist),k)),at:a.at.map((v,i)=>mix(v,b.at[i],k))});
export function entrance(robot,doc=document){
 const less=matchMedia('(prefers-reduced-motion:reduce)'),pages={};let run=null;
 // The lab page itself, without its scripts, so what grows out of the part is the real page. The panels its scripts have yet to fill stay hidden.
 const page=href=>pages[href]||(pages[href]=fetch(href).then(r=>r.ok?r.text():'').then(t=>t.replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<head>/i,'<head><base href="'+href+'"><style>html{overflow:hidden}main{visibility:hidden}</style>')).catch(()=>''));
 const go=()=>{if(!run||run.gone)return;run.gone=true;location.assign(run.href);};
 const stop=()=>{if(!run)return;const {box,timer,keys}=run;clearTimeout(timer);removeEventListener('keydown',keys,true);if(robot.shot){robot.shot=null;robot.stage.insertBefore(robot.canvas,robot.lines);robot.m.move();robot.grade=run.grade;robot.size();}box.remove();run=null;};
 const layer=(href,html='')=>{const box=doc.createElement('div');box.className='enter';box.setAttribute('aria-hidden','true');box.innerHTML=html;doc.body.append(box);
  const keys=e=>{if(e.key==='Escape'){e.preventDefault();if(!run.gone)stop();}else if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}};addEventListener('keydown',keys,true);box.addEventListener('click',go);box.addEventListener('wheel',e=>e.preventDefault(),{passive:false});
  run={href,box,keys,grade:robot.grade,timer:setTimeout(go,TOTAL*1000+1500)};return box;};
 const play=(href,part)=>{
  const W=doc.documentElement.clientWidth,H=innerHeight,look=W/H,r=robot.stage.getBoundingClientRect(),from=robot.eye(0),box=layer(href,'<div class="enter-bg"></div><p>'+part.name+'<span>'+part.more+'</span></p><div class="enter-page"></div><div class="enter-edge"></div>'),[bg,text,sheet,edge]=box.children;bg.after(robot.canvas);
  // Turn the short way round, whatever side the reader left the robot on
  const whole={yaw:58,pitch:17,dist:Math.max(560,545/look),at:[0,66,0]};from.yaw=((from.yaw-whole.yaw+180)%360+360)%360-180+whole.yaw;
  const close={...part.cam,dist:Math.max(part.least,part.wide/(.4617*look))},rect=[r.left,Math.max(-r.height,Math.min(H,r.top)),r.width,r.height],full=[0,0,W,H];
  // Everything heavy happens before the first move: the bigger picture and the hidden lab page. The clock starts when both are there, or after 0.2 s.
  let start=0;const spot=robot.v.clone(),begin=()=>{start=start||performance.now();};setTimeout(begin,200);
  if(robot.grade&&!navigator.connection?.saveData)page(href).then(t=>{if(!t||!run||run.box!==box)return;const f=doc.createElement('iframe');f.setAttribute('sandbox','allow-same-origin');f.tabIndex=-1;f.onload=()=>requestAnimationFrame(()=>requestAnimationFrame(begin));f.srcdoc=t;sheet.append(f);});else begin();
  robot.shot={W,H,rect,floor:1,...from,unit:part.unit,step(){
   const t=start?(performance.now()-start)/1000:0,lift=ease(t/.75),dive=clamp((t-1.35)/.8),o=robot.shot,cam=between(between(from,whole,lift),close,ease(dive));cam.yaw+=soft(t/3)*8;
   // Counter-rotate the wheels in the pair close-up. This is visual only.
   if(part.unit==='drivePair')o.turnTime=Math.max(0,t-1.8);
   Object.assign(o,cam,{rect:rect.map((v,i)=>mix(v,full[i],lift)),floor:1-soft((t-1.3)/.35)});robot.m.move(clamp((t-.3)/1.15),dive,part.unit,Math.max(1,1.2/look));
   bg.style.opacity=soft(t/.4);const say=soft((t-1.8)/.25)*(1-soft((t-2.8)/.2));text.style.opacity=say;
   const grow=ease((t-2.7)/.5);if(grow>0){robot.aim();spot.set(...part.from).project(robot.camera);const x=(spot.x+1)/2*W,y=(1-spot.y)/2*H,k=mix(.012,1,grow),X=mix(x-k*W/2,0,grow),Y=mix(y-k*H/2,0,grow);
    // Only move and scale the page, which costs nothing; its bright edge is an element of its own
    sheet.style.opacity=1;sheet.style.transform='translate('+X.toFixed(1)+'px,'+Y.toFixed(1)+'px) scale('+k.toFixed(4)+')';edge.style.cssText='opacity:'+(1-soft((grow-.75)/.25)).toFixed(2)+';width:'+(k*W).toFixed(1)+'px;height:'+(k*H).toFixed(1)+'px;transform:translate('+X.toFixed(1)+'px,'+Y.toFixed(1)+'px)';}
   if(t>=TOTAL)go();
  }};robot.size();robot.shot.step();robot.draw();
 };
 for(const a of doc.querySelectorAll('a[data-part]')){
  for(const n of ['pointerenter','focus'])a.addEventListener(n,()=>{if(robot.box.classList.contains('live'))page(a.href);});
  a.addEventListener('click',e=>{
   if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const part=PARTS[a.dataset.part],live=robot.r&&!robot.dead&&robot.v&&robot.box.classList.contains('live');if(!part||!live)return;e.preventDefault();if(run)return;
   if(less.matches||robot.calm){const box=layer(a.href);box.classList.add('soft');requestAnimationFrame(()=>box.classList.add('on'));clearTimeout(run.timer);run.timer=setTimeout(go,220);return;}
   try{play(a.href,part);}catch(err){console.warn('Opening skipped:',err.message);location.assign(a.href);}
  });
 }
 addEventListener('pageshow',e=>{if(e.persisted)stop();});
 return {get run(){return run;},stop};
}
