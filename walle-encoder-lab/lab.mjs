import { LabSerial } from './serial.mjs?v=11';
import { advancePose, calibrateTrials, CONVENTION, delta32, difference, distanceTrial, elapsed32, EMPTY_PROFILE, numberIn,
  ORIGIN, profileFrom, pwmLevels, stats, tableCsv, waveCsv, waveform, wheelSpeed } from './analysis.mjs?v=11';
import { SafetySession } from './m5/safety.mjs?v=10';
import { graph } from './m5/chart.mjs?v=10';
import { SimulatedRobot, SIM_PROFILE, SCENARIOS } from './m4/simulation.mjs?v=11';
import { explainCapture, explainError, explainRun, explainTrial, reasonName } from './m4/diagnose.mjs?v=11';
import { battery, evidence, readings } from './m4/panel.mjs?v=11';
import { bestSet, chosen as chosenSet, emptyHistory, endAngle, fillSpeeds, follow, HOLDS, oneSet, pickRows, poolRows, readingsOf, readLabFile, side, straightTo } from './m4/data.mjs?v=11';
import { CHUNK, Keeper } from './m4/store.mjs?v=11';
import { Replay } from './m4/replay.mjs?v=11';
import { CellView, COLORS, CounterView, deadText, DeadView, deadZone, DiscView, dotStrip, FloorView, levelMeans, pwmPlot, RulerView,
  narrow, Scope, SIDE, SpeedView, TurnView } from './m4/views.mjs?v=11';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const get = id => $(id).value;
const field = (id, low, high, name, integer = false) => numberIn(get(id), low, high, name, integer);
const fmt = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits).replace(/^-(0(\.0+)?)$/, '$1') : '—';
const esc = s => String(s ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const profileKey = 'walle-encoder-lab-profile-v1', rowLimit = 12000, TOP_PWM = 255, SAFE_PWM = 180;

/* ---------- Sections and settings ---------- */
const SECTIONS = [
  ['overview', 'Setup', 'Overview & Connection', 'Prepare the robot, connect it and work through the milestone.'],
  ['logic', 'Task 1', 'Encoder Signals', 'Watch A and B switch, and read the direction from the one that switches first.'],
  ['turns', 'Task 1', 'Counts per Turn', 'Turn a wheel by hand a known number of times. The lab divides the counts by the turns.'],
  ['counters', 'Task 2', 'Interrupt vs PCNT', 'Both counters watch the same edges. Compare their totals at full speed.'],
  ['calibration', 'Task 3', 'Ticks per mm', 'Push the robot along a 1 m ruler five times with motor power off.'],
  ['motors', 'Task 4', 'Speed vs PWM', 'Run several power levels and see how fast each wheel turns.'],
  ['deadzone', 'Task 4', 'Dead Zone', 'Find the lowest power that moves each wheel from rest. Test one wheel at a time.'],
  ['odometry', 'Task 5', 'Position & Heading', 'Follow x, y and heading from both wheels, starting from the point you set as zero.'],
  ['distance', 'Pass test', '180 mm Test', 'The robot drives one cell and stops by encoder count. You check it with a ruler.'],
  ['reports', 'Submit', 'Reports & Export', 'Download what the milestone asks for before you close this tab.']
].map(([id, task, name, guide]) => ({ id, task, name, guide }));
const number = (label, unit, value, min, max, step, help) => ({ label, unit, value, min, max, step, help });
const FIELDS = {
  'capture-ms': number('Capture length', 'ms', 200, 5, 3000, 10, 'How long to record. The ESP32 keeps 4,096 edges, so fast wheels need a short capture.'),
  'cal-turns': number('Full turns', '', 5, 1, 10000, 1, 'How many full turns you will make. More turns make the start and stop error smaller.'),
  theoretical: { ...number('Expected counts', 'per turn', '', .001, 1e6, 'any', 'Optional. Counts per turn from the encoder data sheet and gear ratio, only if you checked both.'), optional: true },
  'cal-distance': number('Ruler distance', 'mm', 1000, 1, 100000, 1, 'The distance you push the robot. The milestone asks for 1 m.'),
  pwm: number('PWM', '1–255', 127, 1, TOP_PWM, 1, 'Power for one run. WALL.E stays at 180 or less. Go higher only if your motor and driver are rated for it.'),
  levels: { ...number('Sweep levels', '2 to 10 values up to 255', '35, 55, 75, 95, 120, 127', null, null, null, 'The sweep runs each level once, lowest first, and rests in between.'), text: true, wide: true },
  'dead-levels': { ...number('Test levels', '2 to 10 values up to 255', '5, 10, 15, 20, 25, 30, 35, 40', null, null, null, 'Each level starts from rest. Close levels find the start point more exactly.'), text: true, wide: true },
  'motor-ms': number('Time per level', 'ms', 3000, 1500, 8000, 100, 'The second half of each run, up to 2 s, gives the average speed.'),
  'motor-select': { label: 'Motors', unit: '', value: '3', options: { 3: 'Both', 1: 'Left only', 2: 'Right only' }, help: 'Which motors get power.' },
  'motor-direction': { label: 'Direction', unit: '', value: '1', options: { 1: 'Forward', '-1': 'Reverse' }, help: 'Forward sets IN1 high, reverse sets IN2 high.' },
  'target-mm': number('Target', 'mm', 180, 1, 100000, 1, 'One cell is 180 mm. Other distances are fine for practice but do not count.'),
  'test-pwm': number('Cruise PWM', '1–127', 120, 1, 127, 1, 'Power for most of the way.'),
  approach: number('Approach PWM', '1–127', 75, 1, 127, 1, 'Power near the target. Lower rolls less after the stop, but must stay above the dead zone.'),
  'ticks-left': { ...number('Left ticks', 'per mm', '', .000001, 1e7, 'any', 'Counts for 1 mm on the left. The 1 m pushes fill it.'), robot: true },
  'ticks-right': { ...number('Right ticks', 'per mm', '', .000001, 1e7, 'any', 'Counts for 1 mm on the right. The 1 m pushes fill it.'), robot: true },
  'cpr-left': { ...number('Left counts', 'per turn', '', .000001, 1e7, 'any', 'Counts for one full turn of the left wheel.'), robot: true },
  'cpr-right': { ...number('Right counts', 'per turn', '', .000001, 1e7, 'any', 'Counts for one full turn of the right wheel.'), robot: true },
  'sign-left': { label: 'Left sign', unit: '', value: '1', options: { 1: '+1', '-1': '−1' }, robot: true, help: 'Flip it if the left count goes down when the wheel rolls forward.' },
  'sign-right': { label: 'Right sign', unit: '', value: '1', options: { 1: '+1', '-1': '−1' }, robot: true, help: 'Flip it if the right count goes down when the wheel rolls forward.' },
  track: { ...number('Track width', 'mm', '', .000001, 1e7, 'any', 'Distance between the middles of the two wheels. The heading depends on it.'), robot: true },
  'wheel-diameter': { ...number('Wheel diameter', 'mm', '', .000001, 1e7, 'any', 'For reference. Distances use ticks per mm, not this.'), robot: true },
  'profile-name': { ...number('Name', '', '', null, null, null, 'A name for this set of numbers.'), text: true, robot: true }
};
const ESSENTIAL = { logic: ['capture-ms'], turns: ['cal-turns', 'theoretical'], counters: ['pwm', 'motor-ms', 'motor-select', 'motor-direction'], calibration: ['cal-distance'],
  motors: ['levels', 'pwm', 'motor-ms', 'motor-select', 'motor-direction'], deadzone: ['dead-levels', 'motor-ms', 'motor-direction'], odometry: ['track', 'ticks-left', 'ticks-right', 'sign-left', 'sign-right'], distance: ['target-mm', 'test-pwm', 'approach'] };
const POWERED = { counters: 1, motors: 1, deadzone: 1, distance: 1 };

/* ---------- State ---------- */
const history = emptyHistory(), files = [], view = {}, lab = { history, files, view };
const truncated = new Set(), safety = new SafetySession(), simulated = new SimulatedRobot(), keeper = new Keeper({ onState: showSaveState });
let saved = profileFrom(EMPTY_PROFILE), loadProblem = '';
try { const text = localStorage.getItem(profileKey); if (text) saved = profileFrom(JSON.parse(text)); } catch { loadProblem = 'The saved robot numbers could not be read.'; }
let profile = saved, link = null, capabilities = null, current = null, freshAt = 0, connectionEpoch = 0, timeline = 0, rate = 0;
let section = 'overview', setGroup = 'test', source = 'live', synthetic = false, job = null, connecting = false;
let capture = null, wave = null, receiving = null, captureRequest = null, captureTimer, suppressed = false;
let calStart = null, external = null, pendingDistance = null, pose = { ...ORIGIN }, poseStart = 0, previousPoseSample = null;
let resultAwaiter = null, queued = false, compareStart = 0, runNumber = 0, lastRun = null, verdict = {}, lastReason = null, playing = null, distanceLive = null, pathId = 1, poseStill = true, fileId = 1, savedAt = '';
const pick = { mask: '3', by: 'hand', wheel: '0', dead: '1' };

/* ---------- Small helpers ---------- */
function say(text, error = false) { $('notice').textContent = (error ? 'Warning: ' : '') + text; $('notice').className = error ? 'error' : 'muted'; }
function fault(message) {
  const e = explainError(message) || { title: String(message) };
  $('fault-text').innerHTML = `<b>${esc(e.title)}</b>` + (e.where ? ` <span>Where: ${esc(e.where)}.</span>` : '') + (e.fix ? ` <span>${esc(e.fix)}</span>` : '');
  $('fault').hidden = false;
}
$('ack-fault').onclick = () => { $('fault').hidden = true; };
// Every button goes through here, so each problem says what happened, where and what to do.
function guarded(action) {
  return async event => {
    try { await action(event); }
    catch (error) {
      const text = (error.name === 'NotFoundError' ? 'NotFoundError ' : '') + (error.message || String(error));
      if (!/cancelled|Stop requested/i.test(text)) explainError(text) ? fault(text) : say(text, true);
    }
    render();
  };
}
function click(id, action) { $(id).addEventListener('click', guarded(action)); }
// Long lists keep the newest rows. The oldest block goes first, and the page says so once.
function add(kind, row) {
  history[kind].push(row);
  // A new measurement is always on screen, also when an opened file was selected.
  if (['cpr', 'ticks', 'motor', 'distance'].includes(kind) && typeof view[kind] === 'number') setView(kind, oneSet(kind) ? 'here' : 'all');
  if (history[kind].length >= rowLimit + CHUNK) {
    history[kind].splice(0, CHUNK); keeper.dropped(kind);
    if (!truncated.has(kind)) { truncated.add(kind); if (kind === 'raw') say(`Only the newest ${rowLimit} motor readings are kept. Export the older runs you need.`, true); }
  }
  keeper.mark(kind);
}
function table(id, headings, rows) {
  $(id).innerHTML = rows.length ? `<table><thead><tr>${headings.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>` : '<p class="empty">Nothing recorded yet.</p>';
}
const cells = list => list.map(v => `<td>${esc(v)}</td>`).join('');
function segment(id, label, options, value, onPick) {
  const box = $(id); box.className = 'seg'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
  const draw = now => { for (const b of box.children) { b.classList.toggle('active', b.dataset.value === String(now)); b.setAttribute('aria-pressed', String(b.dataset.value === String(now))); } };
  box.replaceChildren(...Object.entries(options).map(([key, name]) => { const b = document.createElement('button'); b.textContent = name; b.dataset.value = key; b.onclick = () => { onPick(key); draw(key); render(); }; return b; }));
  draw(value); return draw;
}
// Plain text inputs keep Latin digits in every browser language; Arabic digits are converted as they are typed.
function latinNumbers(el) {
  el.type = 'text'; el.inputMode = 'decimal'; el.autocomplete = 'off';
  el.addEventListener('input', () => { const v = el.value.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.').replace('،', ','); if (v !== el.value) el.value = v; }, true);
  el.addEventListener('keydown', e => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || !el.value.trim() || !Number.isFinite(Number(el.value)) || !el.step) return;
    e.preventDefault(); const step = Number(el.step) || 1, lo = el.min === '' ? -Infinity : Number(el.min), hi = el.max === '' ? Infinity : Number(el.max);
    el.value = String(+Math.max(lo, Math.min(hi, Number(el.value) + (e.key === 'ArrowUp' ? step : -step))).toFixed(4)); el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change'));
  });
}

/* ---------- Settings ---------- */
for (const [id, spec] of Object.entries(FIELDS)) {
  const node = document.createElement('label'), el = document.createElement(spec.options ? 'select' : 'input');
  node.innerHTML = `<span>${spec.label} <i>${spec.unit}</i></span>`; el.id = id; node.dataset.field = id; node.classList.toggle('wide', !!spec.wide);
  if (spec.options) for (const [value, name] of Object.entries(spec.options).sort((a, b) => b[0] - a[0])) el.add(new Option(name, value));
  else if (spec.text) { el.type = 'text'; el.maxLength = spec.robot ? 80 : 48; if (!spec.robot) latinNumbers(el); }
  else { el.type = 'number'; el.min = spec.min; el.max = spec.max; el.step = spec.step; latinNumbers(el); }
  el.value = spec.value;
  const range = spec.options || spec.text || spec.robot ? '' : ` Allowed: ${spec.min} to ${spec.max}.`;
  el.onfocus = () => { $('set-help').innerHTML = `<b>${spec.label}.</b> ${spec.help}${range}`; };
  el.addEventListener(spec.options ? 'change' : 'input', () => { if (id === 'pwm') drawPwm(); render(); });
  node.append(el); $('fields').append(node);
}
for (const [id, name] of [['test', 'This test'], ['robot', 'Robot numbers']]) { const b = document.createElement('button'); b.textContent = name; b.dataset.set = id; b.onclick = () => { setGroup = id; showFields(); }; $('set-tabs').append(b); }
try { $('config').open = localStorage.getItem('walle-m4-settings-open') !== 'false'; } catch {}
$('config').ontoggle = () => { try { localStorage.setItem('walle-m4-settings-open', String($('config').open)); } catch {} };
const essential = () => [...(ESSENTIAL[section] ?? []), ...(section === 'logic' && pick.by === 'motor' ? ['pwm', 'motor-select', 'motor-direction'] : [])];
function showFields() {
  const list = essential();
  for (const node of $('fields').children) { const id = node.dataset.field, show = setGroup === 'robot' ? !!FIELDS[id].robot : list.includes(id); node.hidden = !show; node.style.order = setGroup === 'robot' ? 0 : list.indexOf(id); }
  for (const b of $('set-tabs').children) { b.classList.toggle('active', b.dataset.set === setGroup); b.setAttribute('aria-pressed', String(b.dataset.set === setGroup)); }
  $('profile-tools').hidden = setGroup !== 'robot' && section !== 'odometry';
  $('set-help').textContent = setGroup === 'robot' ? 'These describe your robot. Calibration fills most of them. M5 reads them too.' : 'The values for this test. Click one to see what it does.';
}
// Checks one box without throwing, for the red outline and the summary line.
function badFields() {
  const bad = {};
  for (const id of essential()) {
    const spec = FIELDS[id], text = get(id).trim();
    try {
      if (spec.options || (!text && (spec.optional || spec.robot))) continue;
      if (id === 'levels' || id === 'dead-levels') pwmLevels(text); else field(id, spec.min, spec.max, spec.label, spec.step === 1);
    } catch (error) { bad[id] = error.message; }
  }
  if (section === 'distance' && !bad.approach && !bad['test-pwm'] && Number(get('approach')) > Number(get('test-pwm'))) bad.approach = 'Approach PWM must not be above Cruise PWM.';
  return bad;
}
function showProfile() {
  const values = { 'profile-name': profile.name, 'cpr-left': profile.cpr[0], 'cpr-right': profile.cpr[1], 'ticks-left': profile.ticks[0], 'ticks-right': profile.ticks[1],
    'wheel-diameter': profile.diameter, track: profile.track, 'sign-left': profile.signs[0], 'sign-right': profile.signs[1] };
  for (const [id, value] of Object.entries(values)) $(id).value = typeof value === 'number' && !Number.isInteger(value) ? String(+value.toFixed(6)) : value ?? '';
}
const optional = id => get(id).trim() ? field(id, .000001, 10000000, FIELDS[id].label) : null;
function saveProfile(next) {
  if (job) throw Error('Stop the active experiment before changing the robot numbers.');
  profile = profileFrom(next);
  // Simulated numbers live only as long as the simulation.
  if (!synthetic) { saved = profile; localStorage.setItem(profileKey, JSON.stringify(profile)); }
  resetPose(); showProfile();
  say(synthetic ? 'Used for this simulation only. Your saved robot numbers did not change.' : 'Robot numbers saved in this browser.');
}
click('save-profile', () => saveProfile({ ...profile, name: get('profile-name').trim(), cpr: [optional('cpr-left'), optional('cpr-right')], ticks: [optional('ticks-left'), optional('ticks-right')],
  diameter: optional('wheel-diameter'), track: optional('track'), signs: [Number(get('sign-left')), Number(get('sign-right'))] }));
$('profile-import').addEventListener('change', guarded(async event => { const value = await readFile(event, 65536); if (value !== null) saveProfile(JSON.parse(value)); }));
async function readFile(event, maxBytes) {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return null;
  if (file.size > maxBytes) throw Error('This file is too large for the lab.');
  return file.text();
}

/* ---------- Navigation ---------- */
for (const task of [...new Set(SECTIONS.map(s => s.task))]) {
  const items = SECTIONS.filter(s => s.task === task), group = document.createElement('div');
  group.className = 'nav-group'; group.dataset.task = task; group.style.gridColumn = 'span ' + items.length;
  group.innerHTML = `<span style="grid-column:span ${items.length}">${task}</span>`;
  for (const s of items) { const b = document.createElement('button'); b.textContent = s.name; b.dataset.section = s.id; b.onclick = () => go(s.id); group.append(b); }
  $('nav').append(group);
}
function go(id) {
  if (job?.powered) { say('Stop the current run before changing the test.', true); return; }
  if (location.hash.slice(1) === id) chooseSection(); else location.hash = id;
}
function chooseSection() {
  const wanted = location.hash.slice(1), chosen = SECTIONS.find(s => s.id === wanted) ?? SECTIONS[0], before = section;
  section = chosen.id; if (before !== section) setGroup = 'test'; stopPlaying();
  for (const el of all('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(section);
  for (const b of all('#nav button')) { b.classList.toggle('active', b.dataset.section === section); b.dataset.section === section ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  const tab = document.querySelector('#nav button.active'), strip = $('nav'); strip.scrollLeft += tab.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - tab.offsetWidth) / 2;
  $('section-title').textContent = chosen.name; $('section-guide').textContent = chosen.guide;
  $('experiment-panel').hidden = section === 'reports';
  document.querySelector(`.runbar[data-for="${section}"] .scenario-slot`)?.append(scenarioLabel);
  replay.close(); showFields(); drawPwm(); refresh();
}
function refresh() { chartAt = pathsAt = 0; renderFrom(); renderTrials(); renderDistance(); renderMotorTable(); renderCaptures(); renderPaths(); renderFiles(); render(); }
window.addEventListener('hashchange', chooseSection);
const scenario = document.createElement('select'), scenarioLabel = document.createElement('label');
scenarioLabel.className = 'scenario-label'; scenarioLabel.textContent = 'Simulation scenario'; scenarioLabel.append(scenario);
for (const [value, name] of Object.entries(SCENARIOS)) scenario.add(new Option(name, value));
scenario.onchange = () => { simulated.scenario = scenario.value; };
segment('seg-mask', 'Wheels to record', { 3: 'Both', 1: 'Left', 2: 'Right' }, pick.mask, v => { pick.mask = v; });
segment('seg-by', 'What turns the wheel', { hand: 'By hand', motor: 'By motor' }, pick.by, v => { pick.by = v; showFields(); });
segment('seg-wheel', 'Wheel', { 0: 'Left', 1: 'Right' }, pick.wheel, v => { pick.wheel = v; });
segment('seg-dead', 'Wheel to test', { 1: 'Left', 2: 'Right', 3: 'Both' }, pick.dead, v => { pick.dead = v; });
const setPwm = segment('seg-pwm', 'PWM presets', { 65: '65', 127: '127', 180: '180', 255: '255' }, 127, v => { $('pwm').value = v; });
function drawPwm() { setPwm(Number(get('pwm'))); }

/* ---------- Connection and safety ---------- */
const age = () => freshAt ? performance.now() - freshAt : Infinity;
const fresh = () => !!current && age() <= 550 && !suppressed;
const connected = () => !!capabilities;
function resetSafety(reason) { safety.reset(reason); $('armed').checked = false; }
$('setup').onchange = () => { safety.setSetup(get('setup')); render(); };
$('armed').onchange = () => { safety.confirm($('armed').checked, fresh()); if (!safety.confirmed && job?.powered) void emergencyStop(); render(); };
// Lifted or floor both work for motor tests, because the dead zone depends on the load. One cell needs the floor.
const permitted = () => section === 'distance' ? safety.permits('floor', fresh()) : safety.permits(safety.setup, fresh());
function disposeConnection(message) {
  const wasSynthetic = synthetic;
  link = capabilities = current = previousPoseSample = null; calStart = external = pendingDistance = distanceLive = null; freshAt = 0; rate = 0; suppressed = false;
  ++connectionEpoch; synthetic = false; source = 'live'; safety.connection('disconnected'); $('setup').value = ''; $('armed').checked = false;
  abortJob(message); clearCaptureWait(); document.body.classList.remove('simulated');
  if (wasSynthetic) { profile = saved; resetPose(); showProfile(); }
  render();
}
async function connect(serial) {
  if (!serial) throw Error('Web Serial needs desktop Chromium on HTTPS or localhost.');
  connecting = true; render();
  const next = new LabSerial(serial, { onFrame, onLoss: message => { disposeConnection(message); fault(message); } });
  try {
    const caps = await next.open();
    if (next.closing) throw Error('Device disconnected during identification.');
    link = next; capabilities = caps; synthetic = serial.walleSynthetic === true; source = synthetic ? 'synthetic' : 'live'; ++connectionEpoch;
    safety.connection(synthetic ? 'simulation' : 'hardware'); $('fault').hidden = true; verdict = {};
    if (serial === simulated) { profile = profileFrom(SIM_PROFILE); resetPose(); showProfile(); document.body.classList.add('simulated'); }
    if (!caps.ready) fault('The ESP32 could not start its counters or PWM. Press EN. If it returns, upload the M4 sketch again.');
    say(serial === simulated ? 'Simulation only. Nothing is sent to a robot, and these rows never count as evidence.' : 'Connected. The M4 sketch answered. Motors are off.');
  } catch (error) { await next.close(); throw error; }
  finally { connecting = false; refresh(); }
}
click('connect', () => connect(navigator.serial));
click('simulate', () => connect(simulated));
click('disconnect', async () => { const old = link; disposeConnection('Disconnected by operator.'); refresh(); say('Disconnected. Your measurements are still here.'); await old?.close(); });
async function emergencyStop(message = 'Stop requested.') {
  const device = link;
  abortJob(message); stopPlaying(); resetSafety('STOP requested; check the robot before confirming again.');
  if (!device) return;
  try { await device.request('STOP'); say('The ESP32 confirmed STOP. Motor output is off.'); }
  catch { await device.close(); disposeConnection('Stop acknowledgement lost.'); fault('Stop acknowledgement lost.'); }
}
click('stop', () => emergencyStop());
document.addEventListener('visibilitychange', () => { if (document.hidden && (job?.powered || captureRequest?.powered)) { void emergencyStop('Tab hidden; powered experiment cancelled.'); say('The tab was hidden, so the run was stopped.', true); } });
window.addEventListener('pagehide', () => { if (link?.verified) void link.close(); });

/* ---------- Telemetry ---------- */
function onFrame({ tag, fields: f }) {
  if (tag === 'T') {
    const [ms, generation, left, right, pcntLeft, pcntRight, invalidLeft, invalidRight, pwmLeft, pwmRight, adcMv] = f;
    const previous = current, dt = previous ? elapsed32(ms, previous.ms) : 0;
    const continuous = previous && dt > 0 && dt <= 1500 && generation === previous.generation && !suppressed;
    timeline += continuous ? dt : 100;
    if (freshAt) { const seconds = (performance.now() - freshAt) / 1000; if (seconds > 0) rate = rate ? rate * .85 + .15 / seconds : 1 / seconds; }
    freshAt = performance.now();
    const counts = [left, right], pcounts = [pcntLeft, pcntRight], pwm = [pwmLeft, pwmRight];
    const changes = continuous ? counts.map((value, i) => delta32(value, previous.counts[i])) : [null, null];
    const speeds = changes.map((value, i) => wheelSpeed(value, dt && continuous ? dt / 1000 : null, profile.cpr[i], profile.ticks[i], profile.signs[i]));
    current = { ms, t: timeline, generation, counts, pcounts, invalid: [invalidLeft, invalidRight], pwm, changes, speeds, battery: adcMv * 6.1 / 1000, source };
    const leftDiff = difference(left, pcntLeft), rightDiff = difference(right, pcntRight);
    const row = { source, connection: connectionEpoch, time_ms: timeline, device_ms: ms, epoch: generation,
      irq_left: left, irq_right: right, pcnt_left: pcntLeft, pcnt_right: pcntRight, invalid_left: invalidLeft, invalid_right: invalidRight, pwm_left: pwmLeft, pwm_right: pwmRight,
      delta_left: leftDiff.absolute, delta_right: rightDiff.absolute, pct_left: leftDiff.percent, pct_right: rightDiff.percent,
      cps_left: speeds[0].cps, cps_right: speeds[1].cps, rpm_left: speeds[0].rpm, rpm_right: speeds[1].rpm, mm_s_left: speeds[0].mm_s, mm_s_right: speeds[1].mm_s, battery_est_v: current.battery };
    add('comparison', row);
    if (job?.pulse) job.pulse.samples.push(row);
    const cell = distanceLive?.connection === connectionEpoch && timeline <= (distanceLive.until ?? Infinity) ? distanceLive : null;
    if (cell) { cell.rows.push(row); add('raw', { mode: 'distance', request_pwm: cell.pwm, ...row, run: cell.id }); }
    else if (job?.pulse) add('raw', { mode: job.kind, request_pwm: job.pulse.duty, ...row, run: job.id ?? 0 });
    if (continuous && previousPoseSample === previous && profile.track && profile.ticks.every(Boolean)) {
      const before = pose;
      pose = advancePose(pose, profile.signs[0] * changes[0] / profile.ticks[0], profile.signs[1] * changes[1] / profile.ticks[1], profile.track, dt / 1000);
      // Rows only while the robot moves, with the resting point before and after each move.
      const still = !changes.some(Boolean), keep = (t, p) => add('odometry', { source, time_ms: t - poseStart, ...p, heading_deg: p.heading * 180 / Math.PI, path: pathId });
      if (!still && poseStill) keep(timeline - dt, { ...before, v: 0, omega: 0 });
      if (!still || !poseStill) keep(timeline, pose);
      poseStill = still;
    }
    previousPoseSample = current; suppressed = false; requestRender();
  } else if (tag === 'W' && captureRequest && (captureRequest.id == null || f[0] === captureRequest.id)) {
    captureRequest.id = f[0]; receiving = { id: f[0], mask: f[1], initial: f[2], duration: f[3], source, events: [] };
  } else if (tag === 'E' && receiving) {
    const [time, state] = f;
    if (receiving.events.length >= 4096 || time < (receiving.events.at(-1)?.[0] ?? 0) || time > receiving.duration) { clearCaptureWait(); fault('Invalid capture transfer.'); }
    else receiving.events.push([time, state]);
  } else if (tag === 'Z' && receiving && f[0] === receiving.id) {
    if (f[1] !== receiving.events.length) { clearCaptureWait(); fault('Incomplete capture transfer.'); }
    else {
      const fresh = { ...receiving, dropped: f[2], n: (history.captures.at(-1)?.n ?? 0) + 1, at: Date.now() }; clearCaptureWait();
      history.captures.push(fresh); if (history.captures.length > 24) history.captures.shift(); keeper.mark('captures', true); setCapture(fresh); renderCaptures();
    }
  } else if (tag === 'R' && resultAwaiter?.id === f[0]) {
    const pending = resultAwaiter; resultAwaiter = null;
    pending.resolve({ id: f[0], reason: f[1], elapsed: f[2], counts: [f[3], f[4]], pcnt: [f[5], f[6]] });
  } else if (tag === 'X') fault('Device rejected command · ' + f[1]);
}
function requireSample() { if (!fresh()) throw Error('Wait for fresh count telemetry.'); return current; }

/* ---------- Experiments ---------- */
function beginJob(kind, powered = true) {
  if (!link || !capabilities?.ready || job || captureRequest) throw Error('Connect the robot and finish the current experiment first.');
  if (powered && !synthetic && !permitted()) throw Error(section === 'distance' ? 'Choose "On the floor" and tick the safety check first.' : 'Choose where the robot is and tick the safety check first.');
  const next = { kind, powered, device: link, cancelled: false }; job = next; $('fault').hidden = true; replay.close(); render(); return next;
}
function finishJob(next) { if (job === next) { job = null; render(); } }
function abortJob(message) { if (job) job.cancelled = true; if (resultAwaiter) resultAwaiter.reject(Error(message + ' cancelled')); resultAwaiter = null; }
function currentJob(next) { if (next.cancelled || job !== next || next.device !== link) throw Error('Experiment cancelled or USB disconnected.'); }
async function poweredCommand(next, command, args) {
  const device = next.device; currentJob(next);
  await device.request('ARM'); currentJob(next);
  const [id, , pwmL, pwmR] = await device.request(command, ...args); currentJob(next);
  return { id, applied: [pwmL, pwmR] };
}
function waitResult(id, limit) {
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => { if (resultAwaiter?.id === id) resultAwaiter = null; reject(Error('Firmware did not send a motion result.')); }, limit);
    resultAwaiter = { id, resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } };
  });
}
async function recoverExperiment(error, next) { if (link === next.device && !next.cancelled) await emergencyStop(error.message); throw error; }

/* Signals */
const scope = new Scope($('scope'), { onChange: () => renderCursor() });
let discs = new DiscView($('discs'));
const waves = new WeakMap(), waveOf = c => waves.get(c) ?? (waves.set(c, waveform(c)), waves.get(c));
// Which of the four wheel directions a list of captures shows, with both channels switching.
function seenIn(list) {
  const seen = new Set();
  for (const c of list) waveOf(c).wheels.forEach((w, i) => { if (c.mask & 1 << i && w.net && [0, 1].every(k => waveOf(c).traces.find(t => t.i === i * 2 + k)?.points.length > 2)) seen.add('LR'[i] + (w.net > 0 ? '+' : '-')); });
  return seen;
}
function clearCaptureWait() { clearTimeout(captureTimer); captureRequest = receiving = null; requestRender(); }
function setCapture(value) {
  capture = value; wave = waveOf(value); stopPlaying(); scope.set(capture, wave);
  verdict.logic = { ...explainCapture(value, wave), source: value.source };
  say(`${value.events.length} edges in ${fmt(value.duration / 1000, 0)} ms.` + (value.source === 'imported' ? ' Opened from a file.' : value.dropped ? ` BUFFER OVERFLOW: ${value.dropped} edges did not fit.` : ''), value.dropped > 0);
  requestRender();
}
async function acquire(powered) {
  const duration = field('capture-ms', 5, 3000, 'Capture length', true), mask = Number(pick.mask), next = beginJob('waveform', powered);
  try {
    const settings = powered ? motorSettings([field('pwm', 1, TOP_PWM, 'PWM', true)]) : null;
    suppressed = true; previousPoseSample = null;
    const [left, right] = settings ? duties(settings, settings.levels[0]) : [0, 0], transfer = { id: null, powered, until: performance.now() + duration };
    captureRequest = transfer;
    const ack = powered ? await poweredCommand(next, 'DRIVECAP', [left, right, Math.max(duration, 100), settings.direction, settings.direction, mask, duration])
      : { id: (await next.device.request('CAP', mask, duration))[0] };
    if (captureRequest === transfer) {
      transfer.id = ack.id;
      captureTimer = setTimeout(() => { clearCaptureWait(); fault('Capture transfer timed out.'); }, duration + 16000);
      say(powered || synthetic ? 'Recording edges.' : 'Recording edges. Turn the wheel now.');
    }
  } catch (error) { clearCaptureWait(); suppressed = false; await recoverExperiment(error, next); }
  finally { finishJob(next); }
}
click('capture', () => acquire(pick.by === 'motor'));
click('capture-stop', () => link.request('CAPSTOP'));
click('wave-clear', () => { if (captureRequest || job) throw Error('Wait for the capture to finish before clearing.'); capture = wave = null; delete verdict.logic; stopPlaying(); scope.set(null, null); });
$('wave-import').addEventListener('change', guarded(async event => { if (captureRequest || job) throw Error('Wait for the experiment to finish before opening a file.'); const list = [...event.target.files]; event.target.value = ''; const wave = (await openFiles(list)).find(f => f.kind === 'wave'); if (wave) setCapture(wave.capture); }));
for (const [id, action] of Object.entries({ 'zoom-in': () => scope.zoom(.5), 'zoom-out': () => scope.zoom(2), 'pan-left': () => scope.pan(-.3), 'pan-right': () => scope.pan(.3), 'zoom-reset': () => scope.show(0, scope.ms), 'edge-back': () => scope.step(-1), 'edge-next': () => scope.step(1) }))
  $(id).onclick = () => { stopPlaying(); if (capture) action(); };
$('time-scale').addEventListener('change', guarded(() => { const value = field('time-scale', 0, 3000, 'View width'); if (!capture) return; if (!value) scope.show(0, scope.ms); else { const mid = (scope.view[0] + scope.view[1]) / 2; scope.show(mid - value / 2, mid + value / 2); } }));
function stopPlaying() { if (playing) cancelAnimationFrame(playing.frame); playing = null; $('play').textContent = 'Play slowly'; }
// Slow motion: about four edges per second on screen, whatever the real speed was.
$('play').onclick = () => {
  if (playing) { stopPlaying(); return; }
  if (!capture?.events.length) return;
  if (scope.cursor >= capture.events.at(-1)[0] / 1000 - .001) scope.moveTo(capture.events[0][0] / 1000);
  const near = capture.events.filter(([t]) => t / 1000 >= scope.cursor).slice(0, 80), gap = near.length > 1 ? (near.at(-1)[0] - near[0][0]) / 1000 / (near.length - 1) : scope.ms / 40, pace = gap * 4.5;
  const width = Math.min(scope.ms, gap * 18); let last = performance.now();
  playing = {}; $('play').textContent = 'Pause'; scope.show(scope.cursor - width * .3, scope.cursor + width * .7);
  const frame = now => {
    const dt = Math.min(.1, (now - last) / 1000); last = now; scope.moveTo(scope.cursor + pace * dt);
    if (scope.cursor > scope.view[0] + width * .6) scope.show(scope.cursor - width * .6, scope.cursor + width * .4);
    if (scope.cursor >= capture.events.at(-1)[0] / 1000 + gap) { stopPlaying(); return; }
    playing.frame = requestAnimationFrame(frame);
  };
  playing.frame = requestAnimationFrame(frame);
};

/* Counts per turn and ticks per mm */
function baseline() {
  const sample = requireSample();
  if (sample.pwm.some(Boolean)) throw Error('Stop both motors before taking the start count.');
  return { sample, source, connection: connectionEpoch };
}
function measurement(base) {
  const sample = requireSample();
  if (!base || base.connection !== connectionEpoch || sample.generation !== base.sample.generation || sample.t <= base.sample.t || sample.pwm.some(Boolean)) throw Error('Take a new start count first, then record with both wheels at rest.');
  return { counts: sample.counts.map((count, i) => delta32(count, base.sample.counts[i])), pcnt: sample.pcounts.map((count, i) => delta32(count, base.sample.pcounts[i])), invalid: sample.invalid.map((count, i) => elapsed32(count, base.sample.invalid[i])) };
}
for (const [kind, prefix] of [['cpr', 'cpr'], ['ticks', 'mm']]) {
  click(prefix + '-start', () => {
    const wheel = Number(pick.wheel), reference = kind === 'cpr' ? field('cal-turns', 1, 10000, 'Full turns', true) : field('cal-distance', 1, 100000, 'Ruler distance');
    const theoretical = kind === 'cpr' && get('theoretical').trim() ? field('theoretical', .001, 1e6, 'Expected counts') : null;
    calStart = { ...baseline(), kind, wheel, reference, theoretical };
    say(kind === 'cpr' ? `Start count taken. Turn the ${SIDE[wheel].toLowerCase()} wheel ${reference} full turns.` : `Start count taken. Push the robot ${reference} mm along the ruler.`);
  });
  click(prefix + '-finish', () => {
    if (calStart?.kind !== kind) throw Error('Take the start count for this test first.');
    const { counts, invalid, pcnt } = measurement(calStart), { wheel, reference, theoretical } = calStart;
    const left = Math.abs(counts[0]) / reference, right = Math.abs(counts[1]) / reference, value = wheel === 0 ? left : right;
    const quality = kind === 'cpr' ? value > 0 && invalid[wheel] === 0 : left > 0 && right > 0 && !invalid.some(Boolean);
    const valid = quality && (kind !== 'ticks' || history.ticks.filter(row => row.valid && row.source === source).length < 5);
    add(kind, { id: history[kind].length + 1, source, reference, wheel: kind === 'cpr' ? SIDE[wheel] : 'Both', irq_left: counts[0], irq_right: counts[1], pcnt_left: pcnt[0], pcnt_right: pcnt[1],
      invalid_left: invalid[0], invalid_right: invalid[1], left, right, value: kind === 'cpr' ? value : null, theoretical, theory_error_pct: theoretical ? 100 * (value - theoretical) / theoretical : null,
      valid, reason: valid ? '' : quality ? 'Five accepted trials already recorded' : 'Zero travel or invalid transitions' });
    calStart = null; renderTrials();
    say(valid ? 'Trial recorded.' : quality ? 'You already have five accepted pushes. Reject one to replace it.' : 'Trial not accepted: a wheel did not move, or some edges were missed. Repeat it a little slower.', !valid);
  });
}
click('apply-calibration', () => {
  const cpr = SIDE.map(name => calibrateTrials(mine('cpr').filter(row => row.wheel === name), 'value').mean);
  const mm = ['left', 'right'].map(key => calibrateTrials(mine('ticks'), key));
  if (section === 'calibration' && mm[0].n !== 5) throw Error(`Record five accepted pushes first. You have ${mm[0].n}.`);
  if (section === 'turns' && !cpr.some(Boolean)) throw Error('Record at least one accepted trial first.');
  saveProfile({ ...profile, cpr: cpr.map((value, i) => value ?? profile.cpr[i]), ticks: mm[0].n === 5 ? mm.map(s => s.mean) : profile.ticks });
});
// Only the simulation can move the robot like a hand would.
const simHand = action => () => { if (!synthetic || job) return; const ms = action(); if (!ms) say('Wait until the wheel stops.', true); };
click('sim-turn', simHand(() => { if (calStart?.kind !== 'cpr') $('cpr-start').click(); return simulated.turn(Number(pick.wheel), Number(get('cal-turns')) * (1 + (Math.random() - .5) * .003)); }));
click('sim-push', simHand(() => { if (calStart?.kind !== 'ticks') $('mm-start').click(); return simulated.push(Number(get('cal-distance')) * (1 + (Math.random() - .5) * .006)); }));
click('sim-drive', simHand(() => { const quarter = Math.PI / 2 * profile.track / 2; return simulated.drive([[300, 300], [-quarter, quarter], [300, 300]]); }));

/* Motors */
function motorSettings(levels, mask = Number(get('motor-select'))) {
  return { mask, direction: Number(get('motor-direction')), duration: field('motor-ms', 1500, 8000, 'Time per level', true), levels };
}
const duties = (settings, duty) => [settings.mask & 1 ? duty : 0, settings.mask & 2 ? duty : 0];
async function rest(next) {
  const started = performance.now(); let since = started;
  while (performance.now() - started < 5500) {
    await delay(100); currentJob(next);
    const sample = requireSample();
    if (sample.pwm.some(Boolean) || sample.changes.some(value => value !== 0)) since = performance.now();
    if (performance.now() - since >= 650) return;
  }
  throw Error('No verified rest period. Check for wheel motion or floating encoder inputs.');
}
function summary(next, settings, pulse, result) {
  const [l, r] = pulse.applied, drive = pulse.samples.filter(row => row.pwm_left === l && row.pwm_right === r), last = drive.at(-1);
  const steady = last ? drive.filter(row => row.time_ms >= last.time_ms - Math.min(2000, settings.duration / 2)) : [];
  const rates = key => stats(steady.map(row => row[key]).filter(Number.isFinite));
  const left = difference(result.counts[0], result.pcnt[0]), right = difference(result.counts[1], result.pcnt[1]);
  const moved = [l, r].map((duty, i) => !!duty && Math.abs(result.counts[i]) >= 4 && drive.filter(row => Math.abs(i ? row.cps_right : row.cps_left) > 0).length >= 2);
  const complete = result.reason === 'elapsed' && steady.length >= 3;
  return { run: next.id, mode: next.kind, source, motor_mask: settings.mask, direction: settings.direction, requested_pwm: pulse.duty,
    duty_pct: 100 * pulse.duty / 255, applied_left: l, applied_right: r, elapsed_ms: result.elapsed, status: result.reason, complete, first_battery_est_v: pulse.battery, min_battery_est_v: stats(drive.map(row => row.battery_est_v)).min,
    mean_left_rpm: complete ? rates('rpm_left').mean : null, sd_left_rpm: complete ? rates('rpm_left').sd : null, mean_right_rpm: complete ? rates('rpm_right').mean : null, sd_right_rpm: complete ? rates('rpm_right').sd : null,
    mean_left_mm_s: complete ? rates('mm_s_left').mean : null, mean_right_mm_s: complete ? rates('mm_s_right').mean : null, mean_left_cps: complete ? rates('cps_left').mean : null, mean_right_cps: complete ? rates('cps_right').mean : null,
    left_moved: moved[0], right_moved: moved[1], irq_left: result.counts[0], irq_right: result.counts[1], pcnt_left: result.pcnt[0], pcnt_right: result.pcnt[1],
    abs_left: left.absolute, abs_right: right.absolute, pct_left: left.percent, pct_right: right.percent, steady_n: steady.length, setup: synthetic ? 'simulation' : safety.setup };
}
async function runMotor(kind) {
  const mask = kind === 'dead-zone' ? Number(pick.dead) : undefined;
  const settings = motorSettings(kind === 'manual' ? [field('pwm', 1, TOP_PWM, 'PWM', true)] : pwmLevels(get(kind === 'sweep' ? 'levels' : 'dead-levels')), mask), where = section, next = beginJob(kind);
  next.id = ++runNumber; next.settings = settings; next.step = 0; delete verdict[where];
  try {
    for (const duty of settings.levels) {
      next.step = settings.levels.indexOf(duty); say(`Run ${next.id}: waiting for the wheels to rest before PWM ${duty}.`);
      await rest(next);
      const [left, right] = duties(settings, duty), pulse = { duty, samples: [], battery: requireSample().battery, applied: [left, right] };
      next.pulse = pulse;
      const ack = await poweredCommand(next, 'RUN', [left, right, settings.duration, settings.direction, settings.direction]);
      pulse.applied = ack.applied; pulse.began = performance.now(); say(`Run ${next.id}: PWM ${duty}${duty > SAFE_PWM ? ', above the usual 180' : ''}${settings.levels.length > 1 ? `, level ${next.step + 1} of ${settings.levels.length}` : ''}.`);
      let result, failed = null;
      try { result = await waitResult(ack.id, settings.duration + 1200); }
      catch (error) { failed = error; result = { reason: next.cancelled ? 'user-stop' : 'incomplete', elapsed: performance.now() - pulse.began, counts: [0, 0], pcnt: [0, 0] }; }
      const row = summary(next, settings, pulse, result);
      add('motor', row); lastRun = row; lastReason = row.status; next.pulse = null; verdict[where] = { ...explainRun(row, { signs: profile.signs }), source };
      renderMotorTable(); requestRender();
      if (failed) throw failed;
      if (result.reason === 'elapsed' || (result.reason === 'no-motion' && kind === 'dead-zone')) continue;
      throw Error('Experiment cancelled: ' + result.reason);
    }
    if (kind === 'dead-zone') { const zones = [0, 1].map(i => deadZone(mine('motor').filter(r => r.mode === 'dead-zone'), i)), tested = [0, 1].filter(i => settings.mask & 1 << i), found = tested.every(i => zones[i].first !== null && zones[i].still !== null);
      verdict[where] = { level: found ? 'pass' : 'warn', title: found ? 'Start point found' : 'Start point not found yet', part: '', what: tested.map(i => `${SIDE[i]}: ${deadText(zones[i]).toLowerCase()}`).join('. ') + '.', fix: found ? ['Add levels between the two numbers to find the start point more exactly.'] : ['Change the test levels as it says above, then run the test again.'], checks: [], source }; }
    else if (settings.levels.length > 1) { const rows = history.motor.filter(r => r.run === next.id), worst = rows.map(r => explainRun(r, { signs: profile.signs })).find(v => v.level !== 'pass'); verdict[where] = worst ? { ...worst, source } : { ...verdict[where], title: `Sweep finished, ${rows.length} levels`, what: 'Every level is on the graph below. The checks are for the last level.' }; }
    say(`Run ${next.id} finished.`);
  } catch (error) { await recoverExperiment(error, next); }
  finally { finishJob(next); renderMotorTable(); }
}
click('manual-run', () => runMotor('manual'));
click('single-run', () => runMotor('manual'));
click('sweep-run', () => runMotor('sweep'));
click('dead-run', () => runMotor('dead-zone'));
click('counter-reset', async () => { await link.request('RESET'); compareStart = timeline + 1; calStart = external = null; say('Both counters start from zero again. Earlier readings stay in the export.'); });

/* Position */
function resetPose() { pose = { ...ORIGIN }; poseStart = timeline; previousPoseSample = null; poseStill = true; if (history.odometry.at(-1)?.path === pathId) pathId++; requestRender(); }
click('pose-reset', () => { resetPose(); say('Position and heading start from zero here. The last path is in the list below.'); });

/* One cell */
function distanceSettings() {
  const target = field('target-mm', 1, 100000, 'Target (mm)');
  if (!profile.ticks.every(Boolean)) throw Error('Save ticks per mm for both wheels first (Task 3).');
  const counts = profile.ticks.map(scale => Math.round(scale * target));
  if (!counts.every(n => n >= 1 && n <= 10000000)) throw Error('The target counts are outside the firmware range.');
  return { target, counts, ticks: [...profile.ticks], signs: [...profile.signs] };
}
function distancePending(settings, counts, method, reason) {
  const travel = counts.map((count, i) => count * settings.signs[i] / settings.ticks[i]);
  pendingDistance = { settings, counts, travel, method, reason, source }; lastReason = reason; if (distanceLive && method === 'adapter') distanceLive.until = timeline + 900; delete verdict.distance;
  $('actual-mm').value = ''; $('external-confirm').checked = false;
}
function noPending() { if (pendingDistance) throw Error('Record the ruler result of the last run first.'); }
click('external-start', () => { noPending(); distanceLive = null; external = { ...baseline(), settings: distanceSettings() }; say('Start count taken. Run your sketch, then take the end count when the robot is still.'); });
click('external-end', () => { if (!external) throw Error('Take the start count first.'); const { counts, invalid } = measurement(external); distancePending(external.settings, counts, 'external', invalid.some(Boolean) ? 'invalid transitions' : 'external run'); external = null; });
click('distance-run', async () => {
  noPending();
  const settings = distanceSettings(), pwm = field('test-pwm', 1, 127, 'Cruise PWM', true), approach = field('approach', 1, pwm, 'Approach PWM', true), next = beginJob('distance');
  try {
    say('Waiting for the wheels to rest.'); await rest(next);
    next.id = ++runNumber; const start = requireSample(), first = history.comparison.at(-1);
    distanceLive = { id: next.id, connection: connectionEpoch, start, settings, pwm, rows: [first] };
    add('raw', { mode: 'distance', request_pwm: pwm, ...first, run: next.id });
    const ack = await poweredCommand(next, 'DIST', [...settings.counts, pwm, approach, ...settings.signs, 8000]);
    next.pulse = { duty: pwm, samples: [], applied: ack.applied }; say('Driving one cell.');
    const result = await waitResult(ack.id, 9300);
    distancePending(settings, result.counts, 'adapter', result.reason);
    say(result.reason === 'encoder-stop' ? 'The encoders stopped the robot. Measure with a ruler, then record it.' : 'The run ended early: ' + reasonName(result.reason).toLowerCase() + '. Record it as it is.', result.reason !== 'encoder-stop');
  } catch (error) { distancePending(settings, [0, 0], 'adapter', next.cancelled ? 'user-stop' : 'incomplete'); await recoverExperiment(error, next); }
  finally { finishJob(next); }
});
click('record-trial', () => {
  if (!pendingDistance) throw Error('Finish a run before recording a ruler result.');
  const { settings, counts, travel, method, reason, source: origin } = pendingDistance;
  const encoderStop = method === 'adapter' ? reason === 'encoder-stop' : reason === 'external run' && $('external-confirm').checked;
  const walk = method === 'adapter' && distanceLive?.rows.length > 1 ? follow(distanceLive.rows, { ...profile, signs: settings.signs, ticks: settings.ticks }) : straightTo(travel, profile);
  // Practice runs in between must not break the real robot's row of passes.
  const trial = distanceTrial(history.distance.filter(r => r.source === origin), { trial: history.distance.length + 1, source: origin, method, target: settings.target, measured: get('actual-mm'),
    target_left: settings.counts[0], target_right: settings.counts[1], irq_left: counts[0], irq_right: counts[1], encoder_left_mm: travel[0], encoder_right_mm: travel[1], encoderStop, reason,
    run: method === 'adapter' ? distanceLive?.id ?? null : null, end_angle_deg: walk.end.deg, peak_angle_deg: walk.path.length > 2 ? walk.peak.deg : null, side_mm: walk.end.y, at: Date.now() });
  add('distance', trial); pendingDistance = null; verdict.distance = { ...explainTrial(trial, profile.track), source: origin };
  say(trial.target === 180 && trial.streak >= 5 ? 'Five in a row. The M4 pass test is met.' : 'Result recorded.'); renderDistance();
});
const lastStreak = rows => rows.filter(r => r.source === 'live').at(-1)?.streak ?? 0, streak = () => lastStreak(history.distance);
const passesIn = rows => rows.some(r => r.source === 'live' && r.target === 180 && r.streak >= 5) ? 5 : lastStreak(rows);

/* ---------- Drawing the page ---------- */
const buildViews = () => ({ turns: new TurnView($('view-turns'), turns => { if (!synthetic || job || calStart?.kind !== 'cpr') return false; if (turns) simulated.nudge(Number(pick.wheel), turns); return true; }), counters: new CounterView($('view-counters')),
  ruler: new RulerView($('view-ruler')), motors: new SpeedView($('view-motors')), dead: new DeadView($('view-dead')), floor: new FloorView($('view-floor')), cell: new CellView($('view-cell')) });
let views = buildViews();
narrow.addEventListener('change', () => { discs = new DiscView($('discs')); views = buildViews(); scope.draw(); chartAt = 0; const run = replay.run, ms = replay.ms; chooseSection(); if (run) { replay.open(run); replay.seek(ms); } });
const big = list => { $('big').hidden = !list; if (list) $('big').innerHTML = list.map(([name, value, unit = '', key]) => `<div${key ? ' class="key"' : ''}>${name}<b${/[a-z]{3}/i.test(value) ? ' class="word"' : ''}>${esc(value)}${unit ? `<small>${unit}</small>` : ''}</b></div>`).join(''); };
const progress = value => { $('run-progress').hidden = value === null; if (value !== null) $('run-progress').value = Math.max(0, Math.min(100, value * 100)); };
const speedUnit = () => profile.ticks.some(Boolean) ? 'mm/s' : profile.cpr.some(Boolean) ? 'rpm' : 'ticks/s';
const speedKey = { 'mm/s': 'mm_s', rpm: 'rpm', 'ticks/s': 'cps' };
const rollMm = sample => sample ? [0, 1].map(i => sample.counts[i] * profile.signs[i] / (profile.ticks[i] || 20)) : null;
const shown = kind => poolRows(lab, kind, connected() ? source : null), mine = kind => pickRows(lab, kind, connected() ? source : null), motorRows = () => fillSpeeds(mine('motor'), profile);
// The path being drawn: the current one while connected, otherwise the last one recorded or opened.
function pathRows() { const rows = connected() ? history.odometry : mine('odometry'), last = rows.at(-1); if (!last || connected() && last.path !== pathId) return []; let i = rows.length; while (i && rows[i - 1].path === last.path && rows[i - 1].file === last.file) i--; return rows.slice(i); }
const since = base => base && current && current.generation === base.sample.generation ? [0, 1].map(i => delta32(current.counts[i], base.sample.counts[i])) : [0, 0];
function requestRender() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; render(); }); }

// Highest PWM this section can ask for with the values in its boxes.
function topPwm() {
  const list = id => { try { return pwmLevels(get(id)); } catch { return []; } }, one = Number(get('pwm')) || 0;
  return Math.max(0, ...{ logic: pick.by === 'motor' ? [one] : [], counters: [one], motors: [...list('levels'), one], deadzone: list('dead-levels') }[section] ?? []);
}
function blockReason() {
  const bad = Object.values(badFields())[0], powered = POWERED[section] || section === 'logic' && pick.by === 'motor';
  if (bad) return bad;
  if (!connected()) return connecting ? 'Connecting.' : 'Connect the ESP32, or open the simulation to try this test.';
  if (!capabilities.ready) return 'The ESP32 could not start its counters or PWM. Press EN and connect again.';
  if (captureRequest) return 'Recording, then copying the edges over USB.';
  if (job) return job.powered ? 'Running. Press STOP to end it now.' : 'Working.';
  if (section === 'distance' && pendingDistance) return 'Record the ruler result below before the next run.';
  if (section === 'distance' && !capabilities.distance) return 'This sketch was built without your distance routine. Turn it on in distance_adapter.h and upload again.';
  if (section === 'distance' && !profile.ticks.every(Boolean)) return 'Save ticks per mm for both wheels first (Task 3).';
  if (topPwm() > capabilities.maxPwm) return `The sketch on this ESP32 allows PWM up to ${capabilities.maxPwm}. Upload the new M4 sketch, or lower the value.`;
  if (!fresh()) return 'Waiting for fresh readings.';
  if (powered && !synthetic && !permitted()) return section === 'distance' ? 'Put the robot on the floor, choose it below and tick the safety check.' : 'Choose where the robot is and tick the safety check.';
  return '';
}
const READY = { logic: () => pick.by === 'motor' ? 'Ready. The motor starts with the capture.' : 'Ready. Press Start capture, then turn the wheel.', turns: () => calStart?.kind === 'cpr' ? 'Turn the wheel, stop at the mark and record the trial.' : 'Line up the mark, then take the start count.',
  calibration: () => calStart?.kind === 'ticks' ? 'Push straight to the end mark, let it rest, then record.' : 'Put the robot at 0 on the ruler, then take the start count.', odometry: () => 'Push or drive the robot. The path follows both encoders.',
  distance: () => { const { counts } = distanceSettings(); return `Ready. Target counts: left ${counts[0]}, right ${counts[1]}.`; } };

function render() {
  const live = fresh(), powered = POWERED[section] || section === 'logic' && pick.by === 'motor', busy = !!job || !!captureRequest;
  // Telemetry pauses while a capture is copied, so only a longer silence cancels the safety check.
  if (safety.confirmed && !captureRequest && !suppressed && age() > 1500) { resetSafety('Readings stopped.'); fault('No fresh readings for over a second. Check the cable, press EN if needed, then confirm the safety check again.'); }
  const kind = !connected() ? 'disconnected' : synthetic ? 'simulation' : 'hardware';
  $('connection').textContent = { disconnected: connecting ? 'Connecting' : 'Disconnected', simulation: 'Simulation, not real evidence', hardware: 'Connected to M4 firmware' }[kind]; $('connection').className = kind;
  $('status').innerHTML = [['Telemetry', !connected() ? '—' : captureRequest || suppressed ? 'Paused for capture' : (live ? 'Fresh' : 'STALE') + (Number.isFinite(age()) ? `, ${Math.round(age())} ms` : '')], ['Motor', !current ? '—' : current.pwm.some(Boolean) ? 'Running' : 'Stopped'],
    ['Battery', kind === 'hardware' ? battery(current?.battery) ?? 'Not valid' : '—'], ['Safety', synthetic ? 'Not physical' : safety.confirmed ? 'Confirmed, ' + (safety.setup === 'floor' ? 'on floor' : 'lifted') : 'Not confirmed']].map(([k, v]) => `<div class="metric">${k}<b>${v}</b></div>`).join('');
  $('connect').disabled = $('simulate').disabled = connecting || connected(); $('disconnect').disabled = !connected();
  scenarioLabel.hidden = !synthetic; scenario.disabled = busy; for (const b of all('[data-sim]')) { b.hidden = !document.body.classList.contains('simulated'); b.disabled = busy; }
  $('readiness').hidden = synthetic || !powered; $('setup').disabled = !connected() || busy; $('armed').disabled = !live || !safety.setup || busy && !safety.confirmed; $('armed').checked = safety.confirmed;
  $('safety-summary').textContent = safety.confirmed ? section === 'distance' && safety.setup !== 'floor' ? 'Needs the floor' : 'Confirmed' : 'Not confirmed'; $('safety-summary').className = 'state-chip' + (safety.confirmed && permitted() ? '' : ' warning');

  const bad = badFields(), reason = blockReason(), high = powered ? topPwm() : 0;
  $('pwm-warning').hidden = high <= SAFE_PWM; if (high > SAFE_PWM) $('pwm-warning').innerHTML = `<b>PWM ${high} is above ${SAFE_PWM}.</b> ${synthetic ? 'The simulation can take it, but a real motor may not. ' : ''}WALL.E's motors may overheat or draw more current than the driver allows. Check the motor, driver and supply ratings first, keep the run short, and keep a hand on the motor-power switch.`;
  for (const node of $('fields').children) node.classList.toggle('bad', !!bad[node.dataset.field]);
  for (const id of Object.keys(FIELDS)) $(id).disabled = busy;
  $('config-summary').textContent = essential().filter(id => !FIELDS[id].robot && get(id).trim()).map(id => `${FIELDS[id].label} ${FIELDS[id].options?.[get(id)] ?? get(id)}`).join(', ');
  if (section !== 'overview' && section !== 'reports') { $('start-reason').textContent = reason || (READY[section]?.() ?? 'Ready. The run starts when you press the button, and STOP ends it.'); $('start-reason').classList.toggle('error', !!Object.keys(bad).length); }
  for (const id of ['capture', 'cpr-start', 'manual-run', 'mm-start', 'sweep-run', 'single-run', 'dead-run', 'distance-run', 'counter-reset', 'external-start']) $(id).disabled = !!reason && !(id === 'external-start' && connected() && live && !busy && profile.ticks.every(Boolean)) || id === 'counter-reset' && !connected();
  $('cpr-finish').disabled = !live || calStart?.kind !== 'cpr' || busy; $('mm-finish').disabled = !live || calStart?.kind !== 'ticks' || busy; $('external-end').disabled = !external || !live; $('capture-stop').disabled = !captureRequest;
  $('save-profile').disabled = busy; for (const b of all('#seg-mask button,#seg-by button,#seg-wheel button,#seg-pwm button,#seg-dead button')) b.disabled = busy || calStart?.kind === 'cpr' && !!b.closest('#seg-wheel');

  $('measure').hidden = section !== 'distance' || !pendingDistance;
  if (pendingDistance) { const [l, r] = pendingDistance.travel, hint = pendingDistance.source === 'synthetic' && simulated.rulerMm ? ` The practice ruler says ${simulated.rulerMm} mm.` : ''; $('encoder-says').textContent = `Encoders: left ${fmt(l, 1)} mm, right ${fmt(r, 1)} mm. ${reasonName(pendingDistance.reason)}.${hint}`; $('external-check').hidden = pendingDistance.method !== 'external'; }
  renderSection(live); renderReadings(live); renderVerdict(); renderEvidence();
  if (!$('plots').hidden) renderCharts();
  if (section === 'odometry' && !current?.changes?.some(Boolean)) renderPaths();
}
function renderSection(live) {
  const travel = rollMm(current), running = !!current?.pwm.some(Boolean), unit = speedUnit(), key = speedKey[unit]; let note = '';
  if (section === 'logic') { renderCursor(); progress(captureRequest ? 1 - (captureRequest.until - performance.now()) / Number(get('capture-ms')) : null); note = 'The disc is a sketch of the magnet behind the motor. The lamps and counts come from your capture.'; }
  else if (section === 'turns') {
    const wheel = Number(calStart?.kind === 'cpr' ? calStart.wheel : pick.wheel), counts = calStart?.kind === 'cpr' ? since(calStart) : [0, 0], target = calStart?.kind === 'cpr' ? calStart.reference : Number(get('cal-turns')) || 1;
    const per = profile.cpr[wheel] || 2774, turns = Math.abs(counts[wheel]) / per, stray = Math.abs(counts[1 - wheel]) > 150;
    big([['Counts since start', String(counts[wheel]), '', true], ['Turns, estimated', fmt(turns)], ['Goal', String(target), target === 1 ? 'turn' : 'turns'], ['Direction', counts[wheel] ? counts[wheel] > 0 ? 'A first, up' : 'B first, down' : '—']]); progress(calStart?.kind === 'cpr' ? turns / target : 0);
    views.turns.update({ counts: counts[wheel], perTurn: per, target, wheel, armed: calStart?.kind === 'cpr', guess: (profile.cpr[wheel] ? 'Turns drawn with your ' : 'Turns drawn with a typical ') + fmt(per, 0) + ' counts per turn', other: stray ? `The ${SIDE[1 - wheel].toLowerCase()} wheel is turning too` : '' });
    note = 'The estimate only helps you follow the turn. The trial uses the number of turns you made.';
  } else if (section === 'calibration') {
    const length = calStart?.kind === 'ticks' ? calStart.reference : Number(get('cal-distance')) || 1000, counts = calStart?.kind === 'ticks' ? since(calStart) : [0, 0], mm = counts.map((c, i) => c * profile.signs[i] / (profile.ticks[i] || 20)), mid = (mm[0] + mm[1]) / 2;
    const n = mine('ticks').filter(r => r.valid).length;
    big([['Left counts', String(counts[0]), '', true], ['Right counts', String(counts[1]), '', true], ['Pushed, estimated', fmt(mid, 0), 'mm'], ['Accepted pushes', `${n} of 5`]]); progress(calStart?.kind === 'ticks' ? mid / length : 0);
    views.ruler.update({ length, mm: mid, moved: travel, idle: !live }); note = profile.ticks.every(Boolean) ? 'The drawing uses your saved ticks per mm.' : 'The drawing uses 20 counts per mm until you save your own numbers.';
  } else if (section === 'counters') {
    const gap = i => current ? String(Math.abs(current.counts[i] - current.pcounts[i])) : '—', pct = i => current ? difference(current.counts[i], current.pcounts[i]).percent : NaN;
    big([['Left difference', gap(0), 'counts', true], ['Right difference', gap(1), 'counts', true], ['Largest', fmt(Math.max(pct(0) || 0, pct(1) || 0), 3), '%'], ['Speed, left / right', current ? `${fmt(Math.abs(current.speeds[0].rpm ?? current.speeds[0].cps), 0)} / ${fmt(Math.abs(current.speeds[1].rpm ?? current.speeds[1].cps), 0)}` : '—', profile.cpr.some(Boolean) ? 'rpm' : 'ticks/s']]);
    progress(job?.pulse?.began ? (performance.now() - job.pulse.began) / job.settings.duration : null); views.counters.update({ sample: current, travel, live, running }); note = 'Totals since the last reset. The two are read one after the other, so a gap of a few counts while turning is normal.';
  } else if (section === 'motors' || section === 'deadzone') {
    const steps = job?.settings?.levels.length ?? 1, inside = job?.pulse?.began ? Math.min(1, (performance.now() - job.pulse.began) / job.settings.duration) : 0; progress(job?.settings ? (job.step + inside) / steps : null);
    if (section === 'motors') {
      const speed = [0, 1].map(i => current?.speeds[i][key] ?? NaN), lead = Math.abs(speed[0]) > 5 && Math.abs(speed[1]) > 5 ? 100 * (Math.abs(speed[1]) - Math.abs(speed[0])) / Math.abs(speed[0]) : NaN, recent = history.raw.filter(r => r.source === source && r.connection === connectionEpoch && r.mode !== 'distance').slice(-1500);
      big([['Left speed', fmt(Math.abs(speed[0]), 1), unit, true], ['Right speed', fmt(Math.abs(speed[1]), 1), unit, true], ['Right against left', Number.isFinite(lead) ? (lead > 0 ? '+' : '') + fmt(lead, 1) : '—', '%'], ['Level', job?.settings ? `${job.step + 1} of ${steps}` : '—']]);
      views.motors.update({ pwm: current?.pwm, speed, unit, travel, live, running, peak: ['left', 'right'].map(w => Math.max(0, ...recent.map(r => Math.abs(r[`${key}_${w}`] ?? 0)))) });
    } else {
      const rows = mine('motor').filter(r => r.mode === 'dead-zone'), zones = [0, 1].map(i => deadZone(rows, i)); let plan = []; try { plan = pwmLevels(get('dead-levels')); } catch {}
      big([0, 1].map(i => [`${SIDE[i]} wheel starts at`, zones[i].first === null ? '—' : String(zones[i].first), zones[i].first === null ? '' : 'PWM', true]).concat([['Testing now', job?.pulse ? String(job.pulse.duty) : '—', job?.pulse ? 'PWM' : ''], ['Counts in this level', job?.pulse?.samples.length ? [0, 1].filter(i => job.pulse.applied[i]).map(i => Math.abs(delta32(current.counts[i], job.pulse.samples[0][i ? 'irq_right' : 'irq_left']))).join(' / ') : '—']]));
      views.dead.update({ zones, plan, now: job?.pulse?.began ? job.pulse.applied : null }); note = `Left: ${deadText(zones[0])}. Right: ${deadText(zones[1])}. The start point changes with the load, so write down whether the wheels were lifted.`;
    }
  } else if (section === 'odometry') {
    const rows = pathRows(), thin = Math.max(1, Math.ceil(rows.length / 600)), here = connected() ? pose : rows.at(-1) ?? ORIGIN, deg = here.heading * 180 / Math.PI;
    big([['Forward X', fmt(here.x, 0), 'mm', true], ['Left Y', fmt(here.y, 0), 'mm', true], ['Heading, + is left', fmt(deg, 1), '°'], ['Travelled', fmt(here.center, 0), 'mm']]); progress(null);
    views.floor.update({ pose: here, rows: rows.filter((_, i) => !(i % thin) || i === rows.length - 1), live, travel }); note = profile.track && profile.ticks.every(Boolean) ? 'From both encoders only. Slip and small number errors add up, so check the end point with a ruler.' : 'Save ticks per mm, forward signs and track width first. The heading needs all of them.';
  } else if (section === 'distance') {
    const target = Number(get('target-mm')) || 180, run = distanceLive?.settings.target === target ? distanceLive : null, numbers = run ? { ...profile, ticks: run.settings.ticks, signs: run.settings.signs } : profile;
    const walk = run ? follow(run.rows, numbers) : pendingDistance ? straightTo(pendingDistance.travel, profile) : straightTo(external && profile.ticks.every(Boolean) ? since(external).map((c, i) => c * profile.signs[i] / profile.ticks[i]) : [0, 0], profile), { end, peak } = walk, passes = connected() ? streak() : passesIn(mine('distance'));
    big([['Travelled, by encoders', fmt(end.center, 1), 'mm', true], ['Angle now, + is left', fmt(end.deg, 1), '°'], ['Largest angle on the way', fmt(peak.deg, 1), '°'], ['Passes in a row', `${Math.min(5, passes)} of 5`]]); progress(end.center / target);
    views.cell.update({ target, walk, live, running: running && !!job, fault: !!pendingDistance && !['encoder-stop', 'external run'].includes(pendingDistance.reason) });
    note = `The path and the angle come from both encoders, about ten times a second${profile.track ? '' : ', with a track width of 82 mm until you save yours'}. Slip does not show here, so the ruler decides the result.`;
  } else { big(null); progress(null); }
  if (section === 'logic') { const w = Number(pick.mask) === 2 ? 1 : 0, wheel = wave && capture.mask & 1 << w ? wave.wheels[w] : null, i = wheel ? w : capture ? capture.mask === 2 ? 1 : 0 : w, shown = wave?.wheels[i], a = wave?.traces.find(t => t.i === i * 2); big([[`${SIDE[i]} direction`, shown?.net ? (shown.net > 0 ? 'A switches first' : 'B switches first') : '—', '', true], [`${SIDE[i]} net count`, shown ? String(shown.net) : '—'], ['A to B', shown?.phase ? fmt(shown.phase, 0) : '—', '°'], [`${SIDE[i]} A frequency`, a?.hz ? fmt(a.hz, 0) : '—', 'Hz']]); }
  $('view-note').textContent = note; $('view-note').hidden = !note;
}
function renderCursor() {
  const now = scope?.now; if (!discs) return; discs.update(now, capture ?? { mask: 3 });
  $('cursor-read').textContent = now ? `${fmt(scope.cursor, 3)} ms of ${fmt(scope.ms, 0)}` : 'No capture';
  for (const id of ['play', 'edge-back', 'edge-next', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'zoom-reset', 'time-scale']) $(id).disabled = !capture;
  if (document.activeElement !== $('time-scale')) { const width = scope.view[1] - scope.view[0]; $('time-scale').value = capture ? String(Number(width.toPrecision(4))) : ''; }
  if (renderCursor.done === wave) return; renderCursor.done = wave;
  $('wave-metrics').innerHTML = wave ? `<table><thead><tr><th>Channel</th><th>Frequency</th><th>Period</th><th>High for</th><th>Duty</th></tr></thead><tbody>${wave.traces.map(t => `<tr><td style="color:${COLORS[t.i >> 1]}">${t.name}</td><td>${fmt(t.hz, 1)} Hz</td><td>${fmt(t.period, 0)} µs</td><td>${fmt(t.high, 0)} µs</td><td>${fmt(t.duty, 1)} %</td></tr>`).join('')}</tbody></table>`
    + `<table><thead><tr><th>Wheel</th><th>Direction</th><th>Net count</th><th>A to B</th><th>Missed jumps</th></tr></thead><tbody>${[0, 1].filter(i => capture.mask & 1 << i).map(i => { const w = wave.wheels[i]; return `<tr><td style="color:${COLORS[i]}">${SIDE[i]}</td>${cells([w.net > 0 ? 'A leads B, count goes up' : w.net < 0 ? 'B leads A, count goes down' : 'Not clear', w.net, fmt(w.phase, 1) + '°', w.invalid])}</tr>`; }).join('')}</tbody></table>` : '<p class="empty">Capture a turning wheel to fill this table.</p>';
}
function renderReadings(live) {
  $('run-phase').textContent = !current ? 'No data' : captureRequest || suppressed ? 'Capturing' : !live ? 'Old data' : current.pwm.some(Boolean) ? 'Running' : synthetic ? 'Simulated' : 'Live';
  $('run-phase').className = 'state-chip' + (current && live ? '' : ' warning'); $('readings').classList.toggle('old', !!current && !live && !captureRequest);
  $('readings-body').innerHTML = readings({ sample: current, profile, pose, age: age(), sim: synthetic, last: lastReason, moved: current ? fmt((current.t - compareStart) / 1000, 0) + ' s' : '—', link: { hz: connected() ? rate : NaN, routine: capabilities ? capabilities.distance ? 'Yes' : 'No' : '—', firmware: !capabilities ? '—' : synthetic ? 'Simulated' : 'M4 v1' } });
}
let verdictKey = '';
function renderVerdict() {
  const r = verdict[section], key = r ? section + JSON.stringify(r) : '';
  if (key === verdictKey) return; verdictKey = key; const el = $('result'); el.hidden = !r; if (!r) return;
  el.outerHTML = verdictHtml(r, section).replace('<div ', '<div id="result" ');
}
const verdictHtml = (r, where = '') => `<div class="result lv-${r.level}"><div class="result-head"><span class="verdict">${{ pass: where === 'logic' ? 'Good capture' : where === 'distance' ? 'Pass' : 'Good run', warn: 'Check this', fail: where === 'distance' ? 'Not a pass' : 'Run failed', stopped: 'Run incomplete' }[r.level]}</span><h3>${esc(r.title)}</h3><p>${esc(r.what)}</p></div>`
  + (r.part ? `<dl class="facts"><div><dt>Part to look at</dt><dd>${esc(r.part)}</dd></div></dl>` : '') + (r.fix.length ? `<div class="todo"><h4>What to do</h4><ol>${r.fix.map(t => `<li>${esc(t)}</li>`).join('')}</ol></div>` : '')
  + (r.checks.length ? `<ul class="checks">${r.checks.map(k => `<li class="${k.ok ? 'ok' : 'no'}"><b>${esc(k.name)}</b><span>${esc(k.value)}</span></li>`).join('')}</ul>` : '')
  + (r.source === 'synthetic' ? '<p class="muted">Simulation. Good for practice, but it does not count for the milestone.</p>' : '') + '</div>';
let evidenceKey = '';
function renderEvidence() {
  const own = passesIn(history.distance), fromFiles = Math.max(0, ...files.filter(f => f.kind === 'distance').map(f => passesIn(f.rows))), passes = Math.max(own, fromFiles);
  const more = kind => files.filter(f => f.kind === kind).flatMap(f => f.rows), fuller = kind => { const f = bestSet(files, kind), n = rows => rows.filter(r => r.valid && r.source === 'live').length; return f && n(f.rows) > n(history[kind]) ? f.rows : history[kind]; };
  const here = evidence({ history, seen: seenIn(history.captures.filter(c => c.source === 'live')), saved, streak: own });
  const joined = !files.length ? here : evidence({ history: { ...history, motor: [...history.motor, ...more('motor')], odometry: [...history.odometry, ...more('odometry')], cpr: fuller('cpr'), ticks: fuller('ticks') }, saved, streak: passes,
    seen: seenIn([...history.captures.filter(c => c.source === 'live'), ...files.filter(f => f.kind === 'wave' && f.capture.source !== 'synthetic').map(f => f.capture)]) });
  const items = joined.map((e, i) => ({ ...e, fromFile: e.have > here[i].have })), key = JSON.stringify(items); if (key === evidenceKey) return; evidenceKey = key;
  [...$('pips').children].forEach((p, i) => p.classList.toggle('on', i < passes)); $('pips').setAttribute('aria-label', `${Math.min(5, passes)} of 5 passing runs`);
  for (const g of $('nav').children) { const part = items.filter(e => e.task === g.dataset.task); g.classList.toggle('done', part.length > 0 && part.every(e => e.done)); }
  $('tasks').innerHTML = '<tr><th>Step</th><th>What the milestone needs</th><th>Recorded</th><th></th></tr>' + items.map(e => `<tr><td><b>${e.title}</b><br><small>${e.task}</small></td><td>${e.need}</td><td class="mark ${e.done ? 'pass' : ''}">${e.done ? 'Done' : `${e.have} of ${e.of}`}${e.fromFile ? '<br><small>from your files</small>' : ''}</td><td><button data-go="${e.section}">Open</button></td></tr>`).join('');
  const done = id => items.find(e => e.section === id).done;
  $('submit').innerHTML = '<tr><th>File</th><th>What it holds</th><th>State</th><th></th></tr>' + [
    ['Calibration table', 'Every push and every turn trial, with counts per turn and ticks per mm', done('calibration') && done('turns'), [['ticks', 'Pushes CSV'], ['cpr', 'Turns CSV']]],
    ['Speed against PWM plot', 'Average speed of both wheels at each level', done('motors'), [['plot-png', 'Plot PNG'], ['plot-svg', 'Plot SVG'], ['motor', 'Summary CSV']]],
    ['Interrupt against PCNT', 'Totals of both counters for each run', done('counters'), [['motor', 'Totals CSV'], ['comparison', 'All readings CSV']]]
  ].map(([name, what, ok, files]) => `<tr><td><b>${name}</b></td><td>${what}</td><td class="mark ${ok ? 'pass' : ''}">${ok ? 'Ready' : 'Not complete'}</td><td><div class="actions">${files.map(([kind, label]) => `<button data-export="${kind}">${label}</button>`).join('')}</div></td></tr>`).join('');
  for (const b of all('#tasks [data-go]')) b.onclick = () => go(b.dataset.go); wireExports($('submit'));
}
const sourceName = r => (r.source === 'live' ? { lifted: 'Robot, lifted', floor: 'Robot, floor' }[r.setup] ?? 'Robot' : 'Simulation') + (r.file ? ', ' + r.file : '');
const spread = s => s.n ? `${fmt(s.mean)}${s.sd !== null ? ' ± ' + fmt(s.sd) : ''}` : '—';
function renderTrials() {
  if (section !== 'turns' && section !== 'calibration') return;
  const kind = section === 'turns' ? 'cpr' : 'ticks', rows = shown(kind), own = mine(kind), good = own.filter(r => r.valid), key = i => kind === 'cpr' ? 'value' : ['left', 'right'][i];
  const per = [0, 1].map(i => kind === 'cpr' ? good.filter(r => r.wheel === SIDE[i]) : good), sums = per.map((list, i) => calibrateTrials(list, key(i)));
  $('trials-title').textContent = kind === 'cpr' ? 'Turn trials' : 'Pushes along the ruler';
  const unusual = [...new Set(sums.flatMap(s => s.unusual))], gap = sums.every(s => s.n) ? 100 * Math.abs(sums[0].mean - sums[1].mean) / Math.max(sums[0].mean, sums[1].mean) : NaN;
  $('cal-status').textContent = !good.length ? 'No accepted trials yet.' : `Average: left ${spread(sums[0])}, right ${spread(sums[1])} ${kind === 'cpr' ? 'counts per turn' : 'ticks per mm'}.` + (Number.isFinite(gap) ? ` The wheels differ by ${fmt(gap)}%.` : '') + (unusual.length ? ` Look again at trial ${unusual.join(', ')}: more than 5% from the average.` : '');
  const values = per.flatMap((list, i) => list.map(r => r[key(i)]));
  if (values.length) { const mid = (Math.min(...values) + Math.max(...values)) / 2, half = Math.max((Math.max(...values) - Math.min(...values)) * .65, mid * .012); $('cal-strip').innerHTML = dotStrip({ lo: mid - half, hi: mid + half, unit: kind === 'cpr' ? 'counts per turn' : 'ticks per mm', digits: kind === 'cpr' ? 1 : 3, note: 'Dots close together mean the trials repeat well. The line is the average.', rows: per.map((list, i) => ({ name: SIDE[i], color: COLORS[i], mean: sums[i].mean ?? NaN, dots: list.map(r => ({ v: r[key(i)], label: r.id, title: `Trial ${r.id}: ${fmt(r[key(i)], 4)}`, state: r.source === 'synthetic' ? 'practice' : '' })) })) }); }
  else $('cal-strip').innerHTML = '';
  table('cal-table', kind === 'cpr' ? ['#', 'Source', 'Wheel', 'Turns', 'Counts', 'Counts per turn', 'From expected', 'Status', ''] : ['#', 'Source', 'Distance', 'Left counts', 'Right counts', 'Left per mm', 'Right per mm', 'Status', ''],
    rows.map(r => `<tr class="${r.valid ? '' : 'rejected'}">` + cells(kind === 'cpr' ? [r.id, sourceName(r), r.wheel, r.reference, r.wheel === 'Left' ? r.irq_left : r.irq_right, fmt(r.value), r.theory_error_pct === null ? '—' : fmt(r.theory_error_pct) + '%'] : [r.id, sourceName(r), r.reference + ' mm', r.irq_left, r.irq_right, fmt(r.left, 4), fmt(r.right, 4)]) + `<td class="${r.valid ? 'pass' : 'why'}">${r.valid ? 'Accepted' : esc(r.reason)}</td><td>${r.valid && !r.file ? `<button data-reject="${r.id}">Reject</button>` : ''}</td></tr>`));
  for (const b of all('#cal-table [data-reject]')) b.onclick = () => { const row = history[kind].find(r => r.id === Number(b.dataset.reject)), why = window.prompt('Why are you rejecting this trial?'); if (why?.trim()) { row.valid = false; row.reason = why.trim().slice(0, 200); keeper.mark(kind, true); renderTrials(); render(); } };
  $('apply-calibration').disabled = !!job || (kind === 'ticks' ? sums[0].n !== 5 : !good.length); $('apply-calibration').title = kind === 'ticks' && sums[0].n !== 5 ? 'Needs five accepted pushes' : '';
}
function renderMotorTable() {
  if (!['counters', 'motors', 'deadzone'].includes(section)) return;
  const rows = fillSpeeds(shown('motor'), profile).filter(r => section === 'deadzone' ? r.mode === 'dead-zone' : section === 'motors' ? r.mode !== 'dead-zone' : r.mode !== 'dead-zone' && r.complete), own = rows.filter(r => !connected() || r.source === source), unit = speedUnit(), key = speedKey[unit];
  const speeds = r => ['left', 'right'].map(w => r['applied_' + w] && Number.isFinite(r[`mean_${w}_${key}`]) ? fmt(Math.abs(r[`mean_${w}_${key}`]), 1) : '—');
  $('runs-title').textContent = { counters: 'Totals at each speed', motors: 'Finished runs', deadzone: 'Levels tested' }[section]; let lead = '';
  if (section === 'counters' && own.length) { const worst = own.flatMap(r => [['Left', r.abs_left, r.pct_left, r], ['Right', r.abs_right, r.pct_right, r]]).filter(x => Number.isFinite(x[2])).sort((a, b) => b[2] - a[2])[0]; if (worst) lead = worst[1] ? `Largest gap: ${worst[1]} counts (${fmt(worst[2], 4)}%) on the ${worst[0].toLowerCase()} wheel at PWM ${worst[3].requested_pwm}.` : 'Both counters agree on every run so far.'; }
  if (section === 'motors') { const [l, r] = levelMeans(own.filter(x => x.complete), unit), shared = l.filter(p => r.some(q => q.pwm === p.pwm)).at(-1); if (shared) { const other = r.find(q => q.pwm === shared.pwm), d = 100 * (other.mean - shared.mean) / shared.mean; lead = Math.abs(d) < .05 ? `At PWM ${shared.pwm} both wheels turn at the same speed.` : `At PWM ${shared.pwm} the right wheel is ${fmt(Math.abs(d), 1)}% ${d > 0 ? 'faster' : 'slower'} than the left.`; } }
  $('runs-lead').textContent = lead; $('runs-lead').hidden = !lead;
  const heads = section === 'counters' ? ['Run', 'Source', 'PWM', `Left ${unit}`, `Right ${unit}`, 'Left interrupt', 'Left PCNT', 'Left gap', 'Right interrupt', 'Right PCNT', 'Right gap', ''] : ['Run', 'Source', 'Test', 'PWM', `Left ${unit}`, `Right ${unit}`, 'Left counts', 'Right counts', 'Time', 'Result', ''], list = rows.slice(-60);
  table('motor-table', heads, list.map((r, i) => '<tr>' + cells(section === 'counters' ? [r.run, sourceName(r), r.requested_pwm, ...speeds(r), r.irq_left, r.pcnt_left, r.applied_left ? `${r.abs_left} (${fmt(r.pct_left, 4)}%)` : '—', r.irq_right, r.pcnt_right, r.applied_right ? `${r.abs_right} (${fmt(r.pct_right, 4)}%)` : '—']
    : [r.run, sourceName(r), { manual: 'One level', sweep: 'Sweep', 'dead-zone': 'Dead zone' }[r.mode], `${r.requested_pwm} (${fmt(r.duty_pct, 0)}%)`, ...speeds(r), r.irq_left, r.irq_right, fmt(r.elapsed_ms / 1000, 1) + ' s']) + (section === 'counters' ? '' : `<td class="${r.status === 'elapsed' ? 'pass' : r.mode === 'dead-zone' && r.status === 'no-motion' ? '' : 'fail'}">${section === 'deadzone' ? [r.applied_left && (r.left_moved ? 'Left moved' : 'Left still'), r.applied_right && (r.right_moved ? 'Right moved' : 'Right still')].filter(Boolean).join(', ') : esc(reasonName(r.status))}</td>`) + `<td>${readingsOf(r, lab).length > 2 ? `<button data-replay="${i}">Replay</button>` : ''}</td></tr>`));
  for (const b of all('#motor-table [data-replay]')) b.onclick = () => replayMotor(list[b.dataset.replay]);
}
function renderDistance() {
  if (section !== 'distance') return;
  const list = shown('distance'), own = list.filter(r => r.target === 180).slice(-12), reach = Math.max(12, ...own.map(r => Math.min(40, r.absoluteError + 2)));
  $('accept-strip').innerHTML = dotStrip({ lo: -reach, hi: reach, band: [-5, 5], unit: 'mm from 180, by ruler', note: 'Green is the pass zone, ± 5 mm. The number is the run.', rows: [{ name: 'Runs', color: COLORS[0], dots: own.map(r => ({ v: r.signedError, label: r.trial, state: (r.source === 'synthetic' ? 'practice ' : '') + (r.absoluteError <= 5 && r.encoderStop ? '' : 'bad'), title: `Run ${r.trial}: ${r.measured} mm` })) }] });
  table('distance-table', ['Run', 'Source', 'Target', 'Ruler', 'Error', 'Left encoder', 'Right encoder', 'End angle', 'Largest angle', 'Stopped by', 'Result', 'In a row', ''], list.map((r, i) => '<tr>' + cells([r.trial, sourceName(r), r.target + ' mm', r.measured + ' mm', (r.signedError > 0 ? '+' : '') + fmt(r.signedError, 1) + ' mm', fmt(r.encoder_left_mm, 1) + ' mm', fmt(r.encoder_right_mm, 1) + ' mm', side(endAngle(r, profile.track), '°', 1), Number.isFinite(r.peak_angle_deg) ? side(r.peak_angle_deg, '°', 1) : '—', r.encoderStop ? 'Encoders' : reasonName(r.reason)])
    + `<td class="${r.pass ? 'pass' : r.source === 'synthetic' ? '' : 'fail'}">${r.pass ? 'Pass' : r.source === 'synthetic' ? r.absoluteError <= 5 && r.encoderStop ? 'Practice, within 5 mm' : 'Practice, outside' : 'Fail'}</td><td>${r.source === 'live' ? r.streak : '—'}</td><td>${!r.file && r.run && readingsOf(r, lab).length > 2 ? `<button data-replay="${i}">Replay</button>` : ''}</td></tr>`));
  for (const b of all('#distance-table [data-replay]')) b.onclick = () => replayCell(list[b.dataset.replay]);
}
let chartAt = 0, pathsAt = 0;
// Leaves a gap in the line where the motors rested between two levels.
const pauses = rows => rows.flatMap((r, i) => i && r.time_ms - rows[i - 1].time_ms > 400 ? [{ time_ms: r.time_ms - 1 }, r] : [r]);
function renderCharts() {
  if (performance.now() - chartAt < 180) return; chartAt = performance.now();
  const span = $('plot-window').value, cut = (rows, t) => span === 'all' || !rows.length ? rows : rows.filter(r => t(r) >= t(rows.at(-1)) - span), thin = rows => { const step = Math.max(1, Math.ceil(rows.length / 700)); return rows.filter((_, i) => !(i % step) || i === rows.length - 1); };
  const two = (rows, t, value) => ['left', 'right'].map((w, i) => ({ name: SIDE[i], color: COLORS[i], points: rows.map(r => [t(r), value(r, w)]) })), unit = speedUnit(), key = speedKey[unit]; let list = [];
  if (section === 'counters') { const t = r => r.time_ms / 1000, saved = connected() ? [] : mine('comparison'), end = saved.at(-1), rows = thin(cut(connected() ? history.comparison.filter(r => r.time_ms >= compareStart && r.connection === connectionEpoch && r.epoch === current?.generation).slice(-3000) : saved.filter(r => r.connection === end.connection && r.epoch === end.epoch && r.file === end.file), t)); list = [graph('Interrupt minus PCNT', two(rows, t, (r, w) => Math.abs(r['irq_' + w]) - Math.abs(r['pcnt_' + w])), { yLabel: 'counts' }), graph('Counts, dashed is PCNT', [...two(rows, t, (r, w) => r['irq_' + w]), ...two(rows, t, (r, w) => r['pcnt_' + w]).map(s => ({ ...s, name: s.name + ' PCNT', dashed: true, color: '#f0f1ef' }))], { yLabel: 'counts' })]; }
  if (section === 'motors') { const own = mine('raw').filter(r => r.mode === 'sweep' || r.mode === 'manual'), run = own.at(-1)?.run, last = own.filter(r => r.run === run && r.file === own.at(-1).file && r.source === own.at(-1).source), t = r => (r.time_ms - last[0].time_ms) / 1000, rows = pauses(thin(cut(last, t))); list = [plotNow(), graph(run ? `Speed during run ${run}` : 'Speed during the run', two(rows, t, (r, w) => Math.abs(r[`${key}_${w}`] ?? NaN)), { yLabel: unit, ...narrow.matches ? {} : { W: 1000, H: 260 } })]; }
  if (section === 'odometry') { const t = r => r.time_ms / 1000, rows = thin(cut(pathRows(), t)); list = [graph('Heading, + is left', [{ name: 'Heading', color: '#c3a6ff', points: rows.map(r => [t(r), r.heading_deg]) }], { yLabel: 'degrees' }), graph('Position', [{ name: 'X forward', color: '#8fe3b0', points: rows.map(r => [t(r), r.x]) }, { name: 'Y left', color: '#f49ac1', points: rows.map(r => [t(r), r.y]) }], { yLabel: 'mm' })]; }
  if (section === 'distance') {
    const rows = distanceLive?.rows ?? [], t = r => (r.time_ms - rows[0].time_ms) / 1000, set = distanceLive?.settings, path = rows.length ? follow(rows, { ...profile, ticks: set.ticks, signs: set.signs }).path : [], line = (name, color, value) => [{ name, color, points: path.map(p => [p.ms / 1000, value(p)]) }];
    list = [graph('Angle, + is left', line('Angle', '#c3a6ff', p => p.deg), { yLabel: 'degrees' }), graph('Beside the line, + is left', line('Sideways', '#f49ac1', p => p.y), { yLabel: 'mm' }),
      graph('Wheel distance', [...line('Left', COLORS[0], p => p.left), ...line('Right', COLORS[1], p => p.right), { name: 'Target', color: '#8fe3b0', dashed: true, points: rows.length ? [[0, set.target], [t(rows.at(-1)), set.target]] : [] }], { yLabel: 'mm' }), graph('Wheel speed', two(rows, t, (r, w) => r['mm_s_' + w]), { yLabel: 'mm/s' })];
  }
  $('charts').innerHTML = list.map((s, i) => `<div class="chart-card${section === 'motors' ? ' full' : ''}">${s}<button data-svg="${i}" aria-label="Save this graph as SVG">SVG</button></div>`).join('');
  for (const b of all('#charts [data-svg]')) b.onclick = () => download(`m4-${section}-${Number(b.dataset.svg) + 1}.svg`, b.parentElement.querySelector('svg').outerHTML, 'image/svg+xml');
}
$('plot-window').onchange = () => { chartAt = 0; render(); };
const plotNow = (file = false) => pwmPlot(motorRows().filter(r => r.complete && r.mode !== 'dead-zone'), { ...narrow.matches && !file ? { W: 460, H: 330 } : {}, unit: speedUnit(), zones: [0, 1].map(i => deadZone(mine('motor').filter(r => r.mode === 'dead-zone'), i)) });

/* ---------- Replay ---------- */
const replay = new Replay($('replay'), { onChange: () => {} });
const when = at => at ? new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
function showReplay(run) {
  if (job) throw Error('Stop the current run before opening a replay.');
  replay.open({ profile, unit: speedUnit(), ...run }); $('replay').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
const fromFile = r => r.file ? 'This run comes from a file. Remove the file to hide it.' : '';
function forget(kinds, match, question) {
  if (!window.confirm(question)) return;
  for (const kind of kinds) { const keep = history[kind].filter(r => !match(r)); history[kind].splice(0, Infinity, ...keep); keeper.mark(kind, true); }
  replay.close(); refresh();
}
const replayMotor = guarded(row => {
  const rows = readingsOf(row, lab), levels = [...new Set(rows.map(r => r.request_pwm))], own = r => r.run === row.run && r.source === row.source;
  showReplay({ kind: section === 'counters' ? 'counters' : 'speed', title: `run ${row.run}, ${{ manual: 'one level', sweep: 'sweep', 'dead-zone': 'dead zone' }[row.mode]}`, about: `${sourceName(row)}. PWM ${levels.join(', ')}.${levels.length > 1 ? ' The pauses between levels are cut out.' : ''}`, rows, status: row.status,
    canDelete: !row.file, why: fromFile(row), onExport: () => download(`walle-run-${row.run}.csv`, tableCsv(Object.keys(rows[0]), rows), 'text/csv'), onDelete: () => forget(['motor', 'raw'], own, `Delete run ${row.run} and its readings?`),
    result: el => { el.innerHTML = verdictHtml({ ...explainRun(row, { signs: profile.signs }), source: row.source }); } });
});
const replayCell = guarded(row => {
  const rows = readingsOf(row, lab), practice = row.source === 'synthetic';
  showReplay({ kind: 'cell', title: `180 mm run ${row.trial}`, about: [sourceName(row), when(row.at), `ruler ${row.measured} mm`].filter(Boolean).join(', ') + '.', rows, target: row.target, status: row.reason, canDelete: practice, why: practice ? '' : 'Real 180 mm runs stay, because the passes must be in a row.',
    onExport: () => download(`walle-180mm-run-${row.trial}.csv`, tableCsv(Object.keys(rows[0]), rows), 'text/csv'), onDelete: () => forget(['distance', 'raw'], r => r.run === row.run && r.source === row.source, `Delete practice run ${row.trial}?`),
    result: el => { el.innerHTML = verdictHtml({ ...explainTrial(row, profile.track), source: row.source }, 'distance'); } });
});
function renderPaths() {
  if (section !== 'odometry' || performance.now() - pathsAt < 1500 && pathsAt) return; pathsAt = performance.now();
  const paths = []; for (const r of shown('odometry')) { const last = paths.at(-1); if (last && last[0].path === r.path && last[0].file === r.file) last.push(r); else paths.push([r]); }
  const list = paths.filter(p => p.length > 2).slice(-20);
  table('path-table', ['Path', 'Source', 'Time', 'Travelled', 'End x', 'End y', 'End heading', ''], list.map((p, i) => { const e = p.at(-1); return '<tr>' + cells([p[0].path ?? '—', sourceName(p[0]), fmt((e.time_ms - p[0].time_ms) / 1000, 1) + ' s', fmt(e.center, 0) + ' mm', fmt(e.x, 0) + ' mm', fmt(e.y, 0) + ' mm', fmt(e.heading * 180 / Math.PI, 1) + '°']) + `<td><button data-replay="${i}">Replay</button></td></tr>`; }));
  for (const b of all('#path-table [data-replay]')) b.onclick = guarded(() => { const rows = list[b.dataset.replay], id = rows[0].path; showReplay({ kind: 'floor', title: `path ${id ?? 'from a file'}`, about: `${sourceName(rows[0])}. From both encoders.`, rows, canDelete: !rows[0].file && !(connected() && id === pathId), why: fromFile(rows[0]) || (connected() && id === pathId ? 'This path is still being recorded. Press Set zero here first.' : ''),
    onExport: () => download(`walle-path-${id ?? 1}.csv`, tableCsv(Object.keys(rows[0]), rows), 'text/csv'), onDelete: () => forget(['odometry'], r => r.path === id && r.source === rows[0].source, `Delete path ${id}?`) }); });
}
function renderCaptures() {
  if (section !== 'logic') return;
  const list = [...files.filter(f => f.kind === 'wave').map(f => ({ c: f.capture, name: f.name, file: f })), ...history.captures.map(c => ({ c, name: `Capture ${c.n}` + (c.at ? ', ' + when(c.at) : '') }))];
  table('capture-table', ['Capture', 'Source', 'Left', 'Right', 'Edges', 'Missed jumps', ''], list.map(({ c, name, file }, i) => { const w = waveOf(c).wheels, way = k => !(c.mask & 1 << k) ? '—' : w[k].net > 0 ? 'A first, up' : w[k].net < 0 ? 'B first, down' : 'Not clear';
    return `<tr class="${c === capture ? 'current' : ''}">` + cells([name, c.source === 'synthetic' ? 'Simulation' : file ? 'Robot, file' : 'Robot', way(0), way(1), c.events.length, w[0].invalid + w[1].invalid]) + `<td><button data-open="${i}">${c === capture ? 'Shown' : 'Show'}</button> <button data-drop="${i}" aria-label="Delete ${esc(name)}">Delete</button></td></tr>`; }));
  for (const b of all('#capture-table [data-open]')) b.onclick = guarded(() => { if (captureRequest || job) throw Error('Wait for the capture to finish first.'); setCapture(list[b.dataset.open].c); renderCaptures(); });
  for (const b of all('#capture-table [data-drop]')) b.onclick = () => { const { c, name, file } = list[b.dataset.drop]; if (!window.confirm(file ? `Remove ${name} from this list? The file on your computer stays.` : `Delete ${name}?`)) return; if (file) removeFile(file); else { history.captures.splice(history.captures.indexOf(c), 1); keeper.mark('captures', true); } if (c === capture) $('wave-clear').click(); refresh(); };
}

/* ---------- Saved in this browser, and files from earlier ---------- */
const SAVE_STATE = { on: 'Measurements are saved in this browser as you work.', 'other-tab': 'M4 is open in another tab, and only that tab saves. Close it and reload this one, or export before you leave.',
  full: 'This browser has no room left. Export your files, then delete old measurements.', failed: 'This browser could not save. Export your files before you close the page.', off: 'This browser does not let the page save. Export your files before you close it.' };
function showSaveState(state) {
  if (state === 'saved') savedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const bad = !['on', 'saved'].includes(state); $('save-state').textContent = bad ? SAVE_STATE[state] : SAVE_STATE.on + (savedAt ? ` Last saved at ${savedAt}.` : ''); $('save-state').className = bad ? 'notice' : 'muted';
}
function setView(kind, value) { view[kind] = value; void keeper.put('meta', 'view', { ...view }); renderFrom(); }
function removeFile(file) { files.splice(files.indexOf(file), 1); void keeper.put('files', file.id, undefined); if (view[file.kind] === file.id) setView(file.kind, oneSet(file.kind) && bestSet(files, file.kind) && !history[file.kind].length ? bestSet(files, file.kind).id : oneSet(file.kind) ? 'here' : 'all'); }
async function openFiles(list) {
  if (job || captureRequest) throw Error('Wait for the experiment to finish before opening a file.');
  const added = [], failed = [];
  for (const file of list) {
    try {
      if (file.size > 12e6) throw Error('This file is too large for the lab.');
      const parts = readLabFile(file.name, await file.text());
      for (const old of files.filter(f => f.name === file.name)) removeFile(old);
      for (const part of parts) { const entry = { id: fileId++, ...part }; files.push(entry); added.push(entry); await keeper.put('files', entry.id, entry); }
    } catch (error) { failed.push(`${file.name}: ${error.message}`); }
  }
  // Averages use one set, so the fullest calibration file is chosen unless this browser already has its own trials.
  for (const kind of ['cpr', 'ticks']) if (added.some(f => f.kind === kind) && !history[kind].some(r => r.valid && r.source === 'live')) setView(kind, bestSet(files, kind).id);
  const numbers = added.find(f => f.kind === 'profile'); if (numbers && !synthetic && !saved.ticks.some(Boolean) && !saved.cpr.some(Boolean)) saveProfile(numbers.profile);
  refresh(); say((added.length ? `Opened ${new Set(added.map(f => f.name)).size} ${added.length === 1 ? 'file' : 'files'}.` : 'Nothing was opened.') + (synthetic && added.length ? ' Disconnect the simulation to see them.' : '') + (failed.length ? ' Not opened: ' + failed.join(' ') : ''), failed.length > 0);
  return added;
}
$('open-files').addEventListener('change', guarded(async event => { const list = [...event.target.files]; event.target.value = ''; await openFiles(list); }));
const SECTION_OF = { wave: 'logic', cpr: 'turns', comparison: 'counters', ticks: 'calibration', motor: 'motors', raw: 'motors', odometry: 'odometry', distance: 'distance', profile: 'calibration' };
function renderFiles() {
  if (section !== 'overview' && section !== 'reports') return;
  $('file-table').innerHTML = files.length ? `<table><thead><tr><th>File</th><th>What it holds</th><th>Rows</th><th></th></tr></thead><tbody>${files.map((f, i) => `<tr><td><b>${esc(f.name)}</b></td><td>${HOLDS[f.kind]}</td><td>${f.rows?.length ?? (f.capture ? f.capture.events.length + ' edges' : '—')}</td><td>${f.kind === 'profile' ? `<button data-use="${i}">Use these numbers</button>` : `<button data-see="${i}">Show</button>`} <button data-remove="${i}">Remove</button></td></tr>`).join('')}</tbody></table>` : '';
  for (const b of all('#file-table [data-see]')) b.onclick = guarded(() => { const f = files[b.dataset.see]; if (f.capture) setCapture(f.capture); else if (oneSet(f.kind)) setView(f.kind, f.id); go(SECTION_OF[f.kind] === 'motors' && f.rows.every(r => r.mode === 'dead-zone') ? 'deadzone' : SECTION_OF[f.kind]); });
  for (const b of all('#file-table [data-use]')) b.onclick = guarded(() => { saveProfile(files[b.dataset.use].profile); refresh(); });
  for (const b of all('#file-table [data-remove]')) b.onclick = () => { removeFile(files[b.dataset.remove]); refresh(); };
  const count = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : '', real = r => r.source !== 'synthetic', runs = new Set(history.motor.map(r => r.run)).size;
  const list = [count(history.captures.length, 'signal capture', 'signal captures'), count(history.cpr.length + history.ticks.length, 'calibration trial', 'calibration trials'), count(runs, 'motor run', 'motor runs'), count(history.distance.length, '180 mm run', '180 mm runs')].filter(Boolean);
  $('saved-count').textContent = list.length ? `Kept here: ${list.join(', ')}.` : 'No measurements yet.';
  const practice = ['captures', 'cpr', 'ticks', 'motor', 'distance', 'odometry'].some(k => history[k].some(r => !real(r)));
  $('delete-practice').disabled = !practice || connected(); $('delete-all').disabled = connected() || !list.length && !files.length; $('delete-practice').title = $('delete-all').title = connected() ? 'Disconnect first' : '';
}
click('delete-practice', () => forget(Object.keys(history), r => r.source === 'synthetic', 'Delete every simulation measurement from this browser? Robot measurements stay.'));
click('delete-all', async () => {
  if (!window.confirm('Delete every M4 measurement and opened file from this browser? This cannot be undone. Your robot numbers stay.')) return;
  for (const kind of Object.keys(history)) history[kind].length = 0; files.length = 0; for (const kind of Object.keys(view)) delete view[kind];
  verdict = {}; capture = wave = null; scope.set(null, null); if (keeper.ready) await keeper.wipe(); replay.close(); refresh(); say('Deleted. The robot numbers are still saved.');
});
// A small list above a table or graph picks which measurements it shows. It appears only when a file is open.
const FROM = { trials: () => section === 'turns' ? 'cpr' : 'ticks', runs: () => 'motor', accept: () => 'distance', plots: () => section === 'counters' ? 'comparison' : section === 'odometry' ? 'odometry' : null };
function renderFrom() {
  for (const box of all('[data-from]')) {
    const kind = FROM[box.dataset.from](), own = kind ? files.filter(f => f.kind === kind) : []; box.hidden = !own.length || synthetic; if (box.hidden) { box.replaceChildren(); continue; }
    const pickFrom = document.createElement('select'); if (!oneSet(kind)) pickFrom.add(new Option('Everything', 'all')); pickFrom.add(new Option('Measured here', 'here')); for (const f of own) pickFrom.add(new Option(f.name, f.id));
    pickFrom.value = chosenSet(lab, kind); pickFrom.onchange = () => { setView(kind, Number(pickFrom.value) || pickFrom.value); replay.close(); refresh(); }; box.replaceChildren('Show', pickFrom);
  }
}
async function restore() {
  try {
    const back = await keeper.open(); for (const kind of Object.keys(history)) history[kind].unshift(...back.history[kind]); keeper.history = history;
    files.push(...back.files); Object.assign(view, back.view); fileId = Math.max(0, ...files.map(f => f.id)) + 1;
    const top = (kind, key) => history[kind].reduce((m, r) => Math.max(m, r[key] ?? 0), 0);
    runNumber = Math.max(top('motor', 'run'), top('raw', 'run'), top('distance', 'run')); connectionEpoch = top('comparison', 'connection'); timeline = Math.max(top('comparison', 'time_ms'), top('raw', 'time_ms')) + 1000; pathId = top('odometry', 'path') + 1;
  } catch { showSaveState('off'); keeper.ready = false; }
}

/* ---------- Files ---------- */
function download(name, data, mime) { const blob = data instanceof Blob ? data : new Blob([data], { type: mime }), url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 3000); }
async function savePng(svg, name) {
  const image = new Image(), [, , w, h] = /viewBox="([^"]+)"/.exec(svg)[1].split(' ').map(Number); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${w * 2}" height="${h * 2}" font-family="Inter Tight, Segoe UI, sans-serif" `)); await image.decode();
  const canvas = document.createElement('canvas'); canvas.width = w * 2; canvas.height = h * 2; canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); download(name, await new Promise(done => canvas.toBlob(done, 'image/png')));
}
async function exportData(kind) {
  if (kind === 'profile' || kind === 'report') {
    const value = kind === 'profile' ? profile : { schema: 1, convention: CONVENTION, exportedAt: new Date().toISOString(), profile, oldestRowsRemoved: [...truncated], waveform: capture ?? null, ...history };
    download(`walle-${kind}.json`, JSON.stringify(value, null, 2), 'application/json'); return;
  }
  if (kind === 'wave') { if (!capture) throw Error('Capture or open a signal file first.'); download('walle-waveform.csv', waveCsv(capture), 'text/csv'); return; }
  if (kind === 'plot-png' || kind === 'plot-svg') { if (!mine('motor').some(r => r.complete && r.mode !== 'dead-zone')) throw Error('Finish at least one speed run first.'); if (kind === 'plot-svg') download('walle-speed-pwm.svg', plotNow(true), 'image/svg+xml'); else await savePng(plotNow(true), 'walle-speed-pwm.png'); return; }
  const records = kind === 'dead' ? history.motor.filter(row => row.mode === 'dead-zone') : history[kind];
  if (!records?.length) throw Error('Nothing recorded yet for this file.');
  download(`walle-${kind}.csv`, tableCsv(Object.keys(records[0]), records), 'text/csv');
}
function wireExports(root) { for (const b of root.querySelectorAll('[data-export]')) b.addEventListener('click', guarded(() => exportData(b.dataset.export))); }
click('png-export', () => exportData('plot-png'));

for (const el of [$('actual-mm'), $('time-scale')]) latinNumbers(el);
$('actual-mm').addEventListener('keydown', e => { if (e.key === 'Enter') $('record-trial').click(); });
wireExports(document);
await restore();
showProfile(); chooseSection();
window.addEventListener('pagehide', () => void keeper.flush()); $('open-report').addEventListener('click', () => void keeper.flush());
if (loadProblem) say(loadProblem, true); else if (!navigator.serial) say('This browser cannot use USB. You can still open the simulation and saved signal files.');
setInterval(render, 250);
