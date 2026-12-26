// Presentation only: the readings panel and the milestone checklist.
import { reasonName } from './diagnose.mjs?v=10';
import { deadZone } from './views.mjs?v=10';
const n = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1') : '—';
const esc = s => String(s ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const pairs = list => '<div class="pairs">' + list.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('') + '</div>';
const lr = (name, unit, l, r, diff = '') => `<tr><th>${name}${unit ? ` <span class="unit">${unit}</span>` : ''}</th><td class="L">${l}</td><td class="R">${r}</td><td>${diff}</td></tr>`;
export const battery = v => v > 5 && v < 9 ? n(v, 2) + ' V' : null;

export function readings({ sample, profile, pose, moved, age, sim, link, last }) {
  const has = !!sample, [sl, sr] = profile.signs, s = sample?.speeds ?? [{}, {}], c = sample?.counts ?? [], p = sample?.pcounts ?? [];
  const mm = [0, 1].map(i => has && profile.ticks[i] ? c[i] * profile.signs[i] / profile.ticks[i] : NaN), turns = [0, 1].map(i => has && profile.cpr[i] ? c[i] * profile.signs[i] / profile.cpr[i] : NaN);
  const gap = [0, 1].map(i => Math.abs(c[i] - p[i])), percent = i => p[i] ? n(100 * gap[i] / Math.abs(p[i]), 3) : '—';
  const diff = (a, b, d) => Number.isFinite(a) && Number.isFinite(b) ? n(b - a, d) : '—', place = profile.track && profile.ticks.every(Boolean) ? pose : {};
  const speed = (name, key, d) => lr('Speed', name, n(s[0][key], d), n(s[1][key], d), diff(s[0][key], s[1][key], d));
  return '<section><table><tr><th>Wheels</th><th>Left</th><th>Right</th><th>R − L</th></tr>'
    + speed('mm/s', 'mm_s', 1) + speed('rpm', 'rpm', 1) + speed('ticks/s', 'cps', 0)
    + lr('Distance', 'mm', n(mm[0]), n(mm[1]), n(mm[1] - mm[0], 2)) + lr('Turns', '', n(turns[0], 2), n(turns[1], 2), n(turns[1] - turns[0], 2))
    + lr('PWM', '0–255', has ? sample.pwm[0] : '—', has ? sample.pwm[1] : '—', has ? sample.pwm[1] - sample.pwm[0] : '—') + '</table></section>'
    + '<section><table><tr><th>Counters</th><th>Left</th><th>Right</th><th></th></tr>'
    + lr('Interrupt', '', c[0] ?? '—', c[1] ?? '—') + lr('PCNT', '', p[0] ?? '—', p[1] ?? '—') + lr('Difference', '', n(gap[0], 0), n(gap[1], 0)) + lr('Difference', '%', percent(0), percent(1))
    + lr('Missed jumps', '', sample?.invalid[0] ?? '—', sample?.invalid[1] ?? '—') + '</table></section>'
    + '<section><h3>Position <span class="unit">from encoders</span></h3>' + pairs([['Forward X', n(place.x) + ' mm'], ['Left Y', n(place.y) + ' mm'], ['Heading', n(place.heading * 180 / Math.PI, 2) + '°'], ['Travelled', n(place.center) + ' mm'], ['Speed', n(place.v) + ' mm/s'], ['Turning', n(place.omega, 2) + ' rad/s']]) + '</section>'
    + '<section><table><tr><th>Robot numbers</th><th>Left</th><th>Right</th><th></th></tr>'
    + lr('Ticks', 'per mm', n(profile.ticks[0], 4), n(profile.ticks[1], 4)) + lr('Counts', 'per turn', n(profile.cpr[0]), n(profile.cpr[1])) + lr('Forward sign', '', sl > 0 ? '+1' : '−1', sr > 0 ? '+1' : '−1')
    + '</table>' + pairs([['Track width', profile.track ? profile.track + ' mm' : '—'], ['Wheel', profile.diameter ? profile.diameter + ' mm' : '—']]) + '</section>'
    + '<section><h3>System</h3>' + pairs([['Packets', n(link.hz) + ' Hz'], ['Packet age', Number.isFinite(age) ? Math.round(age) + ' ms' : '—'], ['Since reset', moved], ['Resets', has ? sample.generation : '—'], ['Battery', sim ? '—' : battery(sample?.battery) ?? 'Not valid'], ['Battery ADC', has && !sim ? n(sample.battery * 1000 / 6.1, 0) + ' mV' : '—'], ['180 mm routine', link.routine], ['Firmware', link.firmware], ['Last run', last ? reasonName(last) : '—']]) + '</section>';
}

// What the milestone plan asks for. Only measurements from the real robot count.
export function evidence({ history, seen, saved, streak }) {
  const live = rows => rows.filter(r => r.source === 'live'), motor = live(history.motor).filter(r => r.complete), signals = [...seen].length;
  const cpr = [0, 1].filter(i => saved.cpr[i] || live(history.cpr).some(r => r.valid && r.wheel === ['Left', 'Right'][i])).length;
  const pushes = Math.max(saved.ticks.every(Boolean) ? 5 : 0, Math.min(5, live(history.ticks).filter(r => r.valid).length));
  const levels = Math.min(...['left', 'right'].map(w => new Set(motor.filter(r => r[w + '_moved']).map(r => r['applied_' + w])).size));
  const zones = [0, 1].filter(i => { const z = deadZone(live(history.motor), i); return z.first !== null && z.still !== null; }).length;
  const pose = live(history.odometry).some(r => Math.abs(r.center) > 100 || Math.abs(r.heading_deg) > 20);
  return [
    { task: 'Task 1', title: 'Encoder signals', need: 'A and B on both wheels, each turned forward and backward', have: signals, of: 4, section: 'logic' },
    { task: 'Task 1', title: 'Counts per turn', need: 'Counts for one full turn of each wheel', have: cpr, of: 2, section: 'turns' },
    { task: 'Task 2', title: 'Interrupt against PCNT', need: 'Both counters on one run at full speed, PWM 180 or more', have: motor.some(r => Math.max(r.applied_left, r.applied_right) >= 180) ? 1 : 0, of: 1, section: 'counters' },
    { task: 'Task 3', title: 'Ticks per mm', need: 'Five pushes along a 1 m ruler', have: pushes, of: 5, section: 'calibration' },
    { task: 'Task 4', title: 'Speed against PWM', need: 'Both motors at four PWM levels or more', have: Math.min(4, levels), of: 4, section: 'motors' },
    { task: 'Task 4', title: 'Dead zone', need: 'For each wheel, a level that stays still and one that moves', have: zones, of: 2, section: 'deadzone' },
    { task: 'Task 5', title: 'Position and heading', need: 'x, y and heading while the robot moves', have: pose ? 1 : 0, of: 1, section: 'odometry' },
    { task: 'Pass test', title: '180 mm test', need: 'Five runs in a row within 5 mm, stopped by encoder count', have: Math.min(5, streak), of: 5, section: 'distance' }
  ].map(e => ({ ...e, done: e.have >= e.of }));
}
