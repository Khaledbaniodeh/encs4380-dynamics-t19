// A guide only: no serial writes, motor control, storage or physical acceptance.
import { motionPlan, encoderResult } from './motion-transport.mjs?v=4';

export const GUIDES = Object.freeze({
    eight: Object.freeze({label:'Eight right turns', moves:Object.freeze(Array(8).fill('R')),
        instruction:'Mark the starting heading; independently measure final heading error after eight right turns (±5°).'}),
    loop: Object.freeze({label:'2×2 loop · 182 mm cell pitch', moves:Object.freeze(['C','R','C','R','C','R','C','R']),
        instruction:'C = one maze cell (182 mm). Four cell-to-cell legs and four right turns. Mark the starting centre; verify the real maze pitch, then independently measure return distance (≤20 mm).'}),
    dead: Object.freeze({label:'Dead-end turn', moves:Object.freeze(['U']),
        instruction:'Commission in open space first. The physical test needs a 180° turnaround without wall contact and observed re-centring; encoder data cannot establish clearance.'})
});
const signed32=n=>Number.isInteger(n)&&n>=-2147483648&&n<=2147483647;
const reasons=new Set(['encoder-target','stop','heartbeat','loop-stall','timeout','no-progress',
    'encoder-direction','encoder-read','obstacle','front-sensor','pwm-fault','encoder-overshoot','bad-frame']);
const same=(a,b)=>!!a&&!!b&&['move','track100','pwm','distanceMm','targetLeft','targetRight'].every(k=>a[k]===b[k]);
const initial=()=>({x:0,y:0,heading:0});

// Constant-curvature estimate over each terminal wheel-delta pair.
// This is accumulated encoder odometry, not observed physical position.
function integrate(pose,reading){
    const a=reading.heading*Math.PI/180, h=pose.heading*Math.PI/180;
    const half=a/2, chord=reading.distance*(Math.abs(half)<1e-9?1:Math.sin(half)/half);
    return {x:pose.x+chord*Math.cos(h+half),y:pose.y+chord*Math.sin(h+half),
        heading:pose.heading+reading.heading};
}

export class GuidedTest {
    constructor(){this.state='idle';this.rows=[];this.plan=[];this.pending=null;this.pose=null;this.reason='';}
    get active(){return this.state==='active';}
    get expected(){return this.active?this.plan[this.rows.length]??null:null;}
    get completed(){return this.rows.filter(row=>row.reached).length;}
    get available(){return this.state!=='idle';}
    begin(test,track,pwm,now=Date.now()){
        if(this.active||this.pending)throw new Error('Finish or abort the current guide first.');
        if(!Object.hasOwn(GUIDES,test))throw new Error('Choose a guided test.');
        const plan=GUIDES[test].moves.map(move=>Object.freeze(motionPlan(move,track,pwm)));
        this.test=test;this.plan=Object.freeze(plan);this.startedAt=new Date(now).toISOString();
        this.rows=[];this.pending=null;this.pose=initial();this.reason='';this.state='active';
    }
    matches(plan){return same(this.expected,plan);}
    start(id,plan){
        if(!this.active||this.pending||!Number.isInteger(id)||id<1||id>4294967295||
            id<=(this.rows.at(-1)?.id??0)||!this.matches(plan))return false;
        this.pending={id,plan:this.expected};return true;
    }
    // The board refused to start this step. The robot has not moved, so the same step can be tried again.
    withdraw(){
        if(!this.active||!this.pending)return false;
        this.pending=null;return true;
    }
    abort(reason){
        if(!this.active)return;
        this.state='aborted';this.reason=reason;
    }
    lost(reason){
        const missing=!!this.pending;this.abort(reason);
        if(missing){this.reason+=' · terminal result unavailable';this.pose=null;}
        this.pending=null; // unknown terminal counts must not be invented
    }
    record(frame,now=Date.now()){
        if(!this.pending||frame.id!==this.pending.id||!same(frame.plan,this.pending.plan))return false;
        if(!reasons.has(frame.reason)||typeof frame.valid!=='boolean'||
            !signed32(frame.left)||!signed32(frame.right))return false;
        const plan=this.pending.plan;
        const reading=frame.valid?encoderResult(frame.left,frame.right,plan.track):null;
        const reached=this.active&&frame.valid&&frame.reason==='encoder-target';
        this.pose=this.pose&&reading?integrate(this.pose,reading):null;
        this.rows.push({step:this.rows.length+1,id:frame.id,plan,reason:frame.reason,valid:frame.valid,
            reached,left:frame.valid?frame.left:null,right:frame.valid?frame.right:null,
            reading,pose:this.pose,at:new Date(now).toISOString()});
        this.pending=null;
        if(this.active){
            if(!reached)this.abort('Board result: '+frame.reason+(frame.valid?'':' (invalid encoder readings)'));
            else if(this.rows.length===this.plan.length)this.state='complete';
        }
        return true;
    }
    csv(){
        if(!this.available)throw new Error('No guide started.');
        // Fixed columns; each diagnostic row has the same provenance and guide metadata.
        const header=['source','guide','guide_state','guide_reason','started_at','planned_steps','step','run_id',
            'command','nominal_forward_mm','track_mm','pwm','target_left_ticks','target_right_ticks','terminal_reason','valid',
            'step_target_reached','left_delta_ticks','right_delta_ticks','encoder_distance_mm','encoder_heading_deg',
            'encoder_x_mm','encoder_y_mm','encoder_total_heading_deg','terminal_at'];
        const failed=this.pending?' (terminal result pending)':'';
        const meta=['hardware-encoder-diagnostic',this.test,this.state,this.reason+failed,this.startedAt,this.plan.length];
        const rows=this.rows.map(r=>[...meta,r.step,r.id,r.plan.move,r.plan.distanceMm,r.plan.track,r.plan.pwm,
            r.plan.targetLeft,r.plan.targetRight,r.reason,r.valid,r.reached,r.left,r.right,r.reading?.distance,
            r.reading?.heading,r.pose?.x,r.pose?.y,r.pose?.heading,r.at]);
        if(!rows.length)rows.push([...meta,...Array(header.length-meta.length).fill('')]);
        const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
        return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
    }
}
