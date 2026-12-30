import { calculateTrackWidth, FULL_SPINS } from './calibration.mjs?v=3';

// Real observations only. No serial commands, synthetic data, or evidence writes.
export const CAPTURE_FRESH_MS=700;
export const CAPTURE_LIMIT_MS=300000;
const raw=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
const validFrame=f=>!!f&&f.encoderOK&&raw(f.left)&&raw(f.right)&&
    Number.isInteger(f.ms)&&f.ms>=0&&f.ms<=4294967295&&
    !f.active&&!f.armed&&(f.phase===undefined||f.phase===0);
const delta=(current,previous)=>(current-previous)|0;
const sample=(f,now)=>({ms:f.ms,left:f.left,right:f.right,received:now});

export class TenSpinCapture {
    constructor(){this.reset();}
    reset(){
        this.state='idle';this.reason='';this.startSample=null;this.latest=null;this.scales=null;
        this.session=null;this.left=0;this.right=0;this.marks=[];this.samples=[];this.result=null;
    }
    invalidate(message){
        if(this.state!=='capturing')return;
        this.state='invalid';this.reason=message;
    }
    start(f,session,now,scales,isolationConfirmed){
        if(this.state==='capturing')throw new Error('Capture is already in progress.');
        if(isolationConfirmed!==true||!validFrame(f)||session===null||session===undefined)
            throw new Error('Fresh idle encoder readings and independent motor-power isolation are required.');
        if(!scales.every(v=>Number.isFinite(v)&&v>0))throw new Error('Enter positive M4 encoder scales.');
        this.reset();this.state='capturing';this.session=session;this.scales=[...scales];
        this.startSample=this.latest=sample(f,now);this.samples.push({...this.latest,elapsed:0,deltaL:0,deltaR:0,mark:0});
    }
    check(now){
        if(this.state!=='capturing')return false;
        if(now-this.latest.received>CAPTURE_FRESH_MS){this.invalidate('Encoder telemetry was interrupted. Start a new capture.');return false;}
        if(now-this.startSample.received>CAPTURE_LIMIT_MS){this.invalidate('Capture exceeded five minutes. Start again.');return false;}
        return true;
    }
    ingest(f,session,now){
        if(this.state!=='capturing')return;
        if(session!==this.session||!validFrame(f)){
            this.invalidate('Connection changed, encoder failed or the driver was armed/active. Capture discarded.');return;
        }
        if(!this.check(now))return;
        const dt=(f.ms-this.latest.ms)>>>0;
        if(dt===0)return; // duplicates do not refresh a capture
        if(dt>CAPTURE_FRESH_MS){
            this.invalidate('Board sample time jumped or a reading gap occurred. Start a new capture.');return;
        }
        this.left+=delta(f.left,this.latest.left);this.right+=delta(f.right,this.latest.right);
        if(!Number.isSafeInteger(this.left)||!Number.isSafeInteger(this.right)){
            this.invalidate('Invalid encoder accumulation. Start again.');return;
        }
        this.latest=sample(f,now);
        this.samples.push({...this.latest,elapsed:(f.ms-this.startSample.ms)>>>0,
            deltaL:this.left,deltaR:this.right,mark:0});
    }
    mark(now){
        if(!this.check(now))throw new Error(this.reason||'Start a live capture first.');
        if(this.marks.length>=FULL_SPINS)throw new Error('Ten rotations have already been marked.');
        const previous=this.marks.at(-1)||{left:0,right:0,ms:this.startSample.ms};
        if(this.latest.ms===previous.ms)throw new Error('Wait for a new encoder sample before marking the next full rotation.');
        const dl=this.left-previous.left,dr=this.right-previous.right;
        // For either in-place rotation, raw signs match because the right encoder is reversed.
        if(!dl||!dr||Math.sign(dl)!==Math.sign(dr))
            throw new Error('Both wheels must show opposite logical travel since the previous mark. Check the rotation and encoder signs.');
        if(this.marks.length && Math.sign(dl)!==Math.sign(this.marks[0].left))
            throw new Error('Keep all ten spins in one direction.');
        this.marks.push({left:this.left,right:this.right,ms:this.latest.ms});
        this.samples.at(-1).mark=this.marks.length;
    }
    undo(){
        if(this.state!=='capturing'||!this.marks.length)return;
        const n=this.marks.length;this.marks.pop();
        const row=this.samples.find(s=>s.mark===n);if(row)row.mark=0;
    }
    finish(now,confirmed){
        if(!this.check(now))throw new Error(this.reason||'Start a live capture first.');
        if(confirmed!==true||this.marks.length!==FULL_SPINS)
            throw new Error('Independently verify and mark exactly ten complete rotations.');
        const last=this.marks.at(-1);
        if(Math.abs(this.left-last.left)>100||Math.abs(this.right-last.right)>100)
            throw new Error('Encoder travel changed substantially after the tenth mark. Correct the last mark or start again.');
        const elapsed=(this.latest.ms-this.startSample.ms)>>>0;
        const recent=this.samples.filter(s=>elapsed-s.elapsed<=300);
        if(recent.length<3||elapsed-recent[0].elapsed<180||recent.some(s=>Math.abs(s.deltaL-this.left)>2||Math.abs(s.deltaR-this.right)>2))
            throw new Error('Wait for the encoder counts to settle before finishing.');
        const cal=calculateTrackWidth(this.left,this.right,...this.scales);
        if(Math.sign(this.left)!==Math.sign(this.marks[0].left)||Math.sign(this.right)!==Math.sign(this.marks[0].right))
            throw new Error('Final encoder direction differs from the marked turns.');
        this.result={...cal,rawLeft:this.left,rawRight:this.right,scales:[...this.scales],
            durationMs:(this.latest.ms-this.startSample.ms)>>>0,marks:FULL_SPINS};
        this.state='finished';return this.result;
    }
    csv(){
        if(this.state!=='finished')throw new Error('Only a completed operator-confirmed live capture can be exported.');
        const lines=['source,elapsed_ms,board_ms,raw_left,raw_right,delta_left,delta_right,operator_rotation_mark,left_ticks_per_mm,right_ticks_per_mm',
            ...this.samples.map(s=>['live_encoder_manual_spin',s.elapsed,s.ms,s.left,s.right,s.deltaL,s.deltaR,
                s.mark||'',...this.scales].join(','))];
        return lines.join('\r\n')+'\r\n';
    }
}

const $=id=>document.getElementById(id);
const output=(id,text)=>{$(id).textContent=text;};
const blank='—',fmt=x=>x.toFixed(2);
export function mountLiveCalibration(){
    const capture=new TenSpinCapture();
    let latest=null, received=0, session=null, connection=0, connected=false, mode='', notice='';
    const visible=()=>!$('calibration').hidden&&!document.hidden;
    const good=()=>connected&&validFrame(latest)&&Date.now()-received<=CAPTURE_FRESH_MS&&visible();
    const scales=()=>[Number($('scale-left').value),Number($('scale-right').value)];
    const enabled=()=>good()&&$('live-cal-isolated').checked;
    const confirm=$('live-cal-ten');
    function render(extra){
        if(extra!==undefined)notice=extra;
        capture.check(Date.now());
        const busy=capture.state==='capturing',done=capture.state==='finished',has=capture.startSample;
        output('live-cal-badge',busy?'Capturing live counts':done?'Operator confirmed':capture.state==='invalid'?'Capture invalid':
            connected?(good()?'Ready for live capture':'Waiting for idle encoder readings'):'No ESP32 connection');
        output('live-cal-connection',connected?(mode==='motion'?'Motion v4 · drive must be off':'Read-only v1'):'Disconnected');
        output('live-cal-start-l',has?has.left:blank);output('live-cal-start-r',has?has.right:blank);
        output('live-cal-now-l',has?capture.latest.left:blank);output('live-cal-now-r',has?capture.latest.right:blank);
        output('live-cal-delta-l',has?capture.left:blank);output('live-cal-delta-r',has?capture.right:blank);
        output('live-cal-marks',capture.marks.length+' / '+FULL_SPINS);$('live-cal-progress').value=capture.marks.length;
        output('live-cal-width',done?fmt(capture.result.trackWidth)+' mm':blank);
        output('live-cal-duration',has?(((capture.latest.ms-has.ms)>>>0)/1000).toFixed(1)+' s':blank);
        $('live-cal-start').disabled=!enabled()||busy;
        $('live-cal-mark').disabled=!busy||!good()||capture.marks.length>=FULL_SPINS;
        $('live-cal-undo').disabled=!busy||!capture.marks.length;
        $('live-cal-finish').disabled=!busy||!good()||capture.marks.length!==FULL_SPINS||!confirm.checked;
        $('live-cal-clear').disabled=capture.state==='idle';
        $('live-cal-copy').disabled=!done;
        $('live-cal-export').disabled=!done;
        $('live-cal-isolated').disabled=!connected;
        confirm.disabled=!busy||capture.marks.length!==FULL_SPINS;
        if(!busy)confirm.checked=false;
        output('live-cal-message',capture.reason||notice||(busy?'Rotate by hand only; mark each full rotation independently.':
            done?'Captured estimate only. Review the manual-spin result before copying it.':
            'Connect ESP32, physically isolate motor power, and confirm the checklist.'));
        if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('m6:visual-manual',{detail:{
            state:capture.state,rawL:has?capture.left:null,rawR:has?capture.right:null,
            scales:capture.scales?capture.scales.slice():null,marks:capture.marks.length
        }}));
    }
    function fail(message){capture.invalidate(message);confirm.checked=false;render();}
    function action(fn){try{notice='';fn();render();}catch(e){render(e.message);}}
    $('live-cal-isolated').addEventListener('change',()=>{
        if(!$('live-cal-isolated').checked)fail('Motor-power isolation confirmation was removed.');else render();
    });
    $('live-cal-start').addEventListener('click',()=>action(()=>{
        if(!enabled())throw new Error('Fresh idle telemetry and motor-power isolation confirmation required.');
        capture.start(latest,session,received,scales(),true);confirm.checked=false;
    }));
    $('live-cal-mark').addEventListener('click',()=>action(()=>capture.mark(Date.now())));
    $('live-cal-undo').addEventListener('click',()=>action(()=>{capture.undo();confirm.checked=false;}));
    confirm.addEventListener('change',()=>render());
    $('live-cal-finish').addEventListener('click',()=>action(()=>capture.finish(Date.now(),confirm.checked)));
    $('live-cal-clear').addEventListener('click',()=>{capture.reset();confirm.checked=false;render('');});
    $('live-cal-copy').addEventListener('click',()=>action(()=>{
        if(capture.state!=='finished')return;
        $('ticks-left').value=String(capture.result.rawLeft);$('ticks-right').value=String(capture.result.rawRight);
        $('scale-left').value=String(capture.result.scales[0]);$('scale-right').value=String(capture.result.scales[1]);
        $('spin-confirm').checked=false;
        $('ticks-left').dispatchEvent(new Event('input',{bubbles:true}));
        render('Captured counts copied. Confirm the ten physical rotations again in the calculator before calculating.');
        $('calibration-form').scrollIntoView?.({block:'start'});
    }));
    $('live-cal-export').addEventListener('click',()=>action(()=>{
        if(capture.state!=='finished')return;
        const url=URL.createObjectURL(new Blob([capture.csv()],{type:'text/csv;charset=utf-8'}));
        const link=document.createElement('a');link.href=url;link.download='m6-live-manual-calibration.csv';
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }));
    // The old manual form may change but never alters a running capture's frozen scales.
    for(const id of ['scale-left','scale-right'])$(id).addEventListener('input',()=>{
        if(capture.state==='capturing')fail('Encoder scale changed during a capture. Start again.');
    });
    new MutationObserver(()=>{
        if($('calibration').hidden&&capture.state==='capturing')fail('Calibration tab left during capture. Start again.');
        render();
    }).observe($('calibration'),{attributes:true,attributeFilter:['hidden']});
    document.addEventListener('visibilitychange',()=>{
        if(document.hidden&&capture.state==='capturing')fail('Browser tab hidden during capture. Start again.');
        render();
    });
    // A stopped/invalid stream must expire capture even in read-only mode.
    const timer=setInterval(()=>{if(capture.state==='capturing'||(connected&&visible()))render();},250);
    timer.unref?.();
    render();
    return {
        connected(firmware){
            connected=true;session=++connection;mode=firmware;latest=null;received=0;
            $('live-cal-isolated').checked=false;confirm.checked=false;render();
        },
        frame(f){
            const now=Date.now();
            if(latest&&f.ms===latest.ms){
                capture.check(now);render();return;
            }
            latest=f;received=now;
            capture.ingest(f,session,now);render();
        },
        disconnected(message='Disconnected during calibration.'){
            connected=false;session=null;latest=null;received=0;
            $('live-cal-isolated').checked=false;fail(message);
        }
    };
}
