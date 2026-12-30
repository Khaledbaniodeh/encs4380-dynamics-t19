import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountWorkflow} from '../workflow-view.mjs?v=1';

test('internal views route without hiding the parent hardware panel or changing commands',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    class El{
        constructor(){Object.assign(this,{hidden:false,disabled:false,textContent:'',value:'',children:[],handlers:new Map(),classList:{toggle(){}}});}
        append(...xs){this.children.push(...xs);}
        replaceChildren(...xs){this.children=xs;}
        setAttribute(){}
        addEventListener(t,f){const a=this.handlers.get(t)||[];a.push(f);this.handlers.set(t,a);}
        dispatchEvent(e){for(const f of this.handlers.get(e.type)||[])f(e);}
        click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
        scrollIntoView(){} focus(){}
    }
    const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new El()]));
    const $=id=>elements.get(id);$('live-move').value='R';$('live-track').value='82';
    globalThis.document=new El();document.getElementById=$;document.createElement=()=>new El();
    globalThis.MutationObserver=class{observe(){}};
    let refresh=0;document.addEventListener('m6:visual-request',()=>refresh++);
    const app=mountWorkflow();
    assert.equal(app.active,'control');assert.equal($('m6-workspace-control').hidden,false);
    $('work-guide').click();assert.equal(app.active,'guide');assert.equal($('m6-workspace-guide').hidden,false);
    assert.equal($('hardware-moves').hidden,false);assert.equal($('m6-workspace-control').hidden,true);
    document.dispatchEvent(new CustomEvent('m6:visual-live',{detail:{link:'disconnected',workflow:{selectedTest:'loop'}}}));
    assert.equal($('guide-plan-cards').children.length,8);assert.match($('guide-plan-title').textContent,/2×2/);
    const detail={view:'control'};document.dispatchEvent(new CustomEvent('m6:hardware-view',{detail}));
    assert.equal(app.active,'control');$('diag-open').click();assert.equal(app.active,'telemetry');
    $('diag-back').click();assert.equal(app.active,'control');assert.equal($('live-move').value,'R');assert.equal($('live-track').value,'82');
    document.dispatchEvent(new CustomEvent('m6:visual-live',{detail:{link:'verified',mode:'motion',status:{action:'running'},workflow:{selectedTest:'eight'}}}));
    assert.equal($('work-guide').disabled,true);assert.equal(app.show('guide'),false);
    $('work-telemetry').click();assert.equal(app.active,'telemetry');assert.equal($('hardware-moves').hidden,false);
    assert.ok(refresh>=4);
});
test('workflow navigation has no serial writer or evidence persistence',()=>{
    const s=readFileSync(new URL('../workflow-view.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(s,/navigator\.serial|\.write\(|\.arm\(|\.execute\(|localStorage|sessionStorage/);
});
