import { sweepMetadata } from './my_system_sweep.mjs?v=4';
// Validation and telemetry only. The speed loop lives on the UNO.
export function numberIn(value, min, max, name, whole = false) {
  if (String(value).trim() === '') throw Error(name + ' is required.');
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n)))
    throw Error(`${name} must be ${whole ? 'a whole number ' : ''}between ${min} and ${max}.`);
  return n;
}
export function controlSettings(values, mode) {
  const cap = numberIn(values.cap, 1, 255, 'PWM cap', true);
  const duration = numberIn(values.duration, 1, 60, 'Session limit', true);
  const cpr = numberIn(values.cpr, .001, 10000000, 'Counts per revolution');
  const base = { cap, duration, cpr, mode };
  if (mode === 'manual') return { ...base, duty: numberIn(values.duty, 0, cap, 'PWM command', true) };
  if (mode !== 'rpm') throw Error('Choose Manual PWM or Hold RPM.');
  const kp = numberIn(values.kp, 0, 50, 'Kp'), ki = numberIn(values.ki, 0, 100, 'Ki');
  if (kp === 0 && ki === 0) throw Error('At least one PI gain must be above zero.');
  return { ...base, target: numberIn(values.target, 0, 5000, 'Target RPM'), kp, ki };
}
export function parseControl(line) {
  if (!line.startsWith('# CONTROL ')) return null;
  const fields = line.slice(10).split(',');
  if (fields.length !== 4 || fields.some(v => !v.trim())) return null;
  const v = fields.map(Number);
  if (!v.every(Number.isFinite) || !Number.isSafeInteger(v[0]) || v[0] < 0 ||
      v[1] < 0 || v[1] > 5000 || v[2] < 0 || !Number.isInteger(v[3]) || v[3] < 0 || v[3] > 255) return null;
  return v; // elapsed ms, target RPM, firmware RPM, applied duty byte
}
export function controlCommands(settings) {
  const decimal = value => Number(value).toFixed(6).replace(/\.?0+$/, '');
  const commands = [['l' + settings.cap, '# OK l'], ['d' + settings.duration * 1000, '# DURATION ' + settings.duration * 1000], ['n' + decimal(settings.cpr), '# OK n']];
  if (settings.mode === 'manual') commands.push(['p' + settings.duty, '# PWM ' + settings.duty]);
  else commands.push(['k' + decimal(settings.kp), '# OK k'], ['i' + decimal(settings.ki), '# OK i'], ['r' + decimal(settings.target), '# OK r']);
  return commands;
}

export function readControlMetadata(value) {
  if (value == null) return null;
  if (typeof value !== 'object') throw Error('Invalid control-session metadata.');
  const settings = value.mode === 'sweep' ? sweepMetadata(value) : controlSettings(value, value.mode);
  if (!Array.isArray(value.telemetry) || value.telemetry.length > 1000) throw Error('Invalid control telemetry.');
  let last = -1;
  const telemetry = value.telemetry.map(point => {
    const checked = Array.isArray(point) ? parseControl('# CONTROL ' + point.join(',')) : null;
    if (!checked || checked[0] <= last) throw Error('Invalid or unordered control telemetry.');
    last = checked[0]; return checked;
  });
  return { ...settings, telemetry };
}
