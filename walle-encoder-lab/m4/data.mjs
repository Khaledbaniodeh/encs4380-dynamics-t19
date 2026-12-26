// Recorded rows: which ones to show, how to read them back from saved files, and the path they describe.
import { advancePose, CONVENTION, delta32, numberIn, ORIGIN, parseWaveCsv, profileFrom, wheelSpeed } from '../analysis.mjs?v=10';

export const TABLES = ['comparison', 'cpr', 'ticks', 'motor', 'raw', 'odometry', 'distance'];
export const KINDS = [...TABLES, 'captures'];
export const HOLDS = { comparison: 'Live readings of both counters', cpr: 'Counts per turn trials', ticks: '1 m pushes', motor: 'Motor run summaries', raw: 'Readings during motor runs',
  odometry: 'Position path', distance: '180 mm runs', wave: 'Encoder signals', profile: 'Robot numbers' };
export const emptyHistory = () => Object.fromEntries(KINDS.map(k => [k, []]));
const TRACK = 82, DEG = 180 / Math.PI;

/* ---------- Saved files ---------- */
const TEXT = new Set(['source', 'wheel', 'reason', 'mode', 'status', 'method', 'setup']);
const NUMBERS = { cpr: ['id', 'reference', 'irq_left', 'irq_right', 'left', 'right'], ticks: ['id', 'reference', 'irq_left', 'irq_right', 'left', 'right'],
  motor: ['run', 'motor_mask', 'direction', 'requested_pwm', 'applied_left', 'applied_right', 'elapsed_ms', 'irq_left', 'irq_right', 'pcnt_left', 'pcnt_right'],
  raw: ['request_pwm', 'time_ms', 'irq_left', 'irq_right', 'pcnt_left', 'pcnt_right', 'pwm_left', 'pwm_right'],
  comparison: ['connection', 'time_ms', 'epoch', 'irq_left', 'irq_right', 'pcnt_left', 'pcnt_right', 'pwm_left', 'pwm_right'],
  odometry: ['time_ms', 'x', 'y', 'heading', 'center'], distance: ['trial', 'target', 'measured', 'signedError', 'absoluteError', 'streak', 'encoder_left_mm', 'encoder_right_mm'] };
function kindOf(row) {
  const has = (...keys) => keys.every(k => k in row);
  return has('motor_mask', 'requested_pwm') ? 'motor' : has('request_pwm', 'time_ms') ? 'raw' : has('trial', 'measured') ? 'distance' : has('heading', 'center') ? 'odometry'
    : has('reference', 'wheel') ? row.wheel === 'Both' ? 'ticks' : 'cpr' : has('connection', 'irq_left') ? 'comparison' : null;
}
// Every value is checked before it reaches a table or a plot, because a file can be edited by hand.
function checkRows(rows, kind) {
  if (rows.length > 24000) throw Error('This file has too many rows for the lab.');
  rows.forEach((row, i) => {
    const bad = NUMBERS[kind].find(k => !Number.isFinite(row[k])) ?? Object.keys(row).find(k => typeof row[k] === 'string' ? !TEXT.has(k) : row[k] !== null && !['number', 'boolean'].includes(typeof row[k]));
    if (bad || !['live', 'synthetic'].includes(row.source)) throw Error(`Row ${i + 1} is damaged at "${bad ?? 'source'}".`);
  });
  if (kind === 'raw' && rows.some(r => !r.run)) numberRuns(rows);
  return rows;
}
export function parseTable(text) {
  const lines = text.replace(/^\ufeff/, '').trim().split(/\r?\n/), keys = lines.shift().split(',');
  if (keys.length < 5 || new Set(keys).size !== keys.length || !keys.every(k => /^[A-Za-z_0-9]{1,40}$/.test(k))) throw Error('This is not a file from the M4 lab.');
  const rows = lines.map((line, n) => {
    const cells = line.match(/("([^"]|"")*"|[^,"]*)(,|$)/g)?.slice(0, keys.length) ?? [];
    if (cells.length !== keys.length || cells.join('').length !== line.length) throw Error(`Row ${n + 1} does not match the column names.`);
    return Object.fromEntries(keys.map((key, i) => {
      const cell = cells[i].replace(/,$/, '');
      if (cell[0] === '"') return [key, cell.slice(1, -1).replaceAll('""', '"').slice(0, 300)];
      if (cell === '') return [key, null];
      if (cell === 'true' || cell === 'false') return [key, cell === 'true'];
      if (!Number.isFinite(Number(cell))) throw Error(`Row ${n + 1} is damaged at "${key}".`);
      return [key, Number(cell)];
    }));
  });
  const kind = rows.length ? kindOf(rows[0]) : null;
  if (!kind) throw Error(rows.length ? 'This is not a file from the M4 lab.' : 'This file has no rows.');
  return { kind, rows: checkRows(rows, kind) };
}
// Older files have no run number. A sweep climbs, so a level that does not climb starts the next run.
function numberRuns(rows) {
  let run = 0, last = null;
  for (const r of rows) {
    const paused = last && r.time_ms - last.time_ms > 450, fresh = !last || r.mode !== last.mode || r.request_pwm < last.request_pwm || paused && r.request_pwm === last.request_pwm || r.mode === 'manual' && r.request_pwm !== last.request_pwm;
    if (fresh) run++;
    r.run = run; last = r;
  }
}
// Returns one entry per kind of data in the file. Rows keep the file name, so they are never mistaken for a new measurement.
export function readLabFile(name, text) {
  const out = (kind, more) => ({ name, kind, ...more }), tag = rows => rows.map(r => ({ ...r, file: name }));
  if (/^\s*\{/.test(text)) {
    let value; try { value = JSON.parse(text); } catch { throw Error('This JSON file is damaged.'); }
    const list = [];
    for (const kind of TABLES) if (Array.isArray(value[kind]) && value[kind][0] && typeof value[kind][0] === 'object') list.push(out(kind, { rows: tag(checkRows(value[kind].map(r => ({ ...r })), kind)) }));
    const waves = Array.isArray(value.captures) && value.captures.length ? value.captures : value.waveform ? [value.waveform] : [];
    for (const c of waves) list.push(out('wave', { capture: checkCapture(c) }));
    if (value.profile || !list.length) list.push(out('profile', { profile: profileFrom(value.profile ?? value) }));
    return list;
  }
  if (text.startsWith('kind,time_us')) return [out('wave', { capture: parseWaveCsv(text) })];
  const { kind, rows } = parseTable(text);
  return [out(kind, { rows: tag(rows) })];
}
function checkCapture(c) {
  const events = Array.isArray(c?.events) && c.events.length <= 4096 ? c.events : null; let before = 0;
  if (!events) throw Error('The signals in this file are damaged.');
  const duration = numberIn(c.duration, 0, 3000000, 'Duration', true);
  return { mask: numberIn(c.mask, 1, 3, 'Wheel mask', true), initial: numberIn(c.initial, 0, 15, 'Initial state', true), duration, dropped: numberIn(c.dropped, 0, 4294967295, 'Dropped count', true), source: c.source === 'synthetic' ? 'synthetic' : 'imported',
    events: events.map(e => [before = numberIn(e?.[0], before, duration, 'Edge timestamp', true), numberIn(e?.[1], 0, 15, 'Edge state', true)]) };
}

/* ---------- Which rows a section shows ---------- */
// Trials are averaged, so they come from one set at a time. Runs from several files can share a plot.
export const oneSet = kind => kind === 'cpr' || kind === 'ticks';
const choice = ({ files, view }, kind) => { const v = view[kind]; return v === 'here' || v === 'all' && !oneSet(kind) || files.some(f => f.kind === kind && f.id === v) ? v : oneSet(kind) ? 'here' : 'all'; };
export const chosen = choice;
export function poolRows(data, kind, source = null) {
  if (source === 'synthetic') return data.history[kind];
  const v = choice(data, kind), files = data.files.filter(f => f.kind === kind && (v === 'all' || v === f.id)).flatMap(f => f.rows);
  return v === 'here' || v === 'all' ? files.length ? [...files, ...data.history[kind]] : data.history[kind] : files;
}
// Connected: only rows of that source. Otherwise robot rows, and simulation only when there is nothing else.
export function pickRows(data, kind, source = null) {
  const rows = poolRows(data, kind, source), from = s => rows.filter(r => r.source === s);
  if (source) return from(source);
  const live = from('live'); return live.length ? live : from('synthetic');
}
export function bestSet(files, kind) {
  const good = f => { const n = f.rows.filter(r => r.valid && r.source === 'live').length; return kind === 'ticks' && n > 5 ? 0 : n; };
  return files.filter(f => f.kind === kind).reduce((a, f) => !a || good(f) >= good(a) ? f : a, null);
}
// Early files were saved before the robot numbers, so their speeds exist only in counts per second.
export function fillSpeeds(rows, profile) {
  return rows.map(r => {
    if (r.mean_left_mm_s != null && r.mean_right_mm_s != null && r.mean_left_rpm != null || !r.complete) return r;
    const next = { ...r };
    ['left', 'right'].forEach((w, i) => { const cps = r[`mean_${w}_cps`]; if (cps == null) return; if (profile.ticks[i]) next[`mean_${w}_mm_s`] ??= cps / profile.ticks[i]; if (profile.cpr[i]) next[`mean_${w}_rpm`] ??= 60 * cps / profile.cpr[i]; });
    return next;
  });
}
// The readings behind one finished run. For files, the counts must fit too, because run numbers repeat between files.
export function readingsOf(row, { history, files }) {
  if (!row.file) return history.raw.filter(r => r.run === row.run && r.source === row.source);
  for (const f of files) {
    if (f.kind !== 'raw') continue;
    const run = f.rows.filter(r => r.run === row.run && r.source === row.source), level = run.filter(r => r.request_pwm === row.requested_pwm);
    if (level.length < 3) continue;
    const fits = ['left', 'right'].every(w => { const seen = Math.abs(level.at(-1)['irq_' + w] - level[0]['irq_' + w]), all = Math.abs(row['irq_' + w]); return seen <= all + 4 && seen >= all * .8 - 60; });
    if (fits) return run;
  }
  return [];
}

/* ---------- The path of a run ---------- */
// Adds up both wheels reading by reading, so a swerve in the middle shows even when the robot ends straight.
export function follow(rows, profile) {
  const track = profile.track || TRACK; let pose = { ...ORIGIN };
  const path = rows.map((r, i) => {
    if (i) {
      const [dl, dr] = ['left', 'right'].map((w, k) => delta32(r['irq_' + w], rows[i - 1]['irq_' + w]) * profile.signs[k] / profile.ticks[k]);
      pose = advancePose(pose, dl, dr, track, Math.max(.001, (r.time_ms - rows[i - 1].time_ms) / 1000));
    }
    return { ms: r.time_ms - rows[0].time_ms, ...pose, deg: pose.heading * DEG };
  });
  return summarise(path, track);
}
export function straightTo(travel, profile) {
  const track = profile.track || TRACK, start = { ms: 0, ...ORIGIN, deg: 0 }, end = advancePose(ORIGIN, travel[0], travel[1], track, 1);
  return summarise([start, { ms: 0, ...end, deg: end.heading * DEG }], track);
}
const summarise = (path, track) => ({ path, track, end: path.at(-1), peak: path.reduce((a, p) => Math.abs(p.deg) > Math.abs(a.deg) ? p : a, path[0]) });
export const side = (v, unit, digits = 0) => { const n = Math.abs(v).toFixed(digits); return Number(n) ? `${n}${unit} ${v > 0 ? 'left' : 'right'}` : `0${unit}`; };
// Angle at rest for any stored trial, also the ones saved before the lab recorded the path.
export const endAngle = (r, track) => Number.isFinite(r.end_angle_deg) ? r.end_angle_deg : (r.encoder_right_mm - r.encoder_left_mm) / (track || TRACK) * DEG;

/* ---------- Frames for the replay ---------- */
export function framesOf(rows, profile) {
  let ms = 0; const first = rows[0];
  return rows.map((r, i) => {
    const gap = i ? r.time_ms - rows[i - 1].time_ms : 0, joined = i > 0 && gap > 0 && gap <= 450;
    ms += joined ? gap : i ? 400 : 0;
    const counts = [r.irq_left, r.irq_right], prior = i ? [rows[i - 1].irq_left, rows[i - 1].irq_right] : counts;
    const speeds = counts.map((c, k) => joined ? wheelSpeed(delta32(c, prior[k]), gap / 1000, profile.cpr[k], profile.ticks[k], profile.signs[k]) : { cps: null, rpm: null, mm_s: null });
    return { ms, row: r, joined, counts, pcounts: [r.pcnt_left, r.pcnt_right], pwm: [r.pwm_left, r.pwm_right], speeds,
      travel: counts.map((c, k) => delta32(c, [first.irq_left, first.irq_right][k]) * profile.signs[k] / (profile.ticks[k] || 20)) };
  });
}
export { CONVENTION };
