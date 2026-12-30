// Read-only browser diagnostics. Never controls the robot or writes physical evidence.
// Retain board samples, not inferred/fabricated readings. Derived wheel quantities
// are relative to a diagnostic segment; gaps never interpolate missing samples.
const SCALE_L=19.6422,SCALE_R=19.5134;
const u32=n=>Number.isInteger(n)&&n>=0&&n<=4294967295;
const i32=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
const range=n=>n===-1||Number.isInteger(n)&&n>=1&&n<=4000;
const delta=(a,b)=>(a-b)|0;
const step=(a,b)=>(a-b)>>>0;
const GAP_MS=700,RECENT_LIMIT=600,RUN_LIMIT=2000;
const fixed=n=>Number.isFinite(n)?String(Math.round(n*1000)/1000):'';
export function validSample(f,mode){
    return !!f&&u32(f.ms)&&i32(f.left)&&i32(f.right)&&typeof f.encoderOK==='boolean'&&
        Array.isArray(f.ranges)&&f.ranges.length===3&&f.ranges.every(range)&&Number.isInteger(f.adc)&&f.adc>=0&&f.adc<=4095&&
        (mode==='readonly'||mode==='motion'&&u32(f.id)&&typeof f.active==='boolean'&&typeof f.armed==='boolean'&&
            [0,1,2].includes(f.phase)&&[f.pwmL,f.pwmR].every(n=>Number.isInteger(n)&&Math.abs(n)<=60));
}
function sample(f,mode,prev,track=null){
    const dt=prev?step(f.ms,prev.ms):0;
    if(prev&&(!dt||dt>2147483647))return null;
    const gap=!!prev&&dt>GAP_MS;
    const elapsed=prev?prev.elapsed+dt:0;
    const ok=f.encoderOK;
    const dl=prev&&ok&&prev.encoderOK?delta(f.left,prev.left)/SCALE_L:null;
    const dr=prev&&ok&&prev.encoderOK?-delta(f.right,prev.right)/SCALE_R:null;
    // A display-only continuity check; raw values are retained and labeled.
    const discontinuity=!!prev&&(dl!==null&&Math.abs(dl)>2000||dr!==null&&Math.abs(dr)>2000);
    const continuous=!!prev&&!gap&&!discontinuity&&ok&&prev.encoderOK;
    // Segment origin is a diagnostic reference, not a known physical start.
    // In a run, heading becomes unavailable after any broken continuity.
    const wheelL=ok?(continuous?prev.wheelL+dl:0):null;
    const wheelR=ok?(continuous?prev.wheelR+dr:0):null;
    const segment=prev?prev.segment+(!continuous?1:0):0;
    const heading=track&&ok&&(!prev||continuous&&prev.heading!==null)?(wheelR-wheelL)/track*180/Math.PI:null;
    const motion=mode==='motion';
    return {ms:f.ms,elapsed,dt,segment,gap,discontinuity,left:f.left,right:f.right,encoderOK:ok,
        wheelL,wheelR,speedL:continuous?dl*1000/dt:null,speedR:continuous?dr*1000/dt:null,heading,
        ranges:f.ranges.map(x=>x===-1?null:x),adc:f.adc,
        pwmL:motion?f.pwmL:null,pwmR:motion?f.pwmR:null,runId:motion?f.id:null,
        active:motion?f.active:null,armed:motion?f.armed:null,phase:motion?f.phase:null};
}
export class TelemetryHistory{
    constructor(){this.link='disconnected';this.mode=null;this.recent=[];this.last=null;this.lastAt=null;this.run=null;this.startedRunId=null;}
    onEvent(d,now=0){
        if(!d)return;
        const was=this.link,mode=this.mode;
        this.link=d.link;this.mode=d.mode;
        if(d.link!=='verified'||!['motion','readonly'].includes(d.mode)){
            if(this.run?.state==='capturing')this.interrupt('Connection ended before matching terminal frame');
            this.recent=[];this.last=null;this.lastAt=null;this.startedRunId=null;return;
        }
        if(was!=='verified'||mode!==d.mode){if(was==='verified'&&mode!==d.mode)this.interrupt('Firmware session changed');this.recent=[];this.last=null;this.lastAt=null;this.startedRunId=null;}
        const f=d.frame,status=d.status;
        // The transport emits 'starting' before sending its one-shot command.
        // Capture a verified idle/armed baseline once per actual run.
        if(d.mode==='motion'&&status?.action==='starting'&&status.runId&&
            this.startedRunId!==status.runId){
            this.startedRunId=status.runId;this.start(status.runId,status.plan,f);
        }
        if(validSample(f,d.mode)){
            const s=sample(f,d.mode,this.last);
            if(s){s.source='verified-recent';s.firmware=d.mode;this.recent.push(s);if(this.recent.length>RECENT_LIMIT)this.recent.shift();this.last=s;this.lastAt=now;}
            else if(this.last&&step(f.ms,this.last.ms)>2147483647){
                this.last=null;this.recent=[];this.lastAt=null;this.interrupt('Board time discontinuity');
            }
            if(this.run?.state==='capturing'&&d.mode==='motion'&&(f.active||f.phase===2)){
                if(f.id!==this.run.id)this.interrupt('Unmatched motion sample');
                else this.addRun(f);
            }
        }
        if(d.mode==='motion'&&status?.action==='idle'&&this.run?.state==='capturing')this.interrupt('Run ended without matching terminal result');
    }
    start(id,plan,f){
        // An old completed run can have the same board ID after reconnect.
        const track=Number.isFinite(plan?.track)&&plan.track>0?plan.track:null;
        this.run={id,move:plan?.move??'',track,pwm:plan?.pwm??null,alignment:plan?.alignment??null,state:'capturing',reason:'',rows:[],terminal:null,truncated:false};
        if(validSample(f,'motion')&&!f.active&&f.phase===0&&f.encoderOK){
            this.run.rows.push({...sample(f,'motion',null,track),source:'verified-motion-run',firmware:'motion',baseline:true});
        }else{this.run.reason='No valid baseline';}
    }
    addRun(f){
        const r=this.run,prev=r.rows.at(-1);
        const s=sample(f,'motion',prev,r.reason==='No valid baseline'?null:r.track);
        if(!s){
            if(prev&&step(f.ms,prev.ms)>2147483647)this.interrupt('Board time discontinuity');
            return;
        }
        // An incorrect/nonexistent baseline must not produce a full run heading.
        if(!prev&&r.reason==='No valid baseline')s.heading=null;
        if(r.rows.length>=RUN_LIMIT){r.truncated=true;return;}
        r.rows.push({...s,source:'verified-motion-run',firmware:'motion'});
    }
    interrupt(reason){if(this.run?.state==='capturing'){this.run.state='interrupted';this.run.reason=reason;}}
    terminal(f){
        const r=this.run;
        if(!r||r.state!=='capturing'||f?.id!==r.id)return;
        r.terminal={id:f.id,reason:String(f.reason),valid:f.valid===true,left:f.valid&&i32(f.left)?f.left:null,right:f.valid&&i32(f.right)?f.right:null};
        r.state='terminal'; // board result received, not a physical pass
    }
    isFresh(now){return this.link==='verified'&&this.lastAt!==null&&now-this.lastAt<=1000;}
    recentRows(seconds=30){
        const end=this.last?.elapsed??0;
        return this.recent.filter(r=>r.elapsed>=end-seconds*1000);
    }
}
export function diagnosticStats(rows){
    const dts=rows.slice(1).filter(r=>!r.gap&&r.dt>0).map(r=>r.dt).sort((a,b)=>a-b);
    const middle=dts.length?dts.length%2?dts[(dts.length-1)/2]:(dts[dts.length/2-1]+dts[dts.length/2])/2:null;
    return {samples:rows.length,hz:middle?1000/middle:null,gaps:rows.slice(1).filter(r=>r.gap).length,
        invalid:rows.filter(r=>!r.encoderOK).length,discontinuities:rows.filter(r=>r.discontinuity).length};
}
// Deterministic offline teaching samples, NOT firmware output, sensor
// predictions or timing recommendations. Export and evidence paths exclude them.
export function exampleRows(){
    const rows=[];const track=82,turn=Math.PI/2*track/2;
    for(let i=0;i<=40;i++){
        const t=i/40, u=t*t*(3-2*t), drive=i===0||i===40?0:Math.round(45*Math.sin(Math.PI*t));
        const f={ms:i*100,left:Math.round(turn*u*SCALE_L),right:Math.round(turn*u*SCALE_R),
            encoderOK:true,ranges:[Math.round(86+30*u),Math.round(140-45*u),i>=14&&i<=18?-1:Math.round(122-22*u)],
            adc:2048,id:1,active:i>0&&i<40,armed:false,phase:i>0&&i<40?1:0,pwmL:drive,pwmR:-drive};
        rows.push({...sample(f,'motion',rows.at(-1),track),source:'synthetic',firmware:'none'});
    }
    return rows;
}
const csvCell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
export function diagnosticCSV(rows,{source,run=null}={}){
    if(!['verified-recent','verified-motion-run'].includes(source))throw Error('Only actual board diagnostics may be exported');
    if(!Array.isArray(rows)||rows.some(r=>r.source!==source))throw Error('Mixed or synthetic data cannot be exported as board diagnostics');
    const keys=['kind','source','run_id','move','command_track_mm','board_ms','elapsed_ms','segment','gap','discontinuity',
        'encoder_valid','left_raw_ticks','right_raw_ticks','left_travel_mm','right_travel_mm','left_speed_mm_s','right_speed_mm_s',
        'heading_estimate_deg','left_tof_mm','front_tof_mm','right_tof_mm','battery_adc','left_pwm','right_pwm','active','armed','phase',
        'terminal_reason','terminal_valid','terminal_left_delta_ticks','terminal_right_delta_ticks','capture_state','capture_truncated','firmware_mode','board_run_id','capture_note'];
    const row=r=>[r.baseline?'pre-command baseline':'sample',source,run?.id??r.runId,run?.move,run?.track,r.ms,r.elapsed,r.segment,r.gap?1:0,r.discontinuity?1:0,r.encoderOK?1:0,
        r.left,r.right,fixed(r.wheelL),fixed(r.wheelR),fixed(r.speedL),fixed(r.speedR),fixed(r.heading),...r.ranges,r.adc,r.pwmL,r.pwmR,
        r.active===null?'':+r.active,r.armed===null?'':+r.armed,r.phase,'','','','',run?.state,run?+run.truncated:'',r.firmware,r.runId,run?.reason];
    const out=rows.map(row);
    if(run?.terminal){const t=run.terminal;const r=Array(keys.length).fill('');r[0]='terminal';r[1]=source;r[2]=t.id;r[3]=run.move;r[4]=run.track;
        r[27]=t.reason;r[28]=+t.valid;r[29]=t.left;r[30]=t.right;r[31]=run.state;r[32]=+run.truncated;r[33]='motion';r[35]=run.reason;out.push(r);}
    return [keys,...out].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
