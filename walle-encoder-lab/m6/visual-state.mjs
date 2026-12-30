// View-only geometry: live data must originate in a matched, verified run.
// No transport, persistent records, motor commands or physical pass decisions.
import { advancePose } from './moves.mjs?v=5';
const DEG=180/Math.PI;
const L=19.6422,R=19.5134;
export const origin=()=>({x:0,y:0,heading:0});
const delta=(a,b)=>(a-b)|0;
const raw=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
const timestamp=n=>Number.isInteger(n)&&n>=0&&n<=4294967295;
const validFrame=f=>!!f&&f.encoderOK===true&&raw(f.left)&&raw(f.right)&&timestamp(f.ms);
const dist=(left,right,scales=[L,R])=>[left/scales[0],-right/scales[1]];
const validScales=scales=>Array.isArray(scales)&&scales.length===2&&scales.every(x=>Number.isFinite(x)&&x>0);
export function emptyView(caption='No movement samples',source='geometry'){
    const pose=origin();
    return {pose,ideal:pose,trail:[pose],idealTrail:[pose],wheelL:0,wheelR:0,
        moving:false,command:null,valid:false,targetKnown:false,source,caption,ranges:null,gridPitch:182};
}
export function previewMove(plan,t=0){
    if(!plan||plan.move==='A'||!Number.isFinite(plan.track)||plan.track<=0||
        !Number.isFinite(plan.angle)||!Number.isFinite(plan.distanceMm)||!raw(plan.targetLeft)||!raw(plan.targetRight))return emptyView('No fixed target geometry','preview');
    const u=Math.max(0,Math.min(1,Number.isFinite(t)?t:0));
    const [l,r]=dist(plan.targetLeft,plan.targetRight);
    const angles=plan.angle/DEG;
    const pose=advancePose(origin(),l*u,r*u,plan.track);
    const ideal=advancePose(origin(),(plan.distanceMm||-angles*plan.track/2)*u,(plan.distanceMm||angles*plan.track/2)*u,plan.track);
    const trail=Array.from({length:17},(_,i)=>advancePose(origin(),l*u*i/16,r*u*i/16,plan.track));
    return {pose,ideal,trail,idealTrail:[origin(),ideal],wheelL:l*u,wheelR:r*u,command:{left:l,right:r},moving:u>0&&u<1,
        valid:true,targetKnown:true,source:'preview',caption:'Offline target preview · not a robot reading',ranges:null,gridPitch:plan.move==='C'?182:180};
}
export class LiveMoveTrace {
    constructor(){this.reset();}
    reset(){this.id=0;this.plan=null;this.last=null;this.samples=0;this.invalid=false;this.ended=false;this.reason='';this.terminal=null;this.left=0;this.right=0;this.pose=origin();this.trail=[this.pose];this.ranges=null;this.active=false;}
    start(id,plan,baseline){
        this.reset();this.id=id;this.plan=plan;
        if(!id||!plan||!Number.isFinite(plan.track)||plan.track<=0||!validFrame(baseline)||baseline.active||baseline.phase===2){
            this.invalid=true;this.reason='No valid pre-command encoder baseline';return;
        }
        this.last={...baseline};
    }
    ingest(frame){
        if(!this.id||this.ended||this.invalid||!frame)return;
        // Only matching active or settling frames are part of this run. Idle
        // frames before/after the command are not assumed to be motion samples.
        if(!frame.active&&frame.phase!==2)return;
        if(frame.id!==this.id||!validFrame(frame)||!this.last){this.invalidate('Run identity or encoder sample invalid');return;}
        const dt=(frame.ms-this.last.ms)>>>0;
        if(!dt)return;
        if(dt>700){this.invalidate('Encoder sample gap; pose unavailable');return;}
        const [dl,dr]=dist(delta(frame.left,this.last.left),delta(frame.right,this.last.right));
        // Reject implausibly large discontinuities in this display only.
        // Never alter the controller or the terminal readings.
        if(Math.abs(dl)>2000||Math.abs(dr)>2000){this.invalidate('Encoder discontinuity; pose unavailable');return;}
        this.active=frame.active===true&&!!(frame.pwmL||frame.pwmR);
        this.left+=dl;this.right+=dr;this.pose=advancePose(this.pose,dl,dr,this.plan.track);
        this.last={...frame};this.samples++;
        this.trail.push(this.pose);
        if(this.trail.length>200)this.trail.shift();
        this.ranges=frame.ranges?.slice()??null;
    }
    invalidate(reason){if(this.id&&!this.ended){this.invalid=true;this.reason=reason;this.ranges=null;}}
    finish(result){
        if(!this.id||result?.id!==this.id)return;
        this.terminal=result;this.ended=true;this.ranges=null;
        if(!result.valid){this.invalid=true;this.reason='Terminal encoder readings invalid';}
    }
    state(){
        if(!this.id)return emptyView('Start an explicitly armed movement to view encoder estimates','live');
        if(this.invalid)return emptyView(this.reason,'live');
        if(!this.samples)return emptyView(this.ended?'Terminal frame only · no sampled trace':'Waiting for first matched motion sample','live');
        const known=this.plan.move!=='A';
        const a=this.plan.angle/DEG;
        const ideal=known?advancePose(origin(),this.plan.distanceMm||-a*this.plan.track/2,this.plan.distanceMm||a*this.plan.track/2,this.plan.track):origin();
        return {pose:this.pose,ideal,trail:this.trail.slice(),idealTrail:known?[origin(),ideal]:[origin()],wheelL:this.left,wheelR:this.right,
            moving:!this.ended&&this.active,command:{left:this.left,right:this.right},valid:true,targetKnown:known,source:'live',
            caption:this.ended?'Last matched encoder sample · terminal readings below':'Encoder estimate relative to pre-command sample',
            ranges:this.ranges,gridPitch:this.plan.move==='C'?182:180};
    }
}
export function manualSpinView(detail){
    const {state,rawL,rawR,scales,marks}=detail||{};
    if(!['capturing','finished'].includes(state)||![rawL,rawR].every(Number.isFinite)||
       !validScales(scales))
        return emptyView(state==='invalid'?'Capture invalid · no pose':'No manual rotation capture','manual');
    const [l,r]=dist(rawL,rawR,scales);
    // The live ten-spin capture is used to estimate effective width. The
    // nominal 82 mm is used ONLY to illustrate heading while measuring it.
    const pose={x:0,y:0,heading:(r-l)/82};
    if(![l,r,pose.heading].every(Number.isFinite))return emptyView('Invalid converted readings','manual');
    return {pose,ideal:origin(),trail:[origin()],idealTrail:[origin()],wheelL:l,wheelR:r,command:{left:l,right:r},
        moving:state==='capturing',valid:true,targetKnown:false,source:'manual',marks,
        caption:marks+' / 10 independently marked · heading estimate using nominal 82 mm',ranges:null,gridPitch:182};
}
export function calibrationVisual(turns,counts,width,mode,scales=[L,R]){
    if(!counts||mode==='geometry'||!validScales(scales)||!Number.isFinite(width)||width<=0||![counts.rawLeft,counts.rawRight].every(Number.isFinite))return emptyView('Rotation geometry · no measurements','geometry');
    const [l,r]=dist(counts.rawLeft,counts.rawRight,scales);
    if(![l,r,(r-l)/width].every(Number.isFinite))return emptyView('Invalid converted readings','geometry');
    const synthetic=mode==='synthetic';
    const pose={x:0,y:0,heading:synthetic?(r-l)/width:0};
    return {pose,ideal:origin(),trail:[origin()],idealTrail:[origin()],wheelL:l,wheelR:r,
        command:{left:l,right:r},moving:synthetic&&turns>0&&turns<10,valid:synthetic,targetKnown:false,
        source:synthetic?'simulation':'geometry',caption:synthetic?'Synthetic ten-spin illustration':'Final entered counts only · no sampled trajectory',ranges:null,gridPitch:182};
}
export function rehearsalVisual(d,t,sample){
    const row=sample(d,t),n=row.completed,f=row.progress-n;
    let l=0,r=0;
    for(let i=1;i<=n;i++){l+=d.rows[i].command.left;r+=d.rows[i].command.right;}
    if(f>0){l+=d.rows[n+1].command.left*f;r+=d.rows[n+1].command.right*f;}
    const trail=d.rows.slice(0,n+1).map(r=>r.pose);
    const idealTrail=d.rows.slice(0,n+1).map(r=>r.expected);
    if(f>0){trail.push(row.pose);idealTrail.push(row.expected);}
    return {pose:row.pose,ideal:row.expected,trail,idealTrail,wheelL:l,wheelR:r,command:row.command,
        moving:f>0,valid:true,targetKnown:true,source:'simulation',caption:d.test==='dead'?'Simulated turn · 3D grid has no wall model':'Simulated sequence · encoder-rounded kinematics',
        ranges:null,gridPitch:d.test==='loop'?d.cell:182};
}
// Ideal planar front-wall demonstration, not a firmware/sensor simulator.
// All lengths and angles in this illustrative geometry are synthetic.
export const WALL_REFERENCE=95,FRONT_OFFSET=45;
export function frontRange(angle,centreGap,offset=FRONT_OFFSET){
    const c=Math.cos(angle/DEG);
    return c>0?centreGap/c-offset:null;
}
export function alignmentLesson(skew,deltaGap){
    if(!Number.isFinite(skew)||Math.abs(skew)>12||!Number.isFinite(deltaGap)||Math.abs(deltaGap)>15)throw new Error('Invalid lesson geometry');
    const gap=WALL_REFERENCE+deltaGap,angles=[skew,skew+20,skew-20];
    const ranges=angles.map(a=>frontRange(a,gap));
    // The same reciprocal-distance relationship as the firmware front wall fit,
    // with exact ideal rays and specified +/-20 deg relative samples.
    const p=20/DEG,n=-20/DEG,D=Math.sin(n-p),up=1/(ranges[1]+FRONT_OFFSET),un=1/(ranges[2]+FRONT_OFFSET);
    const a=(up*Math.sin(n)-un*Math.sin(p))/D,b=(un*Math.cos(p)-up*Math.cos(n))/D;
    const correction=Math.atan2(b,a)*DEG;
    const stages=[{name:'Initial sample',heading:skew,gap},{name:'Scan +20°',heading:angles[1],gap},
        {name:'Scan −20°',heading:angles[2],gap},{name:'Face wall normal',heading:skew+correction,gap},
        {name:'Restore target gap',heading:skew+correction,gap:WALL_REFERENCE}];
    return {stages,ranges,correction,normalRange:1/Math.hypot(a,b)-FRONT_OFFSET,targetRange:WALL_REFERENCE-FRONT_OFFSET};
}
export function sampleAlignment(lesson,t){
    const x=Math.max(0,Math.min(4,Number.isFinite(t)?t:0)),i=Math.floor(x),u=x-i;
    const a=lesson.stages[i],b=lesson.stages[Math.min(i+1,4)];
    const heading=a.heading+(b.heading-a.heading)*u,gap=a.gap+(b.gap-a.gap)*u;
    return {heading,gap,range:frontRange(heading,gap),index:i,progress:x,label:u>0?b.name:a.name};
}
