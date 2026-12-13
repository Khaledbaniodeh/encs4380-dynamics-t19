import { MotorConnection, parseReading } from './my_system_serial.mjs?v=3';
import { controlSettings, controlCommands, numberIn, parseControl, readControlMetadata } from './my_system_control.mjs?v=4';
import { sweepPlan, SweepScheduler } from './my_system_sweep.mjs?v=4';

const $ = id => document.getElementById(id);
const profileFields = ['motor-name', 'cpr', 'calibration-source', 'profile-note'];
const PROFILE_KEY = 'dynamics-lab-motor-profile-v1';
let python = null, inspectFn = null, estimateFn = null, parseFn = null, calibrateFn = null;
let connection = null, connected = false, firmwareReady = false, connecting = false;
let mode = 'idle', selected = -1, recordings = [], calRows = [], calTurns = 0;
let finishCalibration = false, model = null, renderTicket = 0, dirty = false;
let heartbeat = null, probe = null, probingStarted = 0, captureTimer = null;
let waiterSet = new Set();
let firmwareVersion = 0, controlMode = 'manual', operation = 0, applying = false;
let controllerModel = null, suggestFn = null;
let sweepFn = null, sweepRun = null, sweepStarting = false, sweepReport = null;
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
  controlUI(); sweepUI();
}

function refreshRecordings() {
  const menu = $('recording-select');
  menu.replaceChildren();
  if (!recordings.length) menu.add(new Option('No recordings yet', ''));
  recordings.forEach((r, i) => menu.add(new Option(`${r.name} · ${r.rows.length} samples · ${r.complete ? 'complete' : capturing() && r === current() ? 'capturing' : 'stopped / partial'}`, String(i))));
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
  return { paper_bgcolor: '#101821', plot_bgcolor: '#101821', font: { family: 'Inter Tight, sans-serif', size: 13, color: '#a5b3c2' },
    margin: { t: small ? 12 : 36, r: 16, b: 44, l: 59 },
    xaxis: { title: 'Arduino time (s)', gridcolor: '#293747', zeroline: false },
    yaxis: { title: y, gridcolor: '#293747', zeroline: false },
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
  const live = r.kind === 'usb' && ['experiment', 'manual', 'rpm', 'sweep'].includes(mode);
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
    { type: 'scatter', mode: 'lines', x: pick(time), y: pick(speed.rpm_display), name: `Measured · ${$('display-window').value} ms display`, line: { color: '#7fe0ff', width: 2.4 } }
  ] : [];
  if (model && speed) traces.push({ type: 'scatter', mode: 'lines', x: pick(time), y: pick(model.model_rpm), name: 'Candidate first-order model', line: { color: '#ffb36b', width: 2.5, dash: 'dash' } });
  if (r.control?.mode === 'rpm' && r.control.telemetry?.length) traces.push({ type: 'scatter', mode: 'lines',
    x: r.control.telemetry.map(v => v[0] / 1000), y: r.control.telemetry.map(v => v[1]), name: 'Target RPM · UNO acknowledged', line: { color: '#ffb36b', width: 2, dash: 'dash', shape: 'hv' } });
  updateLiveReadout(r, speed, live);
  status('chart-caption', r.control ? (r.control.mode === 'rpm'
    ? 'Teal: speed from raw encoder counts. Amber: target reported by the UNO. The display window smooths only the plotted measurement.'
    : 'Teal: speed from raw encoder counts. PWM changes are recorded in the lower plot. Use a separate fixed step experiment for plant identification.')
    : 'Pale points show individual count-interval speeds. The teal line uses the selected trailing display window. The gold model is fitted to raw interval measurements, not to the smoothed display.');
  const speedLayout = layout('Wheel speed (RPM)');
  if (!speed) speedLayout.annotations = [{ text: 'Enter or calibrate counts per revolution to calculate RPM.', xref: 'paper', yref: 'paper', x: .5, y: .5, showarrow: false }];
  if (model) speedLayout.shapes = [{ type: 'rect', x0: model.step_time, x1: model.step_time + model.fit_seconds, y0: 0, y1: 1, yref: 'paper', fillcolor: '#f0c66c', opacity: .08, line: { width: 0 } }];
  for (const id of ['speed-chart', 'pwm-chart']) if ($(id).querySelector('p')) $(id).replaceChildren();
  await Promise.all([
    Plotly.react('speed-chart', traces, speedLayout, plotConfig),
    Plotly.react('pwm-chart', [{ type: 'scatter', mode: 'lines', x: pick(time), y: pick(r.rows.map(v => v[1])), name: 'Reported PWM', line: { color: '#9abed8', shape: 'hv', width: 2 } }], layout('PWM (%)', true), plotConfig)
  ]);
  if (ticket !== renderTicket) return;
  controls();
}

async function analyse() {
  const r = current();
  clearModel();
  if (r?.control) {
    if (r.control.mode === 'sweep') reviewSweep(r);
    else clearSweepReport();
    clearModel('This is a control session, not a fixed open-loop step. Record a separate Step experiment to identify K and τ.');
    await paint(); return;
  }
  clearSweepReport();
  if (!r || !validCpr() || !estimateFn) { await paint(); return; }
  try {
    const fitSeconds = Number($('fit-window').value);
    if (!Number.isFinite(fitSeconds) || fitSeconds < .5 || fitSeconds > 60) throw Error('Choose a fitting window between 0.5 and 60 seconds.');
    model = JSON.parse(estimateFn(JSON.stringify({ rows: r.rows, cpr: profile().counts_per_rev, fit_seconds: fitSeconds, complete: r.complete, malformed: r.malformed })));
    controllerModel = { K: model.K, tau: model.tau };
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
  if (oldMode === 'configuring') {
    // No new recording exists yet; never relabel a previously saved capture.
    status('control-status', reason + ' No new session was started.');
    status('capture-status', reason + ' Previous recordings are unchanged.');
    if (sweepStarting) status('sweep-status', reason + ' No automatic test was started.');
    refreshRecordings(); controls(); return;
  }
  if (oldMode === 'calibration' || finishCalibration) {
    if (finishCalibration && calRows.length >= 2) {
      try { applyCalibration(calRows[0][2], calRows.at(-1)[2], calTurns, 'USB calibration.'); }
      catch (error) { status('cal-status', errorMessage(error)); }
    } else status('cal-status', reason + ' Calibration was not applied.');
    finishCalibration = false;
  } else {
    const r = current();
    if (oldMode === 'sweep' && sweepRun) { sweepRun.close(r?.rows.at(-1)?.[0] || 0); sweepRun = null; }
    if (r && r.kind === 'usb') { r.complete = complete; r.reason = reason; r.profile = profile(); }
    if (r?.control?.mode === 'sweep') status('sweep-status', reason + ' Raw recording and per-level results are retained.');
    if (r?.control) status('control-status', reason + ' Session retained below; download CSV to keep it.');
    document.querySelector('.motor-visual').classList.remove('running');
    status('capture-status', reason + ' Raw timestamps and counts are retained. Download CSV to keep them.');
  }
  refreshRecordings(); controls();
  if (current()?.rows.length) void analyse();
}

function onLine(line) {
  for (const waiter of [...waiterSet]) waiter.line(line);
  const identity = line.match(/^# READY MOTOR_LAB_V([23])$/);
  if (identity) {
    if (firmwareReady && capturing()) { operation++; finishCapture(false, 'Arduino restarted during capture.'); }
    firmwareVersion = Number(identity[1]);
    firmwareReady = true; clearInterval(probe); probe = null;
    status('connection-status', `Arduino connected · Motor Lab V${firmwareVersion} · 115200 baud. Ready when you are.`);
    if (firmwareVersion < 3) status('control-status', 'V2 connected. Calibration and step capture work; upload V3 once for Manual PWM and Hold RPM.');
    else status('control-status', 'V3 ready. Calibrate or load your motor profile, choose a mode, then Start.');
    status('sweep-status', firmwareVersion >= 3 ? 'V3 connected. Calibrate or load your profile, choose levels, then Start motor test.' : 'V2 supports measurements. Upload V3 once for the automatic motor test.');
    controls(); return;
  }
  if (line.startsWith('# CONTROL ')) {
    const point = parseControl(line);
    if (point && ['manual', 'rpm', 'sweep'].includes(mode) && current()?.control) {
      const telemetry = current().control.telemetry;
      if (!telemetry.length || point[0] > telemetry.at(-1)[0]) telemetry.push(point);
      dirty = true;
    }
    return;
  }
  if (/^#\s*FINISHED\b/i.test(line)) {
    if (mode === 'sweep') finishCapture(false, 'UNO deadline reached before the planned test completed.');
    else if (capturing()) finishCapture(true, 'Experiment completed normally.');
    return;
  }
  if (/^#\s*ERROR\b/i.test(line)) {
    if (capturing()) { finishCalibration = false; void requestStop(line.replace(/^#\s*/, '')); }
    else status('connection-status', line.slice(2));
    return;
  }
  if (/^#\s*(STOPPED|WATCHDOG)\b/i.test(line)) {
    const expectedEnd = mode === 'sweep' && sweepRun?.normalEnd && /^#\s*STOPPED\s*$/i.test(line);
    if (capturing()) finishCapture(Boolean(expectedEnd), expectedEnd ? 'Automatic motor test completed normally.' : line.replace(/^#\s*/, ''));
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
  if (mode === 'sweep' && sweepRun) advanceSweep(row);
  if (mode === 'calibration' || finishCalibration) status('cal-count', String(row[2] - rows[0][2]));
  else {
    dirty = true;
    if (rows.length % 50 === 0) {
      refreshRecordings();
      status('capture-status', `Receiving real USB measurements · ${rows.length} samples · ${fmt(row[0] / 1000, 1)} s.`);
    }
  }
}

async function requestStop(reason = 'Stopped by user.', normalSweepEnd = false) {
  if (!connection || !capturing()) return;
  operation++;
  if (mode === 'sweep' && sweepRun && !normalSweepEnd) sweepRun.cancel();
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
  operation++; firmwareVersion = 0; firmwareReady = false; connected = false;
  document.querySelector('.motor-visual').classList.remove('running');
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
    status('connection-status', firmwareReady ? 'Arduino connected · motor bench ready.' : 'Connected. Waiting for the supplied Motor Lab V3 (or V2 measurement) sketch to identify itself…');
    probingStarted = Date.now();
    if (!firmwareReady) probe = setInterval(() => {
      if (firmwareReady) { clearInterval(probe); return; }
      if (Date.now() - probingStarted > 8000) {
        clearInterval(probe);
        status('connection-status', 'Port opened, but Motor Lab V3/V2 was not detected. Upload the supplied sketch once, close Serial Monitor, then reconnect. Motor controls remain disabled.');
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
  const token = ++operation;
  try {
    const duty = Math.round(pwm * 255 / 100);
    await configure([['p' + duty, '# PWM ' + duty], ['d' + seconds * 1000, '# DURATION ' + seconds * 1000]], token);
    const r = { name: profile().motor_name + ' · USB ' + new Date().toLocaleTimeString(), kind: 'usb',
      rows: [], complete: false, malformed: 0, profile: profile(), reason: '', timestamp: new Date().toISOString() };
    recordings.push(r); selected = recordings.length - 1; mode = 'experiment';
    clearModel('Recording raw measurements. The model is estimated after the capture ends.');
    refreshRecordings(); controls();
    await requestAck('s', '# MODE EXPERIMENT');
    if (token !== operation) return;
    status('capture-status', 'Recording baseline, then the PWM step. Keep this tab visible.');
  } catch (error) {
    if (token !== operation) return;
    await requestStop('Could not start: ' + errorMessage(error));
    status('capture-status', 'Experiment start failed: ' + errorMessage(error)); controls();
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
  if (capturing()) throw Error('Stop the current session before loading a recording.');
  const parsed = JSON.parse(parseFn(text));
  const firstNew = recordings.length;
  const metadata = parsed.metadata;
  const motorProfile = metadata.profile || { motor_name: name, counts_per_rev: null, calibration_source: 'unknown', notes: 'Imported file has no calibration metadata. Enter a verified value or calibrate before using RPM.' };
  parsed.runs.forEach((r, i) => recordings.push({ ...r, name: `${name} · run ${i + 1}`, kind, control: readControlMetadata(metadata.control), profile: { ...motorProfile }, timestamp: metadata.captured_at || null }));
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
  const metadata = { profile: profile(), captured_at: r.timestamp, complete: r.complete, source: r.kind, control: r.control || null,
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
    suggestFn = python.globals.get('suggest_pi_json'); sweepFn = python.globals.get('sweep_json');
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


function controlUI() {
  const active = ['manual', 'rpm', 'sweep'].includes(mode);
  const ready = connected && firmwareReady && firmwareVersion >= 3 && mode === 'idle' && Boolean(python) && validCpr();
  $('start-control').disabled = !ready;
  $('apply-control').disabled = !['manual', 'rpm'].includes(mode) || applying;
  $('control-stop').disabled = !connected || !capturing();
  for (const id of ['mode-manual', 'mode-rpm', 'control-limit', 'control-duration', 'control-kp', 'control-ki', 'import-model']) $(id).disabled = capturing();
  for (const id of ['drive-pwm', 'drive-slider']) $(id).disabled = capturing() && mode !== 'manual';
  $('target-rpm').disabled = capturing() && mode !== 'rpm';
  document.querySelectorAll('[data-drive]').forEach(button => { button.disabled = capturing() && mode !== 'manual'; });
  $('suggest-pi').disabled = capturing() || !suggestFn || !(model || controllerModel);
  $('start-control').textContent = controlMode === 'manual' ? 'Start manual control' : 'Start RPM control';
  $('apply-control').textContent = controlMode === 'manual' ? 'Apply PWM' : 'Apply target RPM';
  const savedControl = current()?.control;
  status('control-badge', active ? (mode === 'sweep' ? 'Live · Automatic test' : mode === 'manual' ? 'Live · Manual PWM' : 'Live · PI speed control') : savedControl ? 'Saved session · not live' : 'Motor stopped');
  $('control-badge').className = 'source-badge' + (active ? ' live' : '');
  $('drive-slider').max = $('control-limit').value || '255';
}
function chooseControl(next) {
  if (capturing()) return;
  controlMode = next;
  $('mode-manual').setAttribute('aria-pressed', String(next === 'manual'));
  $('mode-rpm').setAttribute('aria-pressed', String(next === 'rpm'));
  $('manual-command').hidden = next !== 'manual';
  $('rpm-command').hidden = next !== 'rpm';
  controls();
}
function syncDrive(value) {
  $('drive-pwm').value = value; $('drive-slider').value = value;
  const n = Number(value);
  status('drive-percent', Number.isFinite(n) && n >= 0 && n <= 255 ? fmt(n * 100 / 255, 1) + '% duty' : 'Use 0–255');
}
function updateLiveReadout(r, speed, live) {
  const rpm = speed?.latest_rpm;
  status('hero-rpm', Number.isFinite(rpm) ? fmt(rpm, 1) + ' RPM' : '— RPM');
  status('hero-state', live ? 'LIVE ENCODER FEEDBACK' : 'SAVED RESPONSE · NOT LIVE');
  const spinning = live && Number.isFinite(rpm) && rpm > 0;
  const visual = document.querySelector('.motor-visual');
  visual.classList.toggle('running', spinning);
  visual.style.setProperty('--wheel-period', Number.isFinite(rpm) ? Math.max(.12, 60 / Math.max(1, rpm)) + 's' : '3s');
  const duty = Math.round(r.rows.at(-1)[1] * 255 / 100);
  $('speed-dial').style.setProperty('--drive-angle', (duty / 255 * 290) + 'deg');
  status('control-rpm', Number.isFinite(rpm) ? fmt(rpm, 1) : '—');
  status('control-duty', duty + ' / 255');
  const point = r.control?.telemetry?.at(-1);
  const target = r.control?.mode === 'rpm' && point ? point[1] : null;
  status('control-error', target !== null && Number.isFinite(rpm) ? fmt(target - rpm, 1) : '—');
  let feedback = live ? 'Live speed is calculated from raw counts using your encoder calibration.' : 'Last captured response. Connect and Start for live measurements.';
  if (target !== null && live) {
    const capped = point[3] >= r.control.cap && target - (rpm || 0) > Math.max(5, target * .05);
    feedback = capped ? 'PWM cap reached. The target may be unreachable with this supply and load; the controller will not exceed the cap.'
      : `Target ${fmt(target, 1)} RPM · PI runs on the UNO every 100 ms. Review tracking before accepting these gains.`;
  }
  status('control-feedback', feedback);
}
async function configure(commands, token) {
  for (const [command, expected] of commands) {
    if (token !== operation || !connected) throw Error('Start cancelled.');
    await requestAck(command, expected);
    if (token !== operation || !connected) throw Error('Start cancelled.');
  }
}
$('mode-manual').addEventListener('click', () => chooseControl('manual'));
$('mode-rpm').addEventListener('click', () => chooseControl('rpm'));
$('drive-slider').addEventListener('input', event => syncDrive(event.target.value));
$('drive-pwm').addEventListener('input', event => syncDrive(event.target.value));
$('control-limit').addEventListener('change', () => { controls(); });
document.querySelectorAll('[data-drive]').forEach(button => button.addEventListener('click', () => syncDrive(button.dataset.drive)));
$('control-stop').addEventListener('click', () => { finishCalibration = false; void requestStop(); });
$('start-control').addEventListener('click', async () => {
  if (!connected || firmwareVersion < 3 || capturing() || !python) return;
  let settings;
  try {
    settings = controlSettings({ cap: $('control-limit').value, duration: $('control-duration').value,
      cpr: $('cpr').value, duty: $('drive-pwm').value, target: $('target-rpm').value,
      kp: $('control-kp').value, ki: $('control-ki').value }, controlMode);
  } catch (error) { status('control-status', error.message); return; }
  mode = 'configuring'; controls();
  const token = ++operation;
  try {
    await configure(controlCommands(settings), token);
    const r = { name: profile().motor_name + (controlMode === 'rpm' ? ' · PI ' : ' · Manual ') + new Date().toLocaleTimeString(),
      kind: 'usb', rows: [], complete: false, malformed: 0, profile: profile(), timestamp: new Date().toISOString(),
      control: { ...settings, telemetry: [] } };
    recordings.push(r); selected = recordings.length - 1; mode = controlMode;
    clearModel('Control recording. Use a separate fixed step to identify the plant.');
    refreshRecordings(); controls();
    await requestAck(controlMode === 'manual' ? 'm' : 'a', controlMode === 'manual' ? '# MODE MANUAL' : '# MODE SPEED');
    if (token !== operation) return;
    status('control-status', `${controlMode === 'rpm' ? 'RPM control' : 'Manual control'} started. Change the command and Apply; this session stops after ${settings.duration} seconds. Keep this tab visible.`);
    status('capture-status', 'Recording your live control session. Raw counts and device-reported PWM appear below.');
  } catch (error) {
    if (token !== operation) return;
    await requestStop('Start failed: ' + errorMessage(error));
    status('control-status', 'Could not start control: ' + errorMessage(error));
  }
});
$('apply-control').addEventListener('click', async () => {
  if (!['manual', 'rpm'].includes(mode) || applying) return;
  const token = operation, sessionMode = mode;
  applying = true; controls();
  try {
    const cap = current().control.cap;
    const value = sessionMode === 'manual' ? numberIn($('drive-pwm').value, 0, cap, 'PWM command', true)
      : numberIn($('target-rpm').value, 0, 5000, 'Target RPM');
    const command = sessionMode === 'manual' ? 'p' + value : 'r' + value.toFixed(6).replace(/\.?0+$/, '');
    await requestAck(command, sessionMode === 'manual' ? '# PWM ' + value : '# OK r');
    if (token !== operation || mode !== sessionMode) return;
    status('control-status', sessionMode === 'manual' ? `UNO acknowledged PWM ${value} / 255 (${fmt(value * 100 / 255, 1)}%).` : `UNO acknowledged target ${value} RPM. Watch measured speed and tracking error.`);
  } catch (error) {
    if (token === operation) {
      status('control-status', 'Command failed: ' + errorMessage(error));
      // Validation errors do not send anything; a missing device ACK ends the session.
      if (/acknowledge|Connection|disconnected/i.test(error.message)) await requestStop('Command acknowledgement failed.');
    }
  } finally { applying = false; controls(); }
});
$('import-model').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file || capturing()) return;
  try {
    if (file.size > 64000) throw Error('Choose a model report below 64 KB.');
    const text = await file.text();
    if (capturing()) throw Error('Stop the current session before importing a model.');
    const report = JSON.parse(text), fit = report.first_order_estimate;
    if (!fit || fit.K_units !== 'RPM per PWM percentage point') throw Error('Choose a My System model report with gain in RPM per PWM percentage point.');
    const K = numberIn(fit.K, .000001, 1000000, 'Model gain'), tau = numberIn(fit.tau, .000001, 1000000, 'Time constant');
    const cpr = numberIn(report.profile?.counts_per_rev, .001, 10000000, 'Report counts per revolution');
    if (validCpr() && Math.abs(cpr / profile().counts_per_rev - 1) > .01) throw Error(`Report uses ${cpr} counts/rev. Select the matching motor profile before importing this model.`);
    if (!validCpr()) setProfile(report.profile);
    controllerModel = { K, tau };
    status('pi-status', `Model imported: K ${fmt(K, 4)} RPM/% and τ ${fmt(tau, 4)} s. Calibration ${cpr} counts/rev. Suggest PI to fill starting gains; importing never starts the motor.`);
    if (fit.warnings?.length) status('pi-status', $('pi-status').textContent + ' Report notes: ' + fit.warnings.map(String).join(' '));
    controls();
  } catch (error) { status('pi-status', 'Import failed: ' + error.message); }
  event.target.value = '';
});
$('suggest-pi').addEventListener('click', () => {
  if (capturing() || !suggestFn || !(model || controllerModel)) return;
  try {
    const fit = controllerModel || model;
    const tuning = JSON.parse(suggestFn(JSON.stringify({ K: fit.K, tau: fit.tau })));
    $('control-kp').value = tuning.kp.toFixed(6); $('control-ki').value = tuning.ki.toFixed(6);
    status('pi-status', `Starting PI: Kp ${fmt(tuning.kp, 4)}, Ki ${fmt(tuning.ki, 4)}. Ideal response time ${fmt(tuning.response_time, 3)} s. Gain converted from % to 0–255 duty. Test tracking on your motor; this is not verified tuning.`);
    controls();
  } catch (error) { status('pi-status', errorMessage(error)); }
});

function sweepUI() {
  const ready = connected && firmwareReady && firmwareVersion >= 3 && mode === 'idle' && Boolean(sweepFn) && validCpr();
  $('start-sweep').disabled = !ready;
  $('stop-sweep').disabled = !connected || !(mode === 'sweep' || sweepStarting);
  for (const id of ['sweep-levels', 'sweep-dwell', 'sweep-cap']) $(id).disabled = capturing();
  const selectedTest = current()?.control?.mode === 'sweep';
  for (const id of ['download-sweep', 'download-sweep-report']) $(id).disabled = capturing() || !selectedTest || !sweepReport;
  status('sweep-badge', mode === 'sweep' ? 'Live · testing motor' : selectedTest ? (current().complete ? 'Saved test · complete' : 'Saved test · partial') : 'No test selected');
  $('sweep-badge').className = 'source-badge' + (mode === 'sweep' ? ' live' : '');
}
function readSweepPlan() {
  return sweepPlan({ levels: $('sweep-levels').value, dwell_seconds: $('sweep-dwell').value,
    cap: $('sweep-cap').value, cpr: $('cpr').value });
}
function previewSweepPlan() {
  try {
    // Plan duration does not require calibration; use a placeholder for this preview only.
    const plan = sweepPlan({ levels: $('sweep-levels').value, dwell_seconds: $('sweep-dwell').value,
      cap: $('sweep-cap').value, cpr: 1 });
    status('sweep-plan', `${plan.levels.join(' → ')} / 255 · ${plan.dwell_seconds} s per level · about ${plan.duration - 2} s of measurement, ${plan.duration} s UNO deadline. Keep this tab visible.`);
  } catch (error) { status('sweep-plan', error.message); }
}
function clearSweepReport() {
  if (!sweepReport) return;
  sweepReport = null;
  for (const id of ['sweep-highest', 'sweep-lowest', 'sweep-completed']) status(id, '—');
  $('sweep-rows').replaceChildren();
  if (typeof Plotly !== 'undefined') Plotly.purge('sweep-chart');
  $('sweep-chart').replaceChildren();
  status('sweep-result-note', 'Select a motor-test recording to review its per-level results.');
}
function reviewSweep(r) {
  if (!sweepFn || !validCpr() || !r.rows.length) return;
  try {
    sweepReport = JSON.parse(sweepFn(JSON.stringify({ rows: r.rows, cpr: profile().counts_per_rev,
      segments: r.control.segments, complete: r.complete })));
    status('sweep-highest', fmt(sweepReport.highest_mean_rpm, 1));
    status('sweep-lowest', sweepReport.lowest_tested_duty_with_motion == null ? '—' : sweepReport.lowest_tested_duty_with_motion + ' / 255');
    status('sweep-completed', sweepReport.completed_levels + ' / ' + r.control.levels.length);
    $('sweep-rows').replaceChildren();
    for (const level of sweepReport.levels) {
      const tr = document.createElement('tr');
      for (const value of [level.pwm_byte, fmt(level.pwm_percent, 1), fmt(level.mean_rpm, 1),
        level.drift_rpm == null ? '—' : fmt(level.drift_rpm, 1) + ' RPM', level.status]) {
        const td = document.createElement('td'); td.textContent = String(value); tr.append(td);
      }
      if (level.window_agreement) tr.lastChild.className = 'agreement';
      $('sweep-rows').append(tr);
    }
    status('sweep-result-note', sweepReport.agreement_rule + ' ' + sweepReport.warnings.join(' '));
    if (typeof Plotly !== 'undefined') {
      if ($('sweep-chart').querySelector('p')) $('sweep-chart').replaceChildren();
      const plot = layout('End-window mean speed (RPM)', true);
      plot.xaxis.title = 'Tested PWM duty (0–255)'; plot.xaxis.range = [0, Math.max(1, r.control.cap) * 1.05];
      const levels = sweepReport.levels.filter(v => v.mean_rpm != null);
      void Plotly.react('sweep-chart', [{ type: 'scatter', mode: 'markers', x: levels.map(v => v.pwm_byte),
        y: levels.map(v => v.mean_rpm), text: levels.map(v => v.status), name: 'Measured window mean',
        marker: { size: 10, color: levels.map(v => v.window_agreement ? '#7fe0ff' : '#ffb36b'),
          symbol: levels.map(v => v.completed ? 'circle' : 'x') },
        hovertemplate: 'PWM %{x} / 255<br>%{y:.1f} RPM<br>%{text}<extra></extra>' }], plot, plotConfig);
    }
  } catch (error) { clearSweepReport(); status('sweep-result-note', 'Could not summarize test: ' + errorMessage(error)); }
}
function advanceSweep(row) {
  const run = sweepRun;
  try {
    const action = run.observe(row);
    if (!action) return;
    if (action.type === 'finish') {
      status('sweep-status', 'All levels and the zero-command tail recorded. Waiting for Stop acknowledgement…');
      void requestStop('Automatic motor test completed.', true); return;
    }
    const token = operation;
    const description = action.duty === 0 ? 'Levels recorded; measuring the zero-command tail.'
      : `Level ${run.index + 1} / ${run.plan.levels.length} · PWM ${action.duty} / 255 · recording ${run.plan.dwell_seconds} seconds.`;
    status('sweep-status', description);
    void requestAck('p' + action.duty, '# PWM ' + action.duty).then(() => {
      if (run === sweepRun && mode === 'sweep' && token === operation) run.acknowledge();
    }).catch(error => {
      if (run === sweepRun && mode === 'sweep' && token === operation) void requestStop('Automatic test command failed: ' + errorMessage(error));
    });
  } catch (error) { void requestStop('Automatic test stopped: ' + errorMessage(error)); }
}
$('start-sweep').addEventListener('click', async () => {
  if (!connected || firmwareVersion < 3 || capturing() || !sweepFn) return;
  let plan;
  try { plan = readSweepPlan(); }
  catch (error) { status('sweep-status', error.message); return; }
  sweepStarting = true; mode = 'configuring'; controls();
  const token = ++operation;
  try {
    await configure(controlCommands({ ...plan, mode: 'manual', duty: 0 }), token);
    sweepRun = new SweepScheduler(plan);
    const r = { name: profile().motor_name + ' · Automatic test ' + new Date().toLocaleTimeString(), kind: 'usb',
      rows: [], complete: false, malformed: 0, profile: profile(), timestamp: new Date().toISOString(),
      control: { ...plan, segments: sweepRun.segments, telemetry: [] } };
    recordings.push(r); selected = recordings.length - 1; mode = 'sweep';
    clearSweepReport(); clearModel('Automatic PWM test. Record a separate fixed step for plant identification.');
    refreshRecordings(); controls();
    await requestAck('m', '# MODE MANUAL');
    if (token !== operation) return;
    status('sweep-status', 'Recording a one-second zero-command baseline. PWM levels will follow automatically. Keep this tab visible.');
    status('capture-status', 'Recording an automatic motor test. Reported PWM, timestamps and counts are retained.');
  } catch (error) {
    if (token !== operation) return;
    await requestStop('Automatic test start failed: ' + errorMessage(error));
    status('sweep-status', 'Could not start test: ' + errorMessage(error));
  } finally { sweepStarting = false; controls(); }
});
$('stop-sweep').addEventListener('click', () => { void requestStop('Motor test stopped by user.'); });
for (const id of ['sweep-levels', 'sweep-dwell', 'sweep-cap']) $(id).addEventListener('input', previewSweepPlan);
$('download-sweep').addEventListener('click', () => {
  if (!sweepReport || current()?.control?.mode !== 'sweep') return;
  const metadata = { profile: profile(), test: current().control, complete: current().complete,
    captured_at: current().timestamp, note: 'Measured means under this supply/load; not manufacturer-rated maximum speed.' };
  const fields = ['pwm_byte', 'pwm_percent', 'mean_rpm', 'previous_mean_rpm', 'drift_rpm', 'completed', 'window_agreement', 'status'];
  download(slug() + '-motor-test-summary.csv', '# metadata ' + JSON.stringify(metadata) + '\n' + fields.join(',') + '\n'
    + sweepReport.levels.map(v => fields.map(k => v[k] == null ? '' : String(v[k])).join(',')).join('\n') + '\n', 'text/csv;charset=utf-8');
});
$('download-sweep-report').addEventListener('click', () => {
  if (!sweepReport || current()?.control?.mode !== 'sweep') return;
  download(slug() + '-motor-test.json', JSON.stringify({ profile: profile(), captured_at: current().timestamp,
    complete: current().complete, control: current().control, results: sweepReport }, null, 2), 'application/json');
});
previewSweepPlan();
