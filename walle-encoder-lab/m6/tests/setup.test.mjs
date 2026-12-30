import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrationProfile, eligibleProfiles, resolveProfile, usableTrack, wheelDirection } from '../setup.mjs';
function record(track=84,extra={}){
    return {id:'sample',source:'manual-physical',test:'calibration',completed:true,recordedAt:'2026-12-30T00:00:00Z',
        evidence:'fixture-only',data:{spins:10,rawLeft:Math.round(Math.PI*10*track*19.6422),rawRight:Math.round(Math.PI*10*track*19.5134),scaleLeft:19.6422,scaleRight:19.5134},...extra};
}
test('recorded ten-spin width is recomputed from raw ticks, not cached status or track',()=>{
    const p=calibrationProfile({...record(),track:99,status:'fake'});
    assert.equal(p.commandTrack,84);
    assert.equal(usableTrack(p),84);
    assert.equal(p.compatible,true);
});
test('synthetic, incomplete and unsupported physical records cannot be selected',()=>{
    assert.throws(()=>calibrationProfile(record(84,{source:'simulation'})));
    assert.throws(()=>calibrationProfile(record(84,{completed:false})));
    assert.throws(()=>calibrationProfile(record(84,{evidence:''})));
    assert.equal(eligibleProfiles([record(84,{completed:false})]).length,0);
    assert.equal(resolveProfile([record()],'missing'),null);
});
test('mismatched firmware scales and out-of-range widths remain viewable but cannot apply',()=>{
    const r=record();r.data.scaleLeft=20;
    for(const p of [calibrationProfile(r),calibrationProfile(record(115))]){
        assert.equal(p.compatible,false);assert.throws(()=>usableTrack(p));
    }
});
test('sign checks respect the reversed right encoder',()=>{
    assert.equal(wheelDirection(10),'Forward');assert.equal(wheelDirection(-10,true),'Forward');
    assert.equal(wheelDirection(-10),'Backward');assert.equal(wheelDirection(10,true),'Backward');
    assert.equal(wheelDirection(0),'No change');
});

test('setup profile UI keeps save and apply separate, ignores stale selection, and clears invalid live checks',async()=>{
    const {readFileSync}=await import('node:fs');
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    const element=()=>({value:'',checked:false,disabled:false,hidden:false,textContent:'',
        handlers:new Map(),classList:{toggle(){}},
        addEventListener(t,f){this.handlers.set(t,f);},fire(t){return this.handlers.get(t)?.();},
        replaceChildren(...opts){this.options=opts;this.value=opts[0]?.value||'';},
        add(opt){this.options.push(opt);},setAttribute(){},checkValidity(){return true;}
    });
    const entries=new Map(ids.map(id=>[id,element()]));
    const $=id=>entries.get(id);
    const events=new Map(), winEvents=new Map();
    const storage=new Map([['walle-m6-physical-v1',JSON.stringify([record()])]]);
    const globals={
        document:{getElementById:$,addEventListener(t,f){events.set(t,f);},dispatchEvent(e){events.get(e.type)?.(e);}},
        window:{addEventListener(t,f){winEvents.set(t,f);}},
        localStorage:{getItem(k){return storage.get(k)??null;},setItem(k,v){storage.set(k,v);},removeItem(k){storage.delete(k);}},
        Option:class{constructor(text,value){this.text=text;this.value=value;}},
        MutationObserver:class{observe(){}}
    };
    const previous=Object.fromEntries(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
    for(const [k,v] of Object.entries(globals))Object.defineProperty(globalThis,k,{configurable:true,value:v});
    try{
        $('live-track').value='82';
        let copies=0;
        events.set('m6:setup-request',()=>document.dispatchEvent(new CustomEvent('m6:setup-state',{detail:{frame:null,canApply:true,idle:false}})));
        events.set('m6:apply-track',e=>{copies++;$('live-track').value=String(e.detail.track);e.detail.applied=true;});
        await import('../setup.mjs?fixture');
        assert.equal($('setup-apply-track').disabled,true);
        $('setup-cal-choice').value='sample';$('setup-cal-choice').fire('change');
        $('setup-save-profile').fire('click');
        assert.equal(storage.get('walle-m6-calibration-profile-v1'),'sample');
        assert.equal(copies,0);assert.equal($('live-track').value,'82');
        $('setup-apply-confirm').checked=true;$('setup-apply-confirm').fire('change');
        $('setup-apply-track').fire('click');assert.equal(copies,1);assert.equal($('live-track').value,'84');
        assert.equal($('setup-apply-track').disabled,true);
        $('setup-apply-confirm').checked=true;$('setup-apply-confirm').fire('change');
        storage.delete('walle-m6-calibration-profile-v1');
        $('setup-apply-track').fire('click');assert.equal(copies,1);
        let frame={ranges:[120,-1,95]};
        document.dispatchEvent(new CustomEvent('m6:setup-state',{detail:{frame,deltaL:20,deltaR:-20,canApply:true,idle:true}}));
        assert.equal($('setup-range-front').textContent,'—');
        assert.equal($('setup-range-left').textContent,'120 mm');
        $('setup-isolated').checked=true;$('setup-isolated').fire('change');
        assert.equal($('setup-verify-l').disabled,false);
        $('setup-verify-l').fire('click');assert.match($('setup-check-l').textContent,/matching sign/);
        document.dispatchEvent(new CustomEvent('m6:setup-state',{detail:{frame:null,canApply:true,idle:false}}));
        assert.equal($('setup-check-l').textContent,'Not confirmed');
        assert.equal($('setup-verify-l').disabled,true);
    }finally{
        for(const [k,v] of Object.entries(previous)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}
    }
});
