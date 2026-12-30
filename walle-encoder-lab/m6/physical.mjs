export const KEY = 'walle-m6-physical-v1';

export const LABELS = {
    calibration: 'Ten-spin calibration',
    alignment: 'Wall alignment',
    eight: 'Eight right turns',
    loop: '2×2 loop',
    dead: 'Dead-end turn-around'
};

const pretty = n => n.toFixed(2);

export function evaluate(test, completed, data) {

    if (!Object.hasOwn(LABELS, test)) {
        throw new Error('Unknown experiment.');
    }

    if (!completed) {
        return {
            status: 'Incomplete',
            measurement: '—'
        };
    }

    const requireNumbers = (...values) => {
        if (!values.every(Number.isFinite)) {
            throw new Error(
                'Enter all required physical readings.'
            );
        }
    };

    if (test === 'calibration') {

        const {
            spins, rawLeft, rawRight,
            scaleLeft, scaleRight
        } = data;

        requireNumbers(
            spins, rawLeft, rawRight,
            scaleLeft, scaleRight
        );

        if (
            spins !== 10 ||
            scaleLeft <= 0 ||
            scaleRight <= 0 ||
            !Number.isSafeInteger(rawLeft) ||
            !Number.isSafeInteger(rawRight)
        ) {
            throw new Error(
                'Use ten verified spins and valid encoder calibration.'
            );
        }

        const left = rawLeft / scaleLeft;
        const right = -rawRight / scaleRight;

        if (!Number.isFinite(left) || !Number.isFinite(right) || !left || !right || Math.sign(left) === Math.sign(right)) {
            throw new Error('Check the encoder directions.');
        }

        const angleError=data.angleError??0, rulerWidth=data.rulerWidth??null;
        if(!Number.isFinite(angleError)||Math.abs(angleError)>180||
            rulerWidth!==null&&(!Number.isFinite(rulerWidth)||rulerWidth<=0))throw new Error('Use an independent angle deviation within ±180° and positive ruler width, if measured.');
        const actualAngleDeg=3600+angleError;
        const track = Math.abs(right - left) / (actualAngleDeg*Math.PI/180);

        if (!Number.isFinite(track) || track <= 0) {
            throw new Error('Invalid track width.');
        }

        return {
            status: 'Recorded',
            measurement: pretty(track) + ' mm',
            track, actualAngleDeg, rulerDifference:rulerWidth===null?null:track-rulerWidth
        };
    }

    if (test === 'eight') {

        requireNumbers(
            data.turns,
            data.headingError
        );

        if (data.turns !== 8) {
            return {
                status: 'Incomplete',
                measurement: data.turns + ' turns'
            };
        }

        if (Math.abs(data.headingError) > 180) {
            throw new Error(
                'Use a signed heading difference within ±180°.'
            );
        }

        return {
            status: Math.abs(data.headingError) <= 5
                ? 'Criterion met'
                : 'Criterion not met',

            measurement: pretty(data.headingError) + '°'
        };
    }

    if (test === 'loop') {

        requireNumbers(data.dx, data.dy);

        const error = Math.hypot(
            data.dx,
            data.dy
        );

        if (!Number.isFinite(error)) throw new Error('Invalid return distance.');
        return {
            status: error <= 20
                ? 'Criterion met'
                : 'Criterion not met',

            measurement: pretty(error) + ' mm',
            returnError: error
        };
    }

    if (test === 'dead') {

        const valid = ['yes', 'no', 'unknown'];

        if (
            !valid.includes(data.contact) ||
            !valid.includes(data.recenter)
        ) {
            throw new Error(
                'Record wall contact and recentering observations.'
            );
        }

        return {
            status: data.contact === 'yes'
                ? 'Criterion not met'
                : data.contact === 'unknown'
                    ? 'Needs review'
                    : 'Criterion met',

            measurement:
                'Contact: ' + data.contact +
                '; recentered: ' + data.recenter
        };
    }

    requireNumbers(data.before, data.after);

    return {
        status: 'Recorded',

        measurement:
            pretty(data.before) + '° → ' +
            pretty(data.after) + '°'
    };
}

const n = (key, label, extra = '', value = '') => ({
    key,
    label,
    type: 'number',
    extra,
    value
});

const s = (key, label, options) => ({
    key,
    label,
    type: 'select',
    options
});

const FIELDS = {

    calibration: [
        n('spins', 'Ten-turn experiment (nominal turn count)',
            'min="0" step="1"'),

        n('rawLeft', 'Left raw count change',
            'step="1"'),

        n('rawRight', 'Right raw count change',
            'step="1"'),

        n('scaleLeft', 'Left ticks/mm',
            'min="0.0001" step="any"', '19.6422'),

        n('scaleRight', 'Right ticks/mm',
            'min="0.0001" step="any"', '19.5134'),
        {...n('rulerWidth','Measured geometric track width (mm, optional)','min="0.0001" step="any"'),optional:true},
        {...n('angleError','Independent deviation from 3600° (optional)','min="-180" max="180" step="any"'),optional:true}
    ],

    alignment: [
        n('before', 'Heading error before alignment (°)',
            'step="any"'),

        n('after', 'Heading error after alignment (°)',
            'step="any"')
    ],

    eight: [
        n('turns', 'Completed right turns',
            'min="0" max="8" step="1"'),

        n('headingError', 'Measured final heading difference (°)',
            'min="-180" max="180" step="any"')
    ],

    loop: [
        n('dx', 'Measured final X offset (mm)',
            'step="any"'),

        n('dy', 'Measured final Y offset (mm)',
            'step="any"')
    ],

    dead: [
        s('contact', 'Did WALL.E touch a wall?',
            ['yes', 'no', 'unknown']),

        s('recenter', 'Did WALL.E re-center?',
            ['yes', 'no', 'unknown'])
    ]
};

const GUIDE = {
    calibration:
        'Independently observe the ten-turn experiment and both encoder changes. Record geometric ruler width and actual angle deviation if measured; a blank deviation assumes exactly 3600°.',

    alignment:
        'Record the measured heading before and after alignment against a front wall.',

    eight:
        'Use an independent heading measurement, not only encoder-estimated heading.',

    loop:
        'Measure both offsets from the marked starting point with a ruler. Return error = hypot(X, Y).',

    dead:
        'Completed means a physical 180° turn was performed. Verify contact visually.'
};

export function recordsCsv(records) {

    const dataKeys = [
        ...new Set(records.flatMap(r => Object.keys(r.data)))
    ];

    const fixed = [
        'id', 'recordedAt', 'performedOn', 'operator', 'firmware', 'test', 'source',
        'completed', 'status', 'measurement',
        'trackUsed', 'evidence', 'notes'
    ];

    const quote = value => {

        let text = String(value ?? '');

        if (
            typeof value === 'string' &&
            /^[\s]*[=+\-@]/.test(text)
        ) {
            text = "'" + text;
        }

        return '"' + text.replaceAll('"', '""') + '"';
    };

    const headers = [
        ...fixed,
        ...dataKeys,
        'calibratedTrack',
        'returnError'
    ];

    return [
        headers.map(quote).join(','),

        ...records.map(r => [
            ...fixed.map(k => r[k]),
            ...dataKeys.map(k => r.data[k]),
            r.track,
            r.returnError
        ].map(quote).join(','))

    ].join('\r\n');
}


// Recommended recording workflow, not extra instructor acceptance criteria.
const PLAN = {
    calibration: { criterion:'Independently measured ten-turn experiment', steps:[
        'Mark the starting heading and record the initial raw encoder counts.',
        'Measure ten turns and any deviation from 3600°; record final minus initial counts for both wheels.',
        'Keep signed count changes, measured ruler width, independent angle deviation and M4 scales. Attach a video or data-file reference.'
    ] },
    alignment: { criterion:'Record before and after alignment; no numeric pass threshold specified', steps:[
        'Use a front wall and independently measure the heading error before squaring up.',
        'Record the heading error after alignment and describe re-centering in Notes.',
        'Reference the physical recording or measurement file.'
    ] },
    eight: { criterion:'Eight completed right turns; final heading difference within ±5°', steps:[
        'Mark the starting heading on the test surface.',
        'Count all eight 90° right turns on the real robot.',
        'Measure the signed final heading difference independently of encoder estimates.'
    ] },
    loop: { criterion:'Return distance from marked starting point ≤ 20 mm', steps:[
        'Mark the initial centre of the robot in the 2×2 test layout.',
        'Execute the complete loop and measure both final offsets from that mark.',
        'Enter the signed X and Y offsets; the lab computes the Euclidean return distance.'
    ] },
    dead: { criterion:'Completed 180° turn without wall contact', steps:[
        'Record the physical dead-end turnaround and observe both sides of the robot.',
        'Check for wall contact during the full turn; use Unknown if not verifiable.',
        'Record re-centering separately. It is part of the task, not a substitute for observing contact.'
    ] }
};
const statuses = {
    'Criterion met':'pass','Recorded':'pass','Criterion not met':'fail',
    'Incomplete':'warning','Needs review':'warning'
};
export const statusTone = status => statuses[status] || '';
const knownTest = key=>Object.hasOwn(LABELS,key);
const optionalText = (value,max=500)=>{
    if(value==null)return '';
    if(typeof value!=='string'||value.length>max)throw new Error('Invalid record text.');
    return value.trim();
};
function normalizeRecord(r){
    if(!r||typeof r!=='object'||r.source!=='manual-physical'||!knownTest(r.test)||
        typeof r.completed!=='boolean'||typeof r.id!=='string'||!r.id.trim()||
        r.id.length>100||typeof r.recordedAt!=='string'||!Number.isFinite(Date.parse(r.recordedAt))||
        !r.data||typeof r.data!=='object'||Array.isArray(r.data))throw new Error('Invalid or non-physical record.');
    const data={};
    for(const f of FIELDS[r.test]){
        const value=r.data[f.key]??null;
        if(value!==null && (f.type==='number'?!Number.isFinite(value):!f.options.includes(value)))
            throw new Error('Invalid physical reading.');
        data[f.key]=value;
    }
    const evidence=optionalText(r.evidence);
    if(!evidence)throw new Error('An evidence reference is required.');
    if(r.trackUsed!=null&&(!Number.isFinite(r.trackUsed)||r.trackUsed<=0))throw new Error('Invalid track width used.');
    const performedOn=optionalText(r.performedOn,10);
    if(performedOn&&!/^\d{4}-\d{2}-\d{2}$/.test(performedOn))throw new Error('Invalid experiment date.');
    return {
        id:r.id,recordedAt:new Date(r.recordedAt).toISOString(),test:r.test,source:'manual-physical',
        completed:r.completed,data,...evaluate(r.test,r.completed,data),
        trackUsed:r.trackUsed??null,evidence,notes:optionalText(r.notes,2000),
        performedOn,operator:optionalText(r.operator,120),firmware:optionalText(r.firmware,200)
    };
}
export function normalizeRecords(records){
    if(!Array.isArray(records))throw new Error('Invalid physical log.');
    const normalized=records.map(normalizeRecord);
    if(new Set(normalized.map(r=>r.id)).size!==normalized.length)throw new Error('Duplicate record IDs.');
    return normalized.sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt));
}
export function readPhysicalRecords(storage=localStorage){
    return normalizeRecords(JSON.parse(storage.getItem(KEY)||'[]'));
}
// For an attempt saved by mistake. Every other record is kept as it is.
export function withoutRecord(records,id){
    const current=normalizeRecords(records),rest=current.filter(r=>r.id!==id);
    if(rest.length===current.length)throw new Error('This attempt is no longer in the log.');
    return rest;
}
export function physicalSummary(records){
    const latest=kind=>records.filter(r=>r.test===kind).at(-1);
    const criteria=['eight','loop','dead'];
    return { attempts:records.length,met:criteria.filter(k=>latest(k)?.status==='Criterion met').length,
        tested:criteria.filter(k=>Boolean(latest(k))).length,
        calibration:latest('calibration'),latest,
        counts:Object.fromEntries(Object.keys(LABELS).map(k=>[k,records.filter(r=>r.test===k).length]))
    };
}
export function backupJson(records){
    return JSON.stringify({format:'walle-m6-physical-v1',records:normalizeRecords(records)},null,2);
}
export function mergePhysicalBackup(existing,json){
    const backup=JSON.parse(json);
    if(!backup||backup.format!=='walle-m6-physical-v1')throw new Error('Choose an M6 physical JSON backup.');
    const current=normalizeRecords(existing),incoming=normalizeRecords(backup.records);
    const byId=new Map(current.map(r=>[r.id,r]));
    let added=0;
    for(const r of incoming){
        const old=byId.get(r.id);
        if(old){
            if(JSON.stringify(old)!==JSON.stringify(r))throw new Error('Conflicting record ID; no records were changed.');
        }else{byId.set(r.id,r);added++;}
    }
    return {records:normalizeRecords([...byId.values()]),added};
}
export function rawSummary(r){
    const values=FIELDS[r.test].map(f=>[f.label,r.data[f.key]]);
    const extra=[['Track used (mm)',r.trackUsed],['Operator',r.operator],['Experiment date',r.performedOn],['Firmware / configuration',r.firmware]];
    if(r.test==='calibration'&&Number.isFinite(r.actualAngleDeg))extra.push(['Angle used (deg)',r.actualAngleDeg],['Effective minus ruler width (mm)',r.rulerDifference]);
    return [...values,...extra].filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([k,v])=>k+': '+v).join(' · ');
}
export function downloadPhysical(records,format='csv'){
    const json=format==='json';
    const url=URL.createObjectURL(new Blob([json?backupJson(records):'\uFEFF'+recordsCsv(records)],
        {type:json?'application/json':'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=json?'walle-m6-physical-backup.json':'walle-m6-physical.csv';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const $=id=>document.getElementById(id);
function mount(){
    const anchor=$('m6-rehearsal');
    if(!anchor||$('m6-physical'))return;
    anchor.insertAdjacentHTML('afterend', `
        <section class="panel" id="m6-physical">
            <div class="bar"><h2>Physical Experiment Log</h2><span class="state-chip">Manual verification</span></div>
            <p class="muted">Record observations of the real WALL.E. No simulation values are transferred into this log.</p>
            <div class="m6-physical-grid">
                <form id="physical-form" class="m6-physical-entry">
                    <h3>Record an attempt</h3>
                    <div class="fields">
                        <label>Experiment<select id="physical-test">${Object.entries(LABELS).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
                        <label>Attempt completion<select id="physical-completed" required>
                            <option value="">Select status</option><option value="yes">Completed</option><option value="no">Aborted / incomplete</option>
                        </select></label>
                    </div>
                    <p class="muted m6-small" id="physical-guide"></p>
                    <div class="fields" id="physical-fields"></div>
                    <div class="subpanel">
                        <h3>Evidence &amp; context</h3>
                        <div class="fields">
                            <label>Track width used (mm, optional)<input id="physical-track" type="number" min="0.0001" step="any"></label>
                            <label>Experiment date (optional)<input id="physical-date" type="date"></label>
                            <label>Operator (optional)<input id="physical-operator" maxlength="120"></label>
                            <label>Firmware / configuration (optional)<input id="physical-firmware" maxlength="200" placeholder="Commit or build reference"></label>
                        </div>
                        <label>Evidence reference (video or file name)<input id="physical-evidence" required maxlength="500" placeholder="File name or evidence URL"></label>
                        <p class="muted m6-small">Reference only; files are not uploaded or independently verified here.</p>
                        <label>Notes<textarea id="physical-notes" rows="3" maxlength="2000" placeholder="Surface, measurement method, re-centering or observations"></textarea></label>
                    </div>
                    <label class="m6-physical-confirm"><input type="checkbox" id="physical-confirm" required>I confirm these are observations from a real robot attempt, not a simulation.</label>
                    <div class="actions">
                        <button class="primary" type="submit">Save physical attempt</button>
                        <button id="physical-clear" type="button">Clear draft</button>
                    </div>
                    <p id="physical-message" class="muted" role="status"></p>
                </form>
                <div class="m6-physical-guide">
                    <div class="bar"><h3>Measurement plan</h3><span class="state-chip" id="physical-plan-name"></span></div>
                    <div class="m6-physical-criterion"><small>Criterion / task</small><b id="physical-criterion"></b></div>
                    <ol id="physical-plan"></ol>
                    <div class="subpanel">
                        <div class="bar"><h3>Draft evaluation</h3><span class="state-chip warning">Not saved</span></div>
                        <div class="m6-draft-value"><small>Calculated / reported measurement</small><strong id="physical-preview-value">—</strong></div>
                        <span id="physical-preview-status" class="state-chip">Waiting for readings</span>
                        <p class="muted m6-small" id="physical-preview-note">Enter observed measurements and select attempt completion.</p>
                    </div>
                    <p class="notice">Only saved, manually confirmed physical attempts contribute to the report. A draft is not evidence.</p>
                </div>
            </div>
            <div class="subpanel">
                <div class="bar"><h2>Saved physical attempts</h2><span id="physical-count" class="muted">0 attempts</span></div>
                <div class="m6-log-tools">
                    <label>Filter experiment<select id="physical-filter"><option value="all">All experiments</option>${Object.entries(LABELS).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
                    <div class="actions">
                        <button type="button" id="physical-export">Export physical CSV</button>
                        <button type="button" id="physical-backup">Export JSON backup</button>
                        <button type="button" id="physical-import">Import JSON backup</button>
                        <input type="file" id="physical-import-file" accept=".json,application/json" hidden>
                    </div>
                </div>
                <p class="muted m6-small" id="physical-storage">Saved in this browser only. Export a backup to share or preserve records.</p>
                <div class="tablewrap"><table>
                    <thead><tr><th>Recorded at</th><th>Experiment</th><th>Measurement</th><th>Reported result</th><th>Evidence reference</th><th>Notes / raw readings</th></tr></thead>
                    <tbody id="physical-table"></tbody>
                </table></div>
            </div>
        </section>`);
    const form=$('physical-form'),test=$('physical-test'),completed=$('physical-completed'),msg=$('physical-message');
    const submit=form.querySelector('[type="submit"]');
    let records=[],storageReady=true;
    const notify=(message,tone='muted')=>{msg.textContent=message;msg.className=tone;};
    function load(){
        try{records=readPhysicalRecords();storageReady=true;submit.disabled=false;}
        catch{records=[];storageReady=false;submit.disabled=true;notify('Cannot read saved physical log. No records will be overwritten.','error');}
    }
    function updateRequired(){
        const required=completed.value==='yes';
        for(const f of FIELDS[test.value])$('physical-'+f.key).required=required&&!f.optional;
    }
    function inputData(){
        return Object.fromEntries(FIELDS[test.value].map(f=>{
            const el=$('physical-'+f.key);
            return [f.key,el.value===''?null:f.type==='number'?el.valueAsNumber:el.value];
        }));
    }
    function setPreview(){
        const value=$('physical-preview-value'),badge=$('physical-preview-status'),note=$('physical-preview-note');
        value.textContent='—';badge.className='state-chip';badge.textContent='Waiting for readings';
        note.textContent='Enter observed measurements and select attempt completion.';
        if(!completed.value)return;
        try{
            const r=evaluate(test.value,completed.value==='yes',inputData());
            value.textContent=r.measurement;badge.textContent=r.status;badge.className='state-chip '+statusTone(r.status);
            note.textContent='Draft only — save with an evidence reference and physical confirmation to record this result.';
        }catch(error){note.textContent=error.message;}
    }
    function fields(){
        $('physical-guide').textContent=GUIDE[test.value];
        $('physical-plan-name').textContent=LABELS[test.value];
        $('physical-criterion').textContent=PLAN[test.value].criterion;
        $('physical-plan').replaceChildren(...PLAN[test.value].steps.map(step=>{const li=document.createElement('li');li.textContent=step;return li;}));
        $('physical-fields').innerHTML=FIELDS[test.value].map(f=>'<label>'+f.label+(f.type==='select'
            ?'<select id="physical-'+f.key+'"><option value="">Select</option>'+f.options.map(v=>'<option value="'+v+'">'+v+'</option>').join('')+'</select>'
            :'<input id="physical-'+f.key+'" type="number" '+f.extra+' value="'+f.value+'">')+'</label>').join('');
        updateRequired();setPreview();
    }
    function render(){
        const body=$('physical-table');body.replaceChildren();
        const filtered=records.filter(r=>$('physical-filter').value==='all'||r.test===$('physical-filter').value);
        $('physical-count').textContent=storageReady?filtered.length+' shown / '+records.length+' saved':'Log unavailable';
        $('physical-export').disabled=$('physical-backup').disabled=!storageReady||!records.length;
        $('physical-import').disabled=!storageReady;
        $('physical-storage').textContent=storageReady?'Saved in this browser only. JSON backup preserves all raw readings and evidence references.':'Invalid saved log. No records will be overwritten.';
        if(!filtered.length){
            const td=body.insertRow().insertCell();td.colSpan=6;
            td.textContent=!storageReady?'Physical log unavailable.':records.length?'No attempts match the filter.':'No physical tests recorded.';
        }
        for(const r of [...filtered].reverse()){
            const tr=body.insertRow();
            [new Date(r.recordedAt).toLocaleString(),LABELS[r.test],r.measurement].forEach(v=>tr.insertCell().textContent=v);
            const badge=document.createElement('span');badge.className='state-chip '+statusTone(r.status);badge.textContent=r.status;
            tr.insertCell().append(badge);tr.insertCell().textContent=r.evidence;
            const details=document.createElement('details'),summary=document.createElement('summary');
            summary.textContent='View details';details.append(summary);
            const raw=document.createElement('p');raw.textContent=rawSummary(r)||'No readings';details.append(raw);
            if(r.notes){const note=document.createElement('p');note.textContent=r.notes;details.append(note);}
            const remove=document.createElement('button');
            remove.type='button';remove.textContent='Remove this attempt';remove.dataset.remove=r.id;
            remove.addEventListener('click',()=>removeAttempt(r));details.append(remove);
            tr.insertCell().append(details);
        }
    }
    function persist(next){
        const normalized=normalizeRecords(next);
        localStorage.setItem(KEY,JSON.stringify(normalized));
        records=normalized;render();document.dispatchEvent(new Event('m6:physical-change'));
    }
    function removeAttempt(r){
        const name=LABELS[r.test]+', '+new Date(r.recordedAt).toLocaleString()+', '+r.measurement;
        if(!window.confirm('Remove this attempt from the log?\n\n'+name+'\n\nThis cannot be undone. Export a JSON backup first if you may need it.'))return;
        try{
            // Re-read before writing, as when saving: another tab may have added records.
            persist(withoutRecord(readPhysicalRecords(),r.id));
            notify('Attempt removed: '+name+'. The report uses the remaining attempts.');
            $('physical-filter').focus({preventScroll:true});
        }catch(error){load();render();notify('Not removed: '+error.message,'error');}
    }
    test.addEventListener('change',()=>{fields();$('physical-confirm').checked=false;});
    completed.addEventListener('change',()=>{updateRequired();setPreview();});
    form.addEventListener('input',setPreview);
    form.addEventListener('submit',event=>{
        event.preventDefault();if(!storageReady)return;
        try{
            if(!completed.value)throw new Error('Select attempt completion.');
            if(!$('physical-confirm').checked)throw new Error('Confirm a physical attempt.');
            const record=normalizeRecord({
                id:crypto.randomUUID(),recordedAt:new Date().toISOString(),test:test.value,source:'manual-physical',completed:completed.value==='yes',
                data:inputData(),trackUsed:$('physical-track').value===''?null:$('physical-track').valueAsNumber,
                evidence:$('physical-evidence').value,notes:$('physical-notes').value,
                performedOn:$('physical-date').value,operator:$('physical-operator').value,firmware:$('physical-firmware').value
            });
            // Re-read before writing: do not overwrite records saved in another tab.
            persist([...readPhysicalRecords(),record]);
            form.reset();fields();notify('Physical attempt saved. Report updated from the entered observations.','pass');
        }catch(e){notify('Not saved: '+e.message,'error');}
    });
    $('physical-clear').addEventListener('click',()=>{form.reset();fields();notify('Draft cleared. Saved attempts unchanged.');});
    $('physical-filter').addEventListener('change',render);
    $('physical-export').addEventListener('click',()=>{if(records.length)downloadPhysical(records);});
    $('physical-backup').addEventListener('click',()=>{if(records.length)downloadPhysical(records,'json');});
    $('physical-import').addEventListener('click',()=>$('physical-import-file').click());
    $('physical-import-file').addEventListener('change',async()=>{
        const input=$('physical-import-file'),file=input.files?.[0];input.value='';
        if(!file||!storageReady)return;
        try{
            if(file.size>5_000_000)throw new Error('Backup exceeds 5 MB.');
            const json=await file.text();
            let merged=mergePhysicalBackup(readPhysicalRecords(),json);
            if(!merged.added){notify('Backup contains no new attempts.');return;}
            if(!window.confirm('Import '+merged.added+' new attempts? Confirm that every record is from a real robot attempt, not simulation.'))return;
            merged=mergePhysicalBackup(readPhysicalRecords(),json);
            persist(merged.records);notify(merged.added+' physical attempts imported.','pass');
        }catch(error){notify('Not imported: '+error.message,'error');}
    });
    window.addEventListener('storage',event=>{if(event.key===KEY){load();render();}});
    load();fields();render();
}
if(typeof document!=='undefined')mount();
