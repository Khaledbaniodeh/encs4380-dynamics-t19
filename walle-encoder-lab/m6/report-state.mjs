// A submission snapshot is derived exclusively from the validated manual physical log.
import { LABELS, normalizeRecords, physicalSummary, rawSummary } from './physical.mjs?v=4';

export const REPORT_TASKS = Object.freeze([
    { test:'calibration', requirement:'Independently measured ten-turn experiment', expected:'Recorded' },
    { test:'alignment', requirement:'Before/after heading and re-centering observation', expected:'Recorded' },
    { test:'eight', requirement:'8 right turns; absolute final heading error ≤ 5°', expected:'Criterion met' },
    { test:'loop', requirement:'2×2 loop; return distance ≤ 20 mm', expected:'Criterion met' },
    { test:'dead', requirement:'Completed 180° turn without wall contact', expected:'Criterion met' }
]);

export function buildReport(records) {
    const normalized = normalizeRecords(records);
    const summary = physicalSummary(normalized);
    const tasks = REPORT_TASKS.map(task => {
        const latest = summary.latest(task.test);
        const missing = latest ? [
            ['experiment date',latest.performedOn],['operator',latest.operator],
            ['firmware/configuration',latest.firmware],['track used',latest.trackUsed]
        ].filter(([,value])=>value===null||value==='').map(([label])=>label) : [];
        return {...task,label:LABELS[task.test],latest,status:latest?.status??'Not tested',
            count:summary.counts[task.test],satisfied:latest?.status===task.expected,missing};
    });
    return {records:normalized,summary,tasks,covered:tasks.filter(t=>t.count>0).length,
        satisfied:tasks.filter(t=>t.satisfied).length,
        missingContext:tasks.filter(t=>t.missing.length>0).length};
}

export function reportHistory(model, test) {
    const spec = {
        calibration:{label:'Effective track width',unit:'mm'},
        alignment:{label:'Absolute heading error before / after',unit:'°'},
        eight:{label:'Absolute final heading error',unit:'°',limit:5},
        loop:{label:'Return distance',unit:'mm',limit:20},
        dead:{label:'Wall contact and re-centering observations',unit:''}
    };
    if(!Object.hasOwn(spec,test))throw new Error('Unknown report experiment.');
    const entries=model.records.filter(r=>r.test===test).map((record,i)=>{
        let values=[];
        // Do not chart incomplete readings as completed measurements.
        if(record.status!=='Incomplete'){
            if(test==='calibration')values=[record.track];
            if(test==='alignment')values=[Math.abs(record.data.before),Math.abs(record.data.after)];
            if(test==='eight')values=[Math.abs(record.data.headingError)];
            if(test==='loop')values=[record.returnError];
        }
        return {record,number:i+1,values};
    });
    const max=Math.max(1,spec[test].limit??0,...entries.flatMap(e=>e.values));
    return {...spec[test],entries,max};
}

// Render user-provided text as escaped Markdown, never HTML or an active link.
const cell=value=>Array.from(String(value??'—').replace(/\s+/g,' ').trim())
    .map(c=>/[&<>"'\\`*_[\]{}()|!~#.:/+\-=]/.test(c)?'&#'+c.codePointAt(0)+';':c).join('')||'—';

export function reportMarkdown(model, generatedAt=new Date().toISOString()) {
    const lines=[
        '# WALL.E · Team T19 — M6 Physical Test Report','',
        'Generated (UTC): '+new Date(generatedAt).toISOString(),'',
        '**Source:** Manually confirmed physical experiment records only. Evidence references are not attachments or independently verified measurements. Simulation, telemetry estimates and previews are excluded.','',
        '- Saved attempts: '+model.records.length,
        '- Experiments with a saved attempt: '+model.covered+' / 5',
        '- Latest reported acceptance criteria met: '+model.summary.met+' / 3',
        '- Latest tasks recorded / criteria met: '+model.satisfied+' / 5',
        '',model.records.length?'The latest saved attempt governs each reported outcome, even when an earlier attempt met the criterion.':'**No physical attempts recorded. Acceptance remains unverified.**','',
        '## Latest attempt by experiment','',
        '| Experiment | Requirement | Latest measurement | Status | Evidence | Attempts |','|---|---|---|---|---|---:|',
        ...model.tasks.map(t=>'| '+[t.label,t.requirement,t.latest?.measurement,t.status,t.latest?.evidence,t.count].map(cell).join(' | ')+' |'),
        '', '## Remaining work and context','',
        ...model.tasks.filter(t=>!t.satisfied||t.missing.length).map(t=>'- '+cell(t.label)+': '+cell(t.status)+(t.missing.length?' — optional context missing: '+cell(t.missing.join(', ')):'')),
        ...(model.tasks.every(t=>t.satisfied&&!t.missing.length)?['- All latest task statuses and recommended context are present; the team must still review the referenced physical evidence.']:[]),
        '', '## Complete evidence register (including unsuccessful attempts)',''
    ];
    if(!model.records.length)lines.push('No evidence references recorded yet.');
    for(const r of [...model.records].reverse())lines.push(
        '### '+cell(LABELS[r.test])+' — '+cell(r.status),'',
        '- Record ID: '+cell(r.id),
        '- Saved at (UTC): '+cell(r.recordedAt),
        '- Experiment date: '+cell(r.performedOn||'Not provided'),
        '- Evidence reference: '+cell(r.evidence),
        '- Measurement: '+cell(r.measurement),
        '- Raw observations and context: '+cell(rawSummary(r)||'—'),
        '- Notes: '+cell(r.notes||'—'),'');
    lines.push('', 'Keep the raw physical CSV, JSON backup and referenced videos or measurement files with this report. Verify hardware results before submission.');
    return lines.join('\n')+'\n';
}
