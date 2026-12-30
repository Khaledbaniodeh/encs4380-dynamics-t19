import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, reportHistory, reportMarkdown } from '../report-state.mjs';
import { readFileSync } from 'node:fs';
const fixture=(id,test,data,overrides={})=>({id,test,data,source:'manual-physical',completed:true,evidence:'TEST FIXTURE ONLY',
    recordedAt:'2026-01-01T00:00:00Z',...overrides});
test('Empty physical report remains unverified with all five tasks outstanding and no chart values',()=>{
    const m=buildReport([]);
    assert.equal(m.tasks.length,5);assert.equal(m.covered,0);assert.equal(m.satisfied,0);assert.equal(m.summary.met,0);
    for(const task of m.tasks){assert.equal(task.status,'Not tested');assert.deepEqual(reportHistory(m,task.test).entries,[]);}
    const md=reportMarkdown(m,'2026-01-01T00:00:00Z');
    assert.match(md,/No physical attempts recorded/);assert.match(md,/0 \/ 3/);
});
test('Latest failure overrides earlier successful result; calibration and alignment do not add acceptance passes',()=>{
    const m=buildReport([
        fixture('earlier','eight',{turns:8,headingError:1}),
        fixture('later','eight',{turns:8,headingError:-6},{recordedAt:'2026-01-02T00:00:00Z',status:'Criterion met'}),
        fixture('cal','calibration',{spins:10,rawLeft:50600,rawRight:50269,scaleLeft:19.6422,scaleRight:19.5134}),
        fixture('align','alignment',{before:10,after:2}),
        fixture('loop','loop',{dx:12,dy:-16})
    ]);
    assert.equal(m.summary.met,1);assert.equal(m.satisfied,3);assert.equal(m.covered,4);
    assert.equal(m.tasks.find(t=>t.test==='eight').status,'Criterion not met');
    const h=reportHistory(m,'eight');assert.equal(h.limit,5);assert.deepEqual(h.entries.map(e=>e.values),[[1],[6]]);
    assert.deepEqual(reportHistory(m,'alignment').entries[0].values,[10,2]);
    assert.equal(reportHistory(m,'loop').entries[0].values[0],20);
});
test('Incomplete records preserve raw evidence but receive no numeric bar; dead-end contact remains qualitative',()=>{
    const m=buildReport([fixture('i','eight',{turns:8,headingError:0},{completed:false}),fixture('dead','dead',{contact:'unknown',recenter:'yes'})]);
    assert.deepEqual(reportHistory(m,'eight').entries[0].values,[]);
    assert.equal(m.records[0].data.headingError,0);
    assert.deepEqual(reportHistory(m,'dead').entries[0].values,[]);
    assert.equal(m.summary.met,0);
    assert.equal(m.tasks.find(t=>t.test==='dead').status,'Needs review');
});
test('Zero physical measurement is valid; optional context warnings do not change status',()=>{
    const m=buildReport([fixture('zero','loop',{dx:0,dy:0})]);
    assert.deepEqual(reportHistory(m,'loop').entries[0].values,[0]);
    assert.equal(m.summary.met,1);assert.equal(m.missingContext,1);
});
test('Markdown retains all attempts and neutralizes markup and active links in user text',()=>{
    const m=buildReport([fixture('a','eight',{turns:8,headingError:1},{notes:'<script>alert(1)</script> | [link](https://example.test)'}),
        fixture('b','eight',{turns:8,headingError:7},{recordedAt:'2026-01-02T00:00:00Z'})]);
    const md=reportMarkdown(m);
    assert.match(md,/Complete evidence register/);assert.match(md,/Criterion met/);assert.match(md,/Criterion not met/);
    assert.ok(!md.includes('<script>'));assert.ok(!md.includes('[link]('));assert.ok(!md.includes('https://example'));
    assert.match(md,/&#60;script&#62;/);
});
test('Reject synthetic records and unknown experiments; report remains a read-only module',()=>{
    assert.throws(()=>buildReport([fixture('x','loop',{dx:0,dy:0},{source:'simulation'})]));
    assert.throws(()=>reportHistory(buildReport([]),'unsupported'));
    const source=readFileSync(new URL('../report-state.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(source,/localStorage|setItem\(|\.write\(|sendCommand\(/);
});
