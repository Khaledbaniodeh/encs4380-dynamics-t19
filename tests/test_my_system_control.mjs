import test from 'node:test';
import assert from 'node:assert/strict';
import { controlSettings, controlCommands, parseControl, readControlMetadata } from '../js/my_system_control.mjs';
const values = { cap: '127', duration: '30', cpr: '138.5', duty: '65', target: '100', kp: '.5', ki: '1' };
test('manual PWM uses raw duty, and exactly 127 can be applied under a 127 cap', () => {
  const first = controlSettings(values, 'manual');
  assert.equal(first.duty, 65);
  assert.deepEqual(controlCommands(first), [['l127', '# OK l'], ['d30000', '# DURATION 30000'], ['n138.5', '# OK n'], ['p65', '# PWM 65']]);
  assert.equal(controlSettings({ ...values, duty: '127' }, 'manual').duty, 127);
  assert.throws(() => controlSettings({ ...values, duty: '128' }, 'manual'));
});
test('speed parameters are sent in the firmware units without a start command', () => {
  const settings = controlSettings(values, 'rpm');
  assert.equal(settings.target, 100);
  assert.deepEqual(controlCommands(settings).slice(-3), [['k0.5', '# OK k'], ['i1', '# OK i'], ['r100', '# OK r']]);
  assert.ok(!controlCommands(settings).some(([s]) => ['s','m','a'].includes(s)));
});
test('missing calibration, nonfinite values, zero gains and invalid modes are rejected', () => {
  for(const change of [{cpr:''}, {cpr:0}, {cap:256}, {duration:61}, {duration:1.2}, {target:Infinity}, {target:-1}, {kp:0,ki:0}])
    assert.throws(() => controlSettings({...values,...change}, 'rpm'));
  assert.throws(() => controlSettings(values, 'unknown'));
});
test('only complete finite firmware control reports are accepted', () => {
  assert.deepEqual(parseControl('# CONTROL 100,150,98.3,127'), [100,150,98.3,127]);
  for(const s of ['# CONTROL 100,,98,127','# CONTROL 100,150,98,256','# CONTROL -1,1,2,3','# CONTROL 1,NaN,2,3','# CONTROL 1,2,3','# READY MOTOR_LAB_V3']) assert.equal(parseControl(s),null);
});

test('control CSV metadata round-trips without treating a PI run as a plant step', () => {
  const original = {...controlSettings(values, 'rpm'),telemetry:[[100,100,98,80],[200,150,110,127]]};
  assert.deepEqual(readControlMetadata(JSON.parse(JSON.stringify(original))),original);
  assert.equal(readControlMetadata(null),null);
  assert.throws(()=>readControlMetadata({...original,telemetry:'broken'}));
  assert.throws(()=>readControlMetadata({...original,telemetry:[[100,100,98,80],[90,100,98,80]]}));
});
