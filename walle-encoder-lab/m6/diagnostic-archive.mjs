// JSON files are operator-supplied diagnostic artifacts, not authenticated board
// data. Import never touches the live connection, motion commands or physical log.
import {TelemetryHistory,validSample,diagnosticStats} from './telemetry-state.mjs?v=2';
import {motionPlan,parseMotionFrame,encoderResult} from './motion-transport.mjs?v=3';

const FORMAT='walle-m6-motion-diagnostic-v1',MAX_ROWS=2000;
const u32=n=>Number.isInteger(n)&&n>=0&&n<=4294967295;
const i32=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
const fail=()=>{throw Error('Invalid or incompatible M6 Motion v4 diagnostic file.');};

function rawFrame(row){
    if(!row||row.source!=='verified-motion-run'||row.firmware!=='motion')fail();
    return {ms:row.ms,left:row.left,right:row.right,encoderOK:row.encoderOK,
        ranges:row.ranges.map(x=>x===null?-1:x),adc:row.adc,id:row.runId,active:row.active,
        armed:row.armed,phase:row.phase,pwmL:row.pwmL,pwmR:row.pwmR,baseline:row.baseline===true};
}
function validFrame(f) {
    if(!validSample(f,'motion')||typeof f.baseline!=='boolean')return false;
    return !!parseMotionFrame(['M6V4T',f.ms,f.left,f.right,+f.encoderOK,...f.ranges,f.adc,
        +f.active,+f.armed,f.id,f.pwmL,f.pwmR,f.phase].join(','));
}
function validate(file){
    if(!file||file.format!==FORMAT||file.firmware!=='Motion v4'||
        typeof file.savedAt!=='string'||!Number.isFinite(Date.parse(file.savedAt)))fail();
    const r=file.run;
    if(!r||!u32(r.id)||!r.id||!['terminal','interrupted'].includes(r.state)||
        typeof r.reason!=='string'||r.reason.length>160||typeof r.truncated!=='boolean'||
        !Array.isArray(r.frames)||r.frames.length>MAX_ROWS||(!r.frames.length&&!r.terminal))fail();
    const plan=motionPlan(r.move,r.track,r.pwm,r.alignment);
    if(plan.track!==r.track||!Array.isArray(r.alignment)&&r.alignment!==null||
        r.move!=='A'&&r.alignment!==null)fail();
    let terminal=null;
    if(r.state==='terminal'){
        const t=r.terminal;
        if(!t||t.id!==r.id||typeof t.valid!=='boolean'||typeof t.reason!=='string'||
            (t.valid?(!i32(t.left)||!i32(t.right)):(t.left!==null||t.right!==null)))fail();
        const f=parseMotionFrame(['M6V4R',t.id,t.reason,t.left??0,t.right??0,+t.valid].join(','));
        if(f?.kind!=='result')fail();
        terminal={id:t.id,reason:t.reason,valid:t.valid,left:t.left,right:t.right};
    }else if(r.terminal!==null)fail();
    const h=new TelemetryHistory();
    let prev=null;
    for(let i=0;i<r.frames.length;i++){
        const f=r.frames[i];
        if(!validFrame(f)||f.baseline&&(i!==0||f.active||f.phase!==0||!f.encoderOK)||
            !f.baseline&&((!f.active&&f.phase!==2)||f.id!==r.id))fail();
        if(prev){const dt=(f.ms-prev.ms)>>>0;if(!dt||dt>2147483647)fail();}
        prev=f;
    }
    const base=r.frames[0]?.baseline?r.frames[0]:null;
    h.start(r.id,plan,base);
    for(const f of r.frames.slice(base?1:0))h.addRun(f);
    return {savedAt:new Date(file.savedAt).toISOString(),firmware:file.firmware,
        run:{id:r.id,move:r.move,track:r.track,pwm:r.pwm,alignment:plan.alignment??null,
            state:r.state,reason:r.reason,truncated:r.truncated,terminal,
            rows:h.run.rows.map(row=>({...row,source:'imported-motion-run'}))}};
}
export function createDiagnosticFile(run,savedAt=new Date().toISOString()){
    if(!run||!Array.isArray(run.rows))fail();
    const file={format:FORMAT,firmware:'Motion v4',savedAt,
        run:{id:run.id,move:run.move,track:run.track,pwm:run.pwm,alignment:run.alignment??null,
            state:run.state,reason:run.reason,truncated:run.truncated,terminal:run.terminal,frames:run.rows.map(rawFrame)}};
    validate(file);
    return JSON.stringify(file,null,2)+'\n';
}
export function openDiagnosticFile(json){
    if(typeof json!=='string'||json.length>2_000_000)fail();
    return validate(JSON.parse(json));
}
export function compareDiagnostics(a,b){
    if(!a||!b)return null;
    const ar=a.run,br=b.run;
    const differences=[
        ['Movement',ar.move,br.move],['Command track',ar.track,br.track],['Commissioning PWM',ar.pwm,br.pwm],
        ['Alignment references',JSON.stringify(ar.alignment),JSON.stringify(br.alignment)]
    ].filter(([,x,y])=>x!==y).map(([name])=>name);
    const details=x=>{
        const r=x.run,stats=diagnosticStats(r.rows),t=r.terminal;
        const e=t?.valid?encoderResult(t.left,t.right,r.track):null;
        return {move:r.move,track:r.track,pwm:r.pwm,state:r.state,reason:t?.reason??r.reason,
            count:stats.samples,gaps:stats.gaps,invalid:stats.invalid,discontinuities:stats.discontinuities,
            truncated:r.truncated,left:t?.valid?t.left:null,right:t?.valid?t.right:null,
            heading:e?.heading??null,distance:e?.distance??null,elapsed:r.rows.length>1?r.rows.at(-1).elapsed/1000:null};
    };
    return {a:details(a),b:details(b),differences};
}
