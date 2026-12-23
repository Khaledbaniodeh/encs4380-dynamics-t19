import {test} from 'node:test';import assert from 'node:assert/strict';import {parse,keys,defaults,validate,status,streak,metrics,csv,profile} from '../model.mjs';
test('version and PWM above 127',()=>{assert.equal(parse('M5H,1,1,PCNT-TOF').ready,true);assert.equal(parse('H,1,WALLE,1,1,1'),null);let vals=keys.map(k=>k==='reason'?'target':k==='pwmL'?180:0);assert.equal(parse('M5T,'+vals.join(',')).pwmL,180);vals[keys.indexOf('pwmL')]=181;assert.equal(parse('M5T,'+vals.join(',')),null);assert.equal(parse('M5T,0'),null);});
test('config and short profile',()=>{assert.doesNotThrow(()=>validate({...defaults,pwm:180,maxPWM:180}));assert.throws(()=>validate({...defaults,pwm:181}));assert.throws(()=>validate({...defaults,signL:0}));assert.equal(profile({...defaults,target:180},180),0);assert(profile({...defaults,target:180},90)<defaults.cruise);});
const series={id:2,target:910,tolerance:10},run={source:'hardware',section:'Final Acceptance',series:2,config:{...defaults,mode:5},stop:'target',data:[{running:1},{running:0}],physical:{distance:905,centre:'yes',contact:'no'}};
test('acceptance requires physical live completed evidence and resets streak',()=>{assert.equal(status(run,series),'PASS');assert.equal(streak([run,run,run],series),3);assert.notEqual(status({...run,source:'simulation'},series),'PASS');assert.notEqual(status({...run,stop:'manual-stop'},series),'PASS');assert.notEqual(status({...run,data:[]},series),'PASS');assert.notEqual(status({...run,physical:{...run.physical,distance:null}},series),'PASS');assert.equal(streak([run,run,{...run,source:'simulation'},run],series),1);assert.equal(streak([run],{...series,id:3}),0);});
test('CSV quoting and metrics',()=>{assert.equal(csv([{x:'a,b',y:'"'}]),'"x","y"\r\n"a,b",""""');assert.equal(metrics({data:[{error:2,elapsed:10,deg:1,y:1}],physical:{distance:905},config:defaults}).rms,2);});

import {readFileSync} from 'node:fs';
import {SafetySession,SENSOR_MAP,MAPPING,validPair} from '../safety.mjs';
test('XSHUT wiring matches logical L/F/R addresses, no unrelated pin changes',()=>{
 const sketch=readFileSync(new URL('../firmware/walle_m5/walle_m5.ino',import.meta.url),'utf8');
 assert.match(sketch,/XSHUT\[\]=\{23,14,13\}, ADDRESS\[\]=\{0x30,0x32,0x34\}/);
 assert.match(sketch,/STBY=19, IN1\[\]=\{5,15\}, IN2\[\]=\{25,27\}, PWM\[\]=\{26,18\}/);
 assert.match(sketch,/Wire.begin\(21,22\)/);
 assert.deepEqual(Object.values(SENSOR_MAP).map(s=>[s.gpio,s.address]),[[23,'0x30'],[14,'0x32'],[13,'0x34']]);assert.equal(MAPPING,'L23-F14-R13');
 assert.match(sketch,/control.step\(cfg,pose,fresh\(readings\[0\],now\),fresh\(readings\[2\],now\),dt\)/);
});
test('safety session persists on normal completions and resets on every physical transition',()=>{
 const s=new SafetySession();s.connection('hardware');s.setSetup('lifted');s.confirm(true,true);
 assert(s.permits('lifted',true));assert(!s.permits('floor',true));s.stopped('manual-complete');assert(s.confirmed);
 s.setSetup('lifted');assert(s.confirmed);s.setSetup('floor');assert(!s.confirmed);s.confirm(true,true);s.stopped('target');assert(s.permits('floor',true));
 for(const fault of ['manual-stop','heartbeat','loop-stall','timeout','front-obstacle','encoder-direction']){s.confirm(true,true);s.stopped(fault);assert(!s.confirmed);}
 s.confirm(true,true);assert(!s.permits('floor',false));s.reset('stale');assert(!s.confirmed);s.confirm(true,true);s.confirm(false,true);assert(!s.confirmed);
 s.confirm(true,true);s.connection('hardware');assert(!s.confirmed);assert.equal(s.setup,'');s.connection('simulation');assert(s.permits('floor',false));s.connection('disconnected');assert(!s.permits('floor',true));assert(!new SafetySession().confirmed);
});
test('calibration only counts independent fresh positive ready side readings',()=>{
 const f={readyL:1,readyR:1,left:35,right:37,ageL:100,ageR:50,countL:10,countR:10};assert(validPair(f,null,250));assert(!validPair(f,f,250));assert(!validPair({...f,countR:11},f,250));assert(validPair({...f,countL:11,countR:11},f,250));for(const field of ['left','right','readyL','readyR'])assert(!validPair({...f,[field]:-1},null,250));assert(!validPair({...f,ageL:300},null,250));
});
