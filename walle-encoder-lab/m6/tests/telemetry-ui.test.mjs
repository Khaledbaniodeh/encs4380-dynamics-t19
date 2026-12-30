import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountTelemetry} from '../telemetry-view.mjs?v=3';
import {createDiagnosticFile} from '../diagnostic-archive.mjs?v=1';
import {motionPlan} from '../motion-transport.mjs?v=3';
test('diagnostic UI switches source and plots, scrubs example, then captures actual frames without transport',async()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    class El{
        constructor(){Object.assign(this,{hidden:false,disabled:false,checked:false,textContent:'',value:'',width:640,height:265,children:[],handlers:new Map(),classList:{toggle(){}},style:{setProperty(){}}});}
        append(...xs){this.children.push(...xs);}
        replaceChildren(...xs){this.children=xs;}
        setAttribute(){}
        addEventListener(t,f){const a=this.handlers.get(t)||[];a.push(f);this.handlers.set(t,a);}
        dispatchEvent(e){for(const f of this.handlers.get(e.type)||[])f(e);}
        click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
        getContext(){return new Proxy({}, {get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>(o[k]=v,true)});}
        scrollIntoView(){} focus(){}
    }
    const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new El()]));
    const $=id=>elements.get(id);$('diag-window').value='30';
    globalThis.document=new El();document.getElementById=$;document.createElement=()=>new El();
    globalThis.MutationObserver=class{observe(){}};
    let clock=0,seq=0;const raf=new Map();
    globalThis.requestAnimationFrame=f=>{raf.set(++seq,f);return seq;};
    const flush=(ms=100)=>{clock+=ms;for(const [id,f] of [...raf]){raf.delete(id);f(clock);}};
    const emit=(type,detail)=>document.dispatchEvent({type,detail});
    const {history,paint,loadFile}=mountTelemetry({watch:false,clock:()=>clock});
    flush();assert.equal($('diag-source-badge').textContent,'No current samples');assert.equal($('diag-export').disabled,true);
    $('diag-source-example').click();assert.equal($('diag-source-badge').textContent,'Synthetic example');
    assert.equal($('diag-samples').textContent,41);assert.equal($('diag-export').disabled,true);
    $('diag-group-steering').click();assert.match($('diag-chart-title-0').textContent,/heading/);
    $('diag-cursor').value='0';$('diag-cursor').dispatchEvent(new Event('input'));assert.equal($('diag-heading').textContent,'0');
    $('diag-cursor').value='40';$('diag-cursor').dispatchEvent(new Event('input'));assert.match($('diag-heading').textContent,/^-90/);
    const plan=motionPlan('R',82,45),base={ms:100,left:0,right:0,encoderOK:true,ranges:[100,150,-1],adc:2048,id:0,active:false,armed:true,phase:0,pwmL:0,pwmR:0};
    emit('m6:visual-live',{link:'connecting',mode:'motion',frame:null,status:null});flush();
    assert.equal($('diag-source-example').disabled,true);assert.equal($('diag-source-badge').textContent,'No current samples');
    emit('m6:visual-live',{link:'verified',mode:'motion',frame:base,status:{action:'starting',runId:1,plan}});flush();
    assert.equal(history.run.state,'capturing');assert.equal($('diag-export').disabled,true);
    emit('m6:visual-live',{link:'verified',mode:'motion',frame:{...base,ms:200,left:1265,right:1257,id:1,active:true,armed:false,phase:1,pwmL:45,pwmR:-45},status:{action:'running',runId:1,plan}});flush();
    assert.match($('diag-heading').textContent,/^-90/);assert.equal($('diag-tof-r').textContent,'—');
    emit('m6:visual-terminal',{id:1,reason:'encoder-target',valid:true,left:1265,right:1257});flush();
    assert.equal($('diag-export').disabled,false);assert.match($('diag-source-note').textContent,/Board terminal: encoder-target/);
    emit('m6:visual-live',{link:'disconnected',mode:'motion',frame:null,status:null});flush();
    assert.equal($('diag-board-state').textContent,'Disconnected');assert.equal($('diag-source-badge').textContent,'Archived diagnostic');
    $('diag-source-recent').click();assert.equal($('diag-heading').textContent,'—');assert.equal($('diag-export').disabled,true);
    assert.equal($('diag-save-trace').disabled,false);
    const fixture=createDiagnosticFile(history.run);
    await loadFile('a',{size:fixture.length,name:'fixture-a.json',text:async()=>fixture});
    assert.equal($('diag-source-badge').textContent,'Imported diagnostic · file review');
    assert.equal($('diag-export').disabled,true);
    await loadFile('b',{size:fixture.length,name:'fixture-b.json',text:async()=>fixture});
    assert.equal($('diag-compare-table').hidden,false);
    assert.ok($('diag-compare-body').children.length>10);
    await loadFile('b',{size:1,name:'bad.json',text:async()=>'{'});assert.match($('diag-archive-message').textContent,/Previous files were kept/);
    $('diag-clear-b').click();assert.equal($('diag-compare-table').hidden,true);
    assert.equal($('diag-source-badge').textContent,'Imported diagnostic · file review');
    $('diag-clear-a').click();assert.equal($('diag-source-opened').disabled,true);
    assert.equal($('diag-source-badge').textContent,'No current samples');
    paint();
});
test('diagnostic module uses existing view events and no serial writers or physical storage',()=>{
    const view=readFileSync(new URL('../telemetry-view.mjs',import.meta.url),'utf8');
    assert.match(view,/m6:visual-live/);assert.match(view,/m6:visual-terminal/);
    assert.doesNotMatch(view,/navigator\.serial|\.write\(|\.arm\(|\.execute\(|localStorage|sessionStorage/);
});
