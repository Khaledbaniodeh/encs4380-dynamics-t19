import { LabSerial } from './serial.mjs?v=180-serial-fix';
import { chart, LEFT, RIGHT } from './chart.mjs';
import { advancePose, calibrateTrials, CONVENTION, delta32, difference, distanceTrial, elapsed32,
  EMPTY_PROFILE, numberIn, ORIGIN, parseWaveCsv, profileFrom, pwmLevels, stats, tableCsv,
  waveCsv, waveform, wheelSpeed } from './analysis.mjs';

const $ = id => document.getElementById(id);
const put = (id, text) => { $(id).textContent = text; };
const get = id => $(id).value;
const field = (id, low, high, name, integer = false) => numberIn(get(id), low, high, name, integer);
const fmt = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const side = ['Left', 'Right'];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const profileKey = 'walle-encoder-lab-profile-v1';
const rowLimit = 12000;
const history = { comparison: [], cpr: [], ticks: [], motor: [], raw: [], odometry: [], distance: [] };
const truncated = new Set();
let profile = profileFrom(EMPTY_PROFILE);
try {
  const saved = localStorage.getItem(profileKey);
  if (saved) profile = profileFrom(JSON.parse(saved));
} catch { put('cal-status', 'Saved profile could not be loaded.'); }
let link, capabilities, current, freshAt = 0, connectionEpoch = 0, timeline = 0;
let section = 'overview', source = 'live', synthetic = false, job = null, connecting = false;
let capture, receiving, captureRequest, wave, view, captureTimer, suppressed = false;
let calStart, external, pendingDistance, pose = { ...ORIGIN }, poseStart = 0, previousPoseSample;
let resultAwaiter, renderQueued = false, compareStart = 0;

function showProfile() {
  const values = { 'profile-name': profile.name, 'cpr-left': profile.cpr[0], 'cpr-right': profile.cpr[1],
    'ticks-left': profile.ticks[0], 'ticks-right': profile.ticks[1], 'wheel-diameter': profile.diameter,
    track: profile.track, 'sign-left': profile.signs[0], 'sign-right': profile.signs[1] };
  for (const [id, value] of Object.entries(values)) $(id).value = value ?? '';
  updateTargets();
}
const optional = id => get(id).trim() ? field(id, .000001, 10000000, id) : null;
function saveProfile(next) {
  if (job) throw Error('Stop the active experiment before changing calibration.');
  profile = profileFrom(next);
  localStorage.setItem(profileKey, JSON.stringify(profile));
  resetPose();
  showProfile();
  put('cal-status', 'Signed x4 calibration profile saved in this browser.');
}
function add(kind, row) {
  if (history[kind].length < rowLimit) history[kind].push(row);
  else if (!truncated.has(kind)) {
    truncated.add(kind);
    put('activity', `Session storage limit reached for ${kind}. Exports include the recorded prefix only.`);
  }
}
function table(id, headings, rows, buttons = []) {
  const container = $(id);
  const element = document.createElement('table');
  const header = element.createTHead().insertRow();
  for (const heading of headings) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = heading;
    header.append(th);
  }
  const body = element.createTBody();
  for (let i = 0; i < rows.length; i++) {
    const tr = body.insertRow();
    for (const value of rows[i]) tr.insertCell().textContent = value ?? '—';
    if (buttons[i]) tr.insertCell().append(buttons[i]);
  }
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = headings.length;
    cell.textContent = 'No measurements yet.';
  }
  container.replaceChildren(element);
}
function chooseSection() {
  const next = location.hash.slice(1);
  const nav = document.querySelectorAll('.walle-nav a');
  section = [...nav].some(a => a.hash === '#' + next) ? next : 'overview';
  for (const a of nav) {
    if (a.hash === '#' + section) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
  for (const panel of document.querySelectorAll('.lab-section')) panel.hidden = panel.id !== section;
  requestRender();
}
window.addEventListener('hashchange', chooseSection);
window.addEventListener('resize', requestRender);
function updateControls() {
  const connected = !!capabilities;
  for (const button of document.querySelectorAll('[data-live]')) button.disabled = !capabilities?.ready || !!job;
  $('capture-stop').disabled = !connected || !captureRequest;
  $('distance-run').disabled = !capabilities?.ready || !capabilities.distance || !!job;
  $('connect').disabled = connecting || connected;
  $('disconnect').disabled = !connected;
  $('stop').disabled = !connected;
  $('bench-ready').disabled = !!job;
  put('source', connected ? (synthetic ? 'Synthetic fixture' : 'Live USB') : 'Disconnected');
}
function disposeConnection(message) {
  link = capabilities = current = previousPoseSample = null;
  calStart = external = pendingDistance = null;
  ++connectionEpoch;
  $('bench-ready').checked = false;
  abortJob(message);
  clearCaptureWait(message);
  put('connection-status', 'Disconnected');
  put('activity', message);
  updateControls();
  requestRender();
}
async function connect() {
  if (!navigator.serial) throw Error('Web Serial needs desktop Chromium on HTTPS or localhost.');
  connecting = true;
  updateControls();
  const next = new LabSerial(navigator.serial, {onFrame, onLoss: disposeConnection});
  try {
    const caps = await next.open();
    if (next.closing) throw Error('Device disconnected during identification.');
    link = next;
    capabilities = caps;
    synthetic = navigator.serial.walleSynthetic === true;
    source = synthetic ? 'synthetic' : 'live';
    ++connectionEpoch;
    put('connection-status', caps.ready ? (synthetic ? 'Connected · SYNTHETIC FIXTURE' : 'Connected · WALL.E protocol v1') : 'Connected · ESP32 initialization failed');
    put('activity', caps.ready ? 'Motor output is disabled. Choose a laboratory section.' : 'Check PCNT, PWM, and firmware target. Motion is unavailable.');
  } catch (error) {
    await next.close();
    throw error;
  } finally { connecting = false; updateControls(); }
}
$('connect').addEventListener('click', guarded(connect));
$('disconnect').addEventListener('click', guarded(async () => {
  const old = link;
  disposeConnection('Disconnected by operator.');
  await old?.close();
}));
function guarded(action, status = 'activity') {
  return async event => {
    try { await action(event); }
    catch (error) { put(status, error.message || String(error)); }
  };
}
function click(id, action, status) { $(id).addEventListener('click', guarded(action, status)); }
async function emergencyStop(message = 'Stop requested.') {
  const device = link;
  abortJob(message);
  if (!device) return;
  try {
    await device.request('STOP');
    put('activity', 'Device acknowledged Stop. Motor output is disabled.');
  } catch {
    await device.close();
    disposeConnection('Stop acknowledgement lost. Use the physical cutoff and check the robot.');
  }
}
click('stop', () => emergencyStop());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (job?.powered || captureRequest?.powered)) void emergencyStop('Tab hidden; powered experiment cancelled.');
});
window.addEventListener('pagehide', () => { if (link?.verified) void link.close(); });

function onFrame({tag, fields: f}) {
  if (tag === 'T') {
    const [ms, generation, left, right, pcntLeft, pcntRight, invalidLeft, invalidRight, pwmLeft, pwmRight, adcMv] = f;
    const previous = current;
    const dt = previous ? elapsed32(ms, previous.ms) : 0;
    const continuous = previous && dt > 0 && dt <= 1500 && generation === previous.generation && !suppressed;
    timeline += continuous ? dt : 100;
    freshAt = performance.now();
    const counts = [left, right];
    const pcounts = [pcntLeft, pcntRight];
    const pwm = [pwmLeft, pwmRight];
    const changes = continuous ? counts.map((value, i) => delta32(value, previous.counts[i])) : [null, null];
    const speeds = changes.map((value, i) => wheelSpeed(value, dt && continuous ? dt / 1000 : null,
      profile.cpr[i], profile.ticks[i], profile.signs[i]));
    current = { ms, t: timeline, generation, counts, pcounts, invalid: [invalidLeft, invalidRight], pwm,
      changes, speeds, battery: adcMv * 6.1 / 1000, source };
    const leftDiff = difference(left, pcntLeft), rightDiff = difference(right, pcntRight);
    const row = { source, connection: connectionEpoch, time_ms: timeline, device_ms: ms, epoch: generation,
      irq_left: left, irq_right: right, pcnt_left: pcntLeft, pcnt_right: pcntRight,
      invalid_left: invalidLeft, invalid_right: invalidRight, pwm_left: pwmLeft, pwm_right: pwmRight,
      delta_left: leftDiff.absolute, delta_right: rightDiff.absolute, pct_left: leftDiff.percent, pct_right: rightDiff.percent,
      cps_left: speeds[0].cps, cps_right: speeds[1].cps, rpm_left: speeds[0].rpm, rpm_right: speeds[1].rpm,
      mm_s_left: speeds[0].mm_s, mm_s_right: speeds[1].mm_s, battery_est_v: current.battery };
    add('comparison', row);
    if (job?.pulse) {
      job.pulse.samples.push(row);
      add('raw', { mode: job.kind, request_pwm: job.pulse.duty, ...row });
    }
    if (continuous && previousPoseSample === previous && profile.track && profile.ticks.every(Boolean)) {
      pose = advancePose(pose, profile.signs[0]*changes[0]/profile.ticks[0],
        profile.signs[1]*changes[1]/profile.ticks[1], profile.track, dt/1000);
      add('odometry', { source, time_ms: timeline - poseStart, ...pose, heading_deg: pose.heading*180/Math.PI });
    }
    previousPoseSample = current;
    suppressed = false;
    requestRender();
  } else if (tag === 'W' && captureRequest && (captureRequest.id == null || f[0] === captureRequest.id)) {
    captureRequest.id = f[0];
    receiving = { id: f[0], mask: f[1], initial: f[2], duration: f[3], source, events: [] };
  } else if (tag === 'E' && receiving) {
    const [time, state] = f;
    if (receiving.events.length >= 4096 || time < (receiving.events.at(-1)?.[0] ?? 0) || time > receiving.duration) {
      clearCaptureWait('Invalid capture transfer. The previous saved capture is still available.');
    } else receiving.events.push([time, state]);
  } else if (tag === 'Z' && receiving && f[0] === receiving.id) {
    if (f[1] !== receiving.events.length) clearCaptureWait('Incomplete capture transfer.');
    else {
      setCapture({ ...receiving, dropped: f[2] });
      clearCaptureWait();
    }
  } else if (tag === 'R' && resultAwaiter?.id === f[0]) {
    const pending = resultAwaiter;
    resultAwaiter = null;
    pending.resolve({ id: f[0], reason: f[1], elapsed: f[2], counts: [f[3], f[4]], pcnt: [f[5], f[6]] });
  } else if (tag === 'X') put('activity', 'Firmware reported ' + f[1] + '.');
}
function requireSample() {
  if (!current || performance.now() - freshAt > 550 || suppressed) throw Error('Wait for fresh count telemetry.');
  return current;
}
function beginJob(kind, powered = true) {
  if (!link || !capabilities?.ready || job || captureRequest) throw Error('Connect WALL.E and finish the current experiment first.');
  if (powered && !synthetic && !$('bench-ready').checked) throw Error('Confirm powered-test preparation in Overview.');
  const next = { kind, powered, device: link, cancelled: false };
  job = next;
  updateControls();
  return next;
}
function finishJob(next) {
  if (job === next) { job = null; updateControls(); }
}
function abortJob(message) {
  if (job) job.cancelled = true;
  if (resultAwaiter) resultAwaiter.reject(Error(message));
  resultAwaiter = null;
}
function currentJob(next) {
  if (next.cancelled || job !== next || next.device !== link) throw Error('Experiment cancelled or USB disconnected.');
}
async function poweredCommand(next, command, args) {
  const device = next.device;
  currentJob(next);
  await device.request('ARM');
  currentJob(next);
  const [id, , pwmL, pwmR] = await device.request(command, ...args);
  currentJob(next);
  return { id, applied: [pwmL, pwmR] };
}
function waitResult(id, limit) {
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      if (resultAwaiter?.id === id) resultAwaiter = null;
      reject(Error('Firmware did not send a motion result.'));
    }, limit);
    resultAwaiter = { id,
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); } };
  });
}
async function recoverExperiment(error, next) {
  if (link === next.device && !next.cancelled) await emergencyStop(error.message);
  throw error;
}
function clearCaptureWait(message) {
  clearTimeout(captureTimer);
  captureRequest = receiving = null;
  if (message) put('wave-status', message);
  updateControls();
}
function setCapture(value) {
  capture = value;
  wave = waveform(value);
  resetView();
  const dropped = value.dropped ? ` · BUFFER OVERFLOW · ${value.dropped} recorded drops` : '';
  put('wave-status', `${value.source.toUpperCase()} · ${value.events.length} transitions · ${fmt(value.duration/1000)} ms${dropped}`);
  requestRender();
}
async function acquire(powered) {
  const duration = field('capture-ms', 5, 3000, 'Capture duration', true);
  const mask = Number(get('capture-mask'));
  const next = beginJob('waveform', powered);
  try {
    const settings = powered ? motorSettings(false) : null;
    suppressed = true;
    previousPoseSample = null;
    const [left, right] = settings ? duties(settings, settings.duty) : [0, 0];
    const transfer = { id: null, powered };
    captureRequest = transfer;
    const ack = powered
      ? await poweredCommand(next, 'DRIVECAP', [left, right, Math.max(duration, 100),
        settings.direction, settings.direction, mask, duration])
      : {id: (await next.device.request('CAP', mask, duration))[0]};
    if (captureRequest === transfer) {
      transfer.id = ack.id;
      captureTimer = setTimeout(() => clearCaptureWait('Capture transfer timed out.'), duration + 16000);
      put('wave-status', 'Acquiring edges, then transferring the capture over USB.');
    }
  } catch (error) {
    clearCaptureWait(error.message);
    await recoverExperiment(error, next);
  } finally { finishJob(next); }
}
click('capture', () => acquire(false), 'wave-status');
click('capture-drive', () => acquire(true), 'wave-status');
click('capture-stop', () => link.request('CAPSTOP'), 'wave-status');
click('wave-clear', () => {
  if (captureRequest || job) throw Error('Wait for capture transfer to finish before clearing.');
  capture = wave = view = null;
  put('wave-status', 'Capture cleared.');
  requestRender();
}, 'wave-status');
async function readFile(event, maxBytes) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return null;
  if (file.size > maxBytes) throw Error('File exceeds the import size limit.');
  return file.text();
}
$('wave-import').addEventListener('change', guarded(async event => {
  if (captureRequest || job) throw Error('Wait for the experiment to finish before importing.');
  const text = await readFile(event, 700000);
  if (text !== null) setCapture(parseWaveCsv(text));
}, 'wave-status'));
function resetView() {
  if (capture) view = [0, Math.max(capture.duration/1000, .001)];
  $('time-scale').value = '0';
  requestRender();
}
function viewWidth(width, center) {
  if (!capture || !view) return;
  const duration = Math.max(.001, capture.duration/1000);
  const size = Math.max(Math.min(.002, duration), Math.min(duration, width));
  const start = Math.max(0, Math.min(duration-size, center-size/2));
  view = [start, start+size];
  $('time-scale').value = String(Number(size.toPrecision(7)));
  requestRender();
}
function adjustView(scale, pan = 0) {
  if (!view) return;
  const width = view[1] - view[0];
  viewWidth(width * scale, (view[0] + view[1])/2 + width*pan);
}
click('zoom-in', () => adjustView(.5));
click('zoom-out', () => adjustView(2));
click('pan-left', () => adjustView(1, -.3));
click('pan-right', () => adjustView(1, .3));
click('zoom-reset', resetView);
$('time-scale').addEventListener('change', guarded(() => {
  const value = field('time-scale', 0, 3000, 'View width');
  if (!value) resetView();
  else if (view) viewWidth(value, (view[0]+view[1])/2);
}, 'wave-status'));
let drag;
$('wave-chart').addEventListener('pointerdown', event => {
  if (!view) return;
  drag = { start: event.clientX, view: [...view] };
  event.currentTarget.setPointerCapture(event.pointerId);
});
$('wave-chart').addEventListener('pointermove', event => {
  if (!drag) return;
  const [start, end] = drag.view, width = end-start;
  viewWidth(width, (start+end)/2 - width*(event.clientX-drag.start)/event.currentTarget.clientWidth);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) $('wave-chart').addEventListener(type, () => { drag = null; });
click('counter-reset', async () => {
  await link.request('RESET');
  compareStart = timeline + 1;
  calStart = external = null;
  put('activity', 'Shared counter baseline reset. Earlier comparison samples are retained for export.');
});
click('save-profile', () => saveProfile({ ...profile, name: get('profile-name').trim(),
  cpr: [optional('cpr-left'), optional('cpr-right')], ticks: [optional('ticks-left'), optional('ticks-right')],
  diameter: optional('wheel-diameter'), track: optional('track'),
  signs: [Number(get('sign-left')), Number(get('sign-right'))] }), 'cal-status');
$('profile-import').addEventListener('change', guarded(async event => {
  const value = await readFile(event, 65536);
  if (value !== null) saveProfile(JSON.parse(value));
}, 'cal-status'));
function baseline() {
  const sample = requireSample();
  if (sample.pwm.some(Boolean)) throw Error('Stop both motors before taking a baseline.');
  return { sample, source, connection: connectionEpoch };
}
function measurement(base) {
  const sample = requireSample();
  if (!base || base.connection !== connectionEpoch || sample.generation !== base.sample.generation ||
      sample.t <= base.sample.t || sample.pwm.some(Boolean)) throw Error('Take a fresh baseline and record again with both wheels at rest.');
  return { counts: sample.counts.map((count, i) => delta32(count, base.sample.counts[i])),
    pcnt: sample.pcounts.map((count, i) => delta32(count, base.sample.pcounts[i])),
    invalid: sample.invalid.map((count, i) => elapsed32(count, base.sample.invalid[i])) };
}
for (const [kind, prefix] of [['cpr', 'cpr'], ['ticks', 'mm']]) {
  click(prefix+'-start', () => {
    const wheel = Number(get('cal-wheel'));
    const reference = kind === 'cpr' ? field('cal-turns', 1, 10000, 'Revolutions', true) :
      field('cal-distance', 1, 100000, 'Reference distance');
    const theoretical = kind === 'cpr' ? optional('theoretical') : null;
    calStart = { ...baseline(), kind, wheel, reference, theoretical };
    put('cal-status', 'Baseline captured. Move the wheel or robot through the reference amount, then record at rest.');
  }, 'cal-status');
  click(prefix+'-finish', () => {
    if (calStart?.kind !== kind) throw Error('Take a baseline for this experiment first.');
    const {counts, invalid, pcnt} = measurement(calStart);
    const {wheel, reference, theoretical} = calStart;
    const left = Math.abs(counts[0])/reference, right = Math.abs(counts[1])/reference;
    const value = wheel === 0 ? left : right;
    const quality = kind === 'cpr' ? value > 0 && invalid[wheel] === 0 : left > 0 && right > 0 && !invalid.some(Boolean);
    const valid = quality && (kind !== 'ticks' || history.ticks.filter(row => row.valid && row.source === source).length < 5);
    add(kind, { id: history[kind].length + 1, source, reference, wheel: kind === 'cpr' ? side[wheel] : 'Both',
      irq_left: counts[0], irq_right: counts[1], pcnt_left: pcnt[0], pcnt_right: pcnt[1],
      invalid_left: invalid[0], invalid_right: invalid[1], left, right,
      value: kind === 'cpr' ? value : null, theoretical, theory_error_pct: theoretical ? 100*(value-theoretical)/theoretical : null,
      valid, reason: valid ? '' : quality ? 'Five accepted trials already recorded' : 'Zero travel or invalid transitions' });
    calStart = null;
    renderCalibration();
  }, 'cal-status');
}
function calibrationSummary(records, key) {
  const summary = calibrateTrials(records, key);
  return summary.n ? `${fmt(summary.mean)} ± ${fmt(summary.sd)} (n=${summary.n}${summary.unusual.length ? '; review #' + summary.unusual.join(', #') : ''})` : '—';
}
function renderCalibration() {
  const rows = [...history.cpr.map(row => ['Revolutions', row]), ...history.ticks.map(row => ['Distance', row])];
  const buttons = rows.map(([, row]) => {
    if (!row.valid) return null;
    const button = document.createElement('button');
    button.textContent = 'Reject trial';
    button.addEventListener('click', () => {
      const reason = window.prompt('Why are you rejecting this trial?');
      if (reason?.trim()) {
        row.valid = false;
        row.reason = reason.trim().slice(0, 200);
        renderCalibration();
      }
    });
    return button;
  });
  table('cal-table', ['Test / #', 'Source', 'Wheel', 'Reference', 'Left ticks', 'Right ticks', 'Calculated', 'Status', 'Review'],
    rows.map(([type, row]) => [`${type} / ${row.id}`, row.source, row.wheel, row.reference, row.irq_left,
      row.irq_right, type === 'Distance' ? `${fmt(row.left)} / ${fmt(row.right)}` : fmt(row.value),
      row.valid ? 'Accepted' : row.reason]), buttons);
  const cpr = history.cpr.filter(row => row.source === source);
  const mm = history.ticks.filter(row => row.source === source);
  put('cal-status', `Counts/rev L ${calibrationSummary(cpr.filter(r => r.wheel === 'Left'), 'value')} · R ${calibrationSummary(cpr.filter(r => r.wheel === 'Right'), 'value')} | Ticks/mm L ${calibrationSummary(mm, 'left')} · R ${calibrationSummary(mm, 'right')}.`);
}
click('apply-calibration', () => {
  if (source === 'synthetic') throw Error('Synthetic measurements cannot become a hardware calibration profile.');
  const cpr = side.map(name => calibrateTrials(history.cpr.filter(row => row.wheel === name && row.source === 'live'), 'value').mean);
  const mm = ['left','right'].map(key => calibrateTrials(history.ticks.filter(row => row.source === 'live'), key));
  if (!cpr.some(Boolean) && mm[0].n !== 5) throw Error('Record revolution trials or five valid one-meter trials.');
  saveProfile({ ...profile, cpr: cpr.map((value, i) => value ?? profile.cpr[i]),
    ticks: mm[0].n === 5 ? mm.map(s => s.mean) : profile.ticks });
}, 'cal-status');

function motorSettings(withLevels) {
  const mask = Number(get('motor-select'));
  const direction = Number(get('motor-direction'));
  const duration = field('motor-ms', 1500, 8000, 'Test duration', true);
  const duty = field('pwm', 1, 180, 'PWM duty byte', true);
  return { mask, direction, duration, duty, levels: withLevels ? pwmLevels(get('levels')) : [duty] };
}
function duties(settings, duty) { return [settings.mask & 1 ? duty : 0, settings.mask & 2 ? duty : 0]; }
async function rest(next) {
  const started = performance.now();
  let since = started;
  while (performance.now() - started < 5500) {
    await delay(100);
    currentJob(next);
    const sample = requireSample();
    if (sample.pwm.some(Boolean) || sample.changes.some(value => value !== 0)) since = performance.now();
    if (performance.now() - since >= 650) return;
  }
  throw Error('No verified rest period. Check for wheel motion or floating encoder inputs.');
}
function summary(next, settings, pulse, result) {
  const [l, r] = pulse.applied;
  const drive = pulse.samples.filter(row => row.pwm_left === l && row.pwm_right === r);
  const last = drive.at(-1);
  const steady = last ? drive.filter(row => row.time_ms >= last.time_ms - Math.min(2000, settings.duration/2)) : [];
  const rates = (key) => stats(steady.map(row => row[key]).filter(Number.isFinite));
  const left = difference(result.counts[0], result.pcnt[0]);
  const right = difference(result.counts[1], result.pcnt[1]);
  const expectedEnd = next.kind === 'distance' ? 'encoder-stop' : 'elapsed';
  const moved = [l, r].map((duty, i) => !!duty && Math.abs(result.counts[i]) >= 4 &&
    drive.filter(row => Math.abs(i ? row.cps_right : row.cps_left) > 0).length >= 2);
  const complete = result.reason === expectedEnd && steady.length >= 3;
  return { run: next.id, mode: next.kind, source, motor_mask: settings.mask, direction: settings.direction, requested_pwm: pulse.duty,
    duty_pct: 100*pulse.duty/255, applied_left: l, applied_right: r, elapsed_ms: result.elapsed,
    status: result.reason, complete, first_battery_est_v: pulse.battery, min_battery_est_v: stats(drive.map(row => row.battery_est_v)).min,
    mean_left_rpm: complete ? rates('rpm_left').mean : null, sd_left_rpm: complete ? rates('rpm_left').sd : null,
    mean_right_rpm: complete ? rates('rpm_right').mean : null, sd_right_rpm: complete ? rates('rpm_right').sd : null,
    mean_left_mm_s: complete ? rates('mm_s_left').mean : null, mean_right_mm_s: complete ? rates('mm_s_right').mean : null,
    mean_left_cps: complete ? rates('cps_left').mean : null, mean_right_cps: complete ? rates('cps_right').mean : null,
    left_moved: moved[0], right_moved: moved[1], irq_left: result.counts[0], irq_right: result.counts[1],
    pcnt_left: result.pcnt[0], pcnt_right: result.pcnt[1], abs_left: left.absolute, abs_right: right.absolute,
    pct_left: left.percent, pct_right: right.percent, steady_n: steady.length };
}
let runNumber = 0;
async function runMotor(kind) {
  const settings = motorSettings(kind !== 'manual');
  const next = beginJob(kind);
  next.id = ++runNumber;
  try {
    for (const duty of settings.levels) {
      await rest(next);
      const sample = requireSample();
      const [left, right] = duties(settings, duty);
      const pulse = { duty, samples: [], battery: sample.battery, applied: [left, right] };
      next.pulse = pulse;
      const ack = await poweredCommand(next, 'RUN', [left, right, settings.duration, settings.direction, settings.direction]);
      pulse.applied = ack.applied;
      put('motor-status', `Run ${next.id} · acknowledged PWM L ${ack.applied[0]} / R ${ack.applied[1]} · estimated battery ${fmt(sample.battery)} V`);
      let result;
      try { result = await waitResult(ack.id, settings.duration + 1200); }
      catch (error) {
        result = { reason: 'incomplete', elapsed: 0, counts: [0, 0], pcnt: [0, 0] };
        add('motor', summary(next, settings, pulse, result));
        throw error;
      }
      const row = summary(next, settings, pulse, result);
      add('motor', row);
      next.pulse = null;
      if (result.reason === 'no-motion' && kind === 'dead-zone') {
        put('motor-status', `Run ${next.id} · PWM ${duty} · no-progress cutoff; see measured wheel counts.`);
      } else if (result.reason !== 'elapsed') {
        throw Error('Test ended early · ' + result.reason + '. Partial measurements were retained.');
      }
      requestRender();
    }
    put('motor-status', `Run ${next.id} finished. Review each level and export the measurements.`);
  } catch (error) { await recoverExperiment(error, next); }
  finally { finishJob(next); requestRender(); }
}
click('manual-run', () => runMotor('manual'), 'motor-status');
click('sweep-run', () => runMotor('sweep'), 'motor-status');
click('dead-run', () => runMotor('dead-zone'), 'motor-status');

function resetPose() {
  pose = { ...ORIGIN };
  poseStart = timeline;
  previousPoseSample = null;
  history.odometry.length = 0;
  truncated.delete('odometry');
  requestRender();
}
click('pose-reset', resetPose);
function distanceSettings() {
  const target = field('target-mm', 1, 100000, 'Target (mm)');
  if (!profile.ticks.every(Boolean)) throw Error('Save measured ticks/mm for both wheels first.');
  const counts = profile.ticks.map(scale => Math.round(scale * target));
  if (!counts.every(n => n >= 1 && n <= 10000000)) throw Error('Target counts are outside the firmware range.');
  return { target, counts, ticks: [...profile.ticks], signs: [...profile.signs] };
}
function updateTargets() {
  try {
    const {counts} = distanceSettings();
    put('target-ticks', `Target x4 counts · L ${counts[0]} · R ${counts[1]}`);
  } catch (error) { put('target-ticks', error.message); }
}
$('target-mm').addEventListener('input', updateTargets);
function distancePending(settings, counts, method, reason) {
  const travel = counts.map((count, i) => count * settings.signs[i] / settings.ticks[i]);
  pendingDistance = { settings, counts, travel, method, reason, source };
  put('distance-status', `Encoder estimate · L ${fmt(travel[0])} mm · R ${fmt(travel[1])} mm · ${reason}. Enter the ruler measurement.`);
  $('actual-mm').value = '';
  $('external-confirm').checked = false;
}
click('external-start', () => {
  if (pendingDistance) throw Error('Record the pending ruler measurement before starting another trial.');
  external = { ...baseline(), settings: distanceSettings() };
  put('distance-status', 'Baseline captured. Run the team routine, then capture end counts at rest.');
}, 'distance-status');
click('external-end', () => {
  const {counts, invalid} = measurement(external);
  distancePending(external.settings, counts, 'external', invalid.some(Boolean) ? 'invalid transitions' : 'external run');
  external = null;
}, 'distance-status');
click('distance-run', async () => {
  if (pendingDistance) throw Error('Record the pending ruler measurement before starting another trial.');
  const settings = distanceSettings();
  const pwm = field('test-pwm', 1, 127, 'Cruise PWM', true);
  const approach = field('approach', 1, pwm, 'Approach PWM', true);
  const next = beginJob('distance');
  try {
    await rest(next);
    const ack = await poweredCommand(next, 'DIST', [...settings.counts, pwm, approach, ...settings.signs, 8000]);
    put('distance-status', `Adapter started · acknowledged PWM L ${ack.applied[0]} / R ${ack.applied[1]}.`);
    const result = await waitResult(ack.id, 9300);
    distancePending(settings, result.counts, 'adapter', result.reason);
  } catch (error) {
    distancePending(settings, [0, 0], 'adapter', 'incomplete');
    await recoverExperiment(error, next);
  } finally { finishJob(next); }
}, 'distance-status');
click('record-trial', () => {
  if (!pendingDistance) throw Error('Capture a completed run before entering a ruler measurement.');
  const {settings, counts, travel, method, reason, source: origin} = pendingDistance;
  const encoderStop = method === 'adapter' ? reason === 'encoder-stop' :
    reason === 'external run' && $('external-confirm').checked;
  const trial = distanceTrial(history.distance, { trial: history.distance.length + 1, source: origin, method,
    target: settings.target, measured: get('actual-mm'), target_left: settings.counts[0], target_right: settings.counts[1],
    irq_left: counts[0], irq_right: counts[1], encoder_left_mm: travel[0], encoder_right_mm: travel[1],
    encoderStop, reason });
  add('distance', trial);
  pendingDistance = null;
  const label = trial.target === 180 ? (trial.streak >= 5 ? 'M4 distance criterion met' : `${trial.streak}/5 consecutive M4 passes`) : 'Custom distance trial';
  put('distance-status', `${label} · ruler error ${fmt(trial.signedError)} mm · ${trial.pass ? 'Pass' : 'Fail or incomplete'}.`);
  renderDistance();
}, 'distance-status');
function renderDistance() {
  table('distance-table', ['Trial', 'Source', 'Target mm', 'Ruler mm', 'Error mm', 'L / R encoder mm', 'Result', 'M4 streak'],
    history.distance.map(r => [r.trial, r.source, r.target, r.measured, fmt(r.signedError),
      `${fmt(r.encoder_left_mm)} / ${fmt(r.encoder_right_mm)}`, r.pass ? 'Pass' : r.reason + ' / fail', r.streak]));
}

function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (section === 'logic') renderWave();
    else if (section === 'counters') renderCounts();
    else if (section === 'motors') renderMotors();
    else if (section === 'odometry') renderPose();
  });
}
function renderWave() {
  const traces = wave?.traces.map(t => ({ name: t.name, color: t.i < 2 ? LEFT : RIGHT,
    points: t.points.map(([us, value]) => [us/1000, value]) })) ?? [];
  chart($('wave-chart'), traces, { title: 'Encoder logic states', xLabel: 'Time from capture start (ms)', digital: true, x: view });
  const rows = wave?.traces.map(t => [t.name, fmt(t.hz), fmt(t.period), fmt(t.high), fmt(t.duty, 1)]) ?? [];
  table('wave-metrics', ['Channel', 'Hz', 'Period µs', 'High µs', 'Duty %'], rows);
  if (!wave) return;
  const summary = document.createElement('p');
  summary.className = 'hint';
  summary.textContent = wave.wheels.map((wheel, i) => {
    if (!(capture.mask & (1 << i))) return '';
    const lead = wheel.net > 0 ? 'A leads B (+)' : wheel.net < 0 ? 'B leads A (−)' : 'Direction undetermined';
    return `${side[i]} · ${lead} · ${wheel.net} net ticks · phase ${fmt(wheel.phase, 1)}° · ${wheel.invalid} invalid transitions`;
  }).filter(Boolean).join(' | ');
  $('wave-metrics').prepend(summary);
}
function renderCounts() {
  const sample = current;
  const rows = sample ? side.map((name, i) => {
    const d = difference(sample.counts[i], sample.pcounts[i]);
    const direction = sample.speeds[i].cps > 0 ? '+' : sample.speeds[i].cps < 0 ? '−' : '—';
    return [name, sample.counts[i], sample.pcounts[i], direction, sample.invalid[i], fmt(sample.speeds[i].cps),
      fmt(sample.speeds[i].rpm), d.absolute, fmt(d.percent), sample.pwm[i]];
  }) : [];
  table('counter-table', ['Wheel', 'IRQ', 'PCNT', 'Motion sign', 'Invalid IRQ', 'Ticks/s', 'RPM', '|Δ| ticks', '|Δ| %', 'PWM byte'], rows);
  const recent = history.comparison.slice(-300).filter(r => r.time_ms >= compareStart && r.connection === connectionEpoch &&
    r.epoch === sample?.generation);
  chart($('counter-chart'), [
    { name: 'L IRQ', color: LEFT, points: recent.map(r => [r.time_ms/1000,r.irq_left]) },
    { name: 'L PCNT', color: LEFT, dashed: true, points: recent.map(r => [r.time_ms/1000,r.pcnt_left]) },
    { name: 'R IRQ', color: RIGHT, points: recent.map(r => [r.time_ms/1000,r.irq_right]) },
    { name: 'R PCNT', color: RIGHT, dashed: true, points: recent.map(r => [r.time_ms/1000,r.pcnt_right]) }
  ], { title: 'Signed x4 counts since reset', xLabel: 'Session time (s)' });
}
function tracesBySide(rows, key, x, connect = true) {
  return ['left', 'right'].map((wheel, i) => ({ name: side[i], color: i ? RIGHT : LEFT,
    points: rows.flatMap((row, index) => [
      ...(index && !connect ? [[x(row), null]] : []), [x(row), key(row, wheel)]]) }));
}
function plotPwm(canvas) {
  const mostRecentRun = history.motor.filter(row => row.mode !== 'dead-zone').at(-1)?.run;
  const latest = history.motor.filter(row => row.run === mostRecentRun);
  const units = latest.some(row => row.mean_left_mm_s !== null || row.mean_right_mm_s !== null) ? 'mm_s' :
    latest.some(row => row.mean_left_rpm !== null || row.mean_right_rpm !== null) ? 'rpm' : 'cps';
  const unitName = {mm_s: 'mm/s', rpm: 'RPM', cps: 'ticks/s'}[units];
  chart(canvas, tracesBySide(latest, (r,wheel) => r['applied_'+wheel] ? r['mean_'+wheel+'_'+units] : null,
    row => row.requested_pwm, false), { title: `Steady-state wheel speed (${unitName}) · run ${mostRecentRun ?? '—'}`,
    xLabel: 'Applied PWM (byte / 255)', markers: true });
}
function renderMotors() {
  const raw = history.raw.slice(-240);
  const speedUnit = profile.ticks.some(Boolean) ? 'mm_s' : profile.cpr.some(Boolean) ? 'rpm' : 'cps';
  chart($('speed-chart'), tracesBySide(raw, (r,wheel) => r[speedUnit+'_'+wheel], r => r.time_ms/1000),
    { title: 'Wheel speed · ' + ({mm_s: 'mm/s', rpm: 'RPM', cps: 'ticks/s'})[speedUnit], xLabel: 'Session time (s)' });
  plotPwm($('pwm-chart'));
  const deadRun = history.motor.filter(row => row.mode === 'dead-zone').at(-1)?.run;
  const dead = history.motor.filter(row => row.run === deadRun && ['elapsed','no-motion'].includes(row.status));
  const onset = ['left','right'].map(w => dead.find(row => row[w+'_moved'])?.requested_pwm ?? 'unobserved');
  table('motor-table', ['Run', 'Source', 'Test', 'PWM / 255', 'L / R applied', 'L / R RPM', 'L / R mm/s',
    'L / R IRQ–PCNT |Δ|', 'Battery before/min V est.', 'Result'], history.motor.slice(-40).map(r => [
    r.run, r.source, r.mode, `${r.requested_pwm} (${fmt(r.duty_pct,1)}%)`,
    `${r.applied_left} / ${r.applied_right}`,
    `${fmt(r.mean_left_rpm)} / ${fmt(r.mean_right_rpm)}`, `${fmt(r.mean_left_mm_s)} / ${fmt(r.mean_right_mm_s)}`,
    `${r.abs_left} / ${r.abs_right}`, `${fmt(r.first_battery_est_v)} / ${fmt(r.min_battery_est_v)}`, r.status]));
  if (dead.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = `Dead-zone run ${deadRun} · first tested motion · Left ${onset[0]} · Right ${onset[1]}`;
    $('motor-table').prepend(p);
  }
}
function renderPose() {
  put('pose-status', history.odometry.length ?
    `L ${fmt(pose.left)} mm · R ${fmt(pose.right)} mm · center ${fmt(pose.center)} mm · x ${fmt(pose.x)} mm · y ${fmt(pose.y)} mm · heading ${fmt(pose.heading*180/Math.PI)}° (${fmt(pose.heading,3)} rad) · v ${fmt(pose.v)} mm/s · ω ${fmt(pose.omega,3)} rad/s` :
    'Waiting for ticks/mm, track width and continuous count telemetry.');
  const thin = Math.max(1, Math.ceil(history.odometry.length/1800));
  const rows = history.odometry.filter((_, i) => !(i % thin) || i === history.odometry.length - 1);
  chart($('path-chart'), [{name:'Trajectory',color:LEFT,points:rows.map(r => [r.x,r.y])}],
    { title: 'Planar trajectory · y (mm)', xLabel: 'x (mm)', equal: true });
  chart($('heading-chart'), [{name:'Heading',color:RIGHT,points:rows.map(r => [r.time_ms/1000,r.heading_deg])}],
    { title: 'Heading (degrees)', xLabel: 'Time since pose reset (s)' });
}
function download(name, data, mime) {
  const url = URL.createObjectURL(new Blob([data], {type: mime}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function exportData(kind) {
  if (kind === 'profile' || kind === 'report') {
    const value = kind === 'profile' ? profile : {
      schema: 1, convention: CONVENTION, exportedAt: new Date().toISOString(), profile,
      droppedFromExports: [...truncated], waveform: capture ?? null, ...history };
    download(`walle-${kind}.json`, JSON.stringify(value, null, 2), 'application/json');
    return;
  }
  if (kind === 'wave') {
    if (!capture) throw Error('Capture or import a waveform first.');
    download('walle-waveform.csv', waveCsv(capture), 'text/csv');
    return;
  }
  const records = kind === 'dead' ? history.motor.filter(row => row.mode === 'dead-zone') : history[kind];
  if (!records?.length) throw Error('No measurements to export for ' + kind + '.');
  download(`walle-${kind}.csv`, tableCsv(Object.keys(records[0]), records), 'text/csv');
}
for (const button of document.querySelectorAll('[data-export]')) button.addEventListener('click', guarded(() => exportData(button.dataset.export)));
for (const button of document.querySelectorAll('[data-image]')) {
  button.addEventListener('click', guarded(() => {
    if (!history.motor.some(row => row.complete && row.mode !== 'dead-zone')) throw Error('Complete a motor characterization pulse first.');
    const canvas = $(button.dataset.image);
    const anchor = document.createElement('a');
    anchor.download = 'walle-speed-pwm.png';
    anchor.href = canvas.toDataURL();
    anchor.click();
  }));
}
showProfile();
chooseSection();
updateControls();
renderCalibration();
renderDistance();
if (!navigator.serial) put('activity', 'Web Serial is unavailable here. Import and offline analysis remain available.');
