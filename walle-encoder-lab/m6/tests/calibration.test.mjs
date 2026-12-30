import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateTrackWidth, syntheticCounts, SCALE_L, SCALE_R, DEMO_TRACK, FULL_SPINS} from '../calibration.mjs';

test('Synthetic ten-spin counts recover the illustrative effective width', () => {
    const counts = syntheticCounts(FULL_SPINS);
    const result = calculateTrackWidth(counts.rawLeft,counts.rawRight,SCALE_L,SCALE_R);
    assert.ok(counts.rawLeft>0 && counts.rawRight>0);
    assert.ok(result.leftDistance>0 && result.rightDistance<0);
    assert.ok(Math.abs(result.trackWidth-DEMO_TRACK)<0.002);
    assert.equal(result.difference,result.trackWidth-82);
});
test('Counter-clockwise geometry has the same positive track width', () => {
    const counts=syntheticCounts(FULL_SPINS,-1);
    const result=calculateTrackWidth(counts.rawLeft,counts.rawRight,SCALE_L,SCALE_R);
    assert.ok(result.leftDistance<0 && result.rightDistance>0);
    assert.ok(Math.abs(result.trackWidth-DEMO_TRACK)<0.002);
});
test('Invalid calibration readings and synthetic rotation inputs are rejected', () => {
    for(const args of [[0,1,19,19],[1,-1,19,19],[1.2,2,19,19],[NaN,2,19,19],[1,2,0,19],[1,2,19,Infinity],[1,2,Number.MIN_VALUE,19]]) {
        assert.throws(()=>calculateTrackWidth(...args));
    }
    for(const turns of [-1,11,NaN]) assert.throws(()=>syntheticCounts(turns));
});
test('Synthetic counts start at zero and grow during illustration', () => {
    assert.deepEqual(syntheticCounts(0),{rawLeft:0,rawRight:0});
    assert.ok(syntheticCounts(3).rawLeft<syntheticCounts(10).rawLeft);
    assert.ok(syntheticCounts(3).rawRight<syntheticCounts(10).rawRight);
});
test('Basic Moves uses one canonical module URL in app, preload and rehearsal', () => {
    const files=['../app.mjs','../index.html','../acceptance.mjs'];
    const refs=files.flatMap(f=>[...readFileSync(new URL(f,import.meta.url),'utf8').matchAll(/moves\.mjs\?v=\d+/g)].map(m=>m[0]));
    assert.equal(refs.length,3);
    assert.equal(new Set(refs).size,1);
});

test('Independently measured angle deviation recovers effective track and compares ruler width',()=>{
    for(const angleError of [-12,17]){
        const actual=3600+angleError, expected=81.5, distance=expected*actual*Math.PI/360;
        const left=Math.round(distance*SCALE_L),right=Math.round(distance*SCALE_R);
        const r=calculateTrackWidth(left,right,SCALE_L,SCALE_R,angleError,82);
        assert.ok(Math.abs(r.trackWidth-expected)<.002);
        assert.equal(r.actualAngleDeg,actual);assert.ok(Math.abs(r.rulerDifference+.5)<.002);
        const opposite=calculateTrackWidth(-left,-right,SCALE_L,SCALE_R,angleError,82);
        assert.equal(opposite.trackWidth,r.trackWidth);
    }
    assert.throws(()=>calculateTrackWidth(1,2,19,19,181,82));
    assert.throws(()=>calculateTrackWidth(1,2,19,19,0,0));
});
