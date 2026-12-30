import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Report dashboard mounts, displays empty and recorded states, and clears stale results on invalid log',async()=>{
    await import('../physical.mjs?v=4');
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const elements=new Map();
    class El{
        constructor(){Object.assign(this,{hidden:false,disabled:false,textContent:'',value:'',children:[],handlers:new Map(),style:{},classList:{toggle(){}}});}
        set id(v){elements.set(v,this);}
        append(...xs){this.children.push(...xs);}
        replaceChildren(...xs){this.children=xs;}
        setAttribute(){}
        insertAdjacentHTML(_,source){register(source);}
        insertRow(){const row=new El();this.append(row);return row;}
        insertCell(){const cell=new El();this.append(cell);return cell;}
        addEventListener(t,f){const a=this.handlers.get(t)||[];a.push(f);this.handlers.set(t,a);}
        dispatchEvent(e){for(const f of this.handlers.get(e.type)||[])f(e);}
        click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
        scrollIntoView(){} focus(){}
    }
    const register=source=>{for(const m of source.matchAll(/\bid="([^"]+)"/g)){const el=new El();el.id=m[1];}};
    register(html);
    const $=id=>elements.get(id);
    elements.set('m6-physical',new El());
    elements.set('m6-rehearsal',new El());
    elements.set('basic-moves',new El());
    $('m6-pips').append(new El(),new El(),new El());
    const chips=[new El(),new El(),new El()];
    globalThis.document=new El();document.getElementById=$;document.createElement=()=>new El();
    document.querySelectorAll=()=>chips;document.body=new El();
    globalThis.window=new El();window.scrollTo=()=>{};
    let print=0;window.print=()=>print++;
    let log='[]';globalThis.localStorage={getItem:()=>log};
    // Suppress physical panel's independent auto-mount here; exercise the report itself.
    await import('../dashboard.mjs?v=8');
    $('report-history-select').value='eight';
    $('tab-m6-report').click();
    assert.equal($('report-criteria').textContent,'0 / 3');
    assert.equal($('report-checklist').children.length,5);
    assert.match($('report-history-rows').children[0].textContent,/No saved physical attempts/);
    assert.equal($('report-csv').disabled,true);assert.equal($('report-md').disabled,false);
    $('report-print').click();assert.equal(print,1);
    log=JSON.stringify([
        {id:'one',source:'manual-physical',test:'eight',recordedAt:'2026-01-01T00:00:00Z',
            completed:true,data:{turns:8,headingError:2},evidence:'TEST FIXTURE ONLY'},
        {id:'two',source:'manual-physical',test:'eight',recordedAt:'2026-01-02T00:00:00Z',
            completed:true,data:{turns:8,headingError:6},evidence:'TEST FIXTURE ONLY'}
    ]);
    document.dispatchEvent(new Event('m6:physical-change'));
    assert.equal($('report-criteria').textContent,'0 / 3');
    assert.equal($('report-coverage').textContent,'1 / 5 experiments logged');
    assert.equal($('report-history-rows').children.length,2);
    assert.equal($('report-evidence-table').children.length,2);
    assert.equal($('report-csv').disabled,false);
    assert.equal($('report-history-rows').children[1].children[2].textContent,'Criterion not met');
    $('report-history-select').value='loop';$('report-history-select').dispatchEvent(new Event('change'));
    assert.match($('report-history-rows').children[0].textContent,/No saved physical attempts/);
    log='invalid';
    document.dispatchEvent(new Event('m6:physical-change'));
    assert.equal($('report-criteria').textContent,'—');
    assert.equal($('report-history-rows').children.length,0);
    assert.equal($('report-md').disabled,true);
    $('report-print').click();assert.equal(print,1);
});
