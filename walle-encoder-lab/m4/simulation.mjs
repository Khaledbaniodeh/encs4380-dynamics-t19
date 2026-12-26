// A pretend ESP32 that answers protocol v1, so every test can be tried without the robot.
// It enters the page through the same serial code as the real one, and every row it makes is marked synthetic.
import { EMPTY_PROFILE } from '../analysis.mjs?v=10';

export const SIM_PROFILE = { ...EMPTY_PROFILE, name: 'Simulated WALL.E', cpr: [2774, 2774],
  ticks: [19.64, 19.51], signs: [1, -1], diameter: 43, track: 82 };
export const SCENARIOS = { normal: 'Normal robot', backward: 'Hand turns backward', loose: 'Left B wire loose',
  stalled: 'Right motor does not turn', slip: 'Wheels slip on the floor' };
const TICKS = SIM_PROFILE.ticks, SIGNS = SIM_PROFILE.signs, TURN_MM = SIM_PROFILE.cpr.map((counts, i) => counts / TICKS[i]);
const STATES = [0, 1, 3, 2], TIME_CONSTANT = 0.07, EVENT_LIMIT = 4096, MAX_PWM = 255;
// mm/s lost per second. A lifted wheel rolls on for about half a second; a wheel held by its driver stops at once.
const ROLL = 500, HOLD = 30000;

// Shape of the curve measured on the robot: nothing below about 13, then nearly straight, right a little faster.
export const steadySpeed = (wheel, pwm) => pwm < (wheel ? 14 : 13) ? 0 : wheel ? 1.976 * pwm - 9 : 1.82 * pwm - 6.8;

// Edge times for a wheel that follows speed(t) in mm/s. Uneven thresholds give a believable phase and duty.
export function captureEdges(mask, ms, speeds, { loose = false } = {}) {
  const step = 0.00005, at = [0.3, 0.4], count = [0, 0], offsets = [0, -.07, .05, -.03], events = [];
  const level = wheel => {
    const state = STATES[((count[wheel] % 4) + 4) % 4];
    return loose && wheel === 0 ? state & 1 : state;
  };
  let states = level(0) | level(1) << 2, dropped = 0;
  const initial = states;
  for (let t = step; t * 1000 < ms; t += step) {
    for (let wheel = 0; wheel < 2; wheel++) {
      if (!(mask & 1 << wheel)) continue;
      at[wheel] += speeds[wheel](t) * TICKS[wheel] * SIGNS[wheel] * step;
      const edge = n => n + offsets[((n % 4) + 4) % 4];
      while (at[wheel] >= edge(count[wheel] + 1)) count[wheel]++;
      while (at[wheel] < edge(count[wheel])) count[wheel]--;
    }
    const next = level(0) | level(1) << 2;
    if (next === states) continue;
    states = next;
    if (events.length < EVENT_LIMIT) events.push([Math.round(t * 1e6), states]);
    else dropped++;
  }
  return { initial, events, dropped };
}

export class SimulatedRobot {
  constructor() { this.walleSynthetic = true; this.scenario = 'normal'; }
  async requestPort() { return new SimPort(this); }
  // Things a hand would do on the bench.
  turn(wheel, turns) { return this.port?.hand(wheel === 0 ? [turns * TURN_MM[0], 0] : [0, turns * TURN_MM[1]], 130) ?? 0; }
  nudge(wheel, turns) { this.port?.nudge(wheel, turns * TURN_MM[wheel]); }
  push(mm) { return this.port?.hand([mm, mm], 260) ?? 0; }
  drive(legs) { return this.port?.legs(legs) ?? 0; }
  // Where a ruler would put the robot after the last distance run.
  get rulerMm() { return this.port?.rulerMm ?? null; }
}

class SimPort {
  constructor(robot) { this.robot = robot; robot.port = this; }
  async open() {
    Object.assign(this, { start: Date.now(), last: Date.now(), heart: 0, generation: 0, armed: false,
      mm: [0, 0], v: [0, 0], lost: [0, 0], checked: 0, held: false, pwm: [0, 0], direction: [1, 1], queue: [], run: null, capture: null, rulerMm: null });
    this.zero = this.counts();
    this.readable = new ReadableStream({ start: c => { this.out = c; }, cancel: () => { this.out = null; } });
    this.writable = new WritableStream({ write: data => {
      for (const line of new TextDecoder().decode(data).split('\n')) if (line.trim()) this.command(line.trim());
    } });
    this.timer = setInterval(() => this.step(), 20);
    this.telemetry = setInterval(() => this.report(), 100);
  }
  async close() { clearInterval(this.timer); clearInterval(this.telemetry); this.out = null; }
  send(line) { this.out?.enqueue(new TextEncoder().encode(line + '\n')); }
  get now() { return Date.now() - this.start; }
  counts() {
    const pcnt = this.mm.map((mm, i) => Math.round(mm * TICKS[i]) * SIGNS[i]);
    if (this.robot.scenario === 'loose') pcnt[0] = Math.abs(pcnt[0]) % 2;
    return { pcnt, irq: pcnt.map((n, i) => n - SIGNS[i] * 2 * Math.floor(this.lost[i])), invalid: this.lost.map(Math.floor) };
  }
  hand(mm, speed) {
    if (this.run || this.capture || this.queue.length) return 0;
    this.queue.push({ goal: this.mm.map((at, i) => at + mm[i]), speed });
    return Math.max(...mm.map(Math.abs)) / speed * 1000 + 300;
  }
  nudge(wheel, mm) { if (!this.run && !this.capture) { this.queue = []; this.mm[wheel] += mm; } }
  // Each leg is [left mm, right mm], so a turn is a leg with opposite signs.
  legs(list) {
    if (this.run || this.capture || this.queue.length) return 0;
    let at = [...this.mm];
    for (const leg of list) this.queue.push({ goal: at = at.map((v, i) => v + leg[i]), speed: 150 });
    return true;
  }
  step() {
    const now = Date.now(), dt = Math.min(.1, (now - this.last) / 1000);
    this.last = now;
    const leg = this.queue[0], run = this.run;
    if (leg) {
      const left = leg.goal.map((goal, i) => goal - this.mm[i]), far = Math.max(...left.map(Math.abs));
      const pace = Math.min(leg.speed, far * 6 + 12) * dt;
      if (far <= pace) { this.mm = [...leg.goal]; this.queue.shift(); }
      else this.mm = this.mm.map((at, i) => at + left[i] / far * pace);
    } else {
      // Short steps, with the wheels compared to their targets every 10 ms like the sketch does.
      for (let left = dt; left > 1e-6; left -= .005) {
        const h = Math.min(.005, left);
        this.roll(h); this.checked += h;
        if (this.checked >= .00999) { this.checked = 0; if (this.run?.goal && this.cell()) return; }
      }
    }
    if (!run) return;
    const counts = this.counts().pcnt, elapsed = now - run.start;
    // Like the firmware: two more net counts are progress, a flickering channel is not.
    counts.forEach((n, i) => {
      const gone = Math.abs(n - run.zero.pcnt[i]);
      if (gone >= run.best[i] + 2) { run.best[i] = gone; run.progress[i] = now; }
    });
    if (now - this.heart >= 750) return this.halt('heartbeat');
    if (run.needs.some((need, i) => need && this.pwm[i] && now - run.progress[i] >= 1200)) return this.halt('no-motion');
    if (elapsed >= run.limit) this.halt(run.reason);
  }
  roll(h) {
    const stalled = this.robot.scenario === 'stalled', held = this.run?.goal || this.held;
    this.v = this.v.map((v, i) => {
      const goal = this.pwm[i] && !(stalled && i) ? steadySpeed(i, this.pwm[i]) * this.direction[i] * (this.run?.pace?.[i] ?? 1) : 0;
      if (!goal) return Math.sign(v) * Math.max(0, Math.abs(v) - (held ? HOLD : ROLL) * h);
      return Math.abs(goal - v) < .4 ? goal : v + (goal - v) * Math.min(1, h / TIME_CONSTANT);
    });
    this.mm = this.mm.map((at, i) => at + this.v[i] * h);
    this.lost = this.lost.map((n, i) => n + (Math.abs(this.v[i]) > 215 ? Math.abs(this.v[i]) * h * TICKS[i] / 6200 : 0));
  }
  // One cell, as a picture of the motion only: power fades out over the last stretch and each wheel ends near its own distance.
  // This is not the team's distance routine, which stays with the team.
  cell() {
    const { run } = this, gone = this.mm.map((mm, i) => mm - run.from[i]), done = gone.map((mm, i) => mm >= run.goal[i]);
    this.pwm = done.map((end, i) => end ? 0 : Math.round(run.approach + (run.cruise - run.approach) * Math.min(1, (run.goal[i] - gone[i]) / 70)));
    if (!done.every(Boolean)) return false;
    // A ruler often reads a few millimetres less than the encoders.
    this.rulerMm = Math.round((gone[0] + gone[1]) / 2 * (this.robot.scenario === 'slip' ? .95 : 1) - 5.2 + Math.random() * 5.2);
    this.held = true; this.halt('encoder-stop'); return true;
  }
  halt(reason) {
    const { run } = this;
    this.pwm = [0, 0];
    if (!run) return;
    this.run = null;
    const now = this.counts(), gone = key => now[key].map((n, i) => n - run.zero[key][i]);
    this.send(`R,${run.id},${reason},${Date.now() - run.start},${gone('irq').join()},${gone('pcnt').join()}`);
  }
  begin(id, limit, reason, extra) {
    const now = Date.now();
    this.run = { id, limit, reason, start: now, zero: this.counts(), from: [...this.mm], progress: [now, now], best: [0, 0],
      needs: this.pwm.map(Boolean), ...extra };
    this.heart = now;
    this.held = false; this.checked = 0;
    this.armed = false;
  }
  record(id, mask, ms, speeds) {
    const data = captureEdges(mask, ms, speeds, { loose: this.robot.scenario === 'loose' });
    this.capture = setTimeout(() => {
      this.send(`W,${id},${mask},${data.initial},${ms * 1000}`);
      for (const [time, state] of data.events) this.send(`E,${time},${state}`);
      this.send(`Z,${id},${data.events.length},${data.dropped}`);
      this.capture = null;
    }, ms);
  }
  command(line) {
    const [name, id, ...args] = line.split(' '), n = args.map(Number), busy = this.run || this.capture;
    const ok = (l = 0, r = 0) => this.send(`A,${id},${name},${l},${r}`), no = why => this.send(`X,${id},${why}`);
    if (name === 'HELLO') return this.send(`H,${id},WALLE,1,1,1,${MAX_PWM}`);
    if (name === 'PING') { this.heart = Date.now(); return; }
    if (name === 'STOP' || name === 'CAPSTOP') { this.queue = []; this.halt('user-stop'); return ok(); }
    if (busy) return no('state-or-arguments');
    if (name === 'RESET') { this.zero = this.counts(); this.generation++; return ok(); }
    if (name === 'ARM') { this.heart = Date.now(); this.armed = true; this.queue = []; return ok(); }
    if (name === 'CAP') {
      const [mask, ms] = n, way = this.robot.scenario === 'backward' ? -1 : 1;
      this.record(+id, mask, ms, [0, 1].map(i => t => way * 95 * (1 + .25 * Math.sin(t * 9 + i)) * Math.min(1, .25 + t * 6)));
      return ok();
    }
    if (!this.armed) return no('not-armed');
    if (name === 'RUN' || name === 'DRIVECAP') {
      this.pwm = n.slice(0, 2);
      this.direction = n.slice(3, 5);
      this.begin(+id, name === 'RUN' ? n[2] : n[6], name === 'RUN' ? 'elapsed' : 'capture-done');
      if (name === 'DRIVECAP') this.record(+id, n[5], n[6], [0, 1].map(i => t =>
        this.robot.scenario === 'stalled' && i ? 0 : n[3 + i] * steadySpeed(i, n[i]) * (1 - Math.exp(-t / TIME_CONSTANT))));
      return ok(n[0], n[1]);
    }
    if (name === 'DIST') {
      this.pwm = [n[2], n[2]];
      this.direction = [1, 1];
      // The two motors are never equally fast. Which one leads changes from run to run, like on the robot.
      const lead = (Math.random() < .65 ? 1 : -1) * (.04 + Math.random() * .05), right = steadySpeed(0, n[2]) * (1 + lead) / steadySpeed(1, n[2]);
      this.begin(+id, n[6], 'elapsed', { goal: [n[0] / TICKS[0], n[1] / TICKS[1]], cruise: n[2], approach: n[3], pace: [1, right] });
      return ok(n[2], n[2]);
    }
    no('state-or-arguments');
  }
  report() {
    if (this.capture) return;
    const c = this.counts(), rel = key => c[key].map((n, i) => n - this.zero[key][i]).join();
    this.send(`T,${this.now},${this.generation},${rel('irq')},${rel('pcnt')},${rel('invalid')},${this.pwm.join()},0`);
  }
}
