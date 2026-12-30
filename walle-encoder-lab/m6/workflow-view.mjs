// Internal workspace navigation only; no transport or physical-log writes.
// The outer Live Basic Moves panel remains visible while switching views.
import {workflowPresentation} from './workflow-state.mjs?v=1';
const $=id=>document.getElementById(id);
const views=['control','guide','telemetry'];
export function mountWorkflow(){
    const panel=$('hardware-moves');
    if(!panel||!$('work-control'))return null;
    let active='control',lastKey='',state=workflowPresentation(null);
    function jump(el,focus=false){
        if(panel.hidden)return;
        el?.scrollIntoView?.({block:'start',behavior:'auto'});
        if(focus)el?.focus?.({preventScroll:true});
    }
    function show(view,{scroll=true,request=true}={}){
        if(!views.includes(view)||view==='guide'&&state.busy)return false;
        active=view;
        for(const name of views){
            const is=name===view;$('m6-workspace-'+name).hidden=!is;
            const b=$('work-'+name);b.classList.toggle('active',is);b.setAttribute('aria-pressed',String(is));
        }
        $('work-guide').disabled=state.busy;
        if(request)document.dispatchEvent(new Event('m6:visual-request'));
        document.dispatchEvent(new CustomEvent('m6:hardware-view-changed',{detail:{view}}));
        if(scroll)jump($('work-'+view),true);
        return true;
    }
    function draw(){
        $('work-next').textContent=state.next;
        $('work-guide-state').textContent=state.guideText;
        $('work-guide-note').textContent=state.note;$('work-guide-note').hidden=!state.note;
        $('work-guide').disabled=state.busy;
        const g=state.guide,key=JSON.stringify(g);
        if(key===lastKey)return;lastKey=key;
        $('guide-plan-title').textContent=g.label;
        $('guide-plan-source').textContent=g.source;
        $('guide-history-caption').textContent=g.caption;
        const list=$('guide-plan-cards');list.replaceChildren();
        for(const card of g.cards){
            const li=document.createElement('li');li.className='m6-guide-card '+card.state;
            const top=document.createElement('div');top.className='m6-guide-card-top';
            const number=document.createElement('small');number.textContent='Step '+card.step;
            const arrow=document.createElement('b');arrow.textContent=card.icon;arrow.setAttribute('aria-hidden','true');top.append(number,arrow);
            const label=document.createElement('b');label.textContent=card.label;
            const status=document.createElement('small');status.className='m6-guide-card-status';status.textContent=card.detail;
            li.append(top,label,status);list.append(li);
        }
        const measures=$('guide-measure-steps');measures.replaceChildren();
        for(const step of g.measurement){const li=document.createElement('li');li.textContent=step;measures.append(li);}
    }
    for(const view of views)$('work-'+view).addEventListener('click',()=>show(view));
    $('diag-open').addEventListener('click',()=>show('telemetry'));
    $('diag-back').addEventListener('click',()=>{show('control');jump($('live-move'),true);});
    $('work-open-robot').addEventListener('click',()=>jump($('live-motion-view')));
    document.addEventListener('m6:hardware-view',e=>show(e.detail?.view));
    document.addEventListener('m6:visual-live',e=>{
        state=workflowPresentation(e.detail);
        // No serial action is triggered by rendering. In the unlikely event
        // that a busy controller is reported in a guide view, return to the
        // control view without dispatching a recursive refresh.
        if(state.busy&&active==='guide')show('control',{scroll:false,request:false});
        draw();
    });
    new MutationObserver(()=>{
        if(panel.hidden)show('control',{scroll:false,request:false});
        else draw();
    }).observe(panel,{attributes:true,attributeFilter:['hidden']});
    show('control',{scroll:false,request:false});draw();
    document.dispatchEvent(new Event('m6:visual-request'));
    return {show,get active(){return active;}};
}
if(typeof document!=='undefined')mountWorkflow();
