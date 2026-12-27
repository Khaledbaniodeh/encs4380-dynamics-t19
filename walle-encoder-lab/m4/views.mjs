// Drawings for the M4 tests. They only show counts that arrived over USB; nothing here moves the robot.
import { robotArt } from '../m5/robot.mjs?v=10';
import { quadratureStep } from '../analysis.mjs?v=11';

export const LEFT = '#7fe0ff', RIGHT = '#ffb067', COLORS = [LEFT, RIGHT], SIDE = ['Left', 'Right'];
// Phones get narrower drawings with the same text size instead of a shrunk picture.
export const narrow = globalThis.matchMedia?.('(max-width: 640px)') ?? { matches: false, addEventListener() {} };
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const f = v => v.toFixed(1);
const place = (node, css) => { if (node) node.style.transform = css; };
const svg = (box, w, h, label, body) => { box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`; return box.firstElementChild; };
const parts = box => Object.fromEntries([...box.querySelectorAll('[data-part]')].map(n => [n.dataset.part, n]));
const spin = (root, i, mm) => { const tread = root.querySelector(`[data-wheel=${'LR'[i]}]`); if (tread && Number.isFinite(mm)) tread.style.strokeDashoffset = f(-mm); };
export const roundSteps = (lo, hi, count = 5) => {
  const raw = (hi - lo) / count, p = 10 ** Math.floor(Math.log10(raw)), step = p * ([1, 2, 5, 10].find(k => k * p >= raw * .85) || 10), out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(6)));
  return out;
};

// Side view of the real wheel: black tyre, white rim, one marked spoke.
const wheelArt = r => `<circle r="${r}" fill="#0a0c10" stroke="#5a6672" stroke-width="2"/><circle r="${r * .88}" fill="none" stroke="#3b4550" stroke-width="${r * .18}" stroke-dasharray="${r * .083} ${r * .09}"/>`
  + `<circle r="${r * .65}" fill="#f0f1ef"/>` + [0, 60, 120, 180, 240, 300].map((a, i) => `<path d="M0 ${-r * .2}V${-r * .55}" transform="rotate(${a})" stroke="${i ? '#0e161f' : '#2a48d0'}" stroke-width="${r * .15}" stroke-linecap="round"/>`).join('') + `<circle r="${r * .15}" fill="#d9b45b"/>`;

/* ---------- Task 1: signals ---------- */
// Net count at every edge, so the disc can stand where the wheel was at any moment of the capture.
export function countsAt(capture) {
  const list = [[0, capture.initial, 0, 0]], net = [0, 0];
  let state = capture.initial;
  for (const [us, next] of capture.events) {
    for (const i of [0, 1]) { const step = quadratureStep(state >> 2 * i & 3, next >> 2 * i & 3); if (step !== 2) net[i] += step; }
    state = next;
    list.push([us, state, ...net]);
  }
  return list;
}
const lookup = (list, us) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (list[m][0] <= us) lo = m; else hi = m - 1; } return list[lo]; };

export class Scope {
  constructor(box, { onChange }) {
    this.box = box; this.onChange = onChange; this.view = [0, 1]; this.cursor = 0;
    box.addEventListener('pointerdown', e => { if (!this.capture) return; this.drag = { x: e.clientX, view: [...this.view], moved: false }; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', e => {
      if (!this.capture) return;
      const { left } = box.getBoundingClientRect();
      if (this.drag) {
        const shift = (e.clientX - this.drag.x) / this.width * (this.drag.view[1] - this.drag.view[0]);
        if (Math.abs(e.clientX - this.drag.x) > 3) this.drag.moved = true;
        if (this.drag.moved) this.show(this.drag.view[0] - shift, this.drag.view[1] - shift);
      } else if (e.pointerType === 'mouse') this.point(e.clientX - left);
    });
    box.addEventListener('pointerup', e => { if (this.drag && !this.drag.moved) this.point(e.clientX - box.getBoundingClientRect().left); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(type, () => { this.drag = null; });
    box.addEventListener('keydown', e => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!move || !this.capture) return;
      e.preventDefault(); this.step(move);
    });
    new ResizeObserver(() => this.draw()).observe(box);
  }
  get ms() { return this.capture ? Math.max(this.capture.duration / 1000, .001) : 1; }
  set(capture, wave) {
    this.capture = capture; this.wave = wave;
    this.list = capture ? countsAt(capture) : null;
    this.view = [0, this.ms];
    this.cursor = capture?.events.length ? capture.events[0][0] / 1000 : 0;
    this.draw(); this.onChange();
  }
  // Shows part of the capture, in milliseconds. Never leaves its ends.
  show(from, to) {
    const size = clamp(to - from, Math.min(.05, this.ms), this.ms), start = clamp(from, 0, this.ms - size);
    this.view = [start, start + size]; this.draw(); this.onChange();
  }
  zoom(scale) { const width = this.view[1] - this.view[0], inside = this.cursor >= this.view[0] && this.cursor <= this.view[1], mid = inside ? this.cursor : (this.view[0] + this.view[1]) / 2; this.show(mid - width * scale / 2, mid + width * scale / 2); }
  pan(part) { const width = this.view[1] - this.view[0]; this.show(this.view[0] + width * part, this.view[1] + width * part); }
  point(px) { this.moveTo(this.view[0] + clamp((px - this.x0) / this.width, 0, 1) * (this.view[1] - this.view[0])); }
  moveTo(ms) { this.cursor = clamp(ms, 0, this.ms); this.line(); this.onChange(); }
  // Next or previous edge, and keep it in sight.
  step(way) {
    const us = this.cursor * 1000, next = way > 0 ? this.capture.events.find(([t]) => t > us + .5) : this.capture.events.findLast(([t]) => t < us - .5);
    if (!next) return;
    const width = this.view[1] - this.view[0];
    if (next[0] / 1000 < this.view[0] || next[0] / 1000 > this.view[1]) this.show(next[0] / 1000 - width / 2, next[0] / 1000 + width / 2);
    this.moveTo(next[0] / 1000);
  }
  get now() { return this.list ? lookup(this.list, this.cursor * 1000 + .001) : null; }
  line() { const x = this.x0 + (this.cursor - this.view[0]) / (this.view[1] - this.view[0]) * this.width; const node = this.box.querySelector('.cursor'); if (node) { node.setAttribute('transform', `translate(${f(x)} 0)`); node.style.display = x < this.x0 - 1 || x > this.x0 + this.width + 1 ? 'none' : ''; } }
  draw() {
    const W = Math.max(300, this.box.clientWidth), lane = 58, top = 14, traces = this.wave?.traces ?? [], rows = traces.length || 4, H = top + rows * lane + 26;
    this.x0 = 58; this.width = W - this.x0 - 14;
    if (!traces.length) {
      const names = ['Left A', 'Left B', 'Right A', 'Right B'];
      this.box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="No capture yet">${names.map((n, i) => `<text x="8" y="${top + i * lane + 34}">${n}</text><path d="M${this.x0} ${top + i * lane + 44}H${W - 14}" stroke="#293747" stroke-width="2"/>`).join('')}<text x="${this.x0 + this.width / 2}" y="${H / 2}" text-anchor="middle" class="empty-text">Press Start capture, then turn the wheel</text></svg>`;
      return;
    }
    const [a, b] = this.view, X = ms => this.x0 + (ms - a) / (b - a) * this.width;
    let body = `<clipPath id="scope-clip"><rect x="${this.x0}" y="0" width="${this.width}" height="${H}"/></clipPath>`;
    const ticks = roundSteps(a, b, W < 560 ? 4 : 7), unit = b - a < 1 ? 'µs' : 'ms';
    for (const t of ticks) body += `<path d="M${f(X(t))} ${top - 6}V${H - 24}" stroke="#22303d"/><text x="${f(X(t))}" y="${H - 7}" text-anchor="${X(t) > W - 24 ? 'end' : 'middle'}" class="tick">${unit === 'µs' ? Number((t * 1000).toFixed(1)) : Number(t.toFixed(3))}</text>`;
    body += `<text x="8" y="${H - 7}" class="tick">${unit}</text>`;
    traces.forEach((trace, row) => {
      const y1 = top + row * lane + 8, y0 = y1 + 34, color = COLORS[trace.i >> 1], points = trace.points;
      let from = 0;
      while (from + 1 < points.length && points[from + 1][0] / 1000 <= a) from++;
      let line = `M${this.x0} ${points[from][1] ? y1 : y0}`, fill = '', high = points[from][1] ? this.x0 : null;
      for (let k = from + 1; k < points.length && points[k][0] / 1000 <= b; k++) {
        const x = f(X(points[k][0] / 1000)), level = points[k][1];
        line += `H${x}V${level ? y1 : y0}`;
        if (level && high === null) high = x; else if (!level && high !== null) { fill += `M${high} ${y0}V${y1}H${x}V${y0}Z`; high = null; }
      }
      line += `H${this.x0 + this.width}`;
      if (high !== null) fill += `M${high} ${y0}V${y1}H${this.x0 + this.width}V${y0}Z`;
      body += `<text x="8" y="${y1 + 21}" fill="${color}" class="lane">${trace.name}</text><g clip-path="url(#scope-clip)"><path d="${fill}" fill="${color}" opacity=".13"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"${trace.i % 2 ? ' stroke-opacity=".78"' : ''}/></g>`;
    });
    body += this.lead(X, top, lane, traces, a, b);
    body += `<g class="cursor"><path d="M0 ${top - 8}V${H - 24}" stroke="#f0f1ef" stroke-width="1.5"/><path d="M-6 ${top - 13}H6L0 ${top - 5}Z" fill="#f0f1ef"/></g>`;
    this.box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Encoder signals A and B">${body}</svg>`;
    this.line();
  }
  // When there is room, measure the gap between the first channel to rise and the second one.
  lead(X, top, lane, traces, a, b) {
    let out = '';
    for (const i of [0, 1]) {
      const A = traces.findIndex(t => t.i === i * 2), B = A + 1, wheel = this.wave.wheels[i];
      if (A < 0 || !wheel.net || wheel.phase === null) continue;
      const first = wheel.net > 0 ? A : B, second = wheel.net > 0 ? B : A, mid = (a + b) / 2 * 1000;
      const rise = traces[first].rise.filter(t => t >= a * 1000 && t <= mid).at(-1), next = traces[second].rise.find(t => t > rise);
      if (rise === undefined || next === undefined || next / 1000 > b) continue;
      const x1 = X(rise / 1000), x2 = X(next / 1000);
      if (x2 - x1 < 12) continue;
      const y = top + B * lane - 3, color = COLORS[i];
      out += `<path d="M${f(x1)} ${y - 6}V${y + 6}M${f(x2)} ${y - 6}V${y + 6}M${f(x1)} ${y}H${f(x2)}" stroke="${color}" stroke-width="1.5"/><text x="${f(x2 + 7)}" y="${y + 4}" class="lead">${wheel.net > 0 ? 'A' : 'B'} first, ${Math.round(wheel.phase)}°</text>`;
    }
    return out;
  }
}

// The magnet disc behind each motor and its two sensors, in step with the cursor on the scope.
// Drawn with six pole pairs, so one count is 15 degrees; the sensors sit 75 degrees apart, which makes A rise first.
const PHASE = { 0: 0, 1: 1, 3: 2, 2: 3 };
export const discAngle = (net, initial, state) => {
  const at = net + PHASE[initial], off = (((PHASE[state] - at) % 4) + 4) % 4;
  return 15 * (at + (off === 3 ? -1 : off));
};
export class DiscView {
  constructor(box) {
    this.box = box;
    const point = (r, deg) => { const a = deg * Math.PI / 180; return [r * Math.sin(a), -r * Math.cos(a)]; };
    const one = i => {
      let poles = '';
      for (let k = 0; k < 12; k++) poles += `<path d="M0 0L${point(54, k * 30 - 15).map(f).join(' ')}A54 54 0 0 1 ${point(54, k * 30 + 15).map(f).join(' ')}Z" fill="${k % 2 ? '#182633' : COLORS[i]}"/>`;
      const sensor = (ch, deg) => `<g data-sensor="${i}${ch}" transform="translate(${point(70, deg).map(f).join(' ')})"><circle r="12" class="lamp"/><text y="4.500" text-anchor="middle">${ch}</text></g>`;
      return `<g transform="translate(${narrow.matches ? 100 + i * 200 : 100} ${narrow.matches ? 88 : 88 + i * 162})" data-disc="${i}"><g class="turning">${poles}</g><circle r="20" fill="#0e161f" stroke="#42586b"/><circle r="5" fill="#d9b45b"/>${sensor('A', -37.5)}${sensor('B', 37.5)}<text y="75" text-anchor="middle" data-name="${i}">${SIDE[i]}</text></g>`;
    };
    svg(box, ...narrow.matches ? [400, 172] : [200, 334], 'The two encoder discs with their sensors A and B', one(0) + one(1));
  }
  update(now, capture) {
    for (const i of [0, 1]) {
      const on = !!now && !!(capture.mask & 1 << i), state = now ? now[1] >> 2 * i & 3 : 0, disc = this.box.querySelector(`[data-disc="${i}"]`);
      disc.classList.toggle('off', !on);
      if (on) place(disc.querySelector('.turning'), `rotate(${discAngle(now[2 + i], capture.initial >> 2 * i & 3, state)}deg)`);
      for (const [bit, ch] of ['A', 'B'].entries()) disc.querySelector(`[data-sensor="${i}${ch}"]`).classList.toggle('on', on && !!(state >> bit & 1));
      disc.querySelector('[data-name]').textContent = on ? `${SIDE[i]}, count ${now[2 + i]}` : SIDE[i] + (now ? ' not captured' : ' wheel');
    }
  }
}

/* ---------- Task 1: counts per turn ---------- */
export class TurnView {
  constructor(box, onDrag) {
    this.box = box;
    const small = narrow.matches, cx = small ? 200 : 230, root = svg(box, ...small ? [400, 500] : [900, 300], 'The wheel you are turning, seen from the side',
      `<g transform="translate(${cx} 150)"><g class="arcs" data-part="arcs"></g><g class="turning" data-part="wheel">${wheelArt(88)}</g><path d="M0 -100L-8 -114H8Z" fill="#f0f1ef"/><text y="-122" text-anchor="middle" class="soft">Start mark</text></g>`
      + `<g transform="translate(${small ? '4 290' : '470 40'})" data-part="side"></g>`);
    this.part = parts(box);
    if (!onDrag) return;
    // In simulation the wheel can be turned with the mouse as well.
    const wheel = this.part.wheel, angle = e => { const m = root.getScreenCTM(); return Math.atan2((e.clientY - m.f) / m.d - 150, (e.clientX - m.e) / m.a - cx); };
    let last = null;
    wheel.addEventListener('pointerdown', e => { if (onDrag(0)) { last = angle(e); wheel.setPointerCapture(e.pointerId); e.preventDefault(); } });
    wheel.addEventListener('pointermove', e => { if (last === null) return; let d = angle(e) - last; last = angle(e); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; onDrag(d / 2 / Math.PI); });
    wheel.addEventListener('lostpointercapture', () => { last = null; });
  }
  // counts since the start count; perTurn is only for the drawing until a trial is recorded.
  update({ counts, perTurn, target, wheel, armed, guess, other }) {
    const turns = Math.abs(counts || 0) / perTurn, color = COLORS[wheel], full = Math.min(target, 12);
    place(this.part.wheel, `rotate(${f((counts || 0) / perTurn * 360)}deg)`);
    let arcs = '';
    // One ring segment for each full turn that is still needed.
    for (let i = 0; i < full; i++) {
      const gap = 5, span = 360 / full - gap, done = clamp(turns * full / target - i, 0, 1), a0 = i * 360 / full + gap / 2;
      const arc = (deg, stroke, width) => { if (deg <= .2) return ''; const p = d => { const r = 106, a = (d - 90) * Math.PI / 180; return `${f(r * Math.cos(a))} ${f(r * Math.sin(a))}`; }; return `<path d="M${p(a0)}A106 106 0 ${deg > 180 ? 1 : 0} 1 ${p(a0 + deg)}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`; };
      arcs += arc(span, '#293747', 6) + arc(span * done, color, 6);
    }
    this.part.arcs.innerHTML = arcs;
    const steps = [[armed, 'Take the start count with the mark at the top'], [armed && turns >= target - .02, `Turn the ${SIDE[wheel].toLowerCase()} wheel exactly ${target} ${target === 1 ? 'turn' : 'turns'}`], [false, 'Stop at the mark, then record the trial']];
    const now = steps.findIndex(([done]) => !done);
    this.part.side.innerHTML = steps.map(([done, text], i) => `<g transform="translate(0 ${i * 44})" class="todo-step${done ? ' done' : i === now ? ' now' : ''}"><circle cx="12" cy="12" r="12"/><text x="12" y="17" text-anchor="middle">${done ? '✓' : i + 1}</text><text x="36" y="17" class="say">${esc(text)}</text></g>`).join('')
      + `<text y="164" class="soft">${esc(guess)}</text>` + (other ? `<text y="188" class="warn-text">${esc(other)}</text>` : '');
  }
}

/* ---------- Task 3: one metre ruler ---------- */
export class RulerView {
  constructor(box) { this.box = box; this.length = 0; }
  build(length) {
    this.length = length; const W = narrow.matches ? 440 : 1000; this.scale = W / (length + 190); const S = this.scale, X = this.X = mm => (mm + 95) * S, y = 150;
    let marks = '';
    const major = roundSteps(0, length, narrow.matches ? 4 : 10), minor = roundSteps(0, length, narrow.matches ? 20 : 50);
    for (const m of minor) marks += `<path d="M${f(X(m))} ${y}v9" stroke="#14202b" stroke-width="1"/>`;
    for (const m of major) marks += `<path d="M${f(X(m))} ${y}v16" stroke="#14202b" stroke-width="1.5"/><text x="${f(X(m))}" y="${y + 31}" text-anchor="middle" class="ruler-text">${m}</text>`;
    svg(this.box, W, 205, 'WALL.E beside the ruler', `<rect x="${f(X(0) - 22)}" y="${y}" width="${f(length * S + 44)}" height="38" rx="2" fill="#e8c878"/>${marks}`
      + `<path d="M${f(X(0))} 18V${y}" stroke="#a5b3c2" stroke-dasharray="4 5"/><path d="M${f(X(length))} 18V${y}" stroke="#8fe3b0" stroke-width="2"/><text x="${f(X(length) - 8)}" y="26" text-anchor="end" class="good">Stop here, ${length} mm</text>`
      + '<path data-part="path" stroke="#7fe0ff" stroke-width="3"/><g class="robot" data-part="robot"><g transform="scale(' + S * 1.05 + ')">' + robotArt() + '</g></g>');
    this.part = parts(this.box);
  }
  update({ length, mm, moved, idle }) {
    if (this.length !== length) this.build(length);
    const x = this.X(clamp(mm || 0, -80, length + 80));
    place(this.part.robot, `translate(${f(x)}px,88px)`);
    this.part.path.setAttribute('d', `M${f(this.X(0))} 88H${f(x)}`);
    this.box.firstElementChild.dataset.state = idle ? 'idle' : 'live';
    moved?.forEach((v, i) => spin(this.box, i, v));
  }
}

/* ---------- Task 2: two counters on the same edges ---------- */
export class CounterView {
  constructor(box) {
    this.box = box;
    const small = narrow.matches, [W, boxes, from] = small ? [440, [[56, 142], [208, 142], [360, 80]], 56] : [1000, [[345, 215], [590, 215], [835, 145]], 150];
    const mid = c => boxes[c][0] + boxes[c][1] / 2, keys = ['irq', 'pcnt', 'gap'];
    const row = (i, y) => ['wire', 'pulses'].map(kind => `<path d="M${from} ${y}H${boxes[2][0]}" class="${kind}"${kind === 'pulses' ? ` data-part="pulse${i}"` : ''} stroke="${COLORS[i]}"/>`).join('')
      + `<text x="${small ? 0 : 252}" y="${small ? y + 5 : y - 33}" class="name">${SIDE[i]}${small ? '' : ' A/B'}</text>`
      + keys.map((k, c) => `<g transform="translate(${boxes[c][0]} ${y - 31})"><rect width="${boxes[c][1]}" height="62" rx="5" class="counter${c === 2 ? ' gap-box' : ''}"${c === 2 ? ` data-part="box${i}"` : ''}/><text x="${boxes[c][1] - (small ? 10 : 14)}" y="43" text-anchor="end" class="digits" data-part="${k}${i}">—</text></g>`).join('');
    const head = (c, name, note) => `<text x="${mid(c)}" y="${note ? 26 : 44}" text-anchor="middle" class="head">${name}</text>` + (note ? `<text x="${mid(c)}" y="44" text-anchor="middle" class="soft">${note}</text>` : '');
    svg(box, W, 236, 'Interrupt and PCNT totals for both wheels', row(0, 90) + row(1, 188) + (small ? '' : `<g transform="translate(95 139)"><g transform="scale(1.2)">${robotArt()}</g></g>`)
      + head(0, 'Interrupt', small ? 'in the program' : 'program adds 1 per edge') + head(1, 'PCNT', small ? 'in the chip' : 'counter inside the chip') + head(2, small ? 'Gap' : 'Difference'));
    if (small) box.firstElementChild.classList.add('small');
    this.part = parts(box);
  }
  update({ sample, travel, live, running }) {
    this.box.firstElementChild.dataset.state = running ? 'running' : live ? 'live' : 'idle';
    for (const i of [0, 1]) {
      const irq = sample?.counts[i], pcnt = sample?.pcounts[i], gap = Math.abs(irq - pcnt);
      this.part['irq' + i].textContent = irq ?? '—'; this.part['pcnt' + i].textContent = pcnt ?? '—';
      this.part['gap' + i].textContent = Number.isFinite(gap) ? gap : '—';
      this.part['box' + i].classList.toggle('differs', gap > 0);
      this.part['pulse' + i].style.strokeDashoffset = f(-Math.abs(travel?.[i] || 0) * 2);
      spin(this.box, i, travel?.[i]);
    }
  }
}

/* ---------- Task 4: power in, speed out ---------- */
export class SpeedView {
  constructor(box) {
    this.box = box; this.top = 0;
    const small = narrow.matches, W = small ? 440 : 1000, B = this.bar = small ? 140 : 300, R = this.right = W - B, mid = small ? W / 2 : 480, body = small ? 48 : 88;
    const bar = (i, y) => `<text x="0" y="${y - 24}" class="name" fill="${COLORS[i]}">${SIDE[i]}${small ? '' : ' power'}</text><rect x="0" y="${y - 13}" width="${B}" height="26" rx="3" class="track"/><rect x="0" y="${y - 13}" width="${B}" height="26" rx="3" class="fill" style="transform:scaleX(0)" data-part="pwm${i}" fill="${COLORS[i]}" opacity=".55"/><text x="${B}" y="${y - 23}" text-anchor="end" class="value" data-part="pwmText${i}"></text>`
      + `<path d="M${B + 6} ${y}H${mid - body}M${mid + body} ${y}H${R - 10}" class="wire" stroke="${COLORS[i]}"/>${small ? '' : `<text x="${R}" y="${y - 24}" class="name" fill="${COLORS[i]}">${SIDE[i]} speed</text>`}<rect x="${R}" y="${y - 13}" width="${B}" height="26" rx="3" class="track"/><rect x="${R}" y="${y - 13}" width="${B}" height="26" rx="3" class="fill" style="transform:scaleX(0)" data-part="speed${i}" fill="${COLORS[i]}"/><path d="M0 ${y - 17}V${y + 17}" data-part="peak${i}" stroke="#f0f1ef" stroke-width="2"/><text x="${W}" y="${y - 23}" text-anchor="end" class="value" data-part="speedText${i}"></text>`;
    svg(box, W, 228, 'Power into each motor and the speed that comes out', bar(0, 62) + bar(1, 168)
      + `<g transform="translate(${mid} 115)"><g transform="scale(${small ? .82 : 1.45})">${robotArt()}</g></g><text x="0" y="222" class="soft">PWM</text><text x="${W}" y="222" text-anchor="end" class="soft" data-part="note"></text>`);
    this.part = parts(box);
  }
  update({ pwm = [0, 0], speed = [NaN, NaN], unit, travel, live, running, peak = [NaN, NaN] }) {
    this.box.firstElementChild.dataset.state = running ? 'running' : live ? 'live' : 'idle';
    const seen = Math.max(0, ...[...speed, ...peak].filter(Number.isFinite).map(Math.abs)), scale = { 'mm/s': [100, 200, 400, 800], rpm: [50, 100, 200, 400], 'ticks/s': [2000, 4000, 8000, 16000] }[unit].find(v => v >= seen) ?? seen;
    this.part.note.textContent = this.bar < 200 ? 'White line: fastest so far' : `Speed 0 to ${scale} ${unit}, white line is the fastest so far`;
    for (const i of [0, 1]) {
      const v = Math.abs(speed[i]);
      place(this.part['pwm' + i], `scaleX(${(pwm[i] / 255).toFixed(3)})`); place(this.part['speed' + i], `scaleX(${(Number.isFinite(v) ? clamp(v / scale, 0, 1) : 0).toFixed(3)})`);
      this.part['pwmText' + i].textContent = live ? pwm[i] : '—'; this.part['speedText' + i].textContent = live && Number.isFinite(v) ? v.toFixed(v < 1000 ? 1 : 0) + ' ' + unit : '—';
      const top = Math.abs(peak[i]); this.part['peak' + i].style.opacity = Number.isFinite(top) && top > 0 ? 1 : 0; if (Number.isFinite(top)) place(this.part['peak' + i], `translateX(${f(this.right + clamp(top / scale, 0, 1) * this.bar)}px)`);
      spin(this.box, i, travel?.[i]);
    }
  }
}

/* ---------- Task 4: dead zone ---------- */
// Where each wheel starts: the last level that stayed still and the first one that moved.
export function deadZone(rows, i) {
  const w = i ? 'right' : 'left', tested = new Map();
  for (const r of rows) if (r['applied_' + w] > 0 && ['elapsed', 'no-motion'].includes(r.status)) tested.set(r['applied_' + w], r[w + '_moved']);
  const levels = [...tested].sort((a, b) => a[0] - b[0]), first = levels.find(([, moved]) => moved)?.[0] ?? null;
  const still = levels.filter(([pwm, moved]) => !moved && (first === null || pwm < first)).at(-1)?.[0] ?? null;
  return { levels, first, still };
}
export const deadText = ({ first, still, levels }) => !levels.length ? 'Not tested yet' : first === null ? `Still at PWM ${still}, try higher levels` : still === null ? `Already moves at PWM ${first}, try lower levels` : `Still at ${still}, moves at ${first}`;
export class DeadView {
  constructor(box) { this.box = box; }
  update({ zones, plan, now }) {
    const key = JSON.stringify([zones, plan, now]);
    if (key === this.key) return;
    this.key = key;
    const all = [...plan, ...zones.flatMap(z => z.levels.map(l => l[0]))], top = Math.max(35, ...all) + 5, small = narrow.matches, W = small ? 440 : 1000, X = v => (small ? 50 : 90) + v / top * (W - (small ? 60 : 110));
    let body = '';
    for (const t of roundSteps(0, top, small ? 5 : 10)) body += `<path d="M${f(X(t))} 26V196" stroke="#22303d"/><text x="${f(X(t))}" y="216" text-anchor="middle" class="tick">${t}</text>`;
    zones.forEach((z, i) => {
      const y = 38 + i * 82, planned = plan.filter(p => !z.levels.some(([l]) => l === p));
      body += `<text x="0" y="${y + 38}" class="name" fill="${COLORS[i]}">${SIDE[i]}</text><rect x="${f(X(0))}" y="${y}" width="${f(X(top) - X(0))}" height="64" rx="4" class="track"/>`;
      if (z.still !== null) body += `<rect x="${f(X(0))}" y="${y}" width="${f(X(z.still) - X(0))}" height="64" rx="4" fill="#ff5f77" opacity=".2"/>` + (X(z.still) - X(0) > 90 ? `<text x="${f(X(0) + 9)}" y="${y + 18}" class="soft">Does not move</text>` : '');
      if (z.first !== null) body += `<rect x="${f(X(z.still ?? 0))}" y="${y}" width="${f(X(z.first) - X(z.still ?? 0))}" height="64" class="between"/><rect x="${f(X(z.first))}" y="${y}" width="${f(X(top) - X(z.first))}" height="64" rx="4" fill="#8fe3b0" opacity=".13"/><text x="${f(X(top) - 9)}" y="${y + 18}" text-anchor="end" class="soft">Moves</text>`;
      for (const p of planned) body += `<circle cx="${f(X(p))}" cy="${y + 40}" r="8" class="planned"/>`;
      for (const [pwm, moved] of z.levels) body += `<g transform="translate(${f(X(pwm))} ${y + 40})" class="${moved ? 'moved' : 'still'}"><circle r="10"/><text y="4.500" text-anchor="middle">${moved ? '✓' : '✕'}</text><title>PWM ${pwm}: ${moved ? 'moved' : 'did not move'}</title></g>`;
      if (now?.[i]) body += `<circle cx="${f(X(now[i]))}" cy="${y + 40}" r="15" class="testing"/>`;
    });
    svg(this.box, W, 236, 'PWM levels tested for each wheel', body + `<text x="${W / 2}" y="234" text-anchor="middle" class="soft">PWM</text>`);
  }
}

/* ---------- Task 5: floor map ---------- */
export class FloorView {
  constructor(box) { this.box = box; this.W = narrow.matches ? 440 : 1000; svg(box, this.W, 430, 'Path of the robot on the floor, from the encoders', '<g data-part="grid"></g><path data-part="trail" fill="none" stroke="#7fe0ff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><g data-part="start"></g><g data-part="arc"></g><g class="robot" data-part="robot"><g data-part="size">' + robotArt() + '</g></g><text data-part="label" class="reading"></text>'); this.part = parts(box); this.span = 640; }
  update({ pose, rows, live, travel }) {
    const W = this.W, H = 430, xs = [0, pose.x], ys = [0, pose.y];
    for (const r of rows) { xs.push(r.x); ys.push(r.y); }
    const box = [Math.min(...xs) - 130, Math.max(...xs) + 130, Math.min(...ys) - 110, Math.max(...ys) + 110];
    // The view only grows, so the robot does not seem to jump while it drives.
    const need = Math.max(W * .64, box[1] - box[0], (box[3] - box[2]) * W / H); this.span = rows.length > 1 ? Math.max(this.span, need) : need;
    const S = W / this.span, cx = (box[0] + box[1]) / 2, cy = (box[2] + box[3]) / 2, X = x => W / 2 + (x - cx) * S, Y = y => H / 2 - (y - cy) * S;
    const key = [S, cx, cy].map(v => v.toFixed(2)).join();
    if (key !== this.key) {
      this.key = key; const step = [50, 100, 200, 500, 1000, 2000].find(s => s * S >= 62) ?? 5000; let grid = '';
      for (let v = Math.ceil((cx - W / 2 / S) / step) * step; X(v) <= W; v += step) grid += `<path d="M${f(X(v))} 0V${H}" class="${v ? '' : 'axis'}"/>` + (X(v) > 40 && X(v) < W - 50 ? `<text x="${f(X(v) + 4)}" y="${H - 7}">${v}${v ? '' : ' mm'}</text>` : '');
      for (let v = Math.ceil((cy - H / 2 / S) / step) * step; Y(v) >= 0; v += step) grid += `<path d="M0 ${f(Y(v))}H${W}" class="${v ? '' : 'axis'}"/>` + (v && Y(v) > 16 && Y(v) < H - 26 ? `<text x="6" y="${f(Y(v) - 4)}">${v}</text>` : '');
      this.part.grid.innerHTML = `<g class="floor-grid">${grid}</g>`;
      this.part.start.innerHTML = `<circle cx="${f(X(0))}" cy="${f(Y(0))}" r="6" fill="none" stroke="#f0f1ef" stroke-width="2"/><text x="${f(X(0) - 10)}" y="${f(Y(0) + 22)}" text-anchor="end" class="soft">Start</text>`;
      this.part.size.setAttribute('transform', `scale(${S.toFixed(3)})`);
    }
    this.part.trail.setAttribute('d', rows.length > 1 ? 'M' + rows.map(r => `${f(X(r.x))} ${f(Y(r.y))}`).join('L') : '');
    const deg = pose.heading * 180 / Math.PI, x = X(pose.x), y = Y(pose.y);
    place(this.part.robot, `translate(${f(x)}px,${f(y)}px) rotate(${f(-deg)}deg)`);
    const r = 82 * S, big = Math.abs(deg % 360) > 180 ? 1 : 0, a = pose.heading, shown = Math.abs(deg) >= 2 && Math.abs(deg) < 359;
    this.part.arc.innerHTML = shown ? `<path d="M${f(x)} ${f(y)}h${f(r + 14)}" stroke="#a5b3c2" stroke-dasharray="4 4"/><path d="M${f(x + r)} ${f(y)}A${f(r)} ${f(r)} 0 ${big} ${deg > 0 ? 0 : 1} ${f(x + r * Math.cos(a))} ${f(y - r * Math.sin(a))}" fill="none" stroke="#ffb067" stroke-width="2.500"/>` : '';
    const label = this.part.label; label.textContent = live || rows.length ? `x ${pose.x.toFixed(0)}, y ${pose.y.toFixed(0)} mm, ${deg.toFixed(1)}°` : '';
    label.setAttribute('text-anchor', x > W - 260 ? 'end' : 'start'); label.setAttribute('x', f(x > W - 260 ? x - 70 * S : x + 66 * S)); label.setAttribute('y', f(clamp(y + 80 * S, 24, H - 26)));
    this.box.firstElementChild.dataset.state = live ? 'live' : 'idle'; travel?.forEach((v, i) => spin(this.box, i, v));
  }
}

/* ---------- Pass test: one cell ---------- */
export class CellView {
  constructor(box) { this.box = box; this.target = 0; }
  build(target) {
    this.target = target; const W = narrow.matches ? 480 : 1000, lane = 168, span = Math.max(420, target + 240), S = this.S = W / span, X = this.X = mm => (mm + 100) * S, y = this.y = lane / 2 * S, H = lane * S + 46;
    let ruler = '';
    for (const m of roundSteps(0, target + 60, (target + 60) / 5)) ruler += `<path d="M${f(X(m))} ${f(lane * S)}v${m % 50 ? 7 : 13}" stroke="#a5b3c2"/>` + (m % 50 ? '' : `<text x="${f(X(m))}" y="${f(lane * S + 30)}" text-anchor="middle" class="tick">${m}${m ? '' : ' mm'}</text>`);
    const lift = narrow.matches ? 24 : 0, label = lift ? -8 : 19; // on a phone the labels sit above the lane, clear of the robot
    svg(this.box, W, Math.round(H), 'One cell: start line, the path the robot took, target and robot', `<rect x="0" y="0" width="${W}" height="${f(lane * S)}" fill="#0d151e"/>${ruler}<path d="M${f(X(0))} ${f(y)}H${W}" stroke="#42586b" stroke-dasharray="3 7"/><rect x="${f(X(target - 5))}" y="0" width="${f(10 * S)}" height="${f(lane * S)}" fill="#8fe3b0" opacity=".22"/><path d="M${f(X(target))} 0V${f(lane * S)}" stroke="#8fe3b0" stroke-width="2"/><path d="M${f(X(0))} 0V${f(lane * S)}" stroke="#a5b3c2" stroke-width="2"/>`
      + `<text x="${f(X(0) + 7)}" y="${label}" class="soft">Start</text><text x="${f(X(target + 5) + 7)}" y="${label}" class="good">${target} ± 5 mm</text>`
      + `<g class="robot" data-part="robot"><g transform="scale(${S.toFixed(3)})">${robotArt()}</g></g><path data-part="trail" fill="none" stroke="#7fe0ff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><g data-part="peak"></g><g data-part="at"></g><text data-part="say" x="${f(X(0) + 7)}" y="${f(lane * S - 12)}" class="reading"></text>`);
    if (lift) this.box.firstElementChild.setAttribute('viewBox', `0 ${-lift} ${W} ${Math.round(H) + lift}`);
    this.part = parts(this.box);
  }
  // walk: the path from follow(). The robot stands where the last reading puts it, with the angle it has there.
  update({ target, walk, live, running, fault }) {
    if (this.target !== target) this.build(target);
    const { end, peak, path } = walk, { S, X } = this, Y = mm => this.y - mm * S, inside = mm => clamp(mm, -90, target + 130), moved = path.length > 1 && end.center > 1;
    place(this.part.robot, `translate(${f(X(inside(end.x)))}px,${f(Y(clamp(end.y, -70, 70)))}px) rotate(${f(-end.deg)}deg)`);
    this.part.trail.setAttribute('d', moved ? 'M' + path.map(p => `${f(X(inside(p.x)))} ${f(Y(p.y))}`).join('L') : '');
    this.part.at.innerHTML = moved ? `<circle cx="${f(X(inside(end.x)))}" cy="${f(Y(end.y))}" r="5" fill="#0b131c" stroke="#7fe0ff" stroke-width="3"/>` : '';
    const shown = moved && Math.abs(peak.deg) >= 1.5 && peak.x < target * .8, up = peak.deg > 0 ? -1 : 1;
    this.part.peak.innerHTML = shown ? `<circle cx="${f(X(peak.x))}" cy="${f(Y(peak.y))}" r="5" fill="#ffb067"/><path d="M${f(X(peak.x))} ${f(Y(peak.y) + up * 9)}V${f(Y(peak.y) + up * 30)}" stroke="#ffb067"/><text x="${f(X(peak.x) - 6)}" y="${f(Y(peak.y) + (up < 0 ? -38 : 50))}" text-anchor="middle" class="reading">${Math.abs(peak.deg).toFixed(1)}° ${peak.deg > 0 ? 'left' : 'right'}</text>` : '';
    this.part.say.textContent = moved && !running ? `At rest: ${Math.abs(end.deg).toFixed(1)}°` + (Math.abs(end.y) >= .5 ? `, ${Math.abs(end.y).toFixed(0)} mm ${end.y > 0 ? 'left' : 'right'}` : '') : '';
    this.box.firstElementChild.dataset.state = fault ? 'fault' : running ? 'running' : live ? 'live' : 'idle';
    [end.left, end.right].forEach((v, i) => spin(this.box, i, v));
  }
}

/* ---------- Dots on a line: repeated trials against each other ---------- */
export function dotStrip({ rows, lo, hi, unit, band = null, note = '', digits = 1 }) {
  const W = narrow.matches ? 440 : 1000, L = narrow.matches ? 56 : 110, X = v => L + (clamp(v, lo, hi) - lo) / (hi - lo) * (W - L - 30), H = 30 + rows.length * 62 + 52;
  let body = '';
  if (band) body += `<rect x="${f(X(band[0]))}" y="22" width="${f(X(band[1]) - X(band[0]))}" height="${rows.length * 62}" fill="#8fe3b0" opacity=".15"/><path d="M${f(X((band[0] + band[1]) / 2))} 22v${rows.length * 62}" stroke="#8fe3b0"/>`;
  for (const t of roundSteps(lo, hi, narrow.matches ? 3 : 8)) body += `<path d="M${f(X(t))} 22v${rows.length * 62}" stroke="#22303d"/><text x="${f(X(t))}" y="${H - 34}" text-anchor="middle" class="tick">${band && t > 0 ? '+' : ''}${t}</text>`;
  rows.forEach((row, r) => {
    const y = 53 + r * 62; body += `<text x="0" y="${y + 5}" class="name" fill="${row.color}">${esc(row.name)}</text><path d="M${L} ${y}H${W - 30}" stroke="#42586b"/>`;
    if (Number.isFinite(row.mean)) body += `<path d="M${f(X(row.mean))} ${y - 23}V${y + 23}" stroke="${row.color}" stroke-width="2"/><text x="${f(clamp(X(row.mean) + 6, L + 6, W - 110))}" y="${y - 14}" class="mean">${row.mean.toFixed(digits)}</text>`;
    // Dots that would cover each other are stacked.
    const placed = []; for (const d of row.dots) { const x = X(d.v); let k = 0; while (placed.some(p => Math.abs(p[0] - x) < 17 && p[1] === k)) k++; placed.push([x, k]); body += `<g transform="translate(${f(x)} ${y + (k ? (k % 2 ? 13 : -13) * Math.ceil(k / 2) : 0)})" class="dot ${d.state || ''}"><circle r="8.500" stroke="${row.color}"/><text y="3.800" text-anchor="middle">${esc(d.label)}</text><title>${esc(d.title || '')}</title></g>`; }
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(note || 'Trials')}">${body}<text x="${W - 30}" y="${H - 8}" text-anchor="end" class="soft">${esc(unit)}</text>${note && !narrow.matches ? `<text x="${L}" y="${H - 8}" class="soft">${esc(note)}</text>` : ''}</svg>`;
}

/* ---------- Speed against PWM, every finished run ---------- */
const KEYS = { 'mm/s': 'mm_s', rpm: 'rpm', 'ticks/s': 'cps' };
export function levelMeans(rows, unit) {
  return [0, 1].map(i => {
    const w = i ? 'right' : 'left', by = new Map();
    for (const r of rows) { const v = r[`mean_${w}_${KEYS[unit]}`], pwm = r['applied_' + w]; if (pwm > 0 && Number.isFinite(v)) by.set(pwm, [...(by.get(pwm) ?? []), Math.abs(v)]); }
    return [...by].sort((a, b) => a[0] - b[0]).map(([pwm, list]) => ({ pwm, list, mean: list.reduce((s, v) => s + v, 0) / list.length }));
  });
}
export function pwmPlot(rows, { unit, zones = [], W = 1000, H = 392 }) {
  const sides = levelMeans(rows, unit), all = sides.flat(), L = 56, R = 62, T = 60, B = 46, top = Math.max(60, ...all.map(p => p.pwm)) * 1.04, high = Math.max(10, ...all.flatMap(p => p.list)) * 1.08;
  const X = v => L + v / top * (W - L - R), Y = v => H - B - v / high * (H - T - B); let body = `<rect width="100%" height="100%" rx="5" fill="#0b131c"/><text x="15" y="24" fill="#edf6ff" font-size="16" font-weight="bold">Wheel speed against PWM</text>`;
  const text = (x, y, s, anchor = 'middle', fill = '#a5b3c2', size = 12, weight = 400) => `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" fill="${fill}" font-size="${size}" font-weight="${weight}">${esc(s)}</text>`;
  for (const t of roundSteps(0, high, 5)) body += `<path d="M${L} ${f(Y(t))}H${W - R}" stroke="#22303d"/>` + text(L - 8, Y(t) + 4, t, 'end');
  for (const t of roundSteps(0, top, W < 600 ? 5 : 9)) body += `<path d="M${f(X(t))} ${T}V${H - B}" stroke="#22303d"/>` + text(X(t), H - B + 18, t);
  body += text((L + W - R) / 2, H - 6, 'PWM, 0 to 255', 'middle', '#a5b3c2', 13) + text(L, T - 8, unit, 'start', '#a5b3c2', 13);
  if (!all.length) return `<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Speed against PWM, no runs yet">${body}${text((L + W - R) / 2, H / 2, 'Finished runs appear here as dots, one per wheel and level', 'middle', '#a5b3c2', 14)}</svg>`;
  const still = Math.max(...zones.map(z => z?.still ?? 0));
  if (still > 0) body += `<rect x="${L}" y="${T}" width="${f(X(still) - L)}" height="${H - T - B}" fill="#ff5f77" opacity=".14"/>` + text(X(still) + 6, T + 15, 'Dead zone', 'start', '#ffb9c4', 12);
  const ends = sides.map(s => s.length ? Y(s.at(-1).mean) + 5 : null);
  if (ends.every(Number.isFinite) && Math.abs(ends[0] - ends[1]) < 18) { const mid = (ends[0] + ends[1]) / 2, up = ends[1] < ends[0] ? 1 : 0; ends[up] = mid - 9; ends[1 - up] = mid + 9; }
  sides.forEach((points, i) => {
    if (!points.length) return;
    body += `<path d="M${points.map(p => `${f(X(p.pwm))} ${f(Y(p.mean))}`).join('L')}" fill="none" stroke="${COLORS[i]}" stroke-width="2"${i ? ' stroke-dasharray="9 5"' : ''}/>`;
    for (const p of points) for (const v of p.list) body += (i ? `<rect x="${f(X(p.pwm) - 5)}" y="${f(Y(v) - 5)}" width="10" height="10"` : `<circle cx="${f(X(p.pwm))}" cy="${f(Y(v))}" r="5.500"`) + ` fill="${COLORS[i]}" stroke="#0b131c" stroke-width="2"><title>${SIDE[i]}, PWM ${p.pwm}: ${v.toFixed(1)} ${unit}</title></${i ? 'rect' : 'circle'}>`;
    body += text(X(points.at(-1).pwm) + 13, ends[i], SIDE[i], 'start', COLORS[i], 14, 700);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wheel speed against PWM">${body}</svg>`;
}
