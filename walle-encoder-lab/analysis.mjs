export const CONVENTION = 'esp32-signed-x4-a-leads-positive';
export const CHANNELS = ['Left A', 'Left B', 'Right A', 'Right B'];
export const EMPTY_PROFILE = { schema: 1, convention: CONVENTION, name: 'WALL.E T19',
  cpr: [null, null], ticks: [null, null], signs: [1, 1], diameter: null, track: null };
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
export function numberIn(value, low, high, label, integer = false) {
  const number = Number(value);
  if (value == null || !String(value).trim() || !Number.isFinite(number) ||
      number < low || number > high || (integer && !Number.isInteger(number))) {
    throw Error(`${label} must be ${integer ? 'a whole number ' : ''}from ${low} to ${high}.`);
  }
  return number;
}
export function profileFrom(profile) {
  if (profile?.schema !== 1 || profile.convention !== CONVENTION ||
      typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 80 ||
      ![profile.cpr, profile.ticks, profile.signs].every(pair => Array.isArray(pair) && pair.length === 2) ||
      ![...profile.cpr, ...profile.ticks, profile.diameter, profile.track].every(v => v === null || positive(v)) ||
      !profile.signs.every(v => v === -1 || v === 1)) throw Error('Invalid or incompatible x4 calibration profile.');
  const {schema, convention, name, cpr, ticks, signs, diameter, track} = profile;
  return {schema, convention, name, cpr: [...cpr], ticks: [...ticks], signs: [...signs], diameter, track};
}
export function stats(values) {
  if (!values.length) return { n: 0, mean: null, sd: null, min: null, max: null };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const sd = values.length < 2 ? null : Math.sqrt(values.reduce((sum, value) =>
    sum + (value - mean) ** 2, 0) / (values.length - 1));
  return { n: values.length, mean, sd, min: Math.min(...values), max: Math.max(...values) };
}
export function difference(irq, pcnt) {
  const absolute = Math.abs(irq - pcnt);
  return { absolute, percent: pcnt ? 100 * absolute / Math.abs(pcnt) : null };
}
export const delta32 = (now, before) => (now - before) | 0;
export const elapsed32 = (now, before) => (now - before) >>> 0;
export function wheelSpeed(ticks, dtSeconds, cpr, ticksPerMm, sign = 1) {
  if (!positive(dtSeconds)) return { cps: null, rpm: null, mm_s: null };
  const cps = sign * ticks / dtSeconds;
  return { cps, rpm: positive(cpr) ? 60 * cps / cpr : null, mm_s: positive(ticksPerMm) ? cps / ticksPerMm : null };
}
export function advancePose(pose, dl, dr, track, dtSeconds) {
  if (!positive(track) || !positive(dtSeconds)) throw Error('Enter measured track width and a positive sample interval.');
  const ds = (dl + dr) / 2;
  const dtheta = (dr - dl) / track;
  const half = dtheta / 2;
  const arc = ds * (Math.abs(half) < 1e-8 ? 1 : Math.sin(half) / half);
  return { left: pose.left + dl, right: pose.right + dr, center: pose.center + ds,
    x: pose.x + arc * Math.cos(pose.heading + half), y: pose.y + arc * Math.sin(pose.heading + half),
    heading: pose.heading + dtheta, v: ds / dtSeconds, omega: dtheta / dtSeconds };
}
export const ORIGIN = { left: 0, right: 0, center: 0, x: 0, y: 0, heading: 0, v: 0, omega: 0 };
export function distanceTrial(trials, entry) {
  const measured = numberIn(entry.measured, 0, 100000, 'Ruler measurement');
  const target = numberIn(entry.target, 1, 100000, 'Target');
  const signedError = measured - target;
  const pass = entry.encoderStop === true && entry.source !== 'synthetic' && Math.abs(signedError) <= 5;
  const streak = pass && target === 180 ? (trials.at(-1)?.streak ?? 0) + 1 : 0;
  return { ...entry, measured, target, signedError, absoluteError: Math.abs(signedError), pass, streak };
}
export function calibrateTrials(rows, key) {
  const accepted = rows.filter(row => row.valid);
  const s = stats(accepted.map(row => row[key]));
  const unusual = accepted.length < 3 ? [] : accepted.filter(row => Math.abs(row[key] - s.mean) > .05 * s.mean)
    .map(row => row.id);
  return { ...s, unusual };
}
export function pwmLevels(input, cap = 255) {
  const values = input.trim().split(/[ ,]+/).map(value => numberIn(value, 1, cap, 'PWM level', true));
  if (values.length < 2 || values.length > 10 || values.some((value, i) => i > 0 && value <= values[i - 1])) {
    throw Error('Enter 2–10 distinct, increasing PWM levels.');
  }
  return values;
}
export function quadratureStep(before, after) {
  return [0,1,-1,2, -1,0,2,1, 1,2,0,-1, 2,-1,1,0][(before << 2) | after];
}
export function waveform(capture) {
  const indices = CHANNELS.map((_, i) => i).filter(i => capture.mask & (1 << (i >> 1)));
  const traces = indices.map(i => ({ name: CHANNELS[i], i, points: [[0, (capture.initial >> i) & 1]], rise: [], high: [] }));
  const wheels = [{ net: 0, invalid: 0 }, { net: 0, invalid: 0 }];
  let state = capture.initial;
  for (const [us, next] of capture.events) {
    for (const trace of traces) {
      if (!((state ^ next) & (1 << trace.i))) continue;
      const bit = (next >> trace.i) & 1;
      const last = trace.points.at(-1);
      if (bit) trace.rise.push(us);
      else if (last[0] > 0 || trace.rise[0] === 0) trace.high.push(us - last[0]);
      trace.points.push([us, bit]);
    }
    for (let i = 0; i < 2; i++) {
      if (!(capture.mask & (1 << i))) continue;
      const step = quadratureStep((state >> (2*i)) & 3, (next >> (2*i)) & 3);
      if (step === 2) wheels[i].invalid++;
      else wheels[i].net += step;
    }
    state = next;
  }
  const end = capture.dropped ? (capture.events.at(-1)?.[0] ?? 0) : capture.duration;
  for (const trace of traces) {
    trace.points.push([end, trace.points.at(-1)[1]]);
    const completeCycles = trace.rise.slice(1).map((rise, i) => rise - trace.rise[i]).filter(x => x > 0);
    const period = stats(completeCycles).mean;
    const high = stats(trace.high).mean;
    Object.assign(trace, { period, high, hz: positive(period) ? 1e6 / period : null,
      // Whole cycles only: averaging highs and periods apart can pass 100% when the wheel changes speed.
      duty: positive(period) ? 100 * trace.high.slice(0, trace.rise.length - 1).reduce((sum, us) => sum + us, 0) / (trace.rise.at(-1) - trace.rise[0]) : null });
  }
  for (let i = 0; i < 2; i++) {
    if (!(capture.mask & (1 << i))) continue;
    const a = traces.find(t => t.i === i*2);
    const b = traces.find(t => t.i === i*2+1);
    const w = wheels[i];
    const leading = w.net < 0 ? b : a;
    const lagging = w.net < 0 ? a : b;
    const offsets = [];
    let j = 0;
    for (let k = 0; k + 1 < leading.rise.length; k++) {
      const rise = leading.rise[k];
      while (j < lagging.rise.length && lagging.rise[j] < rise) j++;
      if (j < lagging.rise.length && lagging.rise[j] < leading.rise[k+1]) {
        offsets.push((lagging.rise[j] - rise) * 360 / (leading.rise[k+1] - rise));
      }
    }
    w.phase = w.net && offsets.length ? stats(offsets).mean : null;
  }
  return { traces, wheels };
}
export function parseWaveCsv(text) {
  const rows = text.trim().split(/\r?\n/);
  if (rows.shift() !== 'kind,time_us,state_bits,mask,dropped,source' || rows.length < 2 || rows.length > 4098) {
    throw Error('Use a WALL.E waveform CSV with at most 4096 edges.');
  }
  const fields = row => row.split(',');
  const [, start, initial, mask, , origin] = fields(rows[0]);
  const [, duration, , , dropped] = fields(rows.at(-1));
  const capture = { mask: numberIn(mask, 1, 3, 'Wheel mask', true),
    initial: numberIn(initial, 0, 15, 'Initial state', true),
    duration: numberIn(duration, 0, 3000000, 'Duration', true),
    dropped: numberIn(dropped, 0, 4294967295, 'Dropped count', true),
    source: origin === 'synthetic' ? 'synthetic' : 'imported',
    events: [] };
  if (fields(rows[0]).length !== 6 || fields(rows.at(-1)).length !== 6 ||
      !rows[0].startsWith('initial,') || start !== '0' || !rows.at(-1).startsWith('end,') ||
      !['live', 'imported', 'synthetic'].includes(origin)) throw Error('Missing or invalid waveform metadata.');
  let previous = 0;
  for (const row of rows.slice(1, -1)) {
    const cols = fields(row);
    const [kind, us, state, , , source] = cols;
    if (cols.length !== 6 || kind !== 'edge' || source !== origin) throw Error('Invalid waveform edge.');
    previous = numberIn(us, previous, capture.duration, 'Edge timestamp', true);
    capture.events.push([previous, numberIn(state, 0, 15, 'Edge state', true)]);
  }
  return capture;
}
export function waveCsv(capture) {
  const { mask, initial, duration, dropped, source, events } = capture;
  return ['kind,time_us,state_bits,mask,dropped,source', `initial,0,${initial},${mask},,${source}`,
    ...events.map(([time, state]) => `edge,${time},${state},,,${source}`),
    `end,${duration},,,${dropped},${source}`].join('\n') + '\n';
}
export function tableCsv(keys, records) {
  const cell = value => {
    if (value == null) return '';
    if (typeof value !== 'string') return String(value);
    const safe = /^[\t\r\n ]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [keys.join(','), ...records.map(row => keys.map(key => cell(row[key])).join(','))].join('\n') + '\n';
}
