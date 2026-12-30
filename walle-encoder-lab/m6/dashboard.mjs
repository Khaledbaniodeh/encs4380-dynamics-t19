import { buildReport, reportHistory, reportMarkdown } from './report-state.mjs?v=3';
import { KEY, readPhysicalRecords, statusTone, rawSummary, downloadPhysical } from './physical.mjs?v=4';

const tabs = [
    ['overview', 'Overview & Setup', 'Setup'],
    ['calibration', 'Track Width Calibration', 'Task 1'],
    ['basic-moves', 'Basic Moves', 'Simulation'],
    ['hardware-moves', 'Live Basic Moves', 'Hardware'],
    ['wall-alignment', 'Wall Alignment', 'Task 2'],
    ['m6-rehearsal', 'Acceptance Rehearsal', 'Pass tests'],
    ['m6-physical', 'Physical Experiments', 'Record'],
    ['m6-report', 'Reports & Export', 'Submit']
];

const tests = [
    ['calibration', 'Ten-spin calibration', 'Ten-turn measurement'],
    ['alignment', 'Wall alignment', 'Record before / after angle'],
    ['eight', 'Eight right turns', 'Final heading error ≤ 5°'],
    ['loop', '2×2 loop', 'Return distance ≤ 20 mm'],
    ['dead', 'Dead-end turn', '180° without wall contact']
];

const tasks = [
    {
        title: 'Ten-spin track width calibration', group: 'Task 1',
        need: 'Measure ten turns, compare measured ruler width, and calculate effective track from actual angle and encoder changes.',
        panel: 'calibration', test: 'calibration'
    },
    {
        title: 'Basic moves (simulation)', group: 'Task 2',
        need: 'Rehearse one-cell forward movement, left and right 90° turns, and a 180° turnaround.',
        panel: 'basic-moves'
    },
    {
        title: 'Live basic moves', group: 'Hardware',
        need: 'Commission individual encoder-target moves using verified M6 motion firmware.',
        panel: 'hardware-moves'
    },
    {
        title: 'Wall alignment', group: 'Physical preparation',
        need: 'Record the heading error before and after alignment and check re-centering.',
        panel: 'wall-alignment', test: 'alignment'
    },
    {
        title: 'Eight right turns', group: 'Pass test',
        need: 'Eight consecutive 90° turns; final heading relative to start within ±5°.',
        panel: 'm6-rehearsal', test: 'eight'
    },
    {
        title: '2 × 2 loop', group: 'Pass test',
        need: 'Return to the marked starting point within 20 mm.',
        panel: 'm6-rehearsal', test: 'loop'
    },
    {
        title: 'Dead-end turn-around', group: 'Pass test',
        need: 'A physical 180° turn without wall contact; observe re-centering.',
        panel: 'm6-rehearsal', test: 'dead'
    }
];

const $ = id => document.getElementById(id);

const readRecords=()=>readPhysicalRecords();

function mount() {
    if ($('m6-report') || !$('m6-physical')) return;
    $('m6-physical').insertAdjacentHTML('afterend', `
        <section class="panel" id="m6-report">
            <div class="bar"><h2>M6 Physical Test Report</h2><span class="state-chip">WALL.E · T19</span></div>
            <p class="muted" id="report-summary" role="status"></p>
            <p class="muted m6-small" id="report-generated"></p>
            <div class="m6-report-kpis">
                <div><small>Saved physical attempts</small><strong id="report-attempts">0</strong></div>
                <div><small>Latest reported criteria met</small><strong id="report-criteria">0 / 3</strong></div>
                <div><small>Latest track-width calibration</small><strong id="report-track">Not tested</strong></div>
            </div>
            <div class="subpanel m6-report-readiness">
                <div class="bar"><h3>Physical submission checklist</h3><span class="state-chip" id="report-coverage">—</span></div>
                <p class="muted" id="report-readiness-summary"></p>
                <div class="m6-report-checklist" id="report-checklist"></div>
                <p class="muted m6-small" id="report-context"></p>
            </div>
            <div class="m6-report-progress" aria-label="Latest reported acceptance criteria" id="report-criterion-cards"></div>
            <div class="subpanel">
                <div class="bar"><h3>Latest attempt per experiment</h3><span class="muted m6-small">Manual physical records only</span></div>
                <div class="tablewrap"><table class="m6-report-summary">
                    <thead><tr><th>Experiment</th><th>Criterion / task</th><th>Latest measurement</th><th>Reported result</th><th>Evidence / date</th><th>Attempts</th></tr></thead>
                    <tbody id="report-table"></tbody>
                </table></div>
            </div>
            <div class="subpanel m6-report-history">
                <div class="bar"><h3>Physical attempt history</h3><label>Experiment <select id="report-history-select">
                    <option value="eight">Eight right turns</option><option value="loop">2×2 loop</option>
                    <option value="calibration">Ten-spin calibration</option><option value="alignment">Wall alignment</option>
                    <option value="dead">Dead-end turn</option>
                </select></label></div>
                <p class="muted" id="report-history-label"></p>
                <div id="report-history-rows"></div>
                <p class="muted m6-small">Only completed, valid numeric measurements receive bars. The dashed marker is the acceptance limit where applicable. Earlier results never replace the latest attempt.</p>
            </div>
            <div class="subpanel">
                <div class="bar"><h3>Physical evidence register</h3><span class="muted m6-small">All attempts, including failed and incomplete</span></div>
                <div class="tablewrap"><table class="m6-report-evidence">
                    <thead><tr><th>Experiment / recorded at</th><th>Outcome</th><th>Evidence reference</th><th>Raw observations / context</th><th>Notes</th></tr></thead>
                    <tbody id="report-evidence-table"></tbody>
                </table></div>
            </div>
            <p class="notice">Evidence references and measurements are provided by team members, not independently verified. Simulation results are excluded. The three acceptance indicators use the latest saved attempt for each criterion, not the best historical result.</p>
            <div class="actions" id="report-actions">
                <button class="primary" id="report-print" type="button">Print / Save PDF</button>
                <button id="report-csv" type="button" disabled>Export physical CSV</button>
                <button id="report-json" type="button" disabled>Export JSON backup</button>
                <button id="report-md" type="button">Export report Markdown</button>
                <a class="link-button" href="guide.html#handoff">Hardware handoff guide</a>
                <button id="report-record" type="button">Record an attempt</button>
            </div>
        </section>
    `);

    const nav = $('m6-nav');
    const buttons = tabs.map(([id, label, group]) => {
        const section = document.createElement('div');
        section.className = 'nav-group';
        const groupLabel = document.createElement('span');
        groupLabel.textContent = group;

        const button = document.createElement('button');
        button.type = 'button';
        button.id = 'tab-' + id;
        button.textContent = label;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-controls', id);

        const panel = $(id);
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', button.id);

        section.append(groupLabel, button);
        nav.append(section);
        return button;
    });

    function openPanel(id, test) {
        const index = tabs.findIndex(([name]) => name === id);
        if (index < 0) return;
        select(index);
        if (id === 'm6-physical' && test) {
            const field = $('physical-test');
            field.value = test;
            field.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (id === 'm6-rehearsal' && test) {
            const choice = Array.from($('rehearsal-tabs').children)
                .find(button => button.dataset.test === test);
            choice?.click();
        }
        buttons[index].focus({ preventScroll: true });
        buttons[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        window.scrollTo({ top: 0, behavior: 'auto' });
    }

    // Build the task checklist once. Only actual manual-log records mark progress.
    const rows = tasks.map(task => {
        const row = $('m6-tasks').insertRow();
        const step = row.insertCell();
        const heading = document.createElement('b');
        heading.textContent = task.title;
        const group = document.createElement('small');
        group.textContent = task.group;
        step.append(heading, group);
        row.insertCell().textContent = task.need;

        const status = row.insertCell();
        const state = document.createElement('div');
        state.className = 'm6-record';
        const count = document.createElement('small');
        status.append(state, count);

        const cell = row.insertCell();
        const actions = document.createElement('div');
        actions.className = 'm6-row-actions';
        const open = document.createElement('button');
        open.type = 'button';
        open.textContent = 'Open';
        open.setAttribute('aria-label', 'Open ' + task.title);
        open.addEventListener('click', () => openPanel(task.panel, task.test));
        actions.append(open);
        if (task.test && task.panel !== 'm6-physical') {
            const record = document.createElement('button');
            record.type = 'button';
            record.textContent = 'Record';
            record.setAttribute('aria-label', 'Record ' + task.title);
            record.addEventListener('click', () => openPanel('m6-physical', task.test));
            actions.append(record);
        }
        cell.append(actions);
        return { task, state, count };
    });

    const criteria = ['eight', 'loop', 'dead'];
    const chips = [...document.querySelectorAll('#acceptance-readings .acceptance-item .state-chip')];

    function updateProgress() {
        let records;
        try {
            records = readRecords();
        } catch {
            records = null;
        }
        const latest = kind => records?.filter(r => r.test === kind).at(-1);

        $('overview-count').textContent = records
            ? records.length + ' physical attempt' + (records.length === 1 ? '' : 's')
            : 'Physical log unavailable';

        const tone = status => status === 'Criterion met' || status === 'Recorded'
            ? 'pass' : status === 'Criterion not met' ? 'fail' : '';

        for (const { task, state, count } of rows) {
            if (!task.test) {
                state.textContent = task.panel === 'hardware-moves' ? 'Commissioning only' : 'Simulation only';
                count.textContent = 'Not acceptance evidence';
                continue;
            }
            const entry = latest(task.test);
            state.className = 'm6-record ' + tone(entry?.status);
            state.textContent = records ? entry?.status ?? 'Not tested' : 'Unavailable';
            const n = records?.filter(r => r.test === task.test).length;
            count.textContent = records
                ? n + ' saved attempt' + (n === 1 ? '' : 's')
                : 'Cannot read the physical log';
        }

        const pips = [...$('m6-pips').children];
        let met = 0;
        criteria.forEach((kind, i) => {
            const entry = latest(kind);
            const status = records ? entry?.status ?? 'Not tested' : 'Unavailable';
            chips[i].textContent = status;
            chips[i].className = 'state-chip ' + (tone(status) || (entry || !records ? 'warning' : ''));
            const done = status === 'Criterion met';
            pips[i].classList.toggle('on', done);
            if (done) met++;
        });
        const text = records
            ? met + ' of 3 reported criteria met'
            : 'Physical log unavailable';
        $('acceptance-summary').textContent = text;
        $('m6-pips').setAttribute('aria-label', text);
    }

    // Read-only model data from moves.mjs: never counted as physical evidence.
    function renderModelReadings(data) {
        const values = data ? {
            'read-left-mm': data.left.toFixed(2),
            'read-right-mm': data.right.toFixed(2),
            'read-left-ticks': data.rawL,
            'read-right-ticks': data.rawR,
            'read-x': data.x.toFixed(2) + ' mm',
            'read-y': data.y.toFixed(2) + ' mm',
            'read-target': data.target.toFixed(2) + '°',
            'read-heading': data.heading.toFixed(2) + '°',
            'read-error': data.error.toFixed(2) + '°',
            'read-effective': data.effectiveTrack.toFixed(2) + ' mm'
        } : {};
        for (const id of [
            'read-left-mm', 'read-right-mm', 'read-left-ticks', 'read-right-ticks',
            'read-x', 'read-y', 'read-target', 'read-heading', 'read-error', 'read-effective'
        ]) {
            $(id).textContent = values[id] ?? '—';
        }
        $('m6-reading-source').textContent = data ? 'Simulation only' : 'No model data';
    }

    document.addEventListener('m6:model-readings', event => renderModelReadings(event.detail));
    document.addEventListener('m6:physical-change', () => {
        updateProgress();
        if (!$('m6-report').hidden) renderReport();
    });
    window.addEventListener('storage', event => {
        if (event.key === KEY) {
            updateProgress();
            if (!$('m6-report').hidden) renderReport();
        }
    });

    function renderHistory(model) {
        const history=reportHistory(model,$('report-history-select').value);
        const root=$('report-history-rows');root.replaceChildren();
        $('report-history-label').textContent=history.label+(history.limit===undefined?'':' · Limit '+history.limit+history.unit);
        if(!history.entries.length){
            const empty=document.createElement('p');empty.className='m6-report-empty';empty.textContent='No saved physical attempts for this experiment. No chart data yet.';root.append(empty);return;
        }
        for(const entry of history.entries){
            const {record,number,values}=entry;
            const row=document.createElement('div');row.className='m6-history-row';
            const label=document.createElement('div'),date=document.createElement('small');
            label.textContent='Attempt '+number+(number===history.entries.length?' · Latest':'');
            date.textContent=record.performedOn||record.recordedAt.slice(0,10)+' (saved UTC)';label.append(date);
            const chart=document.createElement('div');chart.className='m6-history-chart';
            if(!values.length)chart.textContent=record.measurement==='—'?'No completed measurement':record.measurement;
            values.forEach((value,i)=>{
                const line=document.createElement('div');line.className='m6-history-line';
                const track=document.createElement('div');track.className='m6-history-track';
                const bar=document.createElement('div');bar.className='m6-history-bar '+(i?'after':'');
                bar.style.width=(100*value/history.max)+'%';track.append(bar);
                if(history.limit!==undefined){const marker=document.createElement('span');marker.className='m6-history-limit';marker.style.left=(100*history.limit/history.max)+'%';track.append(marker);}
                const reading=document.createElement('span');reading.textContent=(values.length===2?(i?'After: ':'Before: '):'')+value.toFixed(2)+history.unit;
                line.append(track,reading);chart.append(line);
            });
            const badge=document.createElement('span');badge.className='state-chip '+statusTone(record.status);badge.textContent=record.status;
            row.append(label,chart,badge);root.append(row);
        }
    }

    function renderReadiness(model) {
        $('report-coverage').textContent=model.covered+' / 5 experiments logged';
        $('report-readiness-summary').textContent=model.satisfied+' / 5 latest task records or criteria satisfied. '+(model.satisfied===5?'Review the actual evidence before submission.':'Complete or repeat the outstanding physical experiments.');
        const root=$('report-checklist');root.replaceChildren();
        for(const task of model.tasks){
            const card=document.createElement('div'),title=document.createElement('b'),detail=document.createElement('small'),chip=document.createElement('span');
            card.className='m6-report-task';title.textContent=task.label;detail.textContent=task.requirement;
            chip.className='state-chip '+statusTone(task.status);chip.textContent=task.status;
            card.append(title,chip,detail);root.append(card);
        }
        $('report-context').textContent=model.missingContext?model.missingContext+' latest record(s) lack some recommended context (date, operator, firmware/configuration or track used). This does not change acceptance.':'Recommended context: experiment date, operator, firmware/configuration and track used.';
    }

    function renderReport() {
        const body=$('report-table'), evidence=$('report-evidence-table'), cards=$('report-criterion-cards');
        body.replaceChildren(); evidence.replaceChildren(); cards.replaceChildren();
        $('report-attempts').textContent='—';$('report-criteria').textContent='—';$('report-track').textContent='—';
        $('report-generated').textContent='Report view generated '+new Date().toISOString()+' (UTC)';
        let records;
        try { records=readRecords(); }
        catch {
            $('report-summary').textContent='Cannot read the saved physical log. No acceptance result can be reported.';
            $('report-csv').disabled=$('report-json').disabled=$('report-print').disabled=$('report-md').disabled=$('report-history-select').disabled=true;
            for(const id of ['report-coverage','report-readiness-summary','report-context','report-history-label'])$(id).textContent='Unavailable';
            $('report-checklist').replaceChildren();$('report-history-rows').replaceChildren();
            return;
        }
        const model=buildReport(records),summary=model.summary;
        renderReadiness(model);renderHistory(model);
        $('report-history-select').disabled=$('report-md').disabled=false;
        $('report-attempts').textContent=String(summary.attempts);
        $('report-criteria').textContent=summary.met+' / 3';
        $('report-track').textContent=summary.calibration?.measurement??'Not tested';
        $('report-summary').textContent=records.length
            ? summary.attempts+' recorded physical attempts. Latest results are based on manually entered observations.'
            : 'No physical attempts recorded. Acceptance remains unverified.';
        $('report-csv').disabled=$('report-json').disabled=!records.length;
        $('report-print').disabled=false;
        for(const [kind,label,criterion] of tests){
            const last=summary.latest(kind),row=body.insertRow();
            [label,criterion,last?.measurement??'—'].forEach(v=>row.insertCell().textContent=v);
            const badge=document.createElement('span');
            badge.className='state-chip '+statusTone(last?.status);badge.textContent=last?.status??'Not tested';
            row.insertCell().append(badge);
            row.insertCell().textContent=last?last.evidence+' · '+(last.performedOn||new Date(last.recordedAt).toLocaleString()):'—';
            row.insertCell().textContent=String(summary.counts[kind]);
            if(criteria.includes(kind)){
                const card=document.createElement('div'),heading=document.createElement('b'),small=document.createElement('small'),value=document.createElement('span'),chip=document.createElement('span');
                card.className='m6-report-criterion';
                heading.textContent=label;small.textContent=criterion;
                value.className='m6-report-value';value.textContent=last?.measurement??'—';
                chip.className='state-chip '+statusTone(last?.status);chip.textContent=last?.status??'Not tested';
                card.append(heading,small,value,chip);cards.append(card);
            }
        }
        if(!records.length){
            const cell=evidence.insertRow().insertCell();cell.colSpan=5;cell.textContent='No evidence references recorded yet.';
        }
        for(const record of [...records].reverse()){
            const row=evidence.insertRow(),when=row.insertCell();
            const heading=document.createElement('b'),date=document.createElement('small');
            heading.textContent=tests.find(t=>t[0]===record.test)[1];
            date.textContent=new Date(record.recordedAt).toLocaleString();when.append(heading,date);
            [record.status+' · '+record.measurement,record.evidence,rawSummary(record)||'—',record.notes||'—'].forEach(v=>row.insertCell().textContent=v);
        }
    }

    function select(index) {
        tabs.forEach(([id], i) => {
            const active = i === index;
            buttons[i].setAttribute('aria-selected', String(active));
            buttons[i].classList.toggle('active', active);
            buttons[i].tabIndex = active ? 0 : -1;
            $(id).hidden = !active;
        });

        const report = tabs[index][0] === 'm6-report';
        document.body.classList.toggle('m6-printing', report);
        updateProgress();
        if (report) renderReport();
    }

    buttons.forEach((button, i) => {
        button.addEventListener('click', () => select(i));
        button.addEventListener('keydown', event => {
            let next;
            if (event.key === 'ArrowRight') {
                next = (i + 1) % tabs.length;
            } else if (event.key === 'ArrowLeft') {
                next = (i + tabs.length - 1) % tabs.length;
            } else if (event.key === 'Home') {
                next = 0;
            } else if (event.key === 'End') {
                next = tabs.length - 1;
            } else {
                return;
            }
            event.preventDefault();
            select(next);
            buttons[next].focus();
        });
    });

    $('open-simulator').addEventListener('click', () => openPanel('basic-moves'));
    $('open-physical').addEventListener('click', () => openPanel('m6-physical'));
    // Off in the page itself, so a press before this point is not lost.
    $('open-simulator').disabled = $('open-physical').disabled = false;

    $('report-print').addEventListener('click', () => {

        renderReport();

        if (!$('report-print').disabled) {
            window.print();
        }
    });

    for(const [id,format] of [['report-csv','csv'],['report-json','json']]){
        $(id).addEventListener('click',()=>{
            try{const records=readRecords();if(records.length)downloadPhysical(records,format);}
            catch{renderReport();}
        });
    }
    $('report-history-select').addEventListener('change',()=>renderReport());
    $('report-md').addEventListener('click',()=>{
        try{
            const markdown=reportMarkdown(buildReport(readRecords()));
            const url=URL.createObjectURL(new Blob([markdown],{type:'text/markdown;charset=utf-8'}));
            const a=document.createElement('a');a.href=url;a.download='WALLE-T19-M6-physical-report.md';a.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch{renderReport();}
    });
    $('report-record').addEventListener('click',()=>openPanel('m6-physical'));

    renderModelReadings(null);
    select(0);
}

if (typeof document !== 'undefined') mount();
