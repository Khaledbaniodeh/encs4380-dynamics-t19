// Explains what a capture or a motor run shows: what happened, which part, and what to check. Never commands the robot.
import { endAngle, side } from './data.mjs?v=10';
const SIDE = ['Left', 'Right'], PINS = [['34', '35'], ['32', '33']];
const number = (v, d = 0) => Number.isFinite(v) ? v.toFixed(d) : '—';
const check = (name, ok, value, fix) => ({ name, ok, value, fix });
export const REASONS = { elapsed: 'Finished', 'encoder-stop': 'Stopped by the encoders', 'no-motion': 'A wheel did not move',
  'user-stop': 'Stopped by you', heartbeat: 'Lost contact with this page', 'capture-done': 'Capture finished',
  'stale-arm': 'Start came too late', 'pwm-error': 'Motor PWM failed', 'adapter-error': 'Distance routine failed',
  'new-session': 'The page reconnected', incomplete: 'No result arrived', 'bad-frame': 'Damaged USB command',
  'bad-command': 'Command refused', cancelled: 'Cancelled' };
export const reasonName = reason => REASONS[reason] || 'Stopped: ' + reason;

export function explainCapture(capture, wave) {
  const wheels = [0, 1].filter(i => capture.mask & 1 << i), checks = [], fix = [];
  let part = '', title = '', still = 0;
  for (const i of wheels) {
    const [a, b] = [0, 1].map(c => wave.traces.find(t => t.i === i * 2 + c)), w = wave.wheels[i];
    const moves = [a, b].map(t => t.points.length > 2), name = SIDE[i];
    if (!moves.some(Boolean)) {
      still++;
      checks.push(check(name + ' wheel', wheels.length > 1, 'No edges. It did not turn, or it has no power'));
      continue;
    }
    const silent = moves.indexOf(false);
    if (silent >= 0) {
      const ch = 'AB'[silent];
      checks.push(check(name + ' channels', false, ch + ' never changed while ' + 'BA'[silent] + ' did'));
      part ||= `${name} encoder channel ${ch}, GPIO ${PINS[i][silent]}`;
      title ||= `${name} ${ch} is silent`;
      fix.push(`Check the ${name.toLowerCase()} ${ch} wire on GPIO ${PINS[i][silent]}, then capture again.`,
        'GPIO 34 and 35 have no internal pull-up, so an open-drain output needs its own resistor.');
      continue;
    }
    const net = w.net, phase = w.phase, close = phase === null || phase >= 45 && phase <= 135;
    checks.push(check(name + ' direction', net !== 0, net > 0 ? `A first, count goes up (${net})` : net < 0 ? `B first, count goes down (${net})` : 'Went both ways'));
    checks.push(check(name + ' A to B', close, phase === null ? 'Too few full cycles' : number(phase) + '° apart, 90 is ideal'));
    checks.push(check(name + ' jumps', w.invalid === 0, w.invalid ? w.invalid + ' times A and B changed together' : 'None'));
    if (!close) { part ||= name + ' encoder signals'; title ||= `${name} A and B are too close together`; fix.push(`Check that the ${name.toLowerCase()} encoder disc sits straight and its plug is tight.`); }
    if (w.invalid) { part ||= name + ' encoder signals'; title ||= 'Some edges were missed'; fix.push('Turn slower or shorten the capture. If it stays, look for a loose encoder plug.'); }
  }
  if (capture.dropped) {
    checks.push(check('Memory', false, capture.dropped + ' edges did not fit'));
    title ||= 'The capture filled the memory'; part ||= 'Capture length';
    fix.push('The ESP32 keeps 4,096 edges. Use a shorter capture or turn slower.');
  }
  if (still === wheels.length) return { level: 'warn', title: 'Nothing moved', part: 'Wheel or encoder supply', what: 'No channel changed during the capture.',
    fix: ['Press Start capture, then turn the wheel before the time ends.', 'Turned it already? Check the encoder supply and common ground.'], checks: [] };
  const bad = checks.filter(k => !k.ok).length;
  const ways = wheels.filter(i => wave.wheels[i].net).map(i => `${SIDE[i]}: ${wave.wheels[i].net > 0 ? 'A' : 'B'} switches first`);
  return { level: title ? 'warn' : bad ? 'warn' : 'pass', title: title || 'Clean signals', part, fix: [...new Set(fix)], checks,
    what: (ways.join('. ') || 'Direction could not be read') + '.' };
}

// One bounded motor pulse. "forward" is the sign the counts should have after the encoder signs are applied.
export function explainRun(row, { signs = null } = {}) {
  const driven = ['left', 'right'].map(w => row['applied_' + w] > 0), moved = [row.left_moved, row.right_moved];
  const still = [0, 1].filter(i => driven[i] && !moved[i]), names = still.map(i => SIDE[i]).join(' and ');
  const gap = [0, 1].map(i => i ? row.pct_right : row.pct_left), dead = row.mode === 'dead-zone', checks = [];
  for (const i of [0, 1]) {
    if (!driven[i]) continue;
    const w = i ? 'right' : 'left', count = row['irq_' + w], pwm = row['applied_' + w];
    checks.push(check(SIDE[i] + ' wheel', moved[i], moved[i] ? `${Math.abs(count)} counts at PWM ${pwm}` : `Did not move at PWM ${pwm}`));
    if (moved[i] && signs) checks.push(check(SIDE[i] + ' sign', count * signs[i] * row.direction > 0, count * signs[i] * row.direction > 0 ? 'Counts match the direction' : 'Counts go the wrong way'));
    if (moved[i]) checks.push(check(SIDE[i] + ' counters', !(gap[i] > .1), `Interrupt and PCNT differ by ${row['abs_' + w]} (${number(gap[i], 3)}%)`));
  }
  const out = (level, title, part, what, fix = []) => ({ level, title, part, what, fix, checks });
  const at = `PWM ${row.requested_pwm}, after ${number(row.elapsed_ms / 1000, 1)} s`;
  switch (row.status) {
    case 'elapsed': case 'encoder-stop': break;
    case 'no-motion':
      if (dead) return out('pass', `${names || 'The wheel'} stays still at PWM ${row.requested_pwm}`, '', 'This level is inside the dead zone. The test goes on to the next level.');
      if (still.length === 2) return out('fail', 'Neither wheel moved', 'Motor power, driver or both motors', at + '.',
        ['Check the motor power switch and the battery.', 'Check STBY on GPIO 19 and the driver supply.', 'If the motors hum, this PWM is inside the dead zone. Try a higher one.']);
      return out('fail', `${names || 'A'} wheel did not count`, `${names || 'One'} motor or its encoder`, at + '.',
        [`Wheel turns but no count: check the ${names.toLowerCase()} encoder plug, GPIO ${still.length ? PINS[still[0]].join(' and ') : ''}.`,
          `Wheel does not turn: check the ${names.toLowerCase()} motor wires and its driver channel.`]);
    case 'user-stop': checks.length = 0; return out('stopped', 'Stopped by you', '', 'The run is incomplete, so its speed is not used.');
    case 'heartbeat': return out('fail', 'The ESP32 lost this page', 'USB link or this browser tab', 'It heard nothing for 0.75 s and cut the motors.',
      ['Keep this tab in front during a run.', 'Use a short USB data cable.']);
    default: return out('fail', reasonName(row.status), 'ESP32 program or USB link', `The run ended with "${row.status}".`, ['Press EN on the ESP32, connect again and repeat.']);
  }
  const wrong = checks.filter(k => !k.ok);
  if (!wrong.length) return out('pass', driven.every(Boolean) ? 'Both wheels turned and counted' : `${driven[0] ? 'Left' : 'Right'} wheel turned and counted`, '', `${at}.`);
  const sign = wrong.find(k => k.name.endsWith('sign')), count = wrong.find(k => k.name.endsWith('counters'));
  if (sign) return out('warn', sign.name.replace(' sign', '') + ' counts backwards', 'Encoder sign or motor wires', `${at}.`,
    ['Look at the wheel. If it turned the right way, flip its sign in Settings, Robot numbers.', 'If it turned the wrong way, swap its two motor wires.']);
  if (count) return out('warn', 'The two counters disagree', 'Interrupt counting', `${at}. A gap above 0.1% is more than snapshot timing explains.`,
    ['Repeat the run. If it stays, check for loose encoder wires.', 'Two missed counts together usually mean the interrupt came too late.']);
  return out('warn', 'Check this run', wrong[0].name, `${at}.`);
}

export function explainTrial(trial, track) {
  const synthetic = trial.source === 'synthetic', near = trial.absoluteError <= 5, off = number(trial.absoluteError, 1);
  const encoder = (trial.encoder_left_mm + trial.encoder_right_mm) / 2, slip = encoder - trial.measured;
  const checks = [check('Ruler', near, `${number(trial.measured, 1)} mm, limit 5 mm from ${trial.target}`),
    check('Stopped by encoder', trial.encoderStop === true, trial.encoderStop ? 'Yes' : 'No: ' + reasonName(trial.reason).toLowerCase()),
    check('Encoders', Math.abs(slip) <= 5, `Say ${number(encoder, 1)} mm, ${number(Math.abs(slip), 1)} mm ${slip >= 0 ? 'more' : 'less'} than the ruler`)];
  const angle = endAngle(trial, track), way = Number.isFinite(trial.peak_angle_deg) && Math.abs(trial.peak_angle_deg) >= 1 ? `, after up to ${side(trial.peak_angle_deg, '°', 1)} on the way` : '';
  if (Number.isFinite(angle)) checks.push(check('Angle at rest', Math.abs(angle) <= 3, side(angle, '°', 1) + way + (Math.abs(trial.side_mm) >= 1 ? `. ${side(trial.side_mm, ' mm')} of the line` : '')));
  const fix = [];
  if (!trial.encoderStop) fix.push('Only a run that the encoders stopped can count. Repeat it.');
  else if (!near) fix.push(Math.abs(slip) > 5 ? 'The encoders disagree with the ruler. Repeat the 1 m calibration, and check that the wheels do not slip.' :
    trial.signedError > 0 ? 'It rolled past the mark. Lower the approach PWM.' : 'It stopped early. Check the target counts and the ruler start mark.');
  const level = near && trial.encoderStop ? 'pass' : 'fail';
  const title = level === 'pass' ? `Within 5 mm: ${off} mm ${trial.signedError > 0 ? 'long' : trial.signedError < 0 ? 'short' : 'off'}` : near ? 'Not stopped by the encoders' : `${off} mm ${trial.signedError > 0 ? 'too far' : 'too short'}`;
  return { level, title, part: level === 'pass' ? '' : trial.encoderStop ? 'Calibration or stopping' : 'Distance routine', fix, checks,
    what: synthetic ? 'Measured with the practice ruler.' : trial.target !== 180 ? 'A custom distance does not count for the milestone.' :
      trial.pass ? `${Math.min(5, trial.streak)} of 5 in a row.` : 'The count of passes in a row starts again.' };
}

// Problems outside a run. Returns null when the message already says enough.
export function explainError(message) {
  const m = String(message), x = (title, where, fix) => ({ title, where, fix });
  if (/No port selected|NotFoundError/i.test(m)) return x('No USB port chosen', 'Browser', 'Click Connect ESP32 again and choose the CP210x or CH340 port.');
  if (/Failed to open|already open|NetworkError/i.test(m)) return x('The USB port is busy', 'USB port', 'Close Serial Monitor in Arduino IDE and other tabs of this lab, then connect again.');
  if (/Web Serial needs/i.test(m)) return x('This browser cannot use USB', 'Browser', 'Open the lab in Chrome or Edge on a computer. Simulation works in any browser.');
  if (/did not identify itself/i.test(m)) return x('The ESP32 did not answer', 'USB link or sketch', 'Close Serial Monitor, check that the M4 sketch is uploaded (not M5), press EN and connect again.');
  if (/No acknowledgement/i.test(m)) return x('The ESP32 did not confirm a command', 'USB link', 'Check the cable, press EN and connect again. If the motors still turn, use the physical switch.');
  if (/heartbeat failed|connection lost|device has been lost|disconnected during/i.test(m)) return x('USB connection lost', 'USB cable or port', 'Check the cable, then connect again. The ESP32 stops the motors by itself after 0.75 s.');
  if (/acknowledgement lost/i.test(m)) return x('STOP was not confirmed', 'USB link', 'Switch motor power off by hand now, then check the cable.');
  if (/rejected.*not-armed/i.test(m)) return x('The ESP32 refused to start', 'USB timing', 'Wait a second and start again. If it returns, press EN.');
  if (/rejected.*state-or-arguments/i.test(m)) return x('The ESP32 refused the command', 'Sketch version or a busy board', 'Wait for the last test to finish. If it returns, upload the M4 sketch that comes with this lab.');
  if (/fresh count/i.test(m)) return x('No fresh readings yet', 'USB link', 'Wait until Telemetry says Fresh, then try again.');
  if (/No verified rest/i.test(m)) return x('A wheel keeps counting', 'Wheel or encoder wires', 'Hold the robot still. If the count still changes, look for a loose encoder wire.');
  if (/did not send a motion result/i.test(m)) return x('No result arrived for the run', 'USB link', 'Check the cable and repeat the run.');
  if (/transfer/i.test(m)) return x('The capture did not arrive complete', 'USB link', 'Repeat it. If it returns, use a shorter capture.');
  return null;
}
