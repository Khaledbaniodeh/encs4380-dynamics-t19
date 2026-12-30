// Optional presentation only. This module listens to view events; it has no
// access to a transport instance, movement buttons, or physical-log storage.
import { emptyView, previewMove, LiveMoveTrace, manualSpinView, calibrationVisual,
    rehearsalVisual, alignmentLesson, sampleAlignment, FRONT_OFFSET, WALL_REFERENCE } from './visual-state.mjs?v=2';
const $=id=>document.getElementById(id);
const C={bg:'#0b131c',line:'#233745',axis:'#476579',ink:'#e8f1f7',muted:'#a5b3c2',ice:'#7fe0ff',amber:'#ffb067',green:'#8fe3b0'};
const DEG=180/Math.PI;
const fmt=(n,d=2)=>Number.isFinite(n)?(Math.abs(n)<.5*10**-d?0:n).toFixed(d):'—';
function surface(canvas){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;if(!g)return null;
    g.fillStyle=C.bg;g.fillRect(0,0,w,h);g.lineCap='round';g.lineJoin='round';
    const line=(points,col=C.line,width=1,dash=[])=>{
        if(!points.length)return;g.beginPath();g.strokeStyle=col;g.lineWidth=width;g.setLineDash(dash);
        points.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.stroke();g.setLineDash([]);
    };
    const circle=(x,y,r,col,width=1,fill)=>{
        g.beginPath();g.arc(x,y,r,0,Math.PI*2);if(fill){g.fillStyle=fill;g.fill();}
        if(col){g.strokeStyle=col;g.lineWidth=width;g.stroke();}
    };
    const text=(str,x,y,col=C.muted,size=13,align='left')=>{g.font='600 '+size+'px system-ui,sans-serif';g.fillStyle=col;g.textBaseline='middle';g.textAlign=align;g.fillText(str,x,y);};
    const arrow=(x,y,a,col,size=9)=>{g.save();g.translate(x,y);g.rotate(a);g.fillStyle=col;g.beginPath();g.moveTo(0,0);g.lineTo(-size,-size*.6);g.lineTo(-size,size*.6);g.closePath();g.fill();g.restore();};
    return {g,w,h,line,circle,text,arrow};
}
function robot(s,x,y,heading,size=90,ghost=false){
    const {g,line,text,arrow}=s;g.save();g.translate(x,y);g.rotate(-heading);g.scale(size/90,size/90);
    if(ghost)g.globalAlpha=.34;
    g.fillStyle='#214bb0';g.strokeStyle='#668de7';g.lineWidth=1.8;
    g.beginPath();g.moveTo(-31,31);g.lineTo(-36,-24);g.lineTo(-23,-42);g.lineTo(23,-42);g.lineTo(36,-24);g.lineTo(31,31);g.lineTo(22,38);g.lineTo(-22,38);g.closePath();g.fill();g.stroke();
    // Board and hardware colour accents echo the team's model, not exact CAD.
    g.fillStyle='#13212c';g.fillRect(-24,-26,48,30);g.strokeStyle='#557185';g.strokeRect(-24,-26,48,30);
    g.fillStyle='#abc6d6';g.fillRect(-7,-21,14,16);
    g.fillStyle='#d1ad5d';for(let i=0;i<6;i++){g.fillRect(-20+7*i,-24,3,3);g.fillRect(-20+7*i,0,3,3);}
    g.fillStyle='#192a39';g.fillRect(-21,10,42,17);g.fillStyle=C.amber;g.fillRect(13,10,8,17);
    for(const [wx,col] of [[-37,C.ice],[37,C.amber]]){
        g.fillStyle='#151d25';g.fillRect(wx-6,-17,12,34);g.strokeStyle=col;g.strokeRect(wx-6,-17,12,34);
        for(let z=-12;z<16;z+=6)line([[wx-4,z],[wx+4,z]],'#536779',1);
    }
    g.fillStyle='#a4b7c6';g.fillRect(-7,-44,14,5);g.fillRect(-38,-28,5,10);g.fillRect(33,-28,5,10);
    text('WALL.E',0,33,C.ink,9,'center');line([[0,-47],[0,-64]],C.ink,2);arrow(0,-64,-Math.PI/2,C.ink);
    g.restore();
}
function motionMap(canvas,v){
    const s=surface(canvas);if(!s)return;
    const {g,w,h,line,circle,text,arrow}=s;
    const pts=[...v.trail,...v.idealTrail,v.pose,v.ideal];
    const pitch=v.gridPitch||182;
    const extent=Math.max(pitch*.6,...pts.map(p=>Math.max(Math.abs(p.x),Math.abs(p.y))))+60;
    const scale=Math.min((w-100)/(extent*2),(h-90)/(extent*2+.001));
    const to=p=>[w/2-p.y*scale,h/2-p.x*scale];
    const gridStep=pitch*Math.max(1,Math.ceil(extent/pitch/8));
    for(let i=-Math.ceil(extent/gridStep);i<=Math.ceil(extent/gridStep);i++){
        const k=i*gridStep;
        line([to({x:k,y:-extent}),to({x:k,y:extent})],C.line,1);
        line([to({x:-extent,y:k}),to({x:extent,y:k})],C.line,1);
    }
    const xy=to(v.pose),start=to({x:0,y:0});
    circle(...start,5,C.green,1.5,'#8fe3b028');
    if(v.valid){
        if(v.targetKnown)line(v.idealTrail.map(to),C.amber,2,[8,6]);
        line(v.trail.map(to),C.ice,3);
        if(v.targetKnown){
            const a=-Math.PI/2-v.ideal.heading,end=[xy[0]+85*Math.cos(a),xy[1]+85*Math.sin(a)];
            line([xy,end],C.amber,2,[6,4]);arrow(...end,a,C.amber);
        }
    }
    robot(s,...xy,v.pose.heading,Math.max(58,Math.min(83,pitch*scale*.85)));
    // Ranges come only from the current validated board packet. Ray lengths
    // are capped for legibility; the numeric readouts are not capped.
    if(v.valid&&v.ranges){
        const angles=[Math.PI/2,0,-Math.PI/2];
        v.ranges.forEach((range,i)=>{
            if(!(range>0))return;
            const a=-Math.PI/2-v.pose.heading-angles[i],length=Math.min(105,Math.max(37,range*scale));
            const begin=[xy[0]+29*Math.cos(a),xy[1]+29*Math.sin(a)],end=[xy[0]+(29+length)*Math.cos(a),xy[1]+(29+length)*Math.sin(a)];
            line([begin,end],C.green,2,[5,4]);circle(...end,3,C.green,1);
        });
    }
    const label=v.source==='live'?'LIVE ENCODER ESTIMATE':v.source==='manual'?'MANUAL SPIN · NOMINAL TRACK':v.source==='preview'?'OFFLINE PREVIEW':v.source==='simulation'?'SYNTHETIC MODEL':'GEOMETRY';
    text(label,14,18,v.source==='live'?C.ice:C.muted,13);
    text(v.valid?'Relative heading '+fmt(v.pose.heading*DEG)+'°':'No motion data',w-14,18,C.ink,13,'right');
    text(v.source==='manual'?'Rotation centre fixed for illustration':'Cyan: sampled/model path · amber: target',14,h-18,C.muted,12);
    text('Robot schematic',w-14,h-18,C.muted,12,'right');
}
function attachView(host,panel,{canvas=null,initial=emptyView()}={}){
    if(!host||!panel)return null;
    const toolbar=document.createElement('div');toolbar.className='m6-motion-bar';
    toolbar.innerHTML='<div class="seg" role="group" aria-label="Robot model view"><button type="button" data-top class="active" aria-pressed="true">Top view</button><button type="button" data-three aria-pressed="false">3D / X-ray</button></div><span class="muted m6-small" role="status"></span>';
    const flat=document.createElement('div');flat.className='m6-viz-flat';
    if(!canvas){canvas=document.createElement('canvas');canvas.width=760;canvas.height=390;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Robot trajectory and heading');}
    const ownCanvas=!canvas.parentNode;
    // Existing calibration/rehearsal canvases already have a dedicated painter.
    flat.append(canvas);
    const room=document.createElement('div');room.className='m6-shared-3d';room.hidden=true;
    host.append(toolbar,flat,room);
    const top=toolbar.querySelector('[data-top]'),three=toolbar.querySelector('[data-three]'),status=toolbar.querySelector('[role=status]');
    let state=initial,want=false,loading=false,broken=false,view=null;
    const fallback=()=>{broken=true;want=false;loading=false;setView();status.textContent='3D unavailable · top view remains available.';};
    function paint(){
        if(panel.hidden||document.hidden)return;
        if(ownCanvas)motionMap(canvas,state);
        if(view&&want&&!broken){try{view.feed(state);}catch{fallback();}}
    }
    function setView(){
        const show=want&&!broken;flat.hidden=show;room.hidden=!show;
        top.classList.toggle('active',!show);three.classList.toggle('active',show);
        top.setAttribute('aria-pressed',String(!show));three.setAttribute('aria-pressed',String(show));three.disabled=broken;
        if(!show){if(!broken)status.textContent='Top view';paint();return;}
        if(panel.hidden||document.hidden)return;
        if(view){paint();return;}
        if(loading)return;
        loading=true;status.textContent='Loading WALL.E…';room.textContent='Loading shared robot model…';
        import('./robot3d.mjs?v=2').then(({mountTurningRobot})=>{
            if(broken)return;
            view=mountTurningRobot(room,()=>{loading=false;status.textContent='Drag to orbit · Body or X-ray';paint();},fallback);
            paint();
        }).catch(fallback);
    }
    top.addEventListener('click',()=>{want=false;setView();});
    three.addEventListener('click',()=>{want=true;setView();});
    new MutationObserver(setView).observe(panel,{attributes:true,attributeFilter:['hidden']});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)setView();});
    setView();
    return {feed(v){state=v;paint();}};
}
function livePanel(){
    if(!$('live-vis-host'))return;
    const panel=$('hardware-moves'),view=attachView($('live-vis-host'),panel,{initial:emptyView('No live run','live')});
    let trace=new LiveMoveTrace(),link='disconnected',planned=null,previewKey='',playing=false,raf=0,v=emptyView('No live run','live');
    const preview=$('live-vis-preview'),reset=$('live-vis-reset'),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderFrame=0;
    const show=(state)=>{
        v=state;
        if(!renderFrame)renderFrame=requestAnimationFrame(()=>{
            renderFrame=0;const state=v;view.feed(state);
        $('live-vis-source').textContent=state.source==='preview'?'Simulation only':state.valid&&state.source==='live'?'Encoder estimate':'No live pose';
        $('live-vis-note').textContent=state.caption;
        $('live-vis-heading').textContent=state.valid?fmt(state.pose.heading*DEG)+'°':'—';
        $('live-vis-position').textContent=state.valid?fmt(state.pose.x)+', '+fmt(state.pose.y)+' mm':'—';
        $('live-vis-left').textContent=state.valid?fmt(state.wheelL)+' mm':'—';
        $('live-vis-right').textContent=state.valid?fmt(state.wheelR)+' mm':'—';
        $('live-vis-target').textContent=state.targetKnown?fmt(state.ideal.heading*DEG)+'°':'—';
        for(let i=0;i<3;i++)$('live-vis-range-'+['l','f','r'][i]).textContent=state.ranges?.[i]>0?state.ranges[i]+' mm':'—';
        });
    };
    function cancelPreview(){if(raf)cancelAnimationFrame(raf);raf=0;playing=false;}
    function syncControls(){preview.disabled=link!=='disconnected'||!planned||planned.move==='A'||playing;
        reset.disabled=link!=='disconnected'||v.source!=='preview';}
    preview.addEventListener('click',()=>{
        if(preview.disabled||!planned)return;
        const plan=planned;cancelPreview();playing=true;syncControls();
        if(reduced){show(previewMove(plan,1));playing=false;syncControls();return;}
        const start=performance.now(),duration=plan.move==='S'?6500:1500;
        const tick=now=>{
            if(link!=='disconnected'||panel.hidden||$('m6-workspace-control')?.hidden){cancelPreview();show(emptyView('Preview stopped','live'));syncControls();return;}
            const t=Math.min(1,(now-start)/duration);show(previewMove(plan,t));
            if(t<1)raf=requestAnimationFrame(tick);else{playing=false;raf=0;syncControls();}
        };raf=requestAnimationFrame(tick);
    });
    reset.addEventListener('click',()=>{cancelPreview();show(emptyView('No live run · preview available offline','live'));syncControls();});
    document.addEventListener('m6:visual-live',event=>{
        const d=event.detail,oldLink=link;link=d.link;planned=d.planned;
        const key=JSON.stringify(planned||null);
        if(oldLink!==link||key!==previewKey){cancelPreview();if(v.source==='preview')show(emptyView('Preview cleared','live'));}
        previewKey=key;
        if(link!=='verified'||d.mode!=='motion'){
            if(oldLink==='verified')trace.reset();
            if(v.source!=='preview')show(emptyView(link==='verified'?'Read-only firmware · no motion trace':link==='connecting'?'Waiting for firmware identity':'No live run · preview available offline','live'));
        }else{
            const status=d.status;
            if(status?.action==='starting'&&status.runId&&trace.id!==status.runId)trace.start(status.runId,status.plan,d.frame);
            if(d.frame)trace.ingest(d.frame);
            if(status?.action==='idle'&&trace.id&&!trace.ended)trace.invalidate('Run ended without a matched terminal frame');
            show(trace.state());
        }
        syncControls();
    });
    document.addEventListener('m6:visual-terminal',event=>{trace.finish(event.detail);show(trace.state());syncControls();});
    document.dispatchEvent(new Event('m6:visual-request'));
}
function calibrationPanels(){
    const panel=$('calibration');
    const demo=attachView($('cal-viz-host'),panel,{canvas:$('cal-diagram'),initial:emptyView('Rotation geometry · no measurements')});
    const manual=attachView($('manual-viz-host'),panel,{initial:emptyView('No manual rotation capture','manual')});
    document.addEventListener('m6:visual-calibration',e=>{const d=e.detail;demo?.feed(calibrationVisual(d.turns,d.counts,d.width,d.mode,d.scales));});
    document.addEventListener('m6:visual-manual',e=>{
        const v=manualSpinView(e.detail);manual?.feed(v);
        $('manual-viz-status').textContent=v.caption;
        $('manual-viz-heading').textContent=v.valid?fmt(v.pose.heading*DEG)+'°':'—';
        $('manual-viz-left').textContent=v.valid?fmt(v.wheelL)+' mm':'—';
        $('manual-viz-right').textContent=v.valid?fmt(v.wheelR)+' mm':'—';
    });
    $('cal-demo-top').addEventListener('click',()=>$('demo-calibration').click());
}
function rehearsalPanel(){
    const view=attachView($('rehearsal-viz-host'),$('m6-rehearsal'),{canvas:$('rehearsal-map'),initial:emptyView('Run the model to display the predicted movement','simulation')});
    document.addEventListener('m6:visual-rehearsal',e=>{const {data,progress,sample}=e.detail;view?.feed(rehearsalVisual(data,progress,sample));});
}
function alignmentMap(canvas,lesson,t){
    const s=surface(canvas);if(!s)return;
    const {g,w,h,line,text,arrow,circle}=s;
    const state=sampleAlignment(lesson,t),initial=lesson.stages[0];
    const scale=Math.min((h-103)/170,w/290),cx=w/2,wallY=69,y=wallY+state.gap*scale;
    for(let k=-5;k<=5;k++)line([[cx+k*35,wallY+9],[cx+k*35,h-28]],C.line,1);
    for(let k=wallY+20;k<h-28;k+=35)line([[15,k],[w-15,k]],C.line,1);
    g.fillStyle='#57414d';g.fillRect(18,wallY-12,w-36,12);line([[18,wallY],[w-18,wallY]],'#e28b91',3);
    text('Planar front wall · illustrative',w/2,wallY-27,C.ink,14,'center');
    line([[cx,wallY],[cx,h-35]],C.green,1.3,[5,6]);
    const x0=cx,y0=wallY+initial.gap*scale;
    const bodySize=FRONT_OFFSET*scale*90/44;
    robot(s,x0,y0,initial.heading/DEG,bodySize,true);
    const a=-Math.PI/2-state.heading/DEG,begin=[cx+FRONT_OFFSET*scale*Math.cos(a),y+FRONT_OFFSET*scale*Math.sin(a)];
    const hit=[begin[0]+state.range*scale*Math.cos(a),begin[1]+state.range*scale*Math.sin(a)];
    line([begin,hit],C.ice,2.4,[5,4]);circle(...hit,5,C.ice,1.3,'#7fe0ff38');
    robot(s,cx,y,state.heading/DEG,bodySize);
    text('Angle '+fmt(state.heading,1)+'°',16,h-16,C.ice,14);
    text('Ideal front ray '+fmt(state.range,1)+' mm',w-16,h-16,C.ice,14,'right');
    text('Wall normal',cx+8,h-40,C.green,12);
    text('Ghost: start pose',14,18,C.muted,12);
}
function alignmentPanel(){
    const panel=$('wall-alignment');if(!panel)return;
    const skew=$('align-demo-angle'),gap=$('align-demo-gap'),seek=$('align-demo-seek');
    let lesson=alignmentLesson(+skew.value,+gap.value),t=0,frame=0,playing=false,last=0;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    function render(){
        const v=sampleAlignment(lesson,t);
        $('align-demo-angle-value').textContent=fmt(+skew.value,0)+'°';
        $('align-demo-gap-value').textContent=fmt(+gap.value,0)+' mm';
        $('align-stage-label').textContent=v.label;
        $('align-demo-range').textContent=fmt(v.range,1)+' mm';
        $('align-demo-heading').textContent=fmt(v.heading,1)+'°';
        for(let i=0;i<3;i++)$('align-sample-'+i).textContent=t>=i?fmt(lesson.ranges[i],1)+' mm':'—';
        $('align-fitted-angle').textContent=t>=2?fmt(lesson.correction,1)+'°':'—';
        $('align-fitted-gap').textContent=t>=2?fmt(lesson.normalRange,1)+' mm':'—';
        $('align-final-gap').textContent=fmt(lesson.targetRange,1)+' mm';
        [...$('align-demo-stages').children].forEach((c,i)=>{c.classList.toggle('done',t>=i);c.classList.toggle('current',Math.floor(t)===i);});
        seek.value=String(t);$('align-demo-play').textContent=t===4?'Replay illustration':playing?'Pause':'Play illustration';
        $('align-demo-next').disabled=t>=4;alignmentMap($('alignment-map'),lesson,t);
    }
    function stop(){if(frame)cancelAnimationFrame(frame);frame=0;playing=false;last=0;}
    function tick(now){if(!playing)return;if(last)t=Math.min(4,t+Math.min(100,now-last)/1050);last=now;render();if(t===4){stop();render();}else frame=requestAnimationFrame(tick);}
    $('align-demo-play').addEventListener('click',()=>{if(playing){stop();render();return;}if(t===4)t=0;if(reduced){t=4;render();return;}playing=true;last=0;render();frame=requestAnimationFrame(tick);});
    $('align-demo-next').addEventListener('click',()=>{stop();t=Math.min(4,Math.floor(t)+1);render();});
    $('align-demo-reset').addEventListener('click',()=>{stop();t=0;render();});
    seek.addEventListener('input',()=>{stop();t=+seek.value;render();});
    for(const el of [skew,gap])el.addEventListener('input',()=>{stop();t=0;lesson=alignmentLesson(+skew.value,+gap.value);render();});
    new MutationObserver(()=>{if(panel.hidden){stop();render();}}).observe(panel,{attributes:true,attributeFilter:['hidden']});
    $('alignment-record').addEventListener('click',()=>{$('tab-m6-physical')?.click();$('physical-test').value='alignment';$('physical-test').dispatchEvent(new Event('change',{bubbles:true}));});
    render();
}
if(typeof document!=='undefined'){livePanel();calibrationPanels();rehearsalPanel();alignmentPanel();}
