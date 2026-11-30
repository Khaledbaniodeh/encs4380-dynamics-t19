import { MotorConnection, parseReading } from './my_system_serial.mjs';

const $ = id => document.getElementById(id);
const profileFields = ['motor-name', 'cpr', 'calibration-source', 'profile-note'];
const PROFILE_KEY = 'dynamics-lab-motor-profile-v1';
let python = null, inspectFn = null, estimateFn = null, parseFn = null, calibrateFn = null;
let connection = null, connected = false, firmwareReady = false, connecting = false;
let mode = 'idle', selected = -1, recordings = [], calRows = [], calTurns = 0;
let finishCalibration = false, model = null, renderTicket = 0, dirty = false;
let heartbeat = null, probe = null, probingStarted = 0, captureTimer = null;
let waiterSet = new Set();
const plotConfig = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d'] };

function profile() {
  return { motor_name: $('motor-name').value.trim() || 'Unnamed motor',
    counts_per_rev: $('cpr').value ? Number($('cpr').value) : null,
    calibration_source: $('calibration-source').value,
    notes: $('profile-note').value.trim(), counting_mode: 'A CHANGE (both edges of A)',
    shaft_reference: 'gearbox output / wheel', version: 1 };
}
function setProfile(p) {
  $('motor-name').value = p.motor_name || 'My drive motor';
  $('cpr').value = p.counts_per_rev > 0 ? p.counts_per_rev : '';
  $('calibration-source').value = ['manual', 'datasheet', 'calibrated'].includes(p.calibration_source) ? p.calibration_source : 'unknown';
  $('profile-note').value = p.notes || '';
}
function current() { return recordings[selected] || null; }
function capturing() { return mode !== 'idle'; }
function validCpr() { const v = Number($('cpr').value); return Number.isFinite(v) && v > 0; }
function status(id, message) { $(id).textContent = message; }
function fmt(v, digits = 2) { return Number.isFinite(v) ? v.toFixed(digits) : '—'; }
function errorMessage(error) {
  const text = error.message || String(error);
  const friendly = text.match(/(?:ValueError|TypeError|OverflowError):\s*([^\n]+)\s*$/);
  return friendly ? friendly[1].trim() : text.replace(/^PythonError:\s*/, '');
}

function controls() {
  $('connect').disabled = connected || connecting || !('serial' in navigator) || !window.isSecureContext;
  $('disconnect').disabled = !connected;
  $('stop').disabled = !connected || mode === 'idle';
  const ready = connected && firmwareReady && mode === 'idle' && Boolean(python);
  $('start-experiment').disabled = !ready;
  $('cal-start').disabled = !ready;
  $('cal-finish').disabled = mode !== 'calibration';
  $('turns').disabled = capturing();
  for (const id of [...profileFields, 'pwm', 'duration', 'manual-start', 'manual-end', 'manual-turns']) $(id).disabled = capturing();
  $('manual-calibrate').disabled = !python || capturing();
  $('import-file').disabled = !python || capturing();
  $('load-bench').disabled = !python || capturing();
  $('recording-select').disabled = !recordings.length || capturing();
  $('download-csv').disabled = !current()?.rows.length || capturing();
  $('download-report').disabled = !model || capturing();
  $('analyse').disabled = !python || !current()?.rows.length || !validCpr() || capturing();
  $('fit-window').disabled = capturing();
}

function refreshRecordings() {
  const menu = $('recording-select');
  menu.replaceChildren();
  if (!recordings.length) menu.add(new Option('No recordings yet', ''));
  recordings.forEach((r, i) => menu.add(new Option(`${r.name} · ${r.rows.length} samples · ${r.complete ? 'complete' : 'partial / capturing'}`, String(i))));
  if (selected >= 0) menu.value = String(selected);
}

function clearModel(message = 'Select a recording and enter or calibrate counts per revolution.') {
  model = null;
  for (const id of ['model-k', 'model-tau', 'model-rmse', 'model-r2']) status(id, '—');
  status('model-badge', 'No estimate yet');
  status('model-feedback', message);
  $('model-feedback').className = 'model-feedback';
  $('quality-notes').replaceChildren();
  controls();
}

function layout(y, small = false) {
  return { paper_bgcolor: '#fff', plot_bgcolor: '#fff', font: { family: 'DM Sans, sans-serif', size: 12, color: '#526575' },
    margin: { t: small ? 12 : 36, r: 16, b: 44, l: 59 },
    xaxis: { title: 'Arduino time (s)', gridcolor: '#edf1f4', zeroline: false },
    yaxis: { title: y, gridcolor: '#edf1f4', zeroline: false },
    legend: { orientation: 'h', x: 0, y: 1.17 }, hovermode: 'x unified' };
}

async function paint() {
  dirty = false;
  const r = current();
  if (!r?.rows.length) return;
  const ticket = ++renderTicket;
  const last = r.rows.at(-1);
  status('metric-count', String(last[2]));
  status('metric-pwm', fmt(last[1]));
  status('metric-time', fmt(last[0] / 1000, 2));
  const live = r.kind === 'usb' && mode === 'experiment';
  status('data-source', live ? 'Live USB · measuring now' : r.kind === 'bench' ? 'Recorded bench run · not live' : r.kind === 'usb' ? 'Saved USB capture · not live' : 'Imported recording · not live');
  $('data-source').className = 'source-badge' + (live ? ' live' : '');
  const body = $('raw-rows'); body.replaceChildren();
  for (const row of r.rows.slice(-6)) {
    const tr = document.createElement('tr');
    for (const v of row) { const td = document.createElement('td'); td.textContent = String(v); tr.append(td); }
    body.append(tr);
  }
  let speed = null;
  if (inspectFn && validCpr()) {
    try { speed = JSON.parse(inspectFn(JSON.stringify({ rows: r.rows, cpr: profile().counts_per_rev, window_ms: Number($('display-window').value) }))); }
    catch (error) { status('capture-status', errorMessage(error)); }
  }
  status('metric-rpm', speed ? fmt(speed.latest_rpm, 1) : '—');
  if (typeof Plotly === 'undefined') {
    status('capture-status', 'Plotly could not load. Raw counts remain available; reload with internet access for charts.');
    return;
  }
  const stride = Math.max(1, Math.floor(r.rows.length / 1500));
  const pick = a => a.filter((_, i) => i % stride === 0 || i === a.length - 1);
  const time = r.rows.map(v => v[0] / 1000);
  const traces = speed ? [
    { type: 'scatter', mode: 'markers', x: pick(time), y: pick(speed.rpm_raw), name: 'Raw interval RPM', marker: { color: '#b7c8d0', size: 3, opacity: .6 } },
    { type: 'scatter', mode: 'lines', x: pick(time), y: pick(speed.rpm_display), name: `Measured · ${$('display-window').value} ms display`, line: { color: '#087f78', width: 2.4 } }
  ] : [];
  if (model && speed) traces.push({ type: 'scatter', mode: 'lines', x: pick(time), y: pick(model.model_rpm), name: 'Candidate first-order model', line: { color: '#b47a20', width: 2.5, dash: 'dash' } });
  const speedLayout = layout('Wheel speed (RPM)');
  if (!speed) speedLayout.annotations = [{ text: 'Enter or calibrate counts per revolution to calculate RPM.', xref: 'paper', yref: 'paper', x: .5, y: .5, showarrow: false }];
  if (model) speedLayout.shapes = [{ type: 'rect', x0: model.step_time, x1: model.step_time + model.fit_seconds, y0: 0, y1: 1, yref: 'paper', fillcolor: '#f0c66c', opacity: .08, line: { width: 0 } }];
  for (const id of ['speed-chart', 'pwm-chart']) if ($(id).querySelector('p')) $(id).replaceChildren();
  await Promise.all([
    Plotly.react('speed-chart', traces, speedLayout, plotConfig),
    Plotly.react('pwm-chart', [{ type: 'scatter', mode: 'lines', x: pick(time), y: pick(r.rows.map(v => v[1])), name: 'Reported PWM', line: { color: '#41637b', shape: 'hv', width: 2 } }], layout('PWM (%)', true), plotConfig)
  ]);
  if (ticket !== renderTicket) return;
  controls();
}

async function analyse() {
  const r = current();
  clearModel();
  if (!r || !validCpr() || !estimateFn) { await paint(); return; }
  try {
    const fitSeconds = Number($('fit-window').value);
    if (!Number.isFinite(fitSeconds) || fitSeconds < .5 || fitSeconds > 60) throw Error('Choose a fitting window between 0.5 and 60 seconds.');
    model = JSON.parse(estimateFn(JSON.stringify({ rows: r.rows, cpr: profile().counts_per_rev, fit_seconds: fitSeconds, complete: r.complete, malformed: r.malformed })));
    const source = profile().calibration_source;
    if (source === 'manual') model.warnings.unshift('Counts per revolution is a manual estimate; absolute RPM and K inherit its calibration error.');
    if (source === 'unknown') model.warnings.unshift('Calibration source is unspecified. Verify counts per output-shaft revolution before using RPM or gain.');
    status('model-k', fmt(model.K, 4)); status('model-tau', fmt(model.tau, 4));
    status('model-rmse', fmt(model.rmse_rpm, 2)); status('model-r2', fmt(model.r_squared, 3));
    status('model-badge', model.warnings.length ? 'Estimate · review notes' : 'Candidate model · review fit');
    $('model-feedback').className = 'model-feedback' + (model.warnings.length ? ' warn' : '');
    status('model-feedback', `Startup fit: ${model.fit_seconds.toFixed(2)} s after the PWM step, ${model.samples_used} raw intervals. Estimated final speed ${fmt(model.final_rpm, 1)} RPM. Review the overlay before using K and τ in the Control experiments.`);
    const list = $('quality-notes'); list.replaceChildren();
    for (const warning of model.warnings) { const li = document.createElement('li'); li.textContent = warning; list.append(li); }
  } catch (error) {
    clearModel(errorMessage(error));
    $('model-feedback').className = 'model-feedback warn';
  }
  await paint(); controls();
}

function requestAck(command, expected) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiterSet.delete(waiter); reject(Error('Arduino did not acknowledge ' + command + '.')); }, 2500);
    const waiter = { line(line) {
      if (line === expected) { clearTimeout(timer); waiterSet.delete(waiter); resolve(); }
      else if (line.startsWith('# ERROR')) { clearTimeout(timer); waiterSet.delete(waiter); reject(Error(line)); }
    }, cancel() { clearTimeout(timer); reject(Error('Connection closed.')); } };
    waiterSet.add(waiter);
    connection.send(command).catch(error => { clearTimeout(timer); waiterSet.delete(waiter); reject(error); });
  });
}

function applyCalibration(start, end, turns, method) {
  const result = JSON.parse(calibrateFn(JSON.stringify({ start_count: start, end_count: end, revolutions: turns })));
  $('cpr').value = result.counts_per_rev.toFixed(6).replace(/\.?0+$/, '');
  $('calibration-source').value = 'calibrated';
  status('cal-status', `${result.counts} counts / ${result.revolutions} complete output-shaft turns = ${fmt(result.counts_per_rev, 4)} counts per revolution. ${method} Reference turns are counted by you.`);
  if (current()) current().profile = profile();
  return result;
}

function finishCapture(complete, reason) {
  const oldMode = mode;
  mode = 'idle'; clearTimeout(captureTimer); captureTimer = null;
  if (oldMode === 'calibration' || finishCalibration) {
    if (finishCalibration && calRows.length >= 2) {
      try { applyCalibration(calRows[0][2], calRows.at(-1)[2], calTurns, 'USB calibration.'); }
      catch (error) { status('cal-status', errorMessage(error)); }
    } else status('cal-status', reason + ' Calibration was not applied.');
    finishCalibration = false;
  } else {
    const r = current();
    if (r && r.kind === 'usb') { r.complete = complete; r.reason = reason; r.profile = profile(); }
    status('capture-status', reason + ' Raw timestamps and counts are retained. Download CSV to keep them.');
  }
  refreshRecordings(); controls();
  if (current()?.rows.length) void analyse();
}

function onLine(line) {
  for (const waiter of [...waiterSet]) waiter.line(line);
  if (line === '# READY MOTOR_LAB_V2') {
    if (firmwareReady && capturing()) finishCapture(false, 'Arduino restarted during capture.');
    firmwareReady = true; clearInterval(probe); probe = null;
    status('connection-status', 'Arduino connected · Motor Lab V2 · 115200 baud. Ready when you are.');
    controls(); return;
  }
  if (/^#\s*FINISHED\b/i.test(line)) {
    if (capturing()) finishCapture(true, 'Experiment completed normally.');
    return;
  }
  if (/^#\s*(STOPPED|WATCHDOG|ERROR)\b/i.test(line)) {
    if (capturing()) finishCapture(false, line.replace(/^#\s*/, ''));
    else if (line.startsWith('# ERROR')) status('connection-status', line.slice(2));
    return;
  }
  if (!capturing() || line.startsWith('#') || line.startsWith('time_ms,')) return;
  const row = parseReading(line);
  if (!row) {
    if (mode !== 'calibration' && current()) current().malformed++;
    status('capture-status', 'An unreadable serial line was detected; this capture will be flagged for review.');
    return;
  }
  const rows = mode === 'calibration' || finishCalibration ? calRows : current()?.rows;
  if (!rows) return;
  const last = rows.at(-1);
  if (last && row[0] === last[0] && row[2] === last[2]) return; // firmware stop snapshot in the same millisecond
  if (last && (row[0] <= last[0] || row[2] < last[2])) {
    void requestStop('Time/count reset detected. Capture stopped.'); return;
  }
  if (rows.length >= 25000) { void requestStop('Sample limit reached.'); return; }
  rows.push(row);
  if (mode === 'calibration' || finishCalibration) status('cal-count', String(row[2] - rows[0][2]));
  else {
    dirty = true;
    if (rows.length % 50 === 0) {
      refreshRecordings();
      status('capture-status', `Receiving real USB measurements · ${rows.length} samples · ${fmt(row[0] / 1000, 1)} s.`);
    }
  }
}

async function requestStop(reason = 'Stopped by user.') {
  if (!connection || !capturing()) return;
  const wasCalibration = mode === 'calibration';
  if (wasCalibration && !finishCalibration) status('cal-status', reason);
  try { await connection.send('x'); }
  catch (error) { await lostConnection(error.message); return; }
  if (captureTimer) clearTimeout(captureTimer);
  captureTimer = setTimeout(() => {
    if (capturing()) { finishCalibration = false; finishCapture(false, reason + ' Stop acknowledgement was not received.'); }
  }, 2000);
}

async function lostConnection(reason = 'USB disconnected.') {
  firmwareReady = false; connected = false;
  clearInterval(heartbeat); clearInterval(probe);
  for (const waiter of waiterSet) waiter.cancel(); waiterSet.clear();
  if (capturing()) { finishCalibration = false; finishCapture(false, reason); }
  status('connection-status', reason + ' Output shutdown is handled by the supplied firmware heartbeat timeout.');
  const old = connection; connection = null;
  if (old) await old.close();
  controls();
}

$('connect').addEventListener('click', async () => {
  connecting = true; controls();
  status('connection-status', 'Choose your Arduino serial port. Close Arduino IDE Serial Monitor first.');
  try {
    connection = new MotorConnection(navigator.serial, { onLine, onDisconnect: () => { void lostConnection(); }, onInvalid: message => status('connection-status', message) });
    await connection.connect(); connected = true;
    status('connection-status', firmwareReady ? 'Arduino connected · Motor Lab V2 · ready.' : 'Connected. Waiting for the supplied Motor Lab V2 sketch to identify itself…');
    probingStarted = Date.now();
    if (!firmwareReady) probe = setInterval(() => {
      if (firmwareReady) { clearInterval(probe); return; }
      if (Date.now() - probingStarted > 8000) {
        clearInterval(probe);
        status('connection-status', 'Port opened, but Motor Lab V2 was not detected. Upload the supplied sketch once, close Serial Monitor, then reconnect. Motor controls remain disabled.');
      } else connection?.send('?').catch(error => { void lostConnection(error.message); });
    }, 1800);
    heartbeat = setInterval(() => {
      if (connected && firmwareReady && capturing()) connection.send('h').catch(error => { void lostConnection(error.message); });
    }, 500);
  } catch (error) {
    if (connection) await connection.close();
    connection = null; connected = false; firmwareReady = false;
    status('connection-status', error.name === 'NotFoundError' ? 'No port selected. Nothing was started.' : 'Could not connect: ' + error.message);
  } finally { connecting = false; controls(); }
});
$('disconnect').addEventListener('click', () => { void lostConnection('Disconnected by user.'); });
$('stop').addEventListener('click', () => { finishCalibration = false; void requestStop(); });

$('start-experiment').addEventListener('click', async () => {
  if (!connected || !firmwareReady || capturing()) return;
  const pwm = Number($('pwm').value), seconds = Number($('duration').value);
  if (!Number.isFinite(pwm) || pwm <= 0 || pwm > 100 || !Number.isInteger(seconds) || seconds < 1 || seconds > 60) {
    status('capture-status', 'Use a PWM percentage above zero and at most 100, and a whole run time of 1..60 seconds.'); return;
  }
  mode = 'configuring'; controls();
  try {
    const duty = Math.round(pwm * 255 / 100);
    await requestAck('p' + duty, '# PWM ' + duty);
    await requestAck('d' + seconds * 1000, '# DURATION ' + seconds * 1000);
    const r = { name: profile().motor_name + ' · USB ' + new Date().toLocaleTimeString(), kind: 'usb',
      rows: [], complete: false, malformed: 0, profile: profile(), reason: '', timestamp: new Date().toISOString() };
    recordings.push(r); selected = recordings.length - 1; mode = 'experiment';
    clearModel('Recording raw measurements. The model is estimated after the capture ends.');
    refreshRecordings(); controls();
    await connection.send('s');
    status('capture-status', 'Recording baseline, then the PWM step. Keep this tab visible.');
  } catch (error) {
    mode = 'idle'; status('capture-status', 'Experiment was not started: ' + errorMessage(error)); controls();
  }
});

$('cal-start').addEventListener('click', async () => {
  if (!connected || !firmwareReady || capturing()) return;
  const turns = Number($('turns').value);
  if (!Number.isInteger(turns) || turns < 1 || turns > 1000) { status('cal-status', 'Choose 1..1000 complete reference revolutions.'); return; }
  calTurns = turns; calRows = []; finishCalibration = false; mode = 'calibration'; controls();
  status('cal-count', '0');
  status('cal-status', `Motor command is zero. Turn the marked wheel ${turns} complete revolutions in one direction, then press Finish calibration.`);
  try { await connection.send('c'); }
  catch (error) { finishCapture(false, 'Could not start calibration: ' + error.message); }
});
$('cal-finish').addEventListener('click', () => {
  if (mode !== 'calibration') return;
  finishCalibration = true; $('cal-finish').disabled = true;
  void requestStop('Calibration finished.');
});
$('manual-calibrate').addEventListener('click', async () => {
  try {
    if (!$('manual-start').value || !$('manual-end').value) throw Error('Enter both counts first.');
    applyCalibration(Number($('manual-start').value), Number($('manual-end').value), Number($('manual-turns').value), 'Entered reference counts.');
    await analyse();
  } catch (error) { status('cal-status', errorMessage(error)); }
});

async function loadLog(text, name, kind) {
  const parsed = JSON.parse(parseFn(text));
  const firstNew = recordings.length;
  const metadata = parsed.metadata;
  const motorProfile = metadata.profile || { motor_name: name, counts_per_rev: null, calibration_source: 'unknown', notes: 'Imported file has no calibration metadata. Enter a verified value or calibrate before using RPM.' };
  parsed.runs.forEach((r, i) => recordings.push({ ...r, name: `${name} · run ${i + 1}`, kind, profile: { ...motorProfile }, timestamp: metadata.captured_at || null }));
  selected = firstNew + parsed.selected;
  setProfile(current().profile); refreshRecordings();
  status('import-status', `${parsed.runs.length} continuous capture(s) found; ${parsed.skipped} non-data/malformed line(s) excluded. ${current().complete ? 'Selected a normally completed capture.' : 'Selected capture is incomplete.'}`);
  status('capture-status', `${current().rows.length} readings loaded from ${kind === 'bench' ? 'a recorded bench experiment, not live hardware' : 'your file'}. Arduino timestamps and cumulative counts are unchanged.`);
  await analyse(); controls();
}
$('import-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 4_000_000) throw Error('Import a file below 4 MB.');
    await loadLog(await file.text(), file.name, 'file');
  } catch (error) { status('import-status', 'Import failed: ' + errorMessage(error)); }
  event.target.value = '';
});
$('load-bench').addEventListener('click', async () => {
  $('load-bench').disabled = true;
  try {
    const response = await fetch('data/my-system/bench-2026-11-30.csv');
    if (!response.ok) throw Error('Recorded bench file could not load.');
    await loadLog(await response.text(), 'Bench recording · 30 Nov 2026', 'bench');
  } catch (error) { status('import-status', errorMessage(error)); }
  finally { controls(); }
});
$('recording-select').addEventListener('change', async () => {
  selected = Number($('recording-select').value); if (!current()) return;
  setProfile(current().profile); await analyse();
});

function download(name, content, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function slug() { return profile().motor_name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'motor'; }
$('download-csv').addEventListener('click', () => {
  const r = current(); if (!r) return;
  const metadata = { profile: profile(), captured_at: r.timestamp, complete: r.complete, source: r.kind,
    note: 'Raw counts and Arduino timestamps. Recalculate RPM with the selected profile; no logged speed is treated as ground truth.' };
  const text = '# metadata ' + JSON.stringify(metadata) + '\n' + 'time_ms,pwm_percent,count_A\n' + r.rows.map(row => row.join(',')).join('\n') + '\n' + (r.complete ? '# Finished\n' : '# Stopped: partial capture\n');
  download(slug() + '-raw.csv', text, 'text/csv;charset=utf-8');
});
$('download-report').addEventListener('click', () => {
  if (!model) return;
  const { model_rpm, ...summary } = model;
  download(slug() + '-model.json', JSON.stringify({ profile: profile(), source: current().kind, recording_name: current().name,
    generated_at: new Date().toISOString(), first_order_estimate: summary, interpretation: 'Candidate model; controller design and independent hardware validation remain separate.' }, null, 2), 'application/json');
});
$('save-profile').addEventListener('click', () => {
  try {
    if (!validCpr()) throw Error('Calibrate or enter a positive counts-per-revolution value first.');
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile()));
    status('profile-status', 'Profile saved on this browser. Raw recordings still require Download CSV.');
  } catch (error) { status('profile-status', error.message); }
});
for (const id of profileFields) $(id).addEventListener('change', () => {
  if (current()) current().profile = profile();
  void analyse();
});
$('display-window').addEventListener('change', () => { void paint(); });
$('fit-window').addEventListener('change', () => { void analyse(); });
$('analyse').addEventListener('click', () => { void analyse(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && capturing()) { finishCalibration = false; void requestStop('Tab hidden; capture stopped.'); }
});
window.addEventListener('pagehide', () => { if (connection && capturing()) void connection.send('x').catch(() => {}); });
setInterval(() => { if (dirty) void paint(); }, 250);

async function startPython() {
  $('retry-python').hidden = true;
  $('runtime-status').className = 'runtime-note';
  status('runtime-status', 'Loading Python measurement tools…');
  try {
    if (typeof loadPyodide !== 'function') throw Error('Pyodide could not load. Check internet access.');
    if (!python) python = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/' });
    const response = await fetch('python/my_system.py', { cache: 'no-store' });
    if (!response.ok) throw Error('python/my_system.py could not load.');
    await python.runPythonAsync(await response.text());
    inspectFn = python.globals.get('inspect_json'); estimateFn = python.globals.get('estimate_json');
    parseFn = python.globals.get('parse_capture_json'); calibrateFn = python.globals.get('calibrate_json');
    status('runtime-status', 'Python ready · calibration, speed and model calculations run locally.');
  } catch (error) {
    python = null; status('runtime-status', 'Measurement tools could not start: ' + errorMessage(error));
    $('runtime-status').className = 'runtime-note error'; $('retry-python').hidden = false;
  }
  controls();
}
$('retry-python').addEventListener('click', startPython);
try { const saved = JSON.parse(localStorage.getItem(PROFILE_KEY)); if (saved) setProfile(saved); } catch (_) { /* storage can be unavailable */ }
status('browser-support', 'serial' in navigator && window.isSecureContext
  ? 'Web Serial is available. Upload the supplied sketch once, then close Arduino IDE Serial Monitor before connecting.'
  : 'Direct USB is unavailable in this browser/context. Import and analyse a recording here, or use a supported desktop browser over HTTPS.');
controls(); void startPython();
