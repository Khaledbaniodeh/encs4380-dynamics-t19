import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_PROFILE, tableCsv } from '../analysis.mjs?v=11';
import { emptyHistory, endAngle, follow, framesOf, pickRows, poolRows, readingsOf, readLabFile } from '../m4/data.mjs?v=11';
import { frameAt, moments } from '../m4/replay.mjs?v=11';
import { calibration, collect, render } from '../m4/report.mjs?v=11';

const profile = { ...EMPTY_PROFILE, ticks: [20, 20], cpr: [2700, 2700], signs: [1, -1], track: 82, diameter: 43 };
const csv = rows => tableCsv(Object.keys(rows[0]), rows);
// Wheel travel in mm at every 100 ms, as the counts the robot would send.
const reading = (i, left, right, pwm = 120) => ({ source: 'live', run: 1, request_pwm: 120, time_ms: 1000 + i * 100, irq_left: 5000 + left * 20, irq_right: -7000 - right * 20, pcnt_left: 5000 + left * 20, pcnt_right: -7000 - right * 20, pwm_left: pwm, pwm_right: pwm });
const swerve = [[0, 0], [40, 46], [90, 100], [140, 152], [180, 180], [180, 180]].map(([l, r], i, all) => reading(i, l, r, i < all.length - 2 ? 120 : 0));
const push = (id, left, valid = true) => ({ id, source: 'live', reference: 1000, wheel: 'Both', irq_left: left, irq_right: -left, pcnt_left: left, pcnt_right: -left, left: left / 1000, right: left / 1000, valid, reason: valid ? '' : 'Slipped' });
const cell = (trial, measured) => ({ trial, source: 'live', method: 'adapter', target: 180, measured, irq_left: 3600, irq_right: -3600, encoder_left_mm: 180, encoder_right_mm: 181, encoderStop: true, reason: 'encoder-stop', signedError: measured - 180, absoluteError: Math.abs(measured - 180), pass: true, streak: trial });
const motor = (run, pwm, extra = {}) => ({ run, mode: 'manual', source: 'live', motor_mask: 3, direction: 1, requested_pwm: pwm, applied_left: pwm, applied_right: pwm, elapsed_ms: 3000, status: 'elapsed', complete: true, mean_left_rpm: null, mean_right_rpm: null, mean_left_mm_s: null, mean_right_mm_s: null, mean_left_cps: pwm * 30, mean_right_cps: pwm * 33, left_moved: true, right_moved: true, irq_left: 9000, irq_right: -9900, pcnt_left: 9004, pcnt_right: -9900, ...extra });

test('the path shows a swerve that ends straight', () => {
  const walk = follow(swerve, profile);
  assert.ok(Math.abs(walk.end.deg) < 1e-9, 'both wheels covered the same distance, so the robot faces forward again');
  assert.ok(walk.peak.deg > 8 && walk.peak.deg < 9, 'the right wheel led by 12 mm, which turns the robot left');
  assert.ok(walk.end.y > 10 && Math.abs(walk.end.center - 180) < 1e-9);
});
test('counter wrap does not break the path', () => {
  const wrapped = swerve.map(r => ({ ...r, irq_left: (r.irq_left + 2147483000) | 0 }));
  assert.ok(Math.abs(follow(wrapped, profile).end.center - 180) < 1e-9);
});
test('saved files open by their columns, keep their name and refuse damaged values', () => {
  const [ticks] = readLabFile('a.csv', csv([push(1, 19600), push(2, 19700)]));
  assert.equal(ticks.kind, 'ticks'); assert.equal(ticks.rows[1].file, 'a.csv');
  assert.equal(readLabFile('b.csv', csv([motor(1, 90)]))[0].kind, 'motor');
  assert.equal(readLabFile('c.csv', csv([cell(1, 179)]))[0].kind, 'distance');
  assert.equal(readLabFile('p.json', JSON.stringify(profile))[0].kind, 'profile', 'cpr and ticks in the numbers file are not trials');
  const bundle = readLabFile('all.json', JSON.stringify({ profile, ...emptyHistory(), ticks: [push(1, 19600)] }));
  assert.deepEqual(bundle.map(f => f.kind), ['ticks', 'profile']);
  assert.throws(() => readLabFile('x.csv', 'a,b,c,d,e\n1,2,3,4,5'), /not a file from the M4 lab/);
  assert.throws(() => readLabFile('x.csv', csv([cell(1, 179)]).replace('179', '"<b>"')), /damaged/);
});
test('averages use one set of trials, plots may join files, and simulation never mixes with the robot', () => {
  const file = { id: 3, name: 'a.csv', kind: 'ticks', rows: [push(1, 19600)] }, history = emptyHistory(); history.ticks.push(push(1, 30000));
  history.motor.push(motor(1, 90, { source: 'synthetic' })); const runs = { id: 4, name: 'm.csv', kind: 'motor', rows: [motor(1, 120)] }, data = { history, files: [file, runs], view: { ticks: 3 } };
  assert.deepEqual(pickRows(data, 'ticks').map(r => r.irq_left), [19600]);
  assert.equal(poolRows(data, 'motor').length, 2); assert.deepEqual(pickRows(data, 'motor').map(r => r.source), ['live']);
});
test('readings from another file are not replayed as this run', () => {
  const rows = [0, 1, 2, 3].map(i => reading(i, i * 100, i * 100)), files = [{ id: 1, kind: 'raw', name: 'raw.csv', rows }];
  const run = motor(1, 120, { file: 'm.csv', irq_left: 6000, irq_right: -6000 });
  assert.equal(readingsOf(run, { history: emptyHistory(), files }).length, 4);
  assert.equal(readingsOf({ ...run, irq_left: 13000 }, { history: emptyHistory(), files }).length, 0);
});
test('the replay marks the largest angle and the stop, and never shows the future', () => {
  const frames = framesOf(swerve, profile), walk = follow(swerve, profile), list = moments('cell', frames, walk, 'encoder-stop');
  assert.match(list[0].label, /Largest angle, .* left/); assert.equal(list.at(-1).label, 'Stopped by the encoders'); assert.equal(list.at(-1).bad, false);
  assert.equal(frameAt(frames, 199), 1); assert.equal(frameAt(frames, 200), 2);
});
test('older trials get their end angle from the wheel distances', () => assert.ok(Math.abs(endAngle(cell(1, 180), 82) - .699) < .001));

test('the report shows robot data only and says what is missing', () => {
  const history = emptyHistory(); history.motor.push(motor(1, 90, { source: 'synthetic', mean_left_cps: 77777 }));
  const empty = collect({ history, profile: EMPTY_PROFILE }); assert.equal(empty.needs.filter(e => e.done).length, 0); assert.equal(empty.speed.length, 0);
  const page = render(empty); assert.match(page, /Not recorded yet/); assert.doesNotMatch(page, /77777|NaN|undefined|null/);
  const practice = collect({ history, profile }, { practice: true }); assert.equal(practice.speed.length, 1); assert.doesNotMatch(render(practice), /<b class="ok">Done/);
});
test('a full set of files completes the report and rejected pushes stay out of the average', () => {
  const files = [{ id: 1, kind: 'ticks', name: 't.csv', rows: [19500, 19600, 19700, 19600, 19600].map((v, i) => push(i + 1, v)).concat(push(6, 5000, false)) }, { id: 2, kind: 'distance', name: 'd.csv', rows: [1, 2, 3, 4, 5].map(i => cell(i, 178)) }, { id: 3, kind: 'motor', name: 'm.csv', rows: [65, 90, 120, 180].map((p, i) => motor(i + 1, p)) }];
  const d = collect({ history: emptyHistory(), files, profile }), done = d.needs.filter(e => e.done).map(e => e.section);
  assert.deepEqual(done, ['counters', 'calibration', 'motors', 'distance']); assert.equal(calibration(d).ticks[0].mean, 19.6);
  const page = render(d); assert.match(page, /Passed: five runs in a row/); assert.match(page, /1 more push was rejected/); assert.match(page, /right wheel is 10\.0% faster/); assert.doesNotMatch(page, /NaN|undefined/);
});
test('text from a file cannot add HTML to the report', () => {
  const files = [{ id: 1, kind: 'ticks', name: '<img src=x>.csv', rows: [{ ...push(1, 19600, false), reason: '<script>1</script>' }, push(2, 19600)] }];
  assert.doesNotMatch(render(collect({ history: emptyHistory(), files, profile })), /<img|<script/);
});
