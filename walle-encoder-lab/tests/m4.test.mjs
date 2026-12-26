import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_PROFILE, waveform } from '../analysis.mjs?v=10';
import { LabSerial } from '../serial.mjs?v=10';
import { captureEdges, SIM_PROFILE, SimulatedRobot, steadySpeed } from '../m4/simulation.mjs?v=10';
import { explainCapture, explainError, explainRun, explainTrial } from '../m4/diagnose.mjs?v=10';
import { evidence } from '../m4/panel.mjs?v=10';
import { countsAt, deadZone, discAngle, dotStrip, levelMeans, pwmPlot, roundSteps } from '../m4/views.mjs?v=10';

const capture = (mask, speeds, extra = {}, options) => {
  const c = { mask, duration: 200000, source: 'synthetic', ...captureEdges(mask, 200, speeds, options), ...extra };
  return [c, waveform(c)];
};
const row = extra => ({ mode: 'manual', source: 'live', status: 'elapsed', complete: true, direction: 1, requested_pwm: 127, applied_left: 127, applied_right: 127, elapsed_ms: 3000,
  left_moved: true, right_moved: true, irq_left: 100, irq_right: -100, pcnt_left: 100, pcnt_right: -100, abs_left: 0, abs_right: 0, pct_left: 0, pct_right: 0, mean_left_mm_s: 100, mean_right_mm_s: 110, ...extra });

test('the simulated encoders lead with A on the left and B on the right when driving forward', () => {
  const [c, wave] = capture(3, [() => 95, () => 95]);
  assert.ok(wave.wheels[0].net > 300 && wave.wheels[1].net < -300);
  assert.equal(wave.wheels[0].invalid + wave.wheels[1].invalid, 0);
  assert.equal(explainCapture(c, wave).level, 'pass');
  const list = countsAt(c);
  assert.deepEqual(list.at(-1).slice(2), [wave.wheels[0].net, wave.wheels[1].net]);
});
test('a capture explains a loose wire, a still wheel and a full memory', () => {
  const [c, wave] = capture(3, [() => 95, () => 95], {}, { loose: true });
  const loose = explainCapture(c, wave);
  assert.match(loose.title, /Left B is silent/);
  assert.match(loose.part, /GPIO 35/);
  assert.equal(explainCapture(...capture(1, [() => 0, () => 0])).title, 'Nothing moved');
  assert.match(explainCapture(...capture(3, [() => 95, () => 95], { dropped: 9 })).title, /memory/);
});
test('the magnet disc turns 15 degrees per count, whichever way the wheel goes', () => {
  assert.equal(discAngle(0, 0, 0), 0);
  assert.equal(discAngle(1, 0, 1), 15);
  assert.equal(discAngle(-1, 0, 2), -15);
  assert.equal(discAngle(24, 0, 0), 360);
});
test('a motor run names the wheel that failed and the wrong sign', () => {
  assert.equal(explainRun(row(), { signs: [1, -1] }).level, 'pass');
  assert.match(explainRun(row(), { signs: [1, 1] }).title, /Right counts backwards/);
  assert.match(explainRun(row({ status: 'no-motion', right_moved: false })).title, /Right wheel did not count/);
  assert.equal(explainRun(row({ status: 'no-motion', mode: 'dead-zone', left_moved: false, right_moved: false })).level, 'pass');
  assert.match(explainRun(row({ abs_left: 40, pct_left: 4 })).title, /counters disagree/);
  assert.equal(explainRun(row({ status: 'user-stop' })).level, 'stopped');
});
test('a trial that slipped points at the calibration, not at the stop', () => {
  const trial = { source: 'live', target: 180, measured: 170, absoluteError: 10, signedError: -10, encoder_left_mm: 180, encoder_right_mm: 181, encoderStop: true, pass: false, streak: 0 };
  const result = explainTrial(trial);
  assert.equal(result.level, 'fail');
  assert.match(result.fix[0], /1 m calibration/);
  assert.equal(explainTrial({ ...trial, measured: 180, absoluteError: 0, signedError: 0, encoderStop: false }).level, 'fail');
});
test('USB problems say where and what to do', () => {
  assert.equal(explainError('Failed to open serial port').where, 'USB port');
  assert.equal(explainError('Capture length must be from 5 to 3000.'), null);
});
test('the dead zone needs a level that stays still below the first one that moves', () => {
  const at = (pwm, moved, extra) => row({ mode: 'dead-zone', applied_left: pwm, applied_right: 0, left_moved: moved, status: moved ? 'elapsed' : 'no-motion', ...extra });
  const found = deadZone([at(10, false), at(20, true)], 0);
  assert.deepEqual([found.still, found.first], [10, 20]);
  assert.equal(deadZone([at(20, true)], 0).still, null);
  assert.equal(deadZone([at(10, false)], 0).first, null);
  assert.equal(deadZone([at(10, true, { status: 'user-stop' })], 0).levels.length, 0);
});
test('the speed plot averages every finished run and stays valid SVG', () => {
  const rows = [row(), row({ mean_left_mm_s: 120 }), row({ applied_left: 60, applied_right: 60, mean_left_mm_s: 40, mean_right_mm_s: 45 })];
  const [left, right] = levelMeans(rows, 'mm/s');
  assert.deepEqual(left.map(p => [p.pwm, p.mean]), [[60, 40], [127, 110]]);
  assert.equal(right[1].list.length, 2);
  for (const svg of [pwmPlot(rows, { unit: 'mm/s' }), pwmPlot([], { unit: 'rpm' }), dotStrip({ lo: -10, hi: 10, unit: 'mm', band: [-5, 5], rows: [{ name: 'Runs', color: '#fff', dots: [{ v: 1, label: 1 }, { v: 1, label: 2 }] }] })]) assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  assert.deepEqual(roundSteps(0, 1000, 10).slice(0, 3), [0, 100, 200]);
});
test('only the real robot and saved numbers complete a milestone step', () => {
  const history = { comparison: [], cpr: [], ticks: [], motor: [row({ source: 'synthetic', requested_pwm: 180, applied_left: 180, applied_right: 180 })], raw: [], odometry: [], distance: [] };
  const empty = evidence({ history, seen: new Set(), saved: EMPTY_PROFILE, streak: 0 });
  assert.ok(empty.every(e => !e.done && e.have === 0));
  history.motor.push(row({ requested_pwm: 180, applied_left: 180, applied_right: 180 }));
  const live = evidence({ history, seen: new Set(['L+']), saved: { ...EMPTY_PROFILE, ticks: [19, 19], cpr: [2774, 2774] }, streak: 5 });
  assert.deepEqual(live.filter(e => e.done).map(e => e.section), ['turns', 'counters', 'calibration', 'distance']);
});
test('the simulated robot answers the real serial class and cuts the motors without a heartbeat', async () => {
  const robot = new SimulatedRobot(), frames = [], serial = new LabSerial(robot, { onFrame: f => frames.push(f), onLoss: () => {} });
  const wait = ms => new Promise(done => setTimeout(done, ms)), result = () => frames.find(f => f.tag === 'R')?.fields;
  assert.deepEqual(await serial.open(), { ready: true, distance: true, maxPwm: 255 });
  await assert.rejects(serial.request('RUN', 100, 100, 300, 1, 1), /not-armed/);
  await serial.request('ARM'); await serial.request('RUN', 100, 100, 300, 1, 1);
  await wait(450);
  assert.equal(result()[1], 'elapsed');
  assert.ok(result()[3] > 0 && result()[4] < 0);
  frames.length = 0; clearInterval(serial.heart);
  await serial.request('ARM'); await serial.request('RUN', 100, 100, 5000, 1, 1);
  await wait(950);
  assert.equal(result()[1], 'heartbeat');
  await serial.close();
  assert.equal(steadySpeed(0, 10), 0);
  assert.equal(SIM_PROFILE.convention, EMPTY_PROFILE.convention);
});
