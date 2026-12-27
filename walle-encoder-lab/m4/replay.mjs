// Plays a recorded run back from its saved readings, on the same drawing the live test uses. It never talks to the robot.
import { graph } from '../m5/chart.mjs?v=10';
import { reasonName } from './diagnose.mjs?v=11';
import { follow, framesOf } from './data.mjs?v=11';
import { CellView, COLORS, CounterView, FloorView, SIDE, SpeedView } from './views.mjs?v=11';

const n = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1') : '—';
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const VIEWS = { speed: SpeedView, counters: CounterView, cell: CellView, floor: FloorView };

// Last reading at or before a moment, so playback never shows data that had not arrived yet.
export function frameAt(frames, ms) {
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (frames[mid].ms <= ms) lo = mid; else hi = mid - 1; }
  return lo;
}
// The moments worth jumping to.
export function moments(kind, frames, walk, status) {
  const out = [], add = (frame, label, bad = false) => frame && out.push({ ms: frame.ms, label, bad });
  if (kind === 'speed' || kind === 'counters') frames.forEach((f, i) => { if (!i || f.row.request_pwm !== frames[i - 1].row.request_pwm) add(f, 'PWM ' + f.row.request_pwm); });
  if (kind === 'counters') add(frames.find(f => [0, 1].some(i => Math.abs(f.counts[i] - f.pcounts[i]) > 1)), 'First gap between the counters');
  if (kind === 'cell') {
    if (Math.abs(walk.peak.deg) >= 1) add(frames[walk.path.indexOf(walk.peak)], `Largest angle, ${n(Math.abs(walk.peak.deg))}° ${walk.peak.deg > 0 ? 'left' : 'right'}`);
    for (const i of [0, 1]) add(frames.find((f, k) => k && !f.pwm[i] && f.pwm[1 - i] && frames[k - 1].pwm[i]), `${SIDE[i]} wheel reached its target`);
  }
  if (kind === 'floor' && Math.abs(walk.peak.deg) >= 5) add(frames[walk.path.indexOf(walk.peak)], `Largest heading, ${n(Math.abs(walk.peak.deg), 0)}°`);
  if (status) { const off = frames.findLastIndex(f => f.pwm.some(Boolean)) + 1; add(frames[Math.min(off, frames.length - 1)], reasonName(status), !['elapsed', 'encoder-stop'].includes(status)); }
  return out.sort((a, b) => a.ms - b.ms);
}

export class Replay {
  constructor(el, { onChange }) { Object.assign(this, { el, onChange, run: null, timer: null, speed: 1 }); }
  get playing() { return this.timer !== null; }
  // run: { kind, title, about, rows, profile, unit, target, status, file, canDelete, why, onDelete, onExport, result(el) }
  open(run) {
    this.pause(); this.run = run; this.index = -1;
    this.frames = run.kind === 'floor' ? run.rows.map(r => ({ ms: r.time_ms - run.rows[0].time_ms, row: r, travel: [r.left, r.right], counts: [0, 0], pcounts: [0, 0], pwm: [0, 0], speeds: [{}, {}] })) : framesOf(run.rows, run.profile);
    this.walk = run.kind === 'cell' ? follow(run.rows, run.profile) : run.kind === 'floor' ? floorWalk(run.rows) : null;
    this.end = this.frames.at(-1).ms; const marks = moments(run.kind, this.frames, this.walk, run.status);
    this.el.hidden = false;
    this.el.innerHTML = `<div class="bar"><h2>Replay: ${esc(run.title)}</h2><button data-do="close">Close replay</button></div><p class="muted">${esc(run.about)}</p>`
      + `<div class="player"><button data-do="play" class="primary">Play</button><input type="range" aria-label="Moment in the run" min="0" max="${this.end}" step="any"><output></output><div class="seg" role="group" aria-label="Replay speed">${[.25, .5, 1, 2].map(s => `<button data-speed="${s}">${s}×</button>`).join('')}</div></div>`
      + `<div class="moments"><span class="muted">Jump to</span>${marks.map((m, j) => `<button data-moment="${j}" class="${m.bad ? 'bad' : ''}">${esc(m.label)} <small>${n(m.ms / 1000)} s</small></button>`).join('')}</div>`
      + `<div class="travel" data-part="numbers"></div><div class="view replay-view"></div><div class="grid charts"></div><div data-part="result"></div>`
      + `<div class="actions"><button data-do="export">Export this run (CSV)</button>${run.onDelete ? `<button data-do="delete" class="danger" ${run.canDelete ? '' : 'disabled'}>Delete this run</button>` : ''}${run.why ? `<span class="muted">${esc(run.why)}</span>` : ''}</div>`;
    run.result?.(this.el.querySelector('[data-part=result]'));
    for (const b of this.el.querySelectorAll('[data-do]')) b.onclick = () => ({ close: () => this.close(), play: () => this.toggle(), export: () => run.onExport(), delete: () => run.onDelete() })[b.dataset.do]();
    this.range = this.el.querySelector('input'); this.range.oninput = () => { this.pause(); this.seek(Number(this.range.value)); };
    for (const b of this.el.querySelectorAll('[data-speed]')) b.onclick = () => this.setSpeed(Number(b.dataset.speed));
    for (const b of this.el.querySelectorAll('[data-moment]')) b.onclick = () => { this.pause(); this.seek(marks[b.dataset.moment].ms); };
    this.setSpeed(this.speed);
    this.el.querySelector('.charts').innerHTML = this.charts().map(s => `<div class="chart-card">${s}</div>`).join('');
    this.heads = [...this.el.querySelectorAll('.playhead')];
    for (const svg of this.el.querySelectorAll('.charts svg')) {
      const go = e => { const m = svg.getScreenCTM(), h = svg.querySelector('.playhead').dataset, x = (e.clientX - m.e) / m.a; this.pause(); this.seek((+h.min + (x - h.left) / h.width * (h.max - h.min)) * 1000); };
      svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); go(e); }; svg.onpointermove = e => { if (e.buttons) go(e); };
    }
    this.view = new VIEWS[run.kind](this.el.querySelector('.replay-view')); this.seek(0); this.onChange?.();
  }
  charts() {
    const { kind, unit } = this.run, key = { 'mm/s': 'mm_s', rpm: 'rpm', 'ticks/s': 'cps' }[unit], opt = yLabel => ({ yLabel, playhead: true });
    const both = value => [0, 1].map(i => ({ name: SIDE[i], color: COLORS[i], points: this.frames.map((f, k) => [f.ms / 1000, value(f, i, k)]) })), one = (name, color, value) => [{ name, color, points: this.walk.path.map(p => [p.ms / 1000, value(p)]) }];
    if (kind === 'cell') return [graph('Angle, + is left', one('Angle', '#c3a6ff', p => p.deg), opt('degrees')), graph('Wheel distance', [...both((f, i) => f.travel[i]), { name: 'Target', color: '#8fe3b0', dashed: true, points: [[0, this.run.target], [this.end / 1000, this.run.target]] }], opt('mm'))];
    if (kind === 'floor') return [graph('Heading, + is left', one('Heading', '#c3a6ff', p => p.deg), opt('degrees')), graph('Position', [...one('X forward', '#8fe3b0', p => p.x), ...one('Y left', '#f49ac1', p => p.y)], opt('mm'))];
    const speed = graph('Wheel speed', both((f, i) => f.joined ? Math.abs(f.speeds[i][key] ?? NaN) : NaN), opt(unit));
    return kind === 'counters' ? [graph('Interrupt minus PCNT', both((f, i) => Math.abs(f.counts[i]) - Math.abs(f.pcounts[i])), opt('counts')), speed] : [speed, graph('Power', both((f, i) => f.pwm[i]), opt('PWM'))];
  }
  seek(ms) {
    this.ms = Math.max(0, Math.min(this.end, ms)); this.range.value = this.ms; this.range.setAttribute('aria-valuetext', n(this.ms / 1000) + ' seconds');
    this.el.querySelector('output').textContent = `${n(this.ms / 1000)} / ${n(this.end / 1000)} s`;
    for (const h of this.heads) { const d = h.dataset; h.style.transform = `translateX(${((this.ms / 1000 - d.min) / (d.max - d.min) * d.width).toFixed(1)}px)`; }
    const i = frameAt(this.frames, this.ms); if (i === this.index) return;
    this.index = i; const f = this.frames[i], { kind, unit, target } = this.run, key = { 'mm/s': 'mm_s', rpm: 'rpm', 'ticks/s': 'cps' }[unit], last = i === this.frames.length - 1, running = !last && f.pwm.some(Boolean);
    const speed = f.speeds.map(s => s[key] ?? NaN), show = v => n(Math.abs(v)); let numbers;
    if (kind === 'cell' || kind === 'floor') {
      const path = this.walk.path.slice(0, i + 1), end = path.at(-1), peak = path.reduce((a, p) => Math.abs(p.deg) > Math.abs(a.deg) ? p : a, path[0]);
      if (kind === 'cell') { this.view.update({ target, walk: { path, end, peak }, live: true, running, fault: last && this.run.status !== 'encoder-stop' }); numbers = [['Travelled, by encoders', n(end.center), 'mm'], ['Angle, + is left', n(end.deg), '°'], ['Largest angle so far', n(peak.deg), '°'], ['PWM, left / right', f.pwm.join(' / '), '']]; }
      else { this.view.update({ pose: end, rows: path, live: true, travel: f.travel }); numbers = [['Forward X', n(end.x, 0), 'mm'], ['Left Y', n(end.y, 0), 'mm'], ['Heading, + is left', n(end.deg), '°'], ['Travelled', n(end.center, 0), 'mm']]; }
    } else if (kind === 'counters') {
      this.view.update({ sample: { counts: f.counts, pcounts: f.pcounts }, travel: f.travel, live: true, running });
      numbers = [...[0, 1].map(k => [`${SIDE[k]} difference`, String(Math.abs(f.counts[k] - f.pcounts[k])), 'counts']), ...[0, 1].map(k => [`${SIDE[k]} speed`, show(speed[k]), unit])];
    } else {
      this.view.update({ pwm: f.pwm, speed, unit, travel: f.travel, live: true, running, peak: [0, 1].map(k => Math.max(0, ...this.frames.slice(0, i + 1).map(x => Math.abs(x.speeds[k][key] ?? 0)))) });
      const lead = 100 * (Math.abs(speed[1]) - Math.abs(speed[0])) / Math.abs(speed[0]);
      numbers = [['Left speed', show(speed[0]), unit], ['Right speed', show(speed[1]), unit], ['Right against left', f.pwm.every(Boolean) && Math.abs(speed[0]) > 5 ? (lead > 0 ? '+' : '') + n(lead) : '—', '%'], ['PWM', String(Math.max(...f.pwm)), '']];
    }
    this.el.querySelector('[data-part=numbers]').innerHTML = numbers.map(([k, v, u], j) => `<div class="${j ? '' : 'key'}">${k}<b>${v}${u ? `<small>${u}</small>` : ''}</b></div>`).join('');
  }
  setSpeed(s) { this.speed = s; for (const b of this.el.querySelectorAll('[data-speed]')) { const on = Number(b.dataset.speed) === s; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); } }
  toggle() {
    if (this.playing) { this.pause(); return; }
    if (this.ms >= this.end) this.seek(0);
    let at = performance.now();
    this.timer = setInterval(() => { const now = performance.now(); this.seek(this.ms + (now - at) * this.speed); at = now; if (this.ms >= this.end) this.pause(); }, 40); this.label();
  }
  pause() { clearInterval(this.timer); this.timer = null; this.label(); }
  label() { const b = this.el.querySelector('[data-do=play]'); if (b) b.textContent = this.playing ? 'Pause' : this.ms >= this.end ? 'Play again' : 'Play'; }
  close() { if (!this.run) return; this.pause(); this.run = null; this.el.hidden = true; this.el.innerHTML = ''; this.onChange?.(); }
}
const floorWalk = rows => { const path = rows.map(r => ({ ...r, ms: r.time_ms - rows[0].time_ms, deg: r.heading * 180 / Math.PI })); return { path, end: path.at(-1), peak: path.reduce((a, p) => Math.abs(p.deg) > Math.abs(a.deg) ? p : a, path[0]) }; };
