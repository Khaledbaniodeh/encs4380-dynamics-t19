// Automatic open-loop test planning. Commands use the existing V3 protocol.
function bounded(value, low, high, label, whole = true) {
  if (value == null || String(value).trim() === '') throw Error(label + ' is required.');
  const n = Number(value);
  if (!Number.isFinite(n) || n < low || n > high || (whole && !Number.isInteger(n)))
    throw Error(`${label} must be ${whole ? 'a whole number ' : ''}from ${low} to ${high}.`);
  return n;
}
export function sweepPlan(values) {
  const cap = bounded(values.cap, 1, 255, 'Test PWM cap');
  const dwell = bounded(values.dwell_seconds, 4, 12, 'Seconds per level');
  const cpr = bounded(values.cpr, .001, 10000000, 'Counts per revolution', false);
  const input = Array.isArray(values.levels) ? values.levels : String(values.levels ?? '').trim().split(/[,\s،]+/);
  if (input.length < 2 || input.length > 8) throw Error('Choose 2–8 increasing PWM levels.');
  const levels = input.map(v => bounded(v, 1, cap, 'PWM level'));
  if (levels.some((v, i) => i && v <= levels[i - 1])) throw Error('PWM levels must be strictly increasing, without duplicates.');
  // Baseline + levels + tail + a bounded allowance for acknowledged transitions.
  const duration = 1 + levels.length * dwell + 1 + 2;
  if (duration > 60) throw Error('Shorten the test: levels × seconds per level + 4 must be at most 60 seconds.');
  return { mode: 'sweep', cap, cpr, levels, dwell_seconds: dwell, duration, window_seconds: 2 };
}

export class SweepScheduler {
  constructor(plan) {
    this.plan = plan; this.phase = 'baseline'; this.active = true;
    this.pending = false; this.index = -1; this.segments = [];
    this.tailStartedAt = null; this.lastTime = -1; this.normalEnd = false;
  }
  change(duty) {
    this.pending = true;
    if (duty > 0) {
      this.index++;
      this.phase = 'level';
      this.segments.push({ duty, start_ms: null, end_ms: null, acknowledged: false, duration_met: false });
    } else this.phase = 'tail';
    return { type: 'duty', duty };
  }
  acknowledge() {
    if (!this.active) return;
    this.pending = false;
    if (this.phase === 'level') this.segments.at(-1).acknowledged = true;
  }
  observe(row) {
    if (!this.active) return null;
    const [time, percent] = row;
    if (time <= this.lastTime) throw Error('Automatic test timestamps must increase.');
    this.lastTime = time;
    const duty = Math.round(percent * 255 / 100);
    if (this.phase === 'level') {
      const segment = this.segments.at(-1);
      if (segment.start_ms == null && duty === segment.duty) {
        segment.start_ms = time;
        if (this.segments.length > 1) this.segments.at(-2).end_ms = time;
      }
    } else if (this.phase === 'tail' && duty === 0 && this.tailStartedAt == null) {
      this.tailStartedAt = time;
      this.segments.at(-1).end_ms = time;
    }
    if (this.pending) return null;
    if (this.phase === 'baseline' && time >= 1000) return this.change(this.plan.levels[0]);
    if (this.phase === 'level') {
      const segment = this.segments.at(-1);
      if (segment.acknowledged && segment.start_ms != null && time - segment.start_ms >= this.plan.dwell_seconds * 1000) {
        segment.duration_met = true;
        return this.change(this.plan.levels[this.index + 1] ?? 0);
      }
    }
    if (this.phase === 'tail' && this.tailStartedAt != null && time - this.tailStartedAt >= 1000) {
      this.phase = 'finishing'; this.normalEnd = true; this.active = false;
      return { type: 'finish' };
    }
    return null;
  }
  cancel() { this.active = false; this.normalEnd = false; this.phase = 'cancelled'; }
  close(time) {
    this.active = false;
    const segment = this.segments.at(-1);
    if (segment && segment.start_ms != null && segment.end_ms == null) segment.end_ms = Math.max(segment.start_ms, time);
  }
}

export function sweepMetadata(value) {
  if (!value || typeof value !== 'object') throw Error('Invalid motor-test metadata.');
  const plan = sweepPlan(value);
  if (!Array.isArray(value.segments) || value.segments.length > plan.levels.length) throw Error('Invalid test segments.');
  let lastEnd = -1;
  const segments = value.segments.map((s, i) => {
    if (s.duty !== plan.levels[i]) throw Error('Test segment duty does not match its plan.');
    const start = s.start_ms == null ? null : bounded(s.start_ms, 0, 65000, 'Segment start');
    const end = s.end_ms == null ? null : bounded(s.end_ms, 0, 65000, 'Segment end');
    if ((end != null && (start == null || end < start)) || (start != null && start < lastEnd)) throw Error('Test segment times are invalid.');
    if (end != null) lastEnd = end;
    return { duty: s.duty, start_ms: start, end_ms: end, acknowledged: s.acknowledged === true, duration_met: s.duration_met === true };
  });
  return { ...plan, segments };
}
