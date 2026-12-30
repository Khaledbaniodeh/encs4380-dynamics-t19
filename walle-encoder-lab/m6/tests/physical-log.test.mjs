import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeRecords, backupJson, mergePhysicalBackup, physicalSummary, recordsCsv, rawSummary, readPhysicalRecords, withoutRecord } from '../physical.mjs';

// Test fixtures exist only inside this Node test; no physical browser record is created.
const record=(id,test,data,overrides={})=>({id,recordedAt:'2026-01-01T00:00:00.000Z',test,source:'manual-physical',
    completed:true,data,evidence:'TEST FIXTURE — NOT PHYSICAL EVIDENCE',notes:'test only',trackUsed:82,...overrides});
test('Old physical log format remains readable and computed statuses are derived from raw values',()=>{
    const r=record('fixture-eight','eight',{turns:8,headingError:8},{status:'Criterion met'});
    const normalized=normalizeRecords([r]);
    assert.equal(normalized[0].status,'Criterion not met');
    assert.equal(normalized[0].operator,'');
    assert.equal(physicalSummary(normalized).met,0);
});
test('Latest attempt, including a failed attempt, determines reported progress',()=>{
    const records=normalizeRecords([
        record('first','eight',{turns:8,headingError:2}),
        record('latest','eight',{turns:8,headingError:6},{recordedAt:'2026-01-02T00:00:00.000Z'}),
        record('loop','loop',{dx:3,dy:4}),
        record('dead','dead',{contact:'unknown',recenter:'yes'})
    ]);
    const s=physicalSummary(records);
    assert.equal(s.met,1);assert.equal(s.tested,3);assert.equal(s.counts.eight,2);
    assert.equal(s.latest('eight').status,'Criterion not met');assert.equal(s.latest('dead').status,'Needs review');
});
test('JSON backup round trip is non-destructive and duplicate IDs are not inserted',()=>{
    const a=record('a','eight',{turns:8,headingError:3});
    const b=record('b','loop',{dx:12,dy:16},{operator:'Test operator',firmware:'test build',performedOn:'2026-01-01'});
    const merged=mergePhysicalBackup([a],backupJson([a,b]));
    assert.equal(merged.added,1);assert.equal(merged.records.length,2);
    assert.equal(mergePhysicalBackup(merged.records,backupJson([a,b])).added,0);
    assert.match(rawSummary(merged.records[1]),/Test operator/);
    assert.ok(recordsCsv(merged.records).includes('test build'));
});
test('Synthetic records, inconsistent IDs and invalid backup formats are rejected',()=>{
    const a=record('a','eight',{turns:8,headingError:3});
    assert.throws(()=>normalizeRecords([{...a,source:'simulation'}]));
    assert.throws(()=>normalizeRecords([a,a]));
    assert.throws(()=>normalizeRecords([{...a,evidence:' '}]));
    assert.throws(()=>mergePhysicalBackup([a],backupJson([{...a,data:{turns:8,headingError:10}}])));
    assert.throws(()=>mergePhysicalBackup([a],JSON.stringify({format:'invalid',records:[a]})));
    assert.throws(()=>readPhysicalRecords({getItem:()=>'invalid JSON'}));
});
test('Incomplete attempts retain raw readings without passing any criterion',()=>{
    const a=normalizeRecords([record('a','eight',{turns:4,headingError:null},{completed:false})]);
    assert.equal(a[0].status,'Incomplete');
    assert.equal(a[0].data.turns,4);
    assert.equal(physicalSummary(a).met,0);
});
test('Physical module is loaded once through a single URL',()=>{
    const refs=['../index.html','../app.mjs','../dashboard.mjs'].flatMap(f=>
        [...readFileSync(new URL(f,import.meta.url),'utf8').matchAll(/physical\.mjs\?v=\d+/g)].map(m=>m[0]));
    assert.equal(refs.length,3);assert.equal(new Set(refs).size,1);
});

test('Calibration log persists independently measured angle and ruler width while old records keep exact-turn defaults',()=>{
    const width=81.5,angleError=-12,travel=width*(3600+angleError)*Math.PI/360;
    const data={spins:10,rawLeft:Math.round(travel*19.6422),rawRight:Math.round(travel*19.5134),scaleLeft:19.6422,scaleRight:19.5134,angleError,rulerWidth:82};
    const entry=normalizeRecords([record('corrected','calibration',data)])[0];
    assert.ok(Math.abs(entry.track-width)<.002);assert.equal(entry.actualAngleDeg,3588);
    assert.ok(Math.abs(entry.rulerDifference+.5)<.002);assert.match(rawSummary(entry),/Angle used \(deg\): 3588/);
    assert.equal(mergePhysicalBackup([],backupJson([entry])).records[0].track,entry.track);
    assert.throws(()=>normalizeRecords([record('bad','calibration',{...data,angleError:181})]));
    const legacy=normalizeRecords([record('legacy','calibration',{...data,angleError:undefined,rulerWidth:undefined})])[0];
    assert.equal(legacy.actualAngleDeg,3600);assert.equal(legacy.rulerDifference,null);
});

test('Removing one attempt leaves the others as they were, and an earlier attempt counts again',()=>{
    const good=record('good','eight',{turns:8,headingError:2});
    const wrong=record('wrong','eight',{turns:8,headingError:80},{recordedAt:'2026-01-02T00:00:00.000Z'});
    const loop=record('loop','loop',{dx:3,dy:4});
    const before=normalizeRecords([good,wrong,loop]);
    assert.equal(physicalSummary(before).latest('eight').id,'wrong');
    const after=withoutRecord(before,'wrong');
    assert.deepEqual(after,normalizeRecords([good,loop]));
    assert.equal(physicalSummary(after).latest('eight').id,'good');
    assert.equal(before.length,3,'the given list is not changed');
    assert.throws(()=>withoutRecord(after,'wrong'),/no longer/i);
});
