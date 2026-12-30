// Presentation-only workflow derived from the existing controller and guide.
// It never authorizes movement, changes configuration or records evidence.
import {GUIDES} from './guided-tests.mjs?v=4';
const labels={C:'Forward 182 mm',R:'Right 90°',U:'Turn around 180°'};
const icons={C:'↑',R:'↱',U:'↻'};
export const MEASURE=Object.freeze({
    eight:Object.freeze(['Mark the robot’s initial heading against a fixed reference.',
        'After separately supervised turns, independently measure the final heading error.',
        'Record the actual angle and evidence; the acceptance limit is ±5°.']),
    loop:Object.freeze(['Verify the physical 182 mm maze pitch and mark the starting cell centre.',
        'After the guided sequence, independently measure distance back to the starting mark.',
        'Record the measured distance and evidence; the acceptance limit is 20 mm.']),
    dead:Object.freeze(['Commission the individual turnaround in open space before a maze trial.',
        'Observe the physical 180° turnaround, wall contact and re-centering.',
        'Record what actually happened and a video or data reference; encoder data cannot verify clearance.'])
});
export function guidePresentation(workflow){
    const selected=Object.hasOwn(GUIDES,workflow?.selectedTest)?workflow.selectedTest:'eight';
    const guide=workflow?.guide??{state:'idle',rows:[],completed:0};
    // If the selected future test differs from a completed/aborted trace,
    // do not paint previous progress onto the prospective test.
    const actual=guide.state!=='idle'&&guide.test===selected;
    const spec=GUIDES[selected],rows=actual?guide.rows??[]:[];
    const cards=spec.moves.map((move,i)=>{
        const row=rows[i];let state='planned',detail='Planned';
        if(row){state=row.reached?'reached':'interrupted';detail=row.reached?'Encoder target reached':'Interrupted';}
        else if(actual&&guide.pending&&i===rows.length){state='current';detail=guide.active?'Awaiting terminal':'Awaiting stopped result';}
        else if(actual&&guide.active&&i===rows.length){state='current';detail='Next movement';}
        else if(actual&&guide.state==='aborted'){state='blocked';detail='Not executed';}
        else if(actual&&guide.active){state='planned';detail='Queued';}
        return {step:i+1,move,icon:icons[move],label:labels[move],state,detail};
    });
    const caption=guide.state==='idle'?'No guide captured in this page session.':
        (GUIDES[guide.test]?.label??'Previous guide')+' · '+guide.completed+' / '+guide.total+' encoder targets reached · '+
        (guide.state==='complete'?'sequence complete; measure independently':guide.state==='aborted'?'interrupted': 'guide active');
    return {selected,label:spec.label,cards,measurement:MEASURE[selected],
        source:actual?(guide.state==='active'?'Current guide · board results only':guide.state==='complete'?'Completed encoder sequence':'Interrupted sequence'):'Plan only · no movement sent',
        caption};
}
export function workflowPresentation(d){
    const s=d?.status,g=d?.workflow?.guide??{state:'idle'},plan=d?.planned;
    const action=s?.action??'offline',busy=['arming','armed','starting','running','settling','stopping'].includes(action);
    let next;
    if(d?.link==='connecting')next='Choose the ESP32 and wait for the matching firmware identity.';
    else if(d?.link!=='verified')next=plan?'Offline preview available. Connect Motion v4 for hardware movement.':'Connect Motion v4 for hardware movement; check the selected settings.';
    else if(d.mode!=='motion')next='Read-only firmware connected. Inspect telemetry; movement stays disabled.';
    else if(action==='arming')next='Waiting for one-shot arm acknowledgement. No movement has started.';
    else if(action==='armed')next=s.canStart?'Open Move & Monitor and execute the armed move before it expires.':'Waiting for fresh armed telemetry.';
    else if(action==='starting')next='Awaiting board start acknowledgement. Keep the physical cutoff ready.';
    else if(action==='running')next='Movement in progress. Monitor the robot and keep the physical cutoff ready.';
    else if(action==='settling')next='Drive off; waiting for terminal encoder readings.';
    else if(action==='stopping')next='STOP requested. Use the independent physical cutoff if needed.';
    else if(!plan)next='Enter valid movement settings and measured references where required.';
    else if(!s?.canArm)next='Wait for valid idle telemetry and review the hardware status.';
    else if(!d.workflow?.confirmed)next=g.active?'Review and confirm safety for the next guided movement.':'Confirm the hardware safety checklist for the selected movement.';
    else next='Use Arm selected move, then Execute separately after acknowledgement.';
    const guideName=GUIDES[g.test]?.label??'';
    let guideText='No guide started',note='';
    if(g.state==='active'){guideText=g.completed+' / '+g.total+' targets reached';note=guideName+' · '+(g.pending?'Waiting for a matching terminal frame':g.expected?'Next: '+g.expected:'Waiting for next state');}
    if(g.state==='complete'){guideText=g.completed+' / '+g.total+' targets reached';note=guideName+' · Record independent observations in Guided Tests.';}
    if(g.state==='aborted'){guideText='Guide interrupted';note=guideName+' · '+(g.reason||'Review before starting again.');}
    return {next,guideText,note,busy:busy||!!g.pending,guide:guidePresentation(d?.workflow)};
}
