import { M6Serial } from './transport.mjs?v=1';
import { M6MotionSerial, motionPlan, encoderResult } from './motion-transport.mjs?v=4';
import { mountLiveCalibration } from './live-calibration.mjs?v=5';
import { GUIDES, GuidedTest } from './guided-tests.mjs?v=4';

const $=id=>document.getElementById(id);
const output=(id,value)=>{$(id).textContent=value;};
export function encoderDelta(current,reference){return (current-reference)|0;}
const blank='—';
const format=x=>(Math.abs(x)<0.005?0:x).toFixed(2);

function mount(){
    if(!$('m6-connect'))return;
    let latest=null, setupFrame=null, reference=null, state='disconnected', lastTelemetryState=null;
    let client=null, selectedMode='motion', motion=null;
    const confirm=$('live-confirm'), panel=$('hardware-moves');
    const liveCalibration=mountLiveCalibration();
    const mode=()=>selectedMode==='motion';
    const visible=()=>!panel.hidden&&!document.hidden;
    const moveVisible=()=>visible()&&!$('m6-workspace-control')?.hidden;
    const guideVisible=()=>visible()&&!$('m6-workspace-guide')?.hidden;
    const openWorkspace=view=>document.dispatchEvent(new CustomEvent('m6:hardware-view',{detail:{view}}));
    const alignInputs=['align-offset','align-front','align-minimum','align-left','align-right'];
    const inputs=['live-move','live-track','live-pwm',...alignInputs];
    const specialConfirm=$('live-special-confirm'), ten=$('powered-ten');
    let poweredResult=null;
    const special=move=>move==='S'||move==='A';
    function config(){
        return alignInputs.map(id=>$(id).value.trim()===''?NaN:Number($(id).value));
    }
    function clearPowered(){
        poweredResult=null;ten.checked=false;$('powered-result').hidden=true;
        ten.disabled=true;$('powered-copy').disabled=true;
    }
    function renderPowered(){
        const available=!!poweredResult;
        ten.disabled=!available||state!=='verified'||client?.status.action!=='idle';
        $('powered-copy').disabled=ten.disabled||!ten.checked;
    }
    const guide=new GuidedTest(), guideConfirm=$('guide-confirm'), guideSelect=$('guide-test');
    // The guide never invokes arm or start. It only chooses and locks a plan.
    function renderGuideHistory(){
        $('guide-rows').innerHTML=guide.rows.length?guide.rows.map(r=>
            '<tr><td>'+r.step+'</td><td>'+r.plan.move+'</td><td>'+r.id+'</td><td>'+
            (r.left??blank)+'</td><td>'+(r.right??blank)+'</td><td>'+r.reason+
            (r.reached?'':' · not completed')+'</td><td>'+(r.pose?format(r.pose.heading)+'°':blank)+'</td></tr>').join(''):
            '<tr><td colspan="7" class="muted">No guided runs recorded.</td></tr>';
        output('guide-heading',guide.pose?format(guide.pose.heading)+'°':blank);
        output('guide-return',guide.pose?format(Math.hypot(guide.pose.x,guide.pose.y))+' mm':blank);
    }
    function renderGuide(status,busy,planOK){
        const chosen=GUIDES[guideSelect.value]??GUIDES.eight;
        const available=guide.available, active=guide.active, pending=!!guide.pending;
        const total=available?guide.plan.length:chosen.moves.length;
        guideSelect.disabled=active||pending||!!busy;
        guideConfirm.disabled=active||pending||!!busy;
        $('guide-begin').disabled=!status?.canArm||!guideVisible()||active||pending||!guideConfirm.checked||!planOK;
        $('guide-abort').disabled=!active;
        $('guide-export').disabled=!available||active||pending;
        $('guide-record').disabled=!available||active||pending||!!busy;
        output('guide-sequence',chosen.moves.join(' · '));output('guide-instruction',chosen.instruction);
        output('guide-step',guide.completed+' / '+total+' steps'+(available?' · '+GUIDES[guide.test].label:''));
        $('guide-progress').max=total;$('guide-progress').value=guide.completed;
        output('guide-badge',active?'Guide active':guide.state==='complete'?'Sequence complete · measure physically':guide.state==='aborted'?'Guide interrupted':'No guide started');
        output('guide-next',active&&guide.expected?(pending?'Waiting for terminal readings':'Next: '+guide.expected.label):
            guide.state==='complete'?'Independent observations required':guide.state==='aborted'?'Do not resume from an unknown pose':status?.canArm?'Ready to prepare a guide':'Connect Motion v4 to begin');
        output('guide-message',active?'In Move & Monitor, confirm the checklist, arm and execute only the selected step. The next step never starts automatically.':
            guide.state==='complete'?'All commanded encoder targets reported reached. Measure the real robot independently; this is not a milestone pass.':
            guide.state==='aborted'?guide.reason+(pending?' · awaiting terminal result':'')+' · diagnostic data only. Re-establish the physical starting reference before a new guide.':
            'No commands are sent by Begin. Track and PWM are taken from the settings below.');
    }
    function abortGuide(reason,lost=false){
        if(lost){guide.lost(reason);renderGuideHistory();}else guide.abort(reason);
        guideConfirm.checked=false;confirm.checked=false;specialConfirm.checked=false;
    }
    function preview(){
        const move=$('live-move').value;
        $('live-special-setup').hidden=!special(move);
        $('live-align-config').hidden=move!=='A';
        if(move==='S'){
            output('live-special-note','A powered clockwise spin with a nominal ten-turn encoder cap and 120 s time limit. Independently count the physical turns and use STOP at the tenth. If the cap stops early or the robot overshoots, do not confirm ten turns.');
            output('live-special-check-text','I have cleared the entire rotation area, marked the starting heading, arranged an independent turn count and am ready to cut motor power.');
        }else if(move==='A'){
            output('live-special-note','A bounded scan around the current heading, then short heading and position corrections. Begin with a nearby planar front wall, approximately square to the robot. A completed routine is not physical acceptance.');
            output('live-special-check-text','The front sensor is axial and centred, the references are measured, and the full rotation, front, side and rear translation space has been checked independently.');
        }
        try{
            const p=motionPlan(move,Number($('live-track').value),Number($('live-pwm').value),move==='A'?config():null);
            output('live-target-l',p.targetLeft??blank);output('live-target-r',p.targetRight??blank);
            output('live-plan-note',move==='A'?'Dynamic internal trim targets; final sensor checks required.':move==='S'?'Nominal encoder cap only; the actual turn count must be observed.':'Commanded track '+p.track.toFixed(2)+' mm; use the independently calibrated width.');
            return p;
        }catch(error){
            output('live-target-l',blank);output('live-target-r',blank);output('live-plan-note',error.message);
            return null;
        }
    }
    // A local command-field update never arms or writes to the serial port.
    function setupIdle(){
        return state==='verified'&&!!latest?.encoderOK&&!setupFrame?.active&&!setupFrame?.armed&&
            (setupFrame?.phase===undefined||setupFrame.phase===0)&&(!mode()||client?.status.action==='idle')&&
            !guide.active&&!guide.pending;
    }
    function canApplyTrack(){
        return !guide.active&&!guide.pending&&(state==='disconnected'||setupIdle());
    }
    document.addEventListener('m6:apply-track',event=>{
        const d=event.detail;
        if(!d||!canApplyTrack()||$('live-track').disabled)return;
        try{
            const track=motionPlan('R',d.track,45).track;
            $('live-track').value=String(track);
            // Existing input handler clears safety confirmations, refreshes
            // target preview and never starts motion while idle.
            $('live-track').dispatchEvent(new Event('input',{bubbles:true}));
            d.applied=true;
        }catch{}
    });
    function publishSetup(){
        if(typeof document.dispatchEvent!=='function')return;
        document.dispatchEvent(new CustomEvent('m6:setup-state',{detail:{
            frame:state==='verified'?setupFrame:null,
            deltaL:latest&&reference?encoderDelta(latest.left,reference.left):null,
            deltaR:latest&&reference?encoderDelta(latest.right,reference.right):null,
            idle:setupIdle(),canApply:canApplyTrack()
        }}));
    }
    function buttons(){
        const verified=state==='verified',status=mode()?client?.status:null;
        const connectedMotion=verified&&mode()&&!!status;
        const busy=connectedMotion&&status.action!=='idle';
        $('m6-connect').disabled=state!=='disconnected'||!navigator.serial;
        $('m6-firmware-select').disabled=state!=='disconnected';
        $('m6-disconnect').disabled=!verified;
        $('m6-stop').disabled=!verified;
        $('m6-reference').disabled=!verified||!latest?.encoderOK||!!busy;
        $('m6-clear-reference').disabled=!reference;
        const plan=preview(),planOK=!!plan;
        inputs.forEach(id=>{$(id).disabled=!!busy||guide.active||!!guide.pending;});
        confirm.disabled=!connectedMotion||(!status.canArm&&!busy);
        specialConfirm.disabled=confirm.disabled||!special($('live-move').value)||guide.active||!!guide.pending;
        const specialOK=!special($('live-move').value)||specialConfirm.checked;
        $('live-arm').disabled=!connectedMotion||!status.canArm||!confirm.checked||!specialOK||!planOK||!moveVisible()||(guide.active&&!guide.matches(plan))||!!guide.pending;
        $('live-run').disabled=!connectedMotion||!status.canStart||!confirm.checked||!specialOK||!moveVisible()||(guide.active&&!guide.matches(status.plan))||!!guide.pending;
        $('live-stop').disabled=!connectedMotion;
        let guidePlanOK=false;
        try{motionPlan('R',Number($('live-track').value),Number($('live-pwm').value));guidePlanOK=true;}catch{}
        renderGuide(connectedMotion?status:null,busy,guidePlanOK);
        renderPowered();publishSetup();
        if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('m6:visual-live',{detail:{
            link:state,mode:selectedMode,frame:state==='verified'?setupFrame:null,status:status||null,planned:plan,
            workflow:{confirmed:confirm.checked&&specialOK,selectedTest:guideSelect.value,guidePlanOK,
                guide:{state:guide.state,test:guide.test,active:guide.active,pending:!!guide.pending,completed:guide.completed,
                    rows:guide.rows.map(r=>({reached:r.reached,reason:r.reason})),total:guide.plan.length,
                    reason:guide.reason,expected:guide.expected?.label??null}}
        }}));
    }
    function readings(frame){
        setupFrame=frame;
        latest=frame?.encoderOK?frame:null;
        if(!latest)reference=null;
        output('m6-hw-tick-l',latest?latest.left:blank);
        output('m6-hw-tick-r',latest?latest.right:blank);
        output('m6-hw-delta-l',latest&&reference?encoderDelta(latest.left,reference.left):blank);
        output('m6-hw-delta-r',latest&&reference?encoderDelta(latest.right,reference.right):blank);
        for(let i=0;i<3;i++)output(['m6-hw-tof-l','m6-hw-tof-f','m6-hw-tof-r'][i],
            frame&&frame.ranges[i]>=0?frame.ranges[i]+' mm':blank);
        output('m6-hw-adc',frame?frame.adc+' / 4095':blank);
        output('m6-hw-ms',frame?frame.ms+' ms':blank);
        output('m6-hw-reference-status',reference?'Reference captured at '+reference.ms+' ms':'No encoder reference');
        const f=mode()?frame:null;
        output('live-id',f?.id||blank);
        output('live-driver',f?(f.active?(f.pwmL||f.pwmR?'Drive active':'Run active · drive off'):f.armed?'Armed · drive off':f.phase===2?'Settling · drive off':'Drive off'):blank);
        output('live-pwm-l',f?f.pwmL:blank);output('live-pwm-r',f?f.pwmR:blank);
        output('live-count-l',f?.encoderOK?f.left:blank);output('live-count-r',f?.encoderOK?f.right:blank);
        output('live-front',f&&f.ranges[1]>=0?f.ranges[1]+' mm':blank);
        output('live-time',f?f.ms+' ms':blank);
        buttons();
    }
    function showMotion(status){
        const previous=motion?.action;
        motion=status;
        if(guide.active&&status.action==='starting'&&!guide.pending){
            if(!guide.start(status.runId,status.plan)){
                abortGuide('Unexpected guide step');void client?.stop();
            }
        }
        if(status.action==='stopping'){
            if(status.refused)guide.withdraw();
            else abortGuide('STOP or arm/run interruption requested.');
        }
        if(guide.active&&previous&&previous!=='idle'&&status.action==='idle'&&guide.pending)
            abortGuide('No matched terminal result.',true);
        const messages={
            offline:'Connect Motion v4 and wait for valid encoder telemetry.',
            idle:status.refused?status.why:status.canArm?'Select the movement and confirm the hardware safety checklist.':
                status.ready?'Waiting for valid, idle telemetry.':'Motion firmware not ready. Check initialization.',
            arming:'Requesting one-shot arm. No drive command has been sent.',
            armed:status.canStart?'Armed. Execute the selected move before the arm expires.':'Waiting for armed telemetry.',
            starting:'Move command sent. Waiting for board acknowledgement.',
            running:'Hardware run in progress. Keep the physical cutoff ready.',
            settling:'Drive disabled; waiting for final encoder readings.',
            stopping:'STOP requested; awaiting board acknowledgement or final result.'
        };
        if(previous&&previous!=='idle'&&status.action==='idle'){confirm.checked=false;specialConfirm.checked=false;}
        output('live-mode-badge',status.action==='offline'?'Motion firmware not connected':
            status.action==='idle'?'Drive off':status.action.replace(/^./,x=>x.toUpperCase()));
        output('live-motion-message',messages[status.action]||'Motion state unavailable.');
        buttons();
    }
    function clearResult(){
        clearPowered();
        output('live-result-badge','No run');output('live-result-message','Only a terminal frame from the connected firmware is displayed here.');
        for(const id of ['live-result-tick-l','live-result-tick-r','live-result-mm-l','live-result-mm-r','live-result-distance','live-result-heading'])output(id,blank);
    }
    function result(f){
        confirm.checked=false;specialConfirm.checked=false;
        if(f.plan?.move==='S'){
            clearPowered();
            $('powered-result').hidden=false;
            if(f.valid&&['encoder-target','stop'].includes(f.reason)&&f.left>0&&f.right>0){
                poweredResult={left:f.left,right:f.right};
                output('powered-result-note','Captured '+f.left+' / '+f.right+' signed ticks. Copy only if ten actual full turns were independently observed.');
            }else output('powered-result-note','No usable powered ten-spin capture. Inspect the stop reason and repeat only after review.');
        }
        if(guide.pending){
            if(!guide.record(f))abortGuide('Unexpected or malformed terminal result.',true);
            if(guide.active&&guide.expected)$('live-move').value=guide.expected.move;
            renderGuideHistory();
        }
        output('live-result-badge',f.reason==='encoder-target'?'Encoder target reached':f.reason==='alignment-complete'?'Alignment routine complete · measure physically':'Stopped / '+f.reason);
        output('live-result-message','Run '+f.id+' · '+(f.plan?.label||'Unknown command')+
            ' · '+(f.valid?'Board-reported terminal readings.':'Encoder readings unavailable.'));
        const r=f.valid&&f.plan?encoderResult(f.left,f.right,f.plan.track):null;
        output('live-result-tick-l',f.valid?f.left:blank);output('live-result-tick-r',f.valid?f.right:blank);
        output('live-result-mm-l',r?format(r.left):blank);output('live-result-mm-r',r?format(r.right):blank);
        output('live-result-distance',r?format(r.distance)+' mm':blank);
        output('live-result-heading',r?format(r.heading)+'°':blank);
        if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('m6:visual-terminal',{detail:f}));
        buttons();
    }
    function warning(message){output('m6-hw-message',message);}
    function onState(next,message){
        state=next;lastTelemetryState=null;
        if(next!=='verified')abortGuide('Connection interrupted: '+message,true);
        output('connection',next==='verified'?'ESP32 connected':next==='connecting'?'Connecting':next==='closing'?'Disconnecting':'Disconnected');
        $('connection').classList.toggle('hardware',next==='verified');
        output('m6-hw-badge',next==='verified'?'M6 firmware verified':'No live connection');
        output('m6-hw-telemetry',next==='verified'?'Waiting…':blank);
        output('m6-hw-motor',next==='verified'?'Drive disabled':blank);
        output('m6-hw-safety',next==='verified'?(mode()?'Motion v4':'Read-only v1'):'Not verified');
        warning(message);confirm.checked=false;specialConfirm.checked=false;
        if(next==='verified')liveCalibration.connected(selectedMode);
        else liveCalibration.disconnected(message);
        if(next==='connecting')clearResult();
        if(next!=='verified'||!mode())showMotion({action:'offline',canArm:false,canStart:false});
        readings(null);
    }
    function onFrame(frame){
        if(guide.active&&!frame.encoderOK)abortGuide('Encoder readings invalid.');
        if(lastTelemetryState!==frame.encoderOK){
            warning(frame.encoderOK?(mode()?'Receiving motion v4 telemetry.':'Receiving read-only telemetry. Motor drive disabled.'):
                'Encoder readings invalid. Check wiring and firmware.');
            lastTelemetryState=frame.encoderOK;
        }
        output('m6-hw-telemetry',frame.encoderOK?'Live':'Encoder fault');
        output('m6-hw-badge',frame.encoderOK?(mode()?'Live · motion v4':'Live · read-only'):'Live · encoder fault');
        output('m6-hw-motor',mode()?(frame.active?(frame.pwmL||frame.pwmR?'Drive active':'Run active · drive off'):frame.armed?'Armed · drive off':'Drive disabled'):'Drive disabled');
        readings(frame);liveCalibration.frame(frame);
    }
    document.addEventListener('m6:setup-request',publishSetup);
    document.addEventListener('m6:visual-request',buttons);
    document.addEventListener('m6:choose-guide',event=>{
        const d=event.detail;
        if(!d||!Object.hasOwn(GUIDES,d.test)||guide.active||guide.pending||
            (state!=='disconnected'&&!(state==='verified'&&(!mode()||client?.status.action==='idle'))))return;
        guideSelect.value=d.test;guideConfirm.checked=false;confirm.checked=false;specialConfirm.checked=false;
        $('tab-hardware-moves')?.click();openWorkspace('guide');buttons();d.applied=true;
    });
    $('m6-connect').addEventListener('click',()=>{
        if(state!=='disconnected')return;
        selectedMode=$('m6-firmware-select').value;
        const options={serial:navigator.serial,onState,onFrame,onWarning:warning,onMotion:showMotion,onResult:result};
        client=mode()?new M6MotionSerial(options):new M6Serial(options);
        void client.connect();
    });
    $('m6-firmware-select').addEventListener('change',()=>{
        selectedMode=$('m6-firmware-select').value;client=null;confirm.checked=false;specialConfirm.checked=false;
        showMotion({action:'offline'});readings(null);
        warning(mode()?'Motion v4 selected. Upload only after team hardware review.':'Read-only v1 selected. Motor drive is disabled.');
    });
    $('m6-disconnect').addEventListener('click',()=>void client?.disconnect());
    const stop=()=>{abortGuide('Operator requested STOP.');buttons();void client?.stop();};
    $('m6-stop').addEventListener('click',stop);$('live-stop').addEventListener('click',stop);
    $('m6-reference').addEventListener('click',()=>{
        if(state!=='verified'||!latest?.encoderOK||$('m6-reference').disabled)return;
        reference={...latest};readings(latest);
    });
    $('m6-clear-reference').addEventListener('click',()=>{reference=null;readings(latest);});
    $('open-powered-calibration').addEventListener('click',()=>{
        if(guide.active||guide.pending||mode()&&client?.connected&&client.status.action!=='idle')return;
        $('live-move').value='S';confirm.checked=false;specialConfirm.checked=false;
        $('tab-hardware-moves')?.click();openWorkspace('control');buttons();
    });
    $('open-live-alignment').addEventListener('click',()=>{
        if(guide.active||guide.pending||mode()&&client?.connected&&client.status.action!=='idle')return;
        $('live-move').value='A';confirm.checked=false;specialConfirm.checked=false;
        $('tab-hardware-moves')?.click();openWorkspace('control');buttons();
    });
    guideSelect.addEventListener('change',()=>{guideConfirm.checked=false;buttons();});
    guideConfirm.addEventListener('change',buttons);
    $('guide-begin').addEventListener('click',()=>{
        if($('guide-begin').disabled||!guideVisible()||!client?.status.canArm||!guideConfirm.checked)return;
        if(guide.available&&!window.confirm('Starting a new guide replaces the previous diagnostic trace. Export it first if needed. Continue?'))return;
        try{
            guide.begin(guideSelect.value,Number($('live-track').value),Number($('live-pwm').value));
            $('live-move').value=guide.expected.move;
            // Canonicalize track width to the actual firmware's hundredth-mm setting.
            $('live-track').value=String(guide.expected.track);$('live-pwm').value=String(guide.expected.pwm);
            confirm.checked=false;specialConfirm.checked=false;guideConfirm.checked=false;renderGuideHistory();openWorkspace('control');buttons();
        }catch(error){warning(error.message);}
    });
    $('guide-abort').addEventListener('click',()=>{
        if(!guide.active)return;
        abortGuide('Operator aborted guide.');
        if(mode()&&client?.connected&&client.status.action!=='idle')void client.stop();
        buttons();
    });
    $('guide-export').addEventListener('click',()=>{
        if($('guide-export').disabled)return;
        const url=URL.createObjectURL(new Blob([guide.csv()],{type:'text/csv;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;
        a.download='m6-encoder-diagnostic-'+guide.test+'-'+guide.startedAt.replace(/[:.]/g,'-')+'.csv';
        a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    $('guide-record').addEventListener('click',()=>{
        if($('guide-record').disabled)return;
        // Select the correct form only. No measurement, status or evidence is entered.
        $('tab-m6-physical')?.click();
        const field=$('physical-test');
        if(field){field.value=guide.test;field.dispatchEvent(new Event('change',{bubbles:true}));}
    });
    inputs.forEach(id=>$(id).addEventListener('input',()=>{
        if(guide.active)abortGuide('Guided settings changed.');
        guideConfirm.checked=false;
        if(mode()&&client?.connected&&client.status.action!=='idle')stop();
        confirm.checked=false;specialConfirm.checked=false;buttons();
    }));
    confirm.addEventListener('change',()=>{
        if(!confirm.checked&&mode()&&client?.connected&&client.status.action!=='idle')stop();
        buttons();
    });
    specialConfirm.addEventListener('change',()=>{
        if(!specialConfirm.checked&&mode()&&client?.connected&&client.status.action!=='idle')stop();
        buttons();
    });
    ten.addEventListener('change',renderPowered);
    $('powered-copy').addEventListener('click',()=>{
        if($('powered-copy').disabled||!poweredResult||!ten.checked)return;
        $('ticks-left').value=String(poweredResult.left);$('ticks-right').value=String(poweredResult.right);
        $('scale-left').value='19.6422';$('scale-right').value='19.5134';
        $('spin-confirm').checked=false;
        $('ticks-left').dispatchEvent(new Event('input',{bubbles:true}));
        $('tab-calibration')?.click();
        $('calibration-form').scrollIntoView?.({block:'start'});
    });
    $('live-arm').addEventListener('click',()=>{
        if($('live-arm').disabled||!moveVisible()||!mode())return;
        const p=preview();if(p){clearPowered();void client.arm(p.move,p.track,p.pwm,confirm.checked&&(!special(p.move)||specialConfirm.checked),p.alignment??null);}
    });
    $('live-run').addEventListener('click',()=>{
        if($('live-run').disabled||!moveVisible()||!mode())return;
        void client.start(confirm.checked&&(!special($('live-move').value)||specialConfirm.checked));
    });
    // Leaving the hardware tab while an arm/run is pending requests STOP.
    new MutationObserver(()=>{
        // Ignore hidden mutations that did not actually leave this panel.
        if(panel.hidden&&mode()&&client?.connected&&client.status.action!=='idle')stop();
        if(panel.hidden){abortGuide('Left the live hardware panel.');confirm.checked=false;specialConfirm.checked=false;}
        buttons();
    }).observe(panel,{attributes:true,attributeFilter:['hidden']});
    // A hidden browser tab cannot maintain a safe operator-supervised run.
    document.addEventListener('visibilitychange',()=>{
        if(document.hidden&&mode()&&client?.connected){abortGuide('Browser tab hidden.');void client.disconnect();}
        buttons();
    });
    window.addEventListener('pagehide',()=>void client?.disconnect());
    if(!navigator.serial)warning('Web Serial unavailable. Open this page in Chrome or Edge on localhost or HTTPS.');
    renderGuideHistory();preview();buttons();
}
if(typeof document!=='undefined')mount();
