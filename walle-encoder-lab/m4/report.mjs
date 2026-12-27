// Builds the printable M4 report from what the lab saved in this browser. It reports; it never fills in a missing number.
import { calibrateTrials, waveform } from '../analysis.mjs?v=11';
import { graph } from '../m5/chart.mjs?v=10';
import { bestSet, endAngle, fillSpeeds, pickRows, side } from './data.mjs?v=11';
import { reasonName } from './diagnose.mjs?v=11';
import { evidence } from './panel.mjs?v=11';
import { deadText, deadZone, dotStrip, levelMeans, pwmPlot } from './views.mjs?v=11';

const n = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1') : '—';
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const WHEELS = ['Left', 'Right'], mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const PAPER = { '#0b131c': '#ffffff', '#111a24': '#ffffff', '#edf6ff': '#14202b', '#22303d': '#e1e6ea', '#a5b3c2': '#4c5a66', '#bdcbd8': '#7b8893', '#d5dfe7': '#25323d', '#7fe0ff': '#1f6fd0', '#ffb067': '#c4500f', '#8fe3b0': '#1f9d62', '#ff5f77': '#c23a4b', '#ffb9c4': '#a3262f', '#c3a6ff': '#8a4fd0', '#f49ac1': '#b8326f' };
const paper = svg => svg.replace(/#[0-9a-f]{6}/g, c => PAPER[c] || c);
const WAYS = [['Left', 'forward'], ['Left', 'backward'], ['Right', 'forward'], ['Right', 'backward']];

// Chooses what goes in. Only robot measurements count; the practice copy swaps in the simulation and says so.
export function collect({ history, files = [], view = {}, profile }, { practice = false } = {}) {
  const source = practice ? 'synthetic' : 'live', opened = practice ? [] : files;
  const rows = kind => [...opened.filter(f => f.kind === kind).flatMap(f => f.rows), ...history[kind]].filter(r => r.source === source);
  // Averages use one set of trials: the one shown in the lab, or the fullest file when that one is empty.
  const trials = kind => {
    const shown = practice ? rows(kind) : pickRows({ history, files, view }, kind, null).filter(r => r.source === source);
    return shown.some(r => r.valid) ? shown : bestSet(opened, kind)?.rows.filter(r => r.source === source) ?? shown;
  };
  const captures = [...opened.filter(f => f.kind === 'wave' && f.capture.source !== 'synthetic').map(f => ({ capture: f.capture, file: f.name })), ...history.captures.filter(c => c.source === source).map(capture => ({ capture }))].map(c => ({ ...c, wave: waveform(c.capture) }));
  const signals = WAYS.map(([, way], k) => {
    const i = k >> 1;
    return captures.filter(({ capture: c, wave: w }) => c.mask & 1 << i && (k % 2 ? w.wheels[i].net < 0 : w.wheels[i].net > 0) && [0, 1].every(ch => w.traces.find(t => t.i === i * 2 + ch)?.points.length > 2))
      .sort((a, b) => (a.capture.dropped - b.capture.dropped) || (a.wave.wheels[i].invalid - b.wave.wheels[i].invalid) || Math.abs(b.wave.wheels[i].net) - Math.abs(a.wave.wheels[i].net))[0] ?? null;
  });
  const cpr = trials('cpr'), ticks = trials('ticks'), motor = fillSpeeds(rows('motor'), profile), speed = motor.filter(r => r.complete && r.mode !== 'dead-zone');
  const zones = [0, 1].map(i => deadZone(motor.filter(r => r.mode === 'dead-zone'), i));
  const levels = new Map(); for (const r of speed) levels.set(Math.max(r.applied_left, r.applied_right) + (r.direction < 0 ? 'b' : ''), r);
  const counters = [...levels.values()].sort((a, b) => a.requested_pwm - b.requested_pwm);
  const paths = []; for (const r of rows('odometry')) { const last = paths.at(-1); if (last && last[0].path === r.path && last[0].file === r.file) last.push(r); else paths.push([r]); }
  const path = paths.filter(p => p.some(r => Math.abs(r.center) > 100 || Math.abs(r.heading * 180 / Math.PI) > 20)).at(-1) ?? null;
  const cells = rows('distance').filter(r => r.target === 180), sets = [...opened.filter(f => f.kind === 'distance').map(f => f.rows), history.distance];
  const streak = practice ? 0 : Math.max(0, ...sets.map(set => { const own = set.filter(r => r.source === 'live'); return own.some(r => r.target === 180 && r.streak >= 5) ? 5 : own.at(-1)?.streak ?? 0; }));
  const seen = new Set(signals.map((s, k) => s && 'LR'[k >> 1] + '+-'[k % 2]).filter(Boolean));
  const needs = evidence({ history: { cpr, ticks, motor, odometry: rows('odometry').map(r => ({ ...r, heading_deg: r.heading * 180 / Math.PI })) }, seen, saved: { cpr: [0, 0], ticks: [0, 0] }, streak });
  return { practice, profile, signals, cpr, ticks, motor, speed, zones, counters, path, cells, streak, needs, unit: speed.length && speed.every(r => r.mean_left_mm_s != null) ? 'mm/s' : 'ticks/s',
    failed: motor.filter(r => !r.complete && r.mode !== 'dead-zone'), rejected: [...cpr, ...ticks].filter(r => !r.valid), names: [...new Set([...speed, ...cells, ...ticks, ...cpr].map(r => r.file).filter(Boolean))] };
}
export function calibration(d) {
  const cpr = WHEELS.map(w => calibrateTrials(d.cpr.filter(r => r.wheel === w), 'value')), ticks = ['left', 'right'].map(k => calibrateTrials(d.ticks, k));
  return { cpr, ticks };
}
// Largest gap between the two counters, over every finished run.
export function largestGap(rows) {
  let best = null;
  for (const r of rows) for (const w of ['left', 'right']) { const gap = Math.abs(Math.abs(r['irq_' + w]) - Math.abs(r['pcnt_' + w])), total = Math.abs(r['pcnt_' + w]); if (total && (!best || gap > best.gap)) best = { gap, percent: 100 * gap / total, wheel: w, pwm: r['applied_' + w] }; }
  return best;
}

const table = (head, rows) => '<table><thead><tr>' + head.map(h => `<th>${h}</th>`).join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(v => `<td>${v}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
const missing = (text, go) => `<p class="missing">Not recorded yet. <span class="screen">${text} <a href="../m4.html#${go}">Open that section</a></span></p>`;
const spread = s => Number.isFinite(s.sd) && s.n > 1 ? ' ± ' + n(s.sd, s.sd < 1 ? 3 : 1) : '';

export function render(d) {
  const { profile: p } = d, cal = calibration(d), gap = largestGap(d.counters), top = d.speed.filter(r => r.applied_left === r.applied_right && r.applied_left > 0).reduce((a, r) => !a || r.applied_left >= a.applied_left ? r : a, null);
  const pace = w => mean(d.speed.filter(r => r['applied_' + w] === top.applied_left).map(r => Math.abs(r[`mean_${w}_${d.unit === 'mm/s' ? 'mm_s' : 'cps'}`]))), lead = top ? 100 * (pace('right') / pace('left') - 1) : NaN, valid = d.ticks.filter(r => r.valid);
  const found = { 'Encoder signals': d.signals.some(Boolean) ? d.signals.filter(Boolean).length + ' of 4 directions' : '', 'Counts per turn': cal.cpr.every(s => s.n) ? `Left ${n(cal.cpr[0].mean)}, right ${n(cal.cpr[1].mean)}` : '', 'Interrupt against PCNT': gap ? `Largest gap ${gap.gap} counts (${n(gap.percent, 3)}%)` : '',
    'Ticks per mm': valid.length ? `Left ${n(cal.ticks[0].mean, 3)}, right ${n(cal.ticks[1].mean, 3)}` : '', 'Speed against PWM': d.speed.length ? `${new Set(d.counters.map(r => r.requested_pwm)).size} levels, up to PWM ${Math.max(...d.speed.map(r => r.requested_pwm))}` : '',
    'Dead zone': d.zones.some(z => z.first !== null) ? d.zones.map((z, i) => `${WHEELS[i]} ${z.first === null ? '—' : 'starts at ' + z.first}`).join(', ') : '', 'Position and heading': d.path ? `${n(d.path.at(-1).center, 0)} mm path` : '', '180 mm test': d.practice ? 'Simulation never counts' : d.cells.length ? `${Math.min(5, d.streak)} of 5 in a row` : '' };
  let o = '<section><h2>Result</h2>' + table(['Part', 'What M4 asks for', 'What we have', 'Status'], d.needs.map(e => [`${esc(e.title)}<br><small>${esc(e.task)}</small>`, esc(e.need), esc(found[e.title]) || '—', d.practice ? 'Practice' : e.done ? '<b class="ok">Done</b>' : '<b class="no">Missing</b>'])) + '</section>';
  const num = (v, d2) => v ? n(v, d2) : 'Not saved';
  o += '<section><h2>Robot numbers</h2><div class="pairs">' + [['Ticks per mm, left', num(p.ticks[0], 4)], ['Ticks per mm, right', num(p.ticks[1], 4)], ['Counts per turn, left', num(p.cpr[0], 1)], ['Counts per turn, right', num(p.cpr[1], 1)], ['Forward sign, left / right', `${p.signs[0] > 0 ? '+1' : '−1'} / ${p.signs[1] > 0 ? '+1' : '−1'}`], ['Counting', '4 counts per encoder cycle'], ['Track width', p.track ? p.track + ' mm' : 'Not saved'], ['Wheel diameter', p.diameter ? p.diameter + ' mm' : 'Not saved']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('') + '</div></section>';

  o += '<section><h2>1. Encoder signals and counts per turn</h2>';
  o += d.signals.some(Boolean) ? table(['Wheel', 'Direction', 'First channel', 'Phase', 'A frequency', 'Duty A / B', 'Net counts', 'Missed jumps'], d.signals.map((s, k) => {
    const i = k >> 1; if (!s) return [WHEELS[i], WAYS[k][1], ...Array(6).fill('—')]; const w = s.wave.wheels[i], [a, b] = [0, 1].map(c => s.wave.traces.find(t => t.i === i * 2 + c));
    return [WHEELS[i], WAYS[k][1], w.net > 0 ? 'A' : 'B', n(w.phase, 0) + '°', n(a.hz, 0) + ' Hz', `${n(a.duty, 0)}% / ${n(b.duty, 0)}%`, w.net, w.invalid]; })) + '<p><small>Direction is the sign of the counts: positive when A comes first.</small></p>' : missing('Capture each wheel forward and backward.', 'logic');
  o += '<h3>Counts for one wheel turn</h3>' + (cal.cpr.some(s => s.n) ? table(['Wheel', 'Trials', 'Each trial', 'Average ± SD'], WHEELS.map((w, i) => { const own = d.cpr.filter(r => r.wheel === w && r.valid); return [w, own.length, own.map(r => n(r.value, 1)).join(', ') || '—', `<b>${n(cal.cpr[i].mean, 1)}</b>${spread(cal.cpr[i])}`]; })) : missing('Turn each wheel by hand and record the counts.', 'turns')) + '</section>';

  o += '<section><h2>2. Interrupt against PCNT</h2>' + (gap ? `<p class="lead">The largest gap was ${gap.gap} counts (${n(gap.percent, 3)}%), on the ${gap.wheel} wheel at PWM ${gap.pwm}.</p>` + table(['PWM', 'Left interrupt', 'Left PCNT', 'Gap', 'Right interrupt', 'Right PCNT', 'Gap'], d.counters.map(r => [r.requested_pwm, ...['left', 'right'].flatMap(w => { const a = r['irq_' + w], b = r['pcnt_' + w], g = Math.abs(Math.abs(a) - Math.abs(b)); return [a, b, b ? `${g} (${n(100 * g / Math.abs(b), 3)}%)` : '—']; })])) + '<p><small>The latest finished run at each level.</small></p>' : missing('Run the motors at PWM 180 with both counters.', 'counters')) + '</section>';

  o += '<section><h2>3. Ticks per mm</h2>' + (d.ticks.length ? `<p class="lead">Left ${n(cal.ticks[0].mean, 3)}${spread(cal.ticks[0])}, right ${n(cal.ticks[1].mean, 3)}${spread(cal.ticks[1])} ticks per mm, from ${valid.length} accepted pushes.</p>`
    + table(['Push', 'Distance', 'Left counts', 'Right counts', 'Left per mm', 'Right per mm'], valid.map(r => [r.id, r.reference + ' mm', r.irq_left, r.irq_right, n(r.left, 4), n(r.right, 4)]))
    + (d.ticks.length > valid.length ? `<p><small>${d.ticks.length - valid.length} more ${d.ticks.length - valid.length === 1 ? 'push was' : 'pushes were'} rejected and left out of the average.</small></p>` : '') : missing('Push the robot along a 1 m ruler five times.', 'calibration')) + '</section>';

  o += '<section><h2>4. Speed against PWM and dead zone</h2>' + (d.speed.length ? (Number.isFinite(lead) ? `<p class="lead">At PWM ${top.applied_left} the right wheel is ${n(Math.abs(lead))}% ${lead >= 0 ? 'faster' : 'slower'} than the left.</p>` : '') + `<figure>${paper(pwmPlot(d.speed, { unit: d.unit, zones: d.zones }))}</figure>`
    + levelTable(d) : missing('Run a sweep with four levels or more.', 'motors'))
    + '<h3>Dead zone</h3>' + (d.zones.some(z => z.levels.length) ? table(['Wheel', 'Highest PWM that stayed still', 'Lowest PWM that moved', 'In words'], d.zones.map((z, i) => [WHEELS[i], z.still ?? '—', z.first ?? '—', esc(deadText(z))])) : missing('Test small PWM values on each wheel.', 'deadzone')) + '</section>';

  o += '<section><h2>5. Position and heading</h2>';
  if (d.path) {
    const own = d.path, t = r => (r.time_ms - own[0].time_ms) / 1000, e = own.at(-1);
    o += `<p class="lead">The robot travelled ${n(e.center, 0)} mm and ended at x ${n(e.x, 0)} mm, y ${n(e.y, 0)} mm, heading ${side(e.heading * 180 / Math.PI, '°', 1)}, by its encoders.</p><div class="two"><figure>${paper(graph('Path on the floor', [{ name: 'WALL.E', color: '#7fe0ff', points: own.map(r => [r.x, r.y]) }], { xLabel: 'x forward (mm)', yLabel: 'y left, mm', equal: true, markers: true }))}</figure><figure>${paper(graph('Heading, + is left', [{ name: 'Heading', color: '#c3a6ff', points: own.map(r => [t(r), r.heading * 180 / Math.PI]) }], { yLabel: 'degrees' }))}</figure></div>`;
  } else o += missing('Move the robot with the ESP32 connected; the path records itself.', 'odometry');
  o += '</section><section><h2>6. One cell, 180 ± 5 mm</h2>';
  if (d.cells.length) {
    const off = mean(d.cells.map(r => (r.encoder_left_mm + r.encoder_right_mm) / 2 - r.measured));
    o += `<p class="lead">${d.practice ? 'Simulation runs, shown only to preview the layout.' : d.streak >= 5 ? 'Passed: five runs in a row within 5 mm, stopped by encoder count.' : `Not passed yet: ${d.streak} of 5 runs in a row.`} Every run is listed.</p><figure>${paper(dotStrip({ lo: -Math.max(10, ...d.cells.map(r => Math.abs(r.signedError))), hi: Math.max(10, ...d.cells.map(r => Math.abs(r.signedError))), unit: 'mm from 180, by ruler', band: [-5, 5], digits: 0, rows: [{ name: 'Runs', color: '#7fe0ff', dots: d.cells.map(r => ({ v: r.signedError, label: r.trial, state: Math.abs(r.signedError) > 5 ? 'bad' : '' })) }] }))}</figure>`
      + table(['Run', 'Ruler', 'Error', 'Left encoder', 'Right encoder', 'Angle at rest', 'Largest angle', 'Stopped by', 'Result'], d.cells.map(r => [r.trial, r.measured + ' mm', n(r.signedError) + ' mm', n(r.encoder_left_mm) + ' mm', n(r.encoder_right_mm) + ' mm', side(endAngle(r, p.track), '°', 1), Number.isFinite(r.peak_angle_deg) ? side(r.peak_angle_deg, '°', 1) : '—', r.encoderStop ? 'Encoders' : esc(reasonName(r.reason)), Math.abs(r.signedError) <= 5 && r.encoderStop ? '<b class="ok">Within 5 mm</b>' : '<b class="no">Outside</b>']))
      + (Math.abs(off) >= .5 ? `<p>The encoders read ${n(Math.abs(off))} mm ${off > 0 ? 'more' : 'less'} than the ruler on average.</p>` : '') + '<p><small>The angles come from the encoders. Wheel slip does not show in them.</small></p>';
  } else o += missing('Run one cell five times and measure each with a ruler.', 'distance');
  o += '</section>';
  if (d.failed.length || d.rejected.length) {
    const why = new Map(); for (const r of d.rejected) { const key = ('reference' in r && r.wheel !== 'Both' ? 'Counts per turn' : 'Ticks per mm') + '|' + (r.reason || 'Rejected'); why.set(key, (why.get(key) ?? 0) + 1); }
    o += '<section><h2>Problems we met</h2>' + table(['Test', 'What happened', 'Times'], [...[...why].map(([k, c]) => [...k.split('|').map(esc), c]), ...d.failed.slice(-8).map(r => [`Motor run ${r.run}, PWM ${r.requested_pwm}`, esc(reasonName(r.status)), 1])]) + '</section>';
  }
  if (d.names.length) o += `<p class="files"><small>From saved files: ${d.names.map(esc).join(', ')}.</small></p>`;
  return o;
}
function levelTable(d) {
  const [l, r] = levelMeans(d.speed, d.unit), all = [...new Set([...l, ...r].map(p => p.pwm))].sort((a, b) => a - b), at = (s, pwm) => s.find(p => p.pwm === pwm);
  return table(['PWM', `Left ${d.unit}`, `Right ${d.unit}`, 'Right against left', 'Runs'], all.map(pwm => { const a = at(l, pwm), b = at(r, pwm), x = a && b ? 100 * (b.mean - a.mean) / a.mean : NaN; return [pwm, n(a?.mean), n(b?.mean), Number.isFinite(x) ? (x > 0 ? '+' : '') + n(x) + '%' : '—', Math.max(a?.list.length ?? 0, b?.list.length ?? 0)]; }));
}
