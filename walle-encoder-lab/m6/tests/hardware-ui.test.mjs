import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Minimal DOM event fixture: no real browser or hardware is claimed.
test('hardware panel mounts offline, previews targets, and cancellation leaves motor controls disabled',async()=>{
    // Import the existing calculator module before installing the minimal DOM fixture.
    await import('../calibration.mjs?v=3');
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    const elements=new Map(ids.map(id=>[id,{
        disabled:false,checked:false,hidden:id==='hardware-moves',value:'',textContent:'',
        handlers:new Map(),classList:{toggle(){}},
        addEventListener(event,fn){this.handlers.set(event,fn);},
        dispatchEvent(event){return this.fire(event.type);},
        fire(event){return this.handlers.get(event)?.();}
    }]));
    const $=id=>elements.get(id);
    $('m6-firmware-select').value='motion';$('live-move').value='F';
    $('live-track').value='82';$('live-pwm').value='45';
    let chooser=0;
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{async requestPort(){
        chooser++;const e=new Error('cancel');e.name='NotFoundError';throw e;
    }}}});
    const docHandlers=new Map();
    globalThis.document={getElementById:$,hidden:false,
        addEventListener(type,fn){docHandlers.set(type,fn);},
        dispatchEvent(event){docHandlers.get(event.type)?.(event);}
    };
    globalThis.window={addEventListener(){}};
    globalThis.MutationObserver=class{observe(){}};
    await import('../hardware.mjs?fixture');
    assert.equal($('live-arm').disabled,true);assert.equal($('live-run').disabled,true);
    const apply=track=>{const detail={track,applied:false};document.dispatchEvent(new CustomEvent('m6:apply-track',{detail}));return detail.applied;};
    assert.equal(apply(84),true);assert.equal($('live-track').value,'84');
    assert.equal(apply(111),false);assert.equal($('live-track').value,'84');
    assert.equal(apply(82),true);assert.equal(chooser,0);
    assert.equal($('live-arm').disabled,true);assert.equal($('live-run').disabled,true);

    assert.equal($('guide-begin').disabled,true);assert.equal($('guide-export').disabled,true);
    const choose={test:'loop',applied:false};
    let selectedWorkspace=null;document.addEventListener('m6:hardware-view',e=>{selectedWorkspace=e.detail.view;});
    document.dispatchEvent(new CustomEvent('m6:choose-guide',{detail:choose}));
    assert.equal(choose.applied,true);assert.equal(selectedWorkspace,'guide');assert.equal($('guide-test').value,'loop');
    assert.equal($('live-move').value,'F');assert.equal($('live-confirm').checked,false);assert.equal(chooser,0);
    const bad={test:'invalid',applied:false};document.dispatchEvent(new CustomEvent('m6:choose-guide',{detail:bad}));assert.equal(bad.applied,false);
    $('guide-test').value='loop';$('guide-test').fire('change');
    assert.match($('guide-instruction').textContent,/182 mm/);
    $('guide-confirm').checked=true;$('guide-confirm').fire('change');
    assert.equal($('guide-begin').disabled,true);
    assert.equal($('live-cal-start').disabled,true);assert.equal($('live-cal-export').disabled,true);
    assert.equal($('m6-connect').disabled,false);assert.equal($('live-target-l').textContent,3536);
    $('live-move').value='L';$('live-move').fire('input');
    assert.equal($('live-target-l').textContent,-1265);assert.equal($('live-target-r').textContent,-1257);
    $('live-move').value='C';$('live-move').fire('input');
    assert.equal($('live-target-l').textContent,3575);
    assert.equal($('live-target-r').textContent,-3551);
    $('live-move').value='S';$('live-move').fire('input');
    assert.equal($('live-special-setup').hidden,false);
    assert.equal($('live-align-config').hidden,true);
    assert.equal($('live-target-l').textContent,Math.round(10*Math.PI*82*19.6422));
    assert.equal($('live-arm').disabled,true);
    $('live-move').value='A';$('live-move').fire('input');
    assert.equal($('live-align-config').hidden,false);
    assert.match($('live-plan-note').textContent,/measured integer/);
    for(const [id,v] of Object.entries({'align-offset':50,'align-front':34,'align-minimum':20,'align-left':30,'align-right':30}))$(id).value=String(v);
    $('align-right').fire('input');
    assert.match($('live-plan-note').textContent,/Dynamic internal trim/);
    assert.equal($('live-target-l').textContent,'—');
    assert.equal($('live-arm').disabled,true);
    $('live-move').value='F';$('live-move').fire('input');
    assert.equal($('live-special-setup').hidden,true);
    $('live-track').value='55';$('live-track').fire('input');
    assert.equal($('live-target-l').textContent,'—');
    $('m6-connect').fire('click');
    await new Promise(r=>setTimeout(r,20));
    assert.equal(chooser,1);assert.match($('m6-hw-message').textContent,/No USB port chosen/);
    assert.equal($('connection').textContent,'Disconnected');assert.equal($('live-run').disabled,true);
    $('m6-firmware-select').value='readonly';$('m6-firmware-select').fire('change');
    $('m6-connect').fire('click');
    await new Promise(r=>setTimeout(r,20));
    assert.equal(chooser,2);assert.match($('m6-hw-message').textContent,/No USB port chosen/);
    assert.equal($('live-arm').disabled,true);
});

test('guided UI with a fake serial board sends no movement on Begin or step completion; every step is armed separately',async()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    const elements=new Map(ids.map(id=>[id,{
        disabled:false,checked:false,hidden:false,value:'',textContent:'',innerHTML:'',
        handlers:new Map(),classList:{toggle(){}},
        addEventListener(event,fn){this.handlers.set(event,fn);},
        dispatchEvent(event){return this.fire(event.type);},
        fire(event){if(!this.disabled||event!=='click')return this.handlers.get(event)?.();}
    }]));
    const $=id=>elements.get(id);
    $('m6-firmware-select').value='motion';$('live-move').value='F';$('guide-test').value='eight';
    $('live-track').value='82';$('live-pwm').value='45';
    let controller,refuse=null,ms=0,armed=false,active=false,run=0,closed=false,move='R';const writes=[];
    const emit=s=>{try{controller.enqueue(new TextEncoder().encode(s+'\n'));}catch{}};
    const telemetry=()=>emit(['M6V4T',ms+=100,0,0,1,200,250,260,2048,+active,+armed,run,active?45:0,active?45:0,active?1:0].join(','));
    const finish=(reason='encoder-target')=>{active=false;armed=false;emit('M6V4R,'+run+','+reason+','+(move==='C'?'3575,-3551':'1265,1257')+',1');telemetry();};
    const port={
        readable:new ReadableStream({start(c){controller=c;}}),
        writable:new WritableStream({write(chunk){
            const w=new TextDecoder().decode(chunk).trim();writes.push(w);
            if(w==='M6V4HELLO'){emit('M6V4H,4,1,1234,MOTION');telemetry();}
            if(w==='M6V4PING 1234')telemetry();
            if(w==='M6V4ARM 1234'){armed=true;emit('M6V4A,ARM,0');telemetry();}
            if(w.startsWith('M6V4MOVE ')&&refuse){armed=false;emit('M6V4X,'+refuse);telemetry();}
            else if(w.startsWith('M6V4MOVE ')){run=+w.split(' ')[2];move=w.split(' ')[3];armed=false;active=true;emit('M6V4A,START,'+run);telemetry();}
            if(w==='M6V4STOP'){emit('M6V4A,STOP,0');if(active)finish('stop');else{armed=false;telemetry();}}
        }}),async open(){},async close(){closed=true;}
    };
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{async requestPort(){return port;}}}});
    const docHandlers=new Map();
    globalThis.document={getElementById:$,hidden:false,
        addEventListener(type,fn){docHandlers.set(type,fn);},
        dispatchEvent(event){docHandlers.get(event.type)?.(event);}
    };
    globalThis.window={addEventListener(){},confirm:()=>true};
    globalThis.MutationObserver=class{observe(){}};
    const until=async fn=>{const start=Date.now();while(!fn()&&Date.now()-start<1200)await new Promise(r=>setTimeout(r,5));assert.ok(fn(),'Expected UI state not reached');};
    await import('../hardware.mjs?guided-fixture');
    const motions=()=>writes.filter(w=>w.startsWith('M6V4MOVE '));
    const arms=()=>writes.filter(w=>w.startsWith('M6V4ARM '));
    try{
        $('m6-connect').fire('click');await until(()=>$('connection').textContent==='ESP32 connected'&&!$('live-confirm').disabled);
        $('guide-confirm').checked=true;$('guide-confirm').fire('change');await until(()=>!$('guide-begin').disabled);
        $('guide-begin').fire('click');
        assert.equal(motions().length,0);assert.equal(arms().length,0);
        assert.equal($('live-move').value,'R');assert.equal($('live-move').disabled,true);
        const choose={test:'loop',applied:false};document.dispatchEvent(new CustomEvent('m6:choose-guide',{detail:choose}));
        assert.equal(choose.applied,false);assert.equal($('guide-test').value,'eight');
        const d={track:84,applied:false};
        document.dispatchEvent(new CustomEvent('m6:apply-track',{detail:d}));
        assert.equal(d.applied,false);assert.equal($('live-track').value,'82');
        assert.equal(motions().length,0);assert.equal(arms().length,0);

        assert.equal($('live-arm').disabled,true);
        // Hiding only the control workspace locks arm and execute without
        // leaving the outer hardware panel or sending STOP.
        $('m6-workspace-control').hidden=true;
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        assert.equal($('live-arm').disabled,true);$('live-arm').fire('click');
        assert.equal(arms().length,0);assert.equal(motions().length,0);
        $('m6-workspace-control').hidden=false;document.dispatchEvent(new Event('m6:visual-request'));
        $('live-arm').fire('click');await until(()=>!$('live-run').disabled);
        assert.equal(motions().length,0);
        $('live-run').fire('click');await until(()=>motions().length===1&&active);
        assert.equal(motions()[0],'M6V4MOVE 1234 1 R 8200 45');
        finish();await until(()=>$('guide-step').textContent.startsWith('1 / 8'));
        assert.equal(motions().length,1);assert.equal(arms().length,1);
        assert.equal($('live-confirm').checked,false);assert.equal($('live-arm').disabled,true);
        assert.equal($('live-run').disabled,true);
        // A second separate arm/run, then operator STOP must not progress to step 3.
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        await until(()=>!$('live-arm').disabled);$('live-arm').fire('click');
        await until(()=>!$('live-run').disabled);$('live-run').fire('click');
        await until(()=>motions().length===2&&active);$('live-stop').fire('click');
        await until(()=>$('guide-badge').textContent==='Guide interrupted'&&!$('guide-export').disabled);
        assert.match($('guide-rows').innerHTML,/stop · not completed/);
        assert.match($('guide-step').textContent,/^1 \/ 8/);
        assert.equal(motions().length,2);assert.equal(arms().length,2);
        assert.equal($('live-confirm').checked,false);assert.equal($('guide-record').disabled,false);
        $('guide-test').value='loop';$('guide-test').fire('change');
        $('guide-confirm').checked=true;$('guide-confirm').fire('change');
        await until(()=>!$('guide-begin').disabled);$('guide-begin').fire('click');
        assert.equal($('live-move').value,'C');assert.equal($('live-target-l').textContent,3575);
        assert.equal($('live-target-r').textContent,-3551);
        assert.equal(motions().length,2);
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        await until(()=>!$('live-arm').disabled);$('live-arm').fire('click');
        await until(()=>!$('live-run').disabled);$('live-run').fire('click');
        await until(()=>motions().length===3&&active);
        assert.equal(motions()[2],'M6V4MOVE 1234 3 C 8200 45');
        finish();await until(()=>$('guide-step').textContent.startsWith('1 / 8'));
        assert.equal($('live-move').value,'R');assert.equal(motions().length,3);
        assert.equal($('live-arm').disabled,true);assert.equal($('live-run').disabled,true);
        $('guide-abort').fire('click');
        // Special movement requires a second, context-specific confirmation.
        $('live-move').value='S';$('live-move').fire('input');
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        assert.equal($('live-arm').disabled,true);
        $('live-special-confirm').checked=true;$('live-special-confirm').fire('change');
        await until(()=>!$('live-arm').disabled);$('live-arm').fire('click');
        await until(()=>!$('live-run').disabled);$('live-run').fire('click');
        await until(()=>motions().length===4&&active);
        assert.equal(motions()[3],'M6V4MOVE 1234 4 S 8200 45');
        finish();await until(()=>!$('powered-ten').disabled);
        assert.equal($('powered-copy').disabled,true);
        $('powered-ten').checked=true;$('powered-ten').fire('change');
        assert.equal($('powered-copy').disabled,false);
        assert.equal($('spin-confirm').checked,false);
        $('live-move').value='A';$('live-move').fire('input');
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        $('live-special-confirm').checked=true;$('live-special-confirm').fire('change');
        assert.equal($('live-arm').disabled,true,'missing measured references');
        for(const [id,v] of Object.entries({'align-offset':50,'align-front':34,'align-minimum':20,'align-left':0,'align-right':0}))$(id).value=String(v);
        $('align-right').fire('input');
        assert.equal($('live-confirm').checked,false);
        assert.equal($('live-special-confirm').checked,false);
        $('live-confirm').checked=true;$('live-confirm').fire('change');
        $('live-special-confirm').checked=true;$('live-special-confirm').fire('change');
        await until(()=>!$('live-arm').disabled);$('live-arm').fire('click');
        await until(()=>!$('live-run').disabled);$('live-run').fire('click');
        await until(()=>motions().length===5&&active);
        assert.equal(motions()[4],'M6V4MOVE 1234 5 A 8200 45 50 34 20 0 0');
        finish('alignment-complete');
        await until(()=>$('live-result-badge').textContent.startsWith('Alignment routine complete'));
        assert.equal($('powered-copy').disabled,true);
        // The board refuses a guided step: the reason stays on the page, the guide keeps its place, and the step can be tried again.
        $('guide-test').value='dead';$('guide-test').fire('change');
        $('guide-confirm').checked=true;$('guide-confirm').fire('change');
        await until(()=>!$('guide-begin').disabled);$('guide-begin').fire('click');
        const go=async()=>{
            $('live-confirm').checked=true;$('live-confirm').fire('change');
            await until(()=>!$('live-arm').disabled);$('live-arm').fire('click');
            await until(()=>!$('live-run').disabled);$('live-run').fire('click');
        };
        refuse='front-sensor';await go();
        await until(()=>/did not start.*front sensor/i.test($('live-motion-message').textContent)&&!$('live-confirm').disabled);
        assert.match($('m6-hw-message').textContent,/did not start.*front sensor/i);
        assert.equal($('connection').textContent,'ESP32 connected');
        assert.equal($('guide-badge').textContent,'Guide active');assert.match($('guide-step').textContent,/^0 \/ 1/);
        assert.equal($('live-confirm').checked,false,'every try is confirmed again');
        refuse=null;await go();await until(()=>active);
        finish();await until(()=>$('guide-badge').textContent.startsWith('Sequence complete'));
    }finally{
        $('m6-disconnect').fire('click');await until(()=>closed);
    }
});
