// Robot setup is read-only except for an explicit copy of a recorded track
// width into the existing command field. No serial writes or acceptance writes.
import { readPhysicalRecords, normalizeRecords } from './physical.mjs?v=4';
import { motionPlan } from './motion-transport.mjs?v=4';
export const PROFILE_KEY='walle-m6-calibration-profile-v1';
export const FIRMWARE_SCALES=[19.6422,19.5134];

export function calibrationProfile(record){
    const r=normalizeRecords([record])[0];
    if(r.test!=='calibration'||!r.completed||r.status!=='Recorded')
        throw new Error('Choose a completed ten-spin physical record.');
    // The current Motion v4 build has fixed encoder scales; don't silently
    // use a width calculated with different scales to command that build.
    const scalesMatch=r.data.scaleLeft===FIRMWARE_SCALES[0]&&r.data.scaleRight===FIRMWARE_SCALES[1];
    const commandTrack=Math.round(r.track*100)/100;
    const compatible=scalesMatch&&r.track>=60&&r.track<=110;
    return {record:r,track:r.track,commandTrack,compatible,
        reason:!scalesMatch?'Encoder scales differ from Motion v4. Review and rebuild before use.':
        !compatible?'Measured width is outside the existing Motion v4 command range. Review the measurement.':
        'Matches the installed firmware scale constants; still requires physical commissioning.'};
}
export function eligibleProfiles(records){
    return records.filter(r=>r.test==='calibration'&&r.completed).map(calibrationProfile);
}
export function resolveProfile(records,id){
    if(typeof id!=='string'||!id)return null;
    return eligibleProfiles(records).find(p=>p.record.id===id)||null;
}
export function usableTrack(profile){
    if(!profile?.compatible)throw new Error('Select a compatible saved calibration.');
    return motionPlan('R',profile.commandTrack,45).track;
}
export function wheelDirection(delta,right=false){
    if(!Number.isFinite(delta)||!delta)return 'No change';
    return (right?-delta:delta)>0?'Forward':'Backward';
}
const $=id=>document.getElementById(id);
const dash='—';
const set=(id,value)=>{$(id).textContent=value;};
const fmt=n=>n.toFixed(2)+' mm';

function mount(){
    if(!$('setup-cal-choice'))return;
    const choice=$('setup-cal-choice'), confirm=$('setup-apply-confirm');
    const isolated=$('setup-isolated');
    let profiles=[],saved=null,hardware={frame:null,deltaL:null,deltaR:null,canApply:false,idle:false}, wheelChecks=[false,false];
    function refresh(preferred){
        try{
            profiles=eligibleProfiles(readPhysicalRecords());
            saved=localStorage.getItem(PROFILE_KEY);
            if(!profiles.some(p=>p.record.id===saved))saved=null;
            const selected=preferred??choice.value??saved;
            choice.replaceChildren(new Option('Select a completed physical calibration',''));
            for(const p of [...profiles].reverse()){
                const r=p.record;
                choice.add(new Option(fmt(p.track)+' · '+(r.performedOn||r.recordedAt.slice(0,10))+' · '+r.evidence.slice(0,65),r.id));
            }
            choice.value=profiles.some(p=>p.record.id===selected)?selected:(saved||'');
            set('setup-profile-message',profiles.length?'Select a record, save it, then explicitly apply it.':'No completed physical calibration. Record measured counts and evidence first.');
        }catch{
            profiles=[];saved=null;choice.replaceChildren(new Option('Calibration records unavailable',''));
            set('setup-profile-message','Could not read the physical log. No profile can be applied.');
        }
        confirm.checked=false;renderProfile();
    }
    const selected=()=>profiles.find(p=>p.record.id===choice.value)||null;
    function renderProfile(){
        const p=selected(),s=profiles.find(p=>p.record.id===saved);
        set('setup-saved-track',s?fmt(s.track):'Not selected');
        set('setup-side-track',s?fmt(s.track):dash);
        set('setup-selected-track',p?fmt(p.track):dash);
        set('setup-command-track',$('live-track').value.trim()?$('live-track').value+' mm':dash);
        set('setup-profile-source',p? p.record.evidence:dash);
        set('setup-profile-status',p?(p.record.id===saved?'Saved selection':'Draft selection'):'No calibration selected');
        set('setup-profile-compatibility',p?p.reason:'Initial 82 mm is nominal, not a measured width.');
        $('setup-save-profile').disabled=!p||p.record.id===saved;
        $('setup-clear-profile').disabled=!s;
        $('setup-export-profile').disabled=!s;
        const allowed=!!p?.compatible&&p.record.id===saved;
        confirm.disabled=!allowed||!hardware.canApply;
        if(confirm.disabled)confirm.checked=false;
        $('setup-apply-track').disabled=confirm.disabled||!confirm.checked;
    }
    choice.addEventListener('change',()=>{confirm.checked=false;renderProfile();});
    confirm.addEventListener('change',renderProfile);
    $('setup-save-profile').addEventListener('click',()=>{
        const p=selected();if(!p)return;
        try{localStorage.setItem(PROFILE_KEY,p.record.id);refresh(p.record.id);set('setup-profile-message','Calibration selection saved locally. Command settings unchanged.');}
        catch{set('setup-profile-message','Unable to save profile. Command settings unchanged.');}
    });
    $('setup-clear-profile').addEventListener('click',()=>{
        try{localStorage.removeItem(PROFILE_KEY);refresh('');set('setup-profile-message','Saved selection cleared. Existing command field is unchanged.');}
        catch{set('setup-profile-message','Unable to clear stored selection.');}
    });
    $('setup-export-profile').addEventListener('click',()=>{
        try{
            const p=resolveProfile(readPhysicalRecords(),localStorage.getItem(PROFILE_KEY));
            if(!p)throw new Error('Saved calibration unavailable.');
            const url=URL.createObjectURL(new Blob([JSON.stringify({format:'walle-m6-calibration-profile-v1',...p},null,2)],{type:'application/json'}));
            const a=document.createElement('a');a.href=url;a.download='walle-m6-calibration.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch(e){set('setup-profile-message',e.message);}
    });
    $('setup-apply-track').addEventListener('click',()=>{
        if($('setup-apply-track').disabled)return;
        try{
            // Recheck persistent data at the point of application, including
            // cross-tab updates, rather than trusting the displayed selection.
            const p=resolveProfile(readPhysicalRecords(),localStorage.getItem(PROFILE_KEY));
            if(!p||p.record.id!==choice.value)throw new Error('Saved calibration changed. Refresh the selection.');
            const detail={track:usableTrack(p),applied:false};
            document.dispatchEvent(new CustomEvent('m6:apply-track',{detail}));
            if(!detail.applied)throw new Error('Command field is locked by an active or pending hardware operation.');
            set('setup-profile-message','Copied '+fmt(detail.track)+' into Live Basic Moves. No commands sent; arm confirmation reset.');
        }catch(e){set('setup-profile-message',e.message);}
        confirm.checked=false;renderProfile();
    });
    $('live-track').addEventListener('input',()=>{confirm.checked=false;renderProfile();});
    const tabs=['checks','profile','tasks'];
    function showSetupTab(t){
        for(const k of tabs){
            $('setup-tab-'+k).setAttribute('aria-pressed',String(k===t));
            $('setup-'+k+'-panel').hidden=k!==t;
        }
    }
    for(const k of tabs)$('setup-tab-'+k).addEventListener('click',()=>showSetupTab(k));
    // Offer a one-way draft transfer only after the real-count calculator
    // succeeds. Never copy the synthetic example or mark a physical log saved.
    function realCalculation(){
        return !$('calibration-result').hidden&&$('cal-mode').textContent==='Entered readings'&&$('spin-confirm').checked&&$('calibration-form').checkValidity();
    }
    function updateDraftButton(){$('cal-record-actions').hidden=!realCalculation();}
    new MutationObserver(updateDraftButton).observe($('calibration-result'),{attributes:true,attributeFilter:['hidden']});
    new MutationObserver(updateDraftButton).observe($('cal-mode'),{childList:true,subtree:true});
    $('cal-record-draft').addEventListener('click',()=>{
        if(!realCalculation()||!window.confirm('Copy the measured counts into a new physical-log draft? This replaces any unsaved draft, but never saves an attempt.'))return;
        $('tab-m6-physical')?.click();
        $('physical-clear').click();
        $('physical-test').value='calibration';
        $('physical-test').dispatchEvent(new Event('change',{bubbles:true}));
        for(const [target,source] of [['rawLeft','ticks-left'],['rawRight','ticks-right'],['scaleLeft','scale-left'],['scaleRight','scale-right'],['rulerWidth','cal-ruler-width'],['angleError','cal-angle-error']]){
            $('physical-'+target).value=$(source).value;
        }
        $('physical-spins').value='10';
        $('physical-completed').value='yes';
        $('physical-completed').dispatchEvent(new Event('change',{bubbles:true}));
        $('physical-confirm').checked=false;
        $('physical-form').dispatchEvent(new Event('input',{bubbles:true}));
        set('physical-message','Measured counts copied to an unsaved draft. Review, attach evidence and independently confirm the actual attempt.');
    });
    $('setup-open-calibration').addEventListener('click',()=>$('tab-calibration')?.click());
    $('setup-open-record').addEventListener('click',()=>{
        $('tab-m6-physical')?.click();const test=$('physical-test');
        if(test){test.value='calibration';test.dispatchEvent(new Event('change',{bubbles:true}));}
    });
    $('setup-open-motion').addEventListener('click',()=>$('tab-hardware-moves')?.click());
    document.addEventListener('m6:physical-change',()=>refresh());
    window.addEventListener('storage',e=>{if(e.key===null||e.key===PROFILE_KEY||e.key==='walle-m6-physical-v1')refresh();});
    function renderHardware(){
        const f=hardware.frame;
        for(let i=0;i<3;i++){
            const key=['left','front','right'][i],value=f?.ranges?.[i];
            const valid=Number.isFinite(value)&&value>0;
            set('setup-range-'+key,valid?value+' mm':dash);
            $('setup-beam-'+key).classList.toggle('available',valid);
        }
        set('setup-sensor-state',!f?'Disconnected / no sample':f.ranges.every(r=>r>0)?'Three valid range samples':'One or more ranges unavailable');
        isolated.disabled=!hardware.idle;
        if(!hardware.idle){isolated.checked=false;wheelChecks=[false,false];}
        const deltas=[hardware.deltaL,hardware.deltaR];
        for(let i=0;i<2;i++){
            const suffix=i?'r':'l',delta=deltas[i];
            set('setup-direction-'+suffix,delta==null?dash:wheelDirection(delta,!!i));
            set('setup-check-'+suffix,wheelChecks[i]?'Operator observed · matching sign':'Not confirmed');
            $('setup-verify-'+suffix).disabled=!hardware.idle||!isolated.checked||delta==null||wheelDirection(delta,!!i)!=='Forward';
        }
        set('setup-wheel-state',wheelChecks.every(Boolean)?'Both forward signs observed':'Direction check pending');
        renderProfile();
    }
    isolated.addEventListener('change',()=>{if(!isolated.checked)wheelChecks=[false,false];renderHardware();});
    for(let i=0;i<2;i++)$('setup-verify-'+(i?'r':'l')).addEventListener('click',()=>{
        if($('setup-verify-'+(i?'r':'l')).disabled)return;
        wheelChecks[i]=true;renderHardware();
    });
    document.addEventListener('m6:setup-state',e=>{hardware=e.detail;renderHardware();});
    refresh();renderHardware();document.dispatchEvent(new Event('m6:setup-request'));
}
if(typeof document!=='undefined')mount();
