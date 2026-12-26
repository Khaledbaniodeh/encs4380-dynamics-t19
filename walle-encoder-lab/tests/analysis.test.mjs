import assert from 'node:assert/strict';
import test from 'node:test';
import { advancePose, calibrateTrials, delta32, difference, distanceTrial, elapsed32, EMPTY_PROFILE,
  ORIGIN, parseWaveCsv, profileFrom, pwmLevels, quadratureStep, tableCsv, waveCsv, waveform, wheelSpeed } from '../analysis.mjs';
import { LabSerial, parseLine } from '../serial.mjs';

function signal(sequence, extra = {}) {
  return { initial: 0, duration: 1500, mask: 1, dropped: 0, source: 'synthetic',
    events: sequence.map((state, i) => [(i+1)*100, state]), ...extra };
}
test('signed x4 decoding and waveform timing in both directions', () => {
  const a = waveform(signal([1,3,2,0,1,3,2,0,1,3,2,0]));
  assert.equal(a.wheels[0].net, 12);
  assert.equal(a.wheels[0].phase, 90);
  assert.equal(a.traces[0].period, 400);
  assert.equal(a.traces[0].high, 200);
  assert.equal(a.traces[0].duty, 50);
  assert.equal(a.traces[0].hz, 2500);
  assert.deepEqual(a.traces[0].points.slice(0, 3), [[0,0],[100,1],[300,0]]);
  const b = waveform(signal([2,3,1,0,2,3,1,0,2,3,1,0]));
  assert.equal(b.wheels[0].net, -12);
  assert.equal(b.wheels[0].phase, 90);
  assert.equal(quadratureStep(0,3), 2);
});
test('duty stays within a cycle when the wheel changes speed', () => {
  // A long first high, then quick cycles, then a long high that never completes its cycle.
  const events = [[100,1],[1100,0],[1200,1],[1250,0],[1300,1],[9300,0]];
  const a = waveform(signal([], { duration: 9400, events })).traces[0];
  assert.equal(a.duty, 100 * (1000 + 50) / 1200);
  assert.ok(a.duty <= 100);
});
test('invalid transitions, zero-time events, masking and overflow prefix', () => {
  const c = signal([], { mask: 2, dropped: 140, events: [[0,12],[100,4]] });
  const model = waveform(c);
  assert.deepEqual(model.traces.map(t => t.name), ['Right A','Right B']);
  assert.equal(model.wheels[1].invalid, 1);
  assert.deepEqual(model.traces[1].points.at(-1), [100,0]);
  assert.deepEqual(parseWaveCsv(waveCsv(c)), c);
  assert.throws(() => parseWaveCsv(waveCsv(c).replace('edge,100', 'edge,1600')));
  const tooMany = { ...c, events: Array.from({ length: 4097 }, () => [0, 12]) };
  assert.throws(() => parseWaveCsv(waveCsv(tooMany)));
  assert.equal(parseWaveCsv(waveCsv({ ...c, source: 'live' })).source,'imported');
});
test('calibration retains exclusions; profile rejects incompatible convention', () => {
  const result = calibrateTrials([{valid:true,id:1,x:2},{valid:true,id:2,x:4},{valid:false,id:3,x:200}], 'x');
  assert.equal(result.n, 2);
  assert.equal(result.mean, 3);
  assert.ok(Math.abs(result.sd-Math.sqrt(2)) < 1e-10);
  assert.deepEqual(profileFrom(JSON.parse(JSON.stringify(EMPTY_PROFILE))), EMPTY_PROFILE);
  assert.throws(() => profileFrom({...EMPTY_PROFILE, convention:'arduino-x2'}));
  assert.throws(() => profileFrom({...EMPTY_PROFILE, ticks:[0,2]}));
});
test('RPM, mm/s, duty levels, signed difference and wrap', () => {
  assert.deepEqual(wheelSpeed(10,.1,600,5,-1), {cps:-100, rpm:-10, mm_s:-20});
  assert.deepEqual(wheelSpeed(10,.1,null,null), {cps:100, rpm:null, mm_s:null});
  assert.deepEqual(difference(-97,-100), {absolute:3,percent:3});
  assert.equal(difference(4,0).percent,null);
  assert.equal(delta32(-2147483648,2147483647),1);
  assert.equal(elapsed32(1,4294967294),3);
  assert.deepEqual(pwmLevels('20, 120, 127'),[20,120,127]);
  assert.throws(() => pwmLevels('20,256'));
});
test('differential drive straight, spin and exact arc', () => {
  const straight = advancePose(ORIGIN,20,20,50,2);
  assert.equal(straight.x,20);
  assert.equal(straight.y,0);
  assert.equal(straight.v,10);
  const spin = advancePose(ORIGIN,-25,25,50,2);
  assert.equal(spin.heading,1);
  assert.equal(spin.x,0);
  assert.equal(spin.omega,.5);
  const arc = advancePose(ORIGIN, 0, 50*Math.PI/2, 50, 1);
  assert.ok(Math.abs(arc.x-25) < 1e-10);
  assert.ok(Math.abs(arc.y-25) < 1e-10);
});
test('physical ruler acceptance, consecutive trial reset and custom targets', () => {
  const entries = [];
  const trial = (measured, overrides) => {
    const result = distanceTrial(entries, { measured, target:180, encoderStop:true, source:'live', ...overrides });
    entries.push(result);
    return result;
  };
  assert.equal(trial(175).streak,1);
  assert.equal(trial(185.01).streak,0);
  for (let i=1; i<=5; i++) assert.equal(trial(181).streak,i);
  assert.equal(trial(180,{encoderStop:false}).streak,0);
  assert.equal(trial(180,{source:'synthetic'}).pass,false);
  assert.equal(trial(200,{target:200}).streak,0);
  assert.throws(() => trial(''));
});
test('strict serial and CSV field safety', () => {
  assert.deepEqual(parseLine('H,1,WALLE,1,1,0').fields,[1,'WALLE',1,1,0]);
  assert.equal(parseLine('H,1,UNO,1,1,0'),null);
  assert.equal(parseLine('T,1,2,-3,4,5,6,7,8,0,127,1250').fields[2],-3);
  for (const pwm of [127, 128, 130, 180, 255]) {
    assert.deepEqual(parseLine(`A,7,RUN,${pwm},0`).fields,[7,'RUN',pwm,0]);
    assert.deepEqual(parseLine(`T,1,2,-3,4,5,6,7,8,${pwm},${pwm},1250`).fields.slice(8,10),[pwm,pwm]);
  }
  for (const bad of ['toString,1','E,10,16','E,,1','T,1,2,3','A,7,RUN,256,0',
    'T,1,2,-3,4,5,6,7,8,256,0,1250','R,1,elapsed,Infinity,0,0,0,0']) {
    assert.equal(parseLine(bad),null);
  }
  assert.equal(tableCsv(['range','note'], [{ range:-2,note:'=1+1' }]), 'range,note\n-2,"\'=1+1"\n');
});
test('acknowledgement timeout, malformed replies and explicit USB loss', async () => {
  let input;
  const tx = [];
  const port = {
    readable: new ReadableStream({start(controller) { input=controller; }}),
    writable: new WritableStream({write(data) {
      const text = new TextDecoder().decode(data);
      tx.push(text);
      if (text.startsWith('HELLO')) {
        input.enqueue(new TextEncoder().encode('boot log\nH,1,WALLE,1,'));
        input.enqueue(new TextEncoder().encode('1,0\n'));
      }
    }}),
    async open(config) { assert.equal(config.baudRate,115200); },
    async close() {},
  };
  const frames = [];
  let loss;
  const lost = new Promise(resolve => { loss=resolve; });
  const serial = new LabSerial({requestPort: async () => port}, {onFrame:f=>frames.push(f),onLoss:loss});
  assert.deepEqual(await serial.open(),{ready:true,distance:false,maxPwm:180});
  assert.ok(tx.every(text => /^(HELLO|PING) /.test(text)));
  await assert.rejects(serial.request('RESET'), /No acknowledgement/);
  input.close();
  assert.match(await lost,/lost/);
  assert.equal(frames.length,0);
});
