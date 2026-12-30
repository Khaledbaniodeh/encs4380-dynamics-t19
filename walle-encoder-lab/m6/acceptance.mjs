import {
    advancePose,
    simulateMove
} from './moves.mjs?v=6';
import { drawRehearsal } from './rehearsal-view.mjs?v=1';

const DEG = 180 / Math.PI;

const start = () => ({
    x: 0,
    y: 0,
    heading: 0
});

const wrap = a =>
    ((a + 180) % 360 + 360) % 360 - 180;

const num = n =>
    (Math.abs(n) < .005 ? 0 : n).toFixed(2);

export function rehearse(
    test,
    commandTrack,
    effectiveTrack,
    cell = 182
) {
    const sequences = {
        eight: Array(8).fill('right'),

        loop: Array.from(
            { length: 4 },
            () => ['forward', 'right']
        ).flat(),

        dead: ['around']
    };

    if (!Object.hasOwn(sequences, test)) {
        throw new Error('Unknown test.');
    }

    if (![commandTrack, effectiveTrack, cell].every(v => Number.isFinite(v) && v > 0)) {
        throw new Error('Track widths and cell pitch must be positive.');
    }

    let pose = start();
    let expected = start();

    const rows = [{
        step: 0,
        move: 'Start',
        pose,
        expected,
        error: 0
    }];

    for (const move of sequences[test]) {

        const d = simulateMove(
            move,
            commandTrack,
            effectiveTrack,
            cell
        );

        const l = move === 'forward'
            ? cell : -d.angle * commandTrack / 2;

        const r = move === 'forward'
            ? cell : d.angle * commandTrack / 2;

        pose = advancePose(
            pose,
            d.left,
            d.right,
            effectiveTrack
        );

        expected = advancePose(
            expected,
            l,
            r,
            commandTrack
        );

        rows.push({
            step: rows.length,
            move,
            pose,
            expected,
            error: (pose.heading - expected.heading) * DEG,
            command: d, targetLeft: l, targetRight: r
        });
    }

    const heading = wrap(pose.heading * DEG);

    const closure = Math.hypot(
        pose.x,
        pose.y
    );

    const angularError = wrap(
        (pose.heading - expected.heading) * DEG
    );

    return {
        rows, test, commandTrack, effectiveTrack, cell,
        heading,
        closure,
        angularError,

        meetsModelLimit: test === 'eight'
            ? Math.abs(heading) <= 5 &&
              Math.abs(rows.at(-1).error) <= 5
            : test === 'loop'
                ? closure <= 20
                : null
    };
}


// Continuous interpolation uses the same wheel-travel kinematics as Basic Moves.
// No extra noise, traction, collision or physical measurements are invented.
export function sampleRehearsal(data, progress) {
    const last = data.rows.length - 1;
    const t = Math.max(0, Math.min(last, Number.isFinite(progress) ? progress : 0));
    const completed = Math.floor(t);
    if (completed === last || t === completed) {
        return { ...data.rows[completed], completed, progress:t,
            closure: Math.hypot(data.rows[completed].pose.x,data.rows[completed].pose.y) };
    }
    const prev = data.rows[completed], row = data.rows[completed+1], f=t-completed;
    const pose = advancePose(prev.pose,row.command.left*f,row.command.right*f,data.effectiveTrack);
    const expected = advancePose(prev.expected,row.targetLeft*f,row.targetRight*f,data.commandTrack);
    return {...row,pose,expected,completed,progress:t,error:(pose.heading-expected.heading)*DEG,
        closure:Math.hypot(pose.x,pose.y)};
}

const CONFIG = {
    eight: {
        title:'Eight right turns', guide:'Eight consecutive 90° right turns. Compare the final heading with the starting heading.',
        criterion:'Final heading error ≤ 5°'
    },
    loop: {
        title:'2×2 loop', guide:'Four forward legs and four right turns through the four cell centres. Adjust the pitch to your maze; the Project Brief specifies 182 mm.',
        criterion:'Return distance ≤ 20 mm'
    },
    dead: {
        title:'Dead-end turn-around', guide:'Model a 180° turn. The wall drawing is illustrative; clearance and re-centering require a real trial.',
        criterion:'180° without wall contact · physical check'
    }
};
const LABELS={Start:'Start',forward:'Forward',right:'Right 90°',around:'Turn around 180°'};
const $ = id => document.getElementById(id);

function mount() {
    const basic=$('basic-moves');
    if(!basic || $('m6-rehearsal')) return;
    basic.insertAdjacentHTML('afterend', `
        <section class="panel" id="m6-rehearsal">
            <div class="bar"><h2>M6 Acceptance Rehearsal</h2><span class="state-chip warning">Simulation only</span></div>
            <div class="actions" id="rehearsal-tabs" role="group" aria-label="Acceptance scenario"></div>
            <p id="rehearsal-guide" class="muted"></p>
            <p class="m6-rehearsal-criterion"><strong>Physical criterion</strong> <span id="rehearsal-criterion"></span></p>
            <div class="fields m6-rehearsal-fields">
                <label>Command track width (mm)
                    <input id="rehearsal-command" type="number" value="82" min="40" max="160" step="0.1" required>
                </label>
                <label>Simulated effective track width (mm)
                    <input id="rehearsal-effective" type="number" value="82" min="40" max="160" step="0.1" required>
                </label>
                <label id="rehearsal-cell-label" hidden>Cell pitch (mm)
                    <input id="rehearsal-cell" type="number" value="182" min="100" max="250" step="1" required>
                </label>
            </div>
            <div class="actions m6-rehearsal-controls">
                <button class="primary" id="rehearsal-run" type="button">Run rehearsal</button>
                <button id="rehearsal-pause" type="button" disabled>Pause</button>
                <button id="rehearsal-step" type="button" disabled>Next move</button>
                <button id="rehearsal-reset" type="button">Reset</button>
                <span class="muted m6-small">Encoder-rounded kinematics · no robot connection</span>
            </div>
            <div class="m6-rehearsal-playback">
                <div class="bar"><b id="rehearsal-current">Ready to rehearse</b><span id="rehearsal-progress-text" class="muted">0 / 8 moves</span></div>
                <input type="range" id="rehearsal-seek" min="0" max="8" step="0.01" value="0" disabled aria-label="Scrub through model moves">
                <div id="rehearsal-sequence" class="m6-sequence" aria-label="Model move sequence"></div>
            </div>
            <div class="m6-rehearsal-visuals">
                <div class="m6-rehearsal-visual">
                    <div class="bar"><h3 id="rehearsal-map-title">Heading · top view</h3><span class="state-chip warning">Model</span></div>
                    <div id="rehearsal-viz-host"><canvas id="rehearsal-map" width="650" height="405" role="img" aria-label="Simulated robot pose and planned path"></canvas></div>
                    <p class="muted m6-small" id="rehearsal-map-caption">Cyan: simulated motion · Amber: ideal · Green: reference</p>
                </div>
                <div class="m6-rehearsal-visual">
                    <div class="bar"><h3 id="rehearsal-chart-title">Cumulative heading error</h3></div>
                    <canvas id="rehearsal-chart" width="650" height="405" role="img" aria-label="Error over completed and current model moves"></canvas>
                    <p class="muted m6-small" id="rehearsal-chart-caption">The ±5° band is a final-heading reference, not evidence.</p>
                </div>
            </div>
            <div class="travel m6-rehearsal-metrics">
                <div>Target rotation<b id="rehearsal-target">0.00°</b></div>
                <div>Simulated rotation<b id="rehearsal-heading">0.00°</b></div>
                <div class="key"><span id="rehearsal-error-label">Heading error</span><b id="rehearsal-error">0.00°</b></div>
                <div>Model evaluation<b id="rehearsal-verdict">Not run</b></div>
            </div>
            <p id="rehearsal-status" role="status" class="muted">Choose settings and run the model.</p>
            <div id="rehearsal-results" hidden>
                <div class="subpanel"><div class="bar"><h3>Model trace</h3><span class="muted m6-small">Full predicted sequence · selected row follows playback</span></div></div>
                <div class="tablewrap"><table>
                    <thead><tr><th>Step</th><th>Move</th><th>Target (°)</th><th>Simulated (°)</th><th>Error (°)</th><th>X (mm)</th><th>Y (mm)</th><th>Left ticks</th><th>Right ticks</th></tr></thead>
                    <tbody id="rehearsal-table"></tbody>
                </table></div>
            </div>
            <div class="m6-experiment-handoff subpanel">
                <div><h3>Continue to the physical experiment</h3><p class="muted m6-small">Prepare the matching guided test, or open its independent measurement form. Model track, results and pass status are not copied.</p></div>
                <div class="actions"><button type="button" class="primary" id="rehearsal-hardware">Prepare guided hardware test</button><button type="button" id="rehearsal-record">Record physical observation</button></div>
                <p id="rehearsal-handoff-note" class="muted m6-small" role="status"></p>
            </div>
            <p class="notice">Simulation does not reproduce real traction, motor dynamics or wall contact. Only physical experiments can establish M6 acceptance.</p>
        </section>`);
    const tabs=$('rehearsal-tabs'), status=$('rehearsal-status'), result=$('rehearsal-results');
    const seek=$('rehearsal-seek'), pause=$('rehearsal-pause'), next=$('rehearsal-step');
    const panel=$('m6-rehearsal'), run=$('rehearsal-run');
    let test='eight', data=null, preview=null, progress=0, frame=0, active=false, lastTime=0;
    const MOVE_MS=850;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;

    for(const [id,config] of Object.entries(CONFIG)){
        const b=document.createElement('button');
        b.type='button';b.dataset.test=id;b.textContent=config.title;
        b.addEventListener('click',()=>select(id));tabs.append(b);
    }
    function readSettings() {
        const c=$('rehearsal-command'),e=$('rehearsal-effective'),cell=$('rehearsal-cell');
        const fields=test==='loop'?[c,e,cell]:[c,e];
        if(!fields.every(i=>i.checkValidity())) return null;
        return rehearse(test,c.valueAsNumber,e.valueAsNumber,test==='loop'?cell.valueAsNumber:182);
    }
    function stop(){
        if(frame)cancelAnimationFrame(frame);
        frame=0;active=false;lastTime=0;
    }
    function controls(){
        const end=data && progress>=data.rows.length-1;
        pause.disabled=!data||end;
        pause.textContent=active?'Pause':'Resume';
        next.disabled=!data||end;
        seek.disabled=!data;
        run.textContent=data?'Replay rehearsal':'Run rehearsal';
    }
    function verdict(end){
        const b=$('rehearsal-verdict');
        b.className='';
        if(!data){b.textContent='Not run';return;}
        if(!end){b.textContent=active?'Running':'Paused';return;}
        if(test==='dead'){b.textContent='Contact unknown';b.className='m6-model-unknown';}
        else{
            b.textContent=data.meetsModelLimit?'Within limit':'Outside limit';
            b.className=data.meetsModelLimit?'m6-model-pass':'m6-model-fail';
        }
    }
    function buildSequence(d){
        $('rehearsal-sequence').replaceChildren();
        for(const row of d.rows.slice(1)){
            const span=document.createElement('span');
            span.textContent=row.move==='right'?'↱ 90°':row.move==='forward'?'↑ 1 cell':'↻ 180°';
            span.title=LABELS[row.move]; $('rehearsal-sequence').append(span);
        }
    }
    function render(){
        const d=data||preview;
        if(!d)return;
        const end=d.rows.length-1,sample=sampleRehearsal(d,progress);
        const finished=Boolean(data&&progress>=end);
        seek.max=end;seek.value=String(progress);
        $('rehearsal-progress-text').textContent=sample.completed+' / '+end+' moves';
        const rowIndex=progress===0?0:Math.min(end,Math.ceil(progress));
        $('rehearsal-current').textContent=!data?'Ready to rehearse':finished?'Sequence complete':
            progress===0?'Start position':'Move '+rowIndex+' · '+LABELS[d.rows[rowIndex].move];
        $('rehearsal-target').textContent=num(sample.expected.heading*DEG)+'°';
        $('rehearsal-heading').textContent=num(sample.pose.heading*DEG)+'°';
        $('rehearsal-error').textContent=test==='loop'?num(sample.closure)+' mm':num(sample.error)+'°';
        $('rehearsal-error-label').textContent=test==='loop'?(finished?'Return error':'Distance from start'):'Cumulative heading error';
        for(const [i,chip] of [...$('rehearsal-sequence').children].entries()){
            chip.classList.toggle('done',i<sample.completed);
            chip.classList.toggle('current',Boolean(data&&i===sample.completed&&!finished));
        }
        for(const [i,row] of [...$('rehearsal-table').children].entries()){
            row.classList.toggle('chosen',Boolean(data&&i===rowIndex));
        }
        verdict(finished);controls();
        drawRehearsal($('rehearsal-map'),$('rehearsal-chart'),d,progress,sampleRehearsal);
        document.dispatchEvent(new CustomEvent('m6:visual-rehearsal',{detail:{data:d,progress,sample:sampleRehearsal}}));
    }
    function setStatus(){
        const done=data&&progress>=data.rows.length-1;
        status.className=done?'notice':'muted';
        status.textContent=!data?'Choose settings and run the model.':
            !done?(active?'Rehearsing the selected move sequence…':'Playback paused. Resume, step or scrub.'):
            test==='dead'?'Simulated turn only. Wall contact and re-centering remain unknown.':
            'Synthetic result only — '+(data.meetsModelLimit?'within':'outside')+' the model limit.';
    }
    function clear(){
        stop();data=null;progress=0;result.hidden=true;$('rehearsal-table').replaceChildren();
        // Preview shows only the planned geometry, never a computed result.
        try{preview=readSettings()||rehearse(test,82,82,182);}
        catch{preview=rehearse(test,82,82,182);}
        buildSequence(preview);setStatus();render();
    }
    function select(id){
        test=id;
        for(const b of tabs.children){
            b.classList.toggle('primary',b.dataset.test===id);
            b.setAttribute('aria-pressed',String(b.dataset.test===id));
        }
        $('rehearsal-guide').textContent=CONFIG[id].guide;
        $('rehearsal-criterion').textContent=CONFIG[id].criterion;
        $('rehearsal-cell-label').hidden=id!=='loop';
        $('rehearsal-map-title').textContent=id==='loop'?'Four-cell loop · top view':id==='dead'?'Dead-end turn · schematic':'Heading · top view';
        $('rehearsal-chart-title').textContent=id==='loop'?'Distance from starting point':'Cumulative heading error';
        $('rehearsal-map-caption').textContent=id==='dead'?'Wall layout is illustrative and not a collision model.':'Cyan: simulated motion · Amber: ideal · Green: reference';
        $('rehearsal-chart-caption').textContent=id==='loop'?'20 mm is the final return tolerance only.':id==='dead'?'No numeric wall-clearance criterion is simulated.':'The ±5° band is a final-heading reference, not evidence.';
        clear();
    }
    function tick(now){
        if(!active||!data)return;
        if(!lastTime)lastTime=now;
        progress=Math.min(data.rows.length-1,progress+Math.min(100,now-lastTime)/MOVE_MS);
        lastTime=now;
        if(progress>=data.rows.length-1){stop();render();setStatus();return;}
        render();frame=requestAnimationFrame(tick);
    }
    function play(){
        if(!data||progress>=data.rows.length-1)return;
        stop();active=true;lastTime=0;render();setStatus();frame=requestAnimationFrame(tick);
    }
    function seekTo(value){
        if(!data)return;
        stop();progress=Math.max(0,Math.min(data.rows.length-1,value));render();setStatus();
    }
    run.addEventListener('click',()=>{
        const fields=[$('rehearsal-command'),$('rehearsal-effective'),...(test==='loop'?[$('rehearsal-cell')]:[])];
        const invalid=fields.find(i=>!i.checkValidity());
        if(invalid){invalid.reportValidity();return;}
        stop();
        try{data=readSettings();}
        catch(error){clear();status.textContent=error.message;status.className='error';return;}
        if(!data)return;
        progress=0;
        buildSequence(data);
        $('rehearsal-table').innerHTML=data.rows.map(row=>
            '<tr><td>'+row.step+'</td><td>'+LABELS[row.move]+'</td><td>'+num(row.expected.heading*DEG)+
            '</td><td>'+num(row.pose.heading*DEG)+'</td><td>'+num(row.error)+'</td><td>'+num(row.pose.x)+
            '</td><td>'+num(row.pose.y)+'</td><td>'+(row.command?.rawL??'—')+'</td><td>'+(row.command?.rawR??'—')+'</td></tr>'
        ).join('');
        result.hidden=false;
        if(reduced)seekTo(data.rows.length-1);else play();
    });
    pause.addEventListener('click',()=>{if(active)seekTo(progress);else play();});
    next.addEventListener('click',()=>seekTo(Math.floor(progress+1e-7)+1));
    seek.addEventListener('input',()=>seekTo(seek.valueAsNumber));
    $('rehearsal-reset').addEventListener('click',clear);
    ['rehearsal-command','rehearsal-effective','rehearsal-cell'].forEach(id=>$(id).addEventListener('input',clear));
    new MutationObserver(()=>{if(panel.hidden&&active)seekTo(progress);}).observe(panel,{attributes:true,attributeFilter:['hidden']});
    $('rehearsal-hardware').addEventListener('click',()=>{
        const detail={test,applied:false};
        document.dispatchEvent(new CustomEvent('m6:choose-guide',{detail}));
        $('rehearsal-handoff-note').textContent=detail.applied?'':'Finish or abort the current hardware guide before preparing another.';
    });
    $('rehearsal-record').addEventListener('click',()=>{
        $('tab-m6-physical')?.click();
        const field=$('physical-test');if(field){field.value=test;field.dispatchEvent(new Event('change',{bubbles:true}));}
    });
    select('eight');
}
if(typeof document!=='undefined')mount();
