import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {motionPlan} from '../motion-transport.mjs';
import {rehearse,sampleRehearsal} from '../acceptance.mjs?v=7';

test('visual controls mount, play and reset in a DOM fixture without any transport',async()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    class El{
        constructor(){Object.assign(this,{hidden:false,disabled:false,textContent:'',value:'',width:760,height:390,children:[],handlers:new Map(),classList:{toggle(){}}});}
        append(...items){for(const el of items){el.parentNode=this;this.children.push(el);}}
        querySelector(s){this.selectors??=new Map();if(!this.selectors.has(s))this.selectors.set(s,new El());return this.selectors.get(s);}
        setAttribute(){}
        addEventListener(type,fn){const a=this.handlers.get(type)||[];a.push(fn);this.handlers.set(type,a);}
        dispatchEvent(e){for(const f of this.handlers.get(e.type)||[])f(e);}
        click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
        getContext(){return new Proxy({}, {get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>(o[k]=v,true)});}
    }
    const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new El()]));
    // The rehearsal module generates its DOM before the visual module mounts.
    for(const id of ['rehearsal-viz-host','rehearsal-map','tab-m6-physical'])elements.set(id,new El());
    const $=id=>elements.get(id);
    for(const id of ['cal-diagram','rehearsal-map'])$(id).parentNode=new El();
    $('align-demo-angle').value='8';$('align-demo-gap').value='10';
    $('align-demo-stages').children=Array.from({length:5},()=>new El());
    const doc=new El();doc.getElementById=$;doc.createElement=()=>new El();
    globalThis.document=doc;
    globalThis.matchMedia=()=>({matches:true});
    globalThis.MutationObserver=class{observe(){}};
    let next=0;const raf=new Map();
    globalThis.requestAnimationFrame=f=>{raf.set(++next,f);return next;};
    globalThis.cancelAnimationFrame=id=>raf.delete(id);
    const flush=()=>{for(const [id,f] of [...raf]){raf.delete(id);f(0);}};
    const event=(type,detail)=>({type,detail});
    await import('../visual-view.mjs?fixture');
    const plan=motionPlan('R',82,45);
    doc.dispatchEvent(event('m6:visual-live',{link:'disconnected',mode:'motion',planned:plan}));flush();
    assert.equal($('live-vis-preview').disabled,false);
    $('live-vis-preview').click();flush();
    assert.equal($('live-vis-source').textContent,'Simulation only');
    assert.match($('live-vis-heading').textContent,/^-90\./);
    $('live-vis-reset').click();flush();
    assert.equal($('live-vis-heading').textContent,'—');
    doc.dispatchEvent(event('m6:visual-live',{link:'verified',mode:'motion',planned:plan,status:{action:'idle'}}));flush();
    assert.equal($('live-vis-preview').disabled,true);assert.equal($('live-vis-source').textContent,'No live pose');
    $('align-demo-play').click();assert.equal($('align-demo-heading').textContent,'0.0°');
    assert.equal($('align-demo-range').textContent,'50.0 mm');
    $('align-demo-reset').click();assert.equal($('align-demo-heading').textContent,'8.0°');
    $('align-demo-next').click();assert.equal($('align-stage-label').textContent,'Scan +20°');
    doc.dispatchEvent(event('m6:visual-manual',{state:'capturing',rawL:5060,rawR:5027,scales:[19.6422,19.5134],marks:1}));
    assert.match($('manual-viz-status').textContent,/1 \/ 10 independently marked/);
    doc.dispatchEvent(event('m6:visual-rehearsal',{data:rehearse('loop',82,82,182),progress:2.5,sample:sampleRehearsal}));
});
