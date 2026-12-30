// Visual diagnostics subscribe only to the existing board/view events.
// This module has no access to transport, movement controls or evidence storage.
import {TelemetryHistory,diagnosticStats,exampleRows,diagnosticCSV} from './telemetry-state.mjs?v=2';
import {createDiagnosticFile,openDiagnosticFile,compareDiagnostics} from './diagnostic-archive.mjs?v=1';
import {CHARTS,drawChart} from './telemetry-chart.mjs?v=2';
const $=id=>document.getElementById(id);
const fmt=(n,d=1)=>Number.isFinite(n)?Number(n.toFixed(d)).toString():'—';
const text=(id,v)=>{$(id).textContent=v;};
export function mountTelemetry({watch=true,clock=()=>performance.now()}={}){
    const panel=$('hardware-moves'),host=$('telemetry-diagnostics');
    if(!panel||!host)return;
    const history=new TelemetryHistory(),demo=exampleRows();
    const sources=['recent','run','opened','example'],groups=['wheels','steering','sensors'];
    let source='recent',group='wheels',index=0,follow=true,raf=0,shown=[],selectedId=null;
    const slots={a:null,b:null},requests={a:0,b:0};
    let openedSlot='a';
    const opened=()=>slots[openedSlot];
    const canSave=()=>!!history.run&&history.run.state!=='capturing'&&(history.run.rows.length>0||!!history.run.terminal);
    function refreshArchive(){
        for(const slot of ['a','b']){
            const entry=slots[slot],r=entry?.run;
            text('diag-archive-label-'+slot,entry?entry.name+' · '+r.move+' · '+r.track.toFixed(2)+' mm · '+r.rows.length+' samples':'No file opened');
            $('diag-view-'+slot).disabled=$('diag-clear-'+slot).disabled=!entry;
        }
        $('diag-source-opened').disabled=!opened();
        const c=compareDiagnostics(slots.a,slots.b),body=$('diag-compare-body');
        body.replaceChildren();$('diag-compare-table').hidden=!c;
        text('diag-compare-note',!c?'Open both files to compare their diagnostic measurements and settings.':
            c.differences.length?'Different settings: '+c.differences.join(', ')+'. Interpret the differences rather than ranking the runs.':
            'Matching recorded motion settings. Compare diagnostic estimates only; the actual robot result still needs independent measurement.');
        if(!c)return;
        const entries=[
            ['Command','move'],['Command track (mm)','track'],['Commissioning PWM','pwm'],['Capture state','state'],['Reported terminal / interruption','reason'],
            ['Sample count','count'],['Sampling gaps','gaps'],['Encoder faults','invalid'],['Discontinuities','discontinuities'],
            ['Trace truncated','truncated',v=>v?'Yes':'No'],['Sample span (s)','elapsed'],
            ['Terminal left raw delta','left'],['Terminal right raw delta','right'],
            ['Terminal encoder heading estimate (°)','heading'],['Terminal encoder distance estimate (mm)','distance']
        ];
        for(const [label,key,format] of entries){
            const row=document.createElement('tr');
            for(const val of [label,c.a[key],c.b[key]]){
                const el=document.createElement('td');
                el.textContent=val===label?label:format?format(val):typeof val==='number'?fmt(val,2):val??'—';
                row.append(el);
            }
            body.append(row);
        }
    }
    async function loadFile(slot,file){
        if(!file)return;
        const request=++requests[slot];
        try{
            if(file.size>2_000_000)throw Error('File exceeds 2 MB.');
            const entry=openDiagnosticFile(await file.text());
            if(request!==requests[slot])return;
            slots[slot]={...entry,name:String(file.name||'Motion diagnostic').slice(0,180)};
            openedSlot=slot;refreshArchive();selectSource('opened');
            text('diag-archive-message','Trace '+slot.toUpperCase()+' opened for file review.');
        }catch(e){
            if(request===requests[slot])text('diag-archive-message','Not opened: '+e.message+' Previous files were kept.');
        }
    }
    function selectSource(s){if(s==='example'&&history.link!=='disconnected'||s==='opened'&&!opened())return;source=s;follow=true;selectedId=null;paint();}
    function selectGroup(g){group=g;paint();}
    function rows(){
        if(source==='example')return demo;
        if(source==='opened')return opened()?.run.rows??[];
        if(source==='run')return history.run?.rows??[];
        // A stale/disconnected board cannot furnish live readouts.
        return history.isFresh(clock())?history.recentRows(Number($('diag-window').value)||30):[];
    }
    function status(){
        const fresh=history.isFresh(clock());
        const p=history.last;
        if(history.link==='verified'&&fresh)return (history.mode==='motion'?'Motion v4':'Read-only v1')+' · '+(p.encoderOK?'encoder valid':'encoder fault');
        if(history.link==='verified')return 'Waiting for fresh sample';
        return history.link==='connecting'?'Connecting':'Disconnected';
    }
    function selection(arr){
        if(!arr.length){index=0;return null;}
        if(follow)index=arr.length-1;
        else{
            const match=arr.findIndex(r=>r.ms===selectedId);
            if(match>=0)index=match;
            else index=Math.min(index,arr.length-1);
        }
        selectedId=arr[index].ms;return arr[index];
    }
    function paint(){
        if(panel.hidden||$('m6-workspace-telemetry')?.hidden||document.hidden)return;
        const arr=rows(),p=selection(arr),stats=diagnosticStats(arr),run=history.run;
        shown=arr;
        // Source and connection status are separate. Demo never says Live.
        const badge=source==='opened'?'Imported diagnostic · file review':source==='example'?'Synthetic example':source==='recent'?(arr.length?'Verified board samples':'No current samples'):
            !run?'No run captured':run.state==='capturing'?(history.isFresh(clock())?'Run capture active':'Run capture · awaiting samples'):'Archived diagnostic';
        text('diag-source-badge',badge);$('diag-source-badge').className='state-chip'+(source==='example'||source==='opened'||!arr.length?' warning':'');
        text('diag-board-state',status());
        const note=source==='opened'?(opened()?'Trace '+openedSlot.toUpperCase()+': '+opened().name+' · '+opened().run.move+' · '+opened().run.track.toFixed(2)+' mm track · '+(opened().run.terminal?.reason||opened().run.reason||'Interrupted')+'. Imported file, not authenticated or live.':'No file opened.'):source==='example'?'Illustrative 90° right turn: encoder targets are rounded from geometry; timing, PWM, ToF and ADC samples are synthetic teaching data, not predictions. Export disabled.':
            source==='run'?(run?'Run '+run.id+' · '+(run.move||'unknown command')+' · '+(run.track?run.track.toFixed(2)+' mm track · ':'')+
                (run.terminal?'Board terminal: '+run.terminal.reason:run.state==='capturing'?'Capturing verified samples':run.reason||'Interrupted')+
                (run.reason&&run.terminal?' · '+run.reason:'')+(run.truncated?' · sample buffer full, terminal separate':''):'No actual motion has been captured in this page session. Run ID and terminal result are separate from physical acceptance.'):
            'Rolling window of verified board samples. Travel is relative to the last continuous encoder segment; heading is only available in a matched movement trace. Missing or stale values are not filled.';
        text('diag-source-note',note);
        text('diag-samples',stats.samples);text('diag-rate',stats.hz===null?'—':fmt(stats.hz)+' Hz');text('diag-gaps',stats.gaps);text('diag-faults',stats.invalid+' / '+stats.discontinuities);
        text('diag-inspect-time',p?fmt((p.elapsed-arr[0].elapsed)/1000,3)+' s · '+(source==='example'?'example clock ':'board ')+p.ms+' ms':'—');
        text('diag-tick-l',p?.encoderOK?p.left:'—');text('diag-tick-r',p?.encoderOK?p.right:'—');
        text('diag-travel-l',p?fmt(p.wheelL,2):'—');text('diag-travel-r',p?fmt(p.wheelR,2):'—');
        text('diag-vel-l',p?fmt(p.speedL,2):'—');text('diag-vel-r',p?fmt(p.speedR,2):'—');
        text('diag-pwm-l',p?fmt(p.pwmL,0):'—');text('diag-pwm-r',p?fmt(p.pwmR,0):'—');
        text('diag-tof-l',p?fmt(p.ranges[0],0):'—');text('diag-tof-f',p?fmt(p.ranges[1],0):'—');text('diag-tof-r',p?fmt(p.ranges[2],0):'—');
        text('diag-heading',p?fmt(p.heading,2):'—');text('diag-adc',p?fmt(p.adc,0):'—');
        text('diag-inspect-quality',!p?'No sample':(!p.encoderOK?'Encoder fault':p.discontinuity?'Encoder discontinuity':p.gap?'Sampling gap before this point':'Valid encoder sample')+
            (p.active===null?' · Read-only':p.active?(source==='example'?' · Example drive active':source==='opened'?' · File reports drive active':' · Board reports active'):p.phase===2?' · Settling':p.armed?' · Armed / drive off':' · Drive off'));
        $('diag-source-example').disabled=history.link!=='disconnected';
        $('diag-window').disabled=source!=='recent';$('diag-cursor').disabled=arr.length<=1;
        $('diag-cursor').max=Math.max(0,arr.length-1);$('diag-cursor').value=index;$('diag-follow').checked=follow;
        $('diag-save-trace').disabled=!canSave();
        $('diag-export').disabled=source==='example'||source==='opened'||!arr.length&&!(source==='run'&&run?.terminal)||source==='run'&&run?.state==='capturing';
        for(const s of sources){$('diag-source-'+s).setAttribute('aria-pressed',String(s===source));$('diag-source-'+s).classList.toggle('active',s===source);}
        for(const s of groups){$('diag-group-'+s).setAttribute('aria-pressed',String(s===group));$('diag-group-'+s).classList.toggle('active',s===group);}
        for(const [i,spec] of CHARTS[group].entries()){
            text('diag-chart-title-'+i,spec.title+' ('+spec.unit+')');
            const legend=$('diag-chart-legend-'+i);legend.replaceChildren();
            for(const s of spec.series){const el=document.createElement('span');el.textContent=s.label;el.style.setProperty('--series-color',s.color);legend.append(el);}
            const canvas=$('diag-chart-'+i);canvas.setAttribute('aria-label',spec.title+' — '+badge);
            drawChart(canvas,arr,spec,index,source);
        }
    }
    let lastPaint=-Infinity;
    function schedule(){if(!raf&&!panel.hidden&&!$('m6-workspace-telemetry')?.hidden&&!document.hidden)raf=requestAnimationFrame(()=>{raf=0;const now=clock();if(now-lastPaint<95)return;lastPaint=now;paint();});}
    for(const s of sources)$('diag-source-'+s).addEventListener('click',()=>selectSource(s));
    for(const g of groups)$('diag-group-'+g).addEventListener('click',()=>selectGroup(g));
    $('diag-window').addEventListener('change',()=>{follow=true;selectedId=null;paint();});
    $('diag-cursor').addEventListener('input',()=>{index=Math.max(0,Math.min(shown.length-1,Number($('diag-cursor').value)||0));follow=false;selectedId=shown[index]?.ms;paint();});
    $('diag-follow').addEventListener('change',()=>{follow=$('diag-follow').checked;paint();});
    $('diag-export').addEventListener('click',()=>{
        if($('diag-export').disabled||source==='example'||source==='opened')return;
        const run=source==='run'?history.run:null;
        if(run?.state==='capturing')return;
        const data=rows();
        if(!data.length&&!run?.terminal)return;
        const kind=source==='run'?'verified-motion-run':'verified-recent';
        const blob=new Blob([diagnosticCSV(data,{source:kind,run})],{type:'text/csv;charset=utf-8'});
        const url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download='m6-'+(run?'run-'+run.id:'recent')+'-telemetry-'+new Date().toISOString().replace(/[:.]/g,'-')+'.csv';
        a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    $('diag-save-trace').addEventListener('click',()=>{
        if(!canSave())return;
        try{
            const json=createDiagnosticFile(history.run);
            const url=URL.createObjectURL(new Blob([json],{type:'application/json'})),a=document.createElement('a');
            a.href=url;a.download='m6-motion-'+history.run.id+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            text('diag-archive-message','Last motion diagnostic file prepared for download.');
        }catch(e){text('diag-archive-message','Not saved: '+e.message);}
    });
    for(const slot of ['a','b']){
        $('diag-open-'+slot).addEventListener('click',()=>$('diag-file-'+slot).click());
        $('diag-file-'+slot).addEventListener('change',()=>{
            const f=$('diag-file-'+slot).files?.[0];$('diag-file-'+slot).value='';loadFile(slot,f);
        });
        $('diag-view-'+slot).addEventListener('click',()=>{if(slots[slot]){openedSlot=slot;refreshArchive();selectSource('opened');}});
        $('diag-clear-'+slot).addEventListener('click',()=>{
            requests[slot]++;slots[slot]=null;
            if(openedSlot===slot){openedSlot=slot==='a'?'b':'a';if(source==='opened'){if(opened())selectSource('opened');else selectSource('recent');}}
            refreshArchive();text('diag-archive-message','Trace '+slot.toUpperCase()+' closed. Original file is unchanged.');
        });
    }
    refreshArchive();
    document.addEventListener('m6:visual-live',e=>{
        const before=history.run,oldLink=history.link;
        history.onEvent(e.detail,clock());
        if(history.link!=='disconnected'&&oldLink==='disconnected'&&source==='example'){source='recent';follow=true;selectedId=null;}
        if(history.run!==before&&history.run?.state==='capturing'){source='run';follow=true;selectedId=null;}
        // Keep canvas/DOM work out of serial callbacks.
        schedule();
    });
    document.addEventListener('m6:visual-terminal',e=>{history.terminal(e.detail);schedule();});
    new MutationObserver(schedule).observe(panel,{attributes:true,attributeFilter:['hidden']});
    document.addEventListener('visibilitychange',schedule);
    document.addEventListener('m6:hardware-view-changed',schedule);
    if(watch){
        const timer=setInterval(schedule,750);
        window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
    }
    document.dispatchEvent(new Event('m6:visual-request'));
    schedule();
    return {history,paint,loadFile};
}
if(typeof document!=='undefined')mountTelemetry();
