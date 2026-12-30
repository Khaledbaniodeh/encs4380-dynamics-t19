// The logic of Khaled's WALL·E T19 Maze Analyzer (github.com/Khaledbaniodeh/walle-t19-maze-analyzer, commit 7797417), copied for this page.
// The analyzer itself stays as it is. Only the wrapper changed here: the functions below are exported instead of being put on window.
// What M7 adds to it lives in the files next to this one.
/* =========================================================================
   CORE — pure analysis logic. No DOM access, so it can be tested on its own.
   Exported as an ES module.
   Formats follow the team's own sources:
     mm_common.c  "mm: HAL %s, team %s, %s, maze %dx%d, goal (%d,%d)-(%d,%d)"
                  "@MAP %s team=%s platform=%s w=%d h=%d"
                  "@C %d %d %c %c %c %c"   (N E S W; 1 wall, 0 open, ? unknown)
                  "@END n=%d crc=%04X"     CRC-16/CCITT, init 0xFFFF, poly 0x1021,
                                           over the bytes of each @C line, no newline
     mouse_hal.h  MM_NORTH=0, MM_EAST=1, MM_SOUTH=2, MM_WEST=3
     solver.c     "Moved forward to (%d,%d), heading=%d", "Goal reached at (%d,%d)",
                  "Starting return home", "Returned home at (0,0)",
                  "Starting speed run", "Race completed at (%d,%d)"
   ========================================================================= */

  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const DIR_NAMES = ['North', 'East', 'South', 'West'];
  const DIR_SHORT = ['N', 'E', 'S', 'W'];
  const PHASES = ['Explore', 'Return', 'Race'];
  const DONE_LABEL = ['Goal reached at (x,y)', 'Returned home at (0,0)', 'Race completed at (x,y)'];
  const START_LABEL = [null, 'Starting return home', 'Starting speed run'];
  const MAX_SIZE = 16;                               // MM_MAX_SIZE
  const key = (x, y) => x + ',' + y;
  const opp = d => (d + 2) & 3;
  const word = v => (v === '1' ? 'wall' : v === '0' ? 'open' : v === '?' ? 'unknown' : 'no record');
  const clip = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const splitLines = t => String(t == null ? '' : t).split(/\r\n|\r|\n/);
  const hex4 = n => (n >>> 0).toString(16).toUpperCase().padStart(4, '0');

  /** CRC-16/CCITT-FALSE, byte-for-byte the same as crc16_update() in mm_common.c. */
  function crc16(lines) {
    let c = 0xFFFF;
    for (const line of lines) {
      const bytes = enc ? enc.encode(line) : Array.from(line, ch => ch.charCodeAt(0) & 0xFF);
      for (const b of bytes) {
        c ^= b << 8;
        for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
      }
    }
    return c;
  }

  const RX = {
    header: /mm:\s*HAL\s+(\S.*?),\s*team\s+(\S.*?),\s*(\S+?),\s*maze\s+(\d+)\s*x\s*(\d+),\s*goal\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*-\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i,
    headerLoose: /\bmaze\s+(\d+)\s*x\s*(\d+)\s*,\s*goal\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*-\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i,
    solverStart: /solver started:\s*maze\s+(\d+)\s*x\s*(\d+)/i,
    map: /@MAP\b(.*)$/,
    end: /@END\b(.*)$/,
    cTok: /@C(?=\s|$)/,
    cStrict: /^@C (-?\d+) (-?\d+) ([01?]) ([01?]) ([01?]) ([01?])$/,
    move: /Moved forward to\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)(?:\s*,?\s*heading\s*[=:]\s*([^\s,;)]+))?/i,
    moveLoose: /Moved forward to\b/i,
    goal: /Goal reached at\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i,
    home: /Returned home at\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i,
    race: /Race completed at\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/i,
    startReturn: /Starting return home/i,
    startRace: /Starting (?:speed run|race)\b/i,
    init: /Initial position:\s*x\s*=\s*(-?\d+)\s*,\s*y\s*=\s*(-?\d+)\s*,\s*heading\s*=\s*(-?\w+)/i,
    halMsg: /\bmm:\s*(error|warning):\s*(.*)$/i,
    halFatal: /\bmm:\s*(unsupported maze size.*|the simulator closed the connection.*)$/i,
    failure: /(Forward blocked\. Position remains \(\s*-?\d+\s*,\s*-?\d+\s*\)|Movement fault\. Stopping\.|(?:Right|Left|Back) turn failed\.|No reachable path to the goal from \(\s*-?\d+\s*,\s*-?\d+\s*\)|Race stopped: no known path to goal\.)/i
  };

  /** Split a capture into runs at each HAL start line (a session may hold several). */
  function findRuns(lines) {
    const starts = [];
    for (let i = 0; i < lines.length; i++) if (RX.header.test(lines[i]) || RX.headerLoose.test(lines[i])) starts.push(i);
    if (starts.length <= 1) return [{ start: 0, end: Math.max(0, lines.length - 1), headerLine: starts.length ? starts[0] + 1 : null }];
    return starts.map((s, i) => ({ start: i === 0 ? 0 : s, end: i + 1 < starts.length ? starts[i + 1] - 1 : lines.length - 1, headerLine: s + 1 }));
  }

  const listCells = (cells, n = 6) => cells.slice(0, n).map(c => `(${c[0]},${c[1]})`).join(', ') + (cells.length > n ? `, … +${cells.length - n} more` : '');

  /**
   * Parse one run of an MMS/HAL log. Never modifies the records it reads:
   * duplicates keep the first record, malformed lines are excluded from the
   * map but still count towards the CRC, and every such decision is reported.
   */
  function parseLog(input, opts) {
    opts = opts || {};
    const lines = Array.isArray(input) ? input : splitLines(input);
    const runs = findRuns(lines);
    const runIndex = opts.run == null ? runs.length - 1 : Math.max(0, Math.min(runs.length - 1, opts.run | 0));
    const seg = runs[runIndex];
    const R = {
      ok: true, fatal: null, lineCount: lines.length, runs, runIndex, range: [seg.start + 1, seg.end + 1],
      header: null, w: 0, h: 0, dimsSource: null, goal: null, synthetic: false,
      init: { pos: [0, 0], heading: null, line: null },
      dumps: [], moves: [], counts: [0, 0, 0],
      markers: { start: [{ line: null, pos: [0, 0], moveIndex: 0 }, null, null], done: [null, null, null] },
      events: [], issues: [], sawStartMarker: false, deltas: []
    };
    const issue = (sev, cat, msg, extra) => R.issues.push(Object.assign({ sev, cat, msg }, extra || {}));
    let p = 0, pos = [0, 0], dump = null, solverDims = null;

    const done = (q, ln, at) => {
      if (R.markers.done[q]) { issue('warn', 'phase', `Repeated “${DONE_LABEL[q]}” marker at line ${ln} (first at line ${R.markers.done[q].line}); the first is used.`, { line: ln }); return; }
      R.markers.done[q] = { line: ln, at, tracked: pos.slice(), phaseAt: p, moveIndex: R.moves.length };
      if (p !== q) issue('warn', 'phase', `“${DONE_LABEL[q]}” at line ${ln} appears during ${PHASES[p]}, not ${PHASES[q]}.`, { line: ln });
      R.events.push({ type: 'done', phase: q, line: ln, moveIndex: R.moves.length, at });
    };
    const startPhase = (q, ln) => {
      R.sawStartMarker = true;
      if (R.markers.start[q]) { issue('warn', 'phase', `Repeated “${START_LABEL[q]}” at line ${ln} (first at line ${R.markers.start[q].line}); ignored.`, { line: ln }); return; }
      if (p >= q) issue('warn', 'phase', `“${START_LABEL[q]}” at line ${ln} arrives while the log is already in ${PHASES[p]}.`, { line: ln });
      if (!R.markers.done[q - 1]) issue('warn', 'phase', `${PHASES[q]} starts at line ${ln} without a “${DONE_LABEL[q - 1]}” marker.`, { line: ln });
      p = q;
      R.markers.start[q] = { line: ln, pos: pos.slice(), moveIndex: R.moves.length };
      R.events.push({ type: 'start', phase: q, line: ln, moveIndex: R.moves.length, at: pos.slice() });
    };

    for (let i = seg.start; i <= seg.end; i++) {
      const raw = lines[i];
      if (!raw) continue;
      const ln = i + 1;
      let m;
      if ((m = raw.match(RX.header)) || (m = raw.match(RX.headerLoose))) {
        const strict = m.length === 10;
        if (R.header) { issue('warn', 'structure', `Another run header at line ${ln}; only the first (line ${R.header.line}) is used.`, { line: ln }); continue; }
        R.header = strict
          ? { line: ln, hal: m[1].trim(), team: m[2].trim(), platform: m[3].trim(), w: +m[4], h: +m[5], goalRaw: [+m[6], +m[7], +m[8], +m[9]] }
          : { line: ln, hal: null, team: null, platform: null, w: +m[1], h: +m[2], goalRaw: [+m[3], +m[4], +m[5], +m[6]] };
        if (/DEMO|SYNTHETIC/i.test(R.header.hal || '')) R.synthetic = true;
        continue;
      }
      if ((m = raw.match(RX.map))) {
        if (dump) {
          issue('error', 'integrity', `Dump #${dump.n} (line ${dump.line}) has no @END before the next @MAP at line ${ln}.`, { line: dump.line, dump: dump.n });
          dump = null;
        }
        const kv = {}; let version = null;
        for (const t of m[1].trim().split(/\s+/).filter(Boolean)) {
          const e = t.indexOf('=');
          if (e > 0) kv[t.slice(0, e).toLowerCase()] = t.slice(e + 1); else if (version == null) version = t;
        }
        const w = /^\d+$/.test(kv.w || '') ? +kv.w : null, h = /^\d+$/.test(kv.h || '') ? +kv.h : null;
        dump = {
          n: R.dumps.length + 1, line: ln, endLine: null, version, team: kv.team || null, platform: kv.platform || null,
          w, h, badDims: false, phase: p, phaseBy: 'marker', moveIndex: R.moves.length,
          records: [], crcText: [], cells: {}, cellLine: {}, malformed: [], duplicates: [], outside: [],
          expectedN: null, crcLogged: null, crcComputed: null, terminated: false
        };
        if (w == null || h == null || w < 1 || h < 1 || w > MAX_SIZE || h > MAX_SIZE) {
          dump.badDims = true;
          issue('error', 'structure', `@MAP at line ${ln} has missing or unsupported dimensions (w=${kv.w || '?'}, h=${kv.h || '?'}); valid sizes are 1–${MAX_SIZE}.`, { line: ln, dump: dump.n });
        }
        if (/DEMO|SYNTHETIC/i.test(version || '')) R.synthetic = true;
        R.dumps.push(dump);
        R.events.push({ type: 'dump', line: ln, moveIndex: R.moves.length, dump: dump.n });
        continue;
      }
      if ((m = raw.match(RX.end))) {
        if (!dump) { issue('error', 'structure', `@END at line ${ln} without an open @MAP block; ignored.`, { line: ln }); continue; }
        const n = m[1].match(/\bn=(\d+)/), crc = m[1].match(/\bcrc=(?:0x)?([0-9a-fA-F]{1,4})\b/);
        dump.endLine = ln; dump.terminated = true;
        dump.expectedN = n ? +n[1] : null;
        dump.crcLogged = crc ? parseInt(crc[1], 16) : null;
        if (!n || !crc) issue('error', 'integrity', `@END at line ${ln} is malformed — expected “@END n=<cells> crc=<hex>”.`, { line: ln, dump: dump.n });
        dump = null;
        continue;
      }
      const ci = raw.search(RX.cTok);
      if (ci >= 0) {
        const rec = raw.slice(ci).replace(/\s+$/, '');
        if (!dump) { issue('error', 'structure', `@C record outside any @MAP … @END block at line ${ln}; not used.`, { line: ln }); continue; }
        dump.crcText.push(rec);
        const c = rec.match(RX.cStrict);
        if (!c) { dump.malformed.push(ln); issue('error', 'integrity', `Malformed @C record at line ${ln}: “${clip(rec, 60)}”. Expected “@C x y N E S W” with each side 1, 0 or ?.`, { line: ln, dump: dump.n }); continue; }
        const x = +c[1], y = +c[2], k = key(x, y);
        dump.records.push({ line: ln, x, y, sides: [c[3], c[4], c[5], c[6]] });
        if (dump.badDims || x < 0 || y < 0 || x >= dump.w || y >= dump.h) { dump.outside.push(ln); issue('error', 'integrity', `@C at line ${ln} names cell (${x},${y}), outside the ${dump.badDims ? '?' : dump.w + '×' + dump.h} dump.`, { line: ln, dump: dump.n }); continue; }
        if (dump.cells[k]) { dump.duplicates.push(ln); issue('error', 'integrity', `Duplicate record for cell (${x},${y}) at line ${ln} (first at line ${dump.cellLine[k]}). The first record is kept; the dump is unverified.`, { line: ln, dump: dump.n, cell: [x, y] }); continue; }
        dump.cells[k] = [c[3], c[4], c[5], c[6]]; dump.cellLine[k] = ln;
        continue;
      }
      if ((m = raw.match(RX.move))) {
        const to = [+m[1], +m[2]], from = pos.slice();
        const dx = to[0] - from[0], dy = to[1] - from[1];
        const adjacent = Math.abs(dx) + Math.abs(dy) === 1;
        const hr = m[3] != null ? m[3] : null;
        const mv = {
          i: R.moves.length, phase: p, k: R.counts[p], line: ln, from, to, adjacent,
          dir: adjacent ? DIRS.findIndex(d => d[0] === dx && d[1] === dy) : null,
          headingRaw: hr, heading: hr != null && /^[0-3]$/.test(hr) ? +hr : null, inBounds: true, fromIn: true
        };
        R.moves.push(mv); R.counts[p]++;
        pos = to;
        continue;
      }
      if (RX.moveLoose.test(raw)) { issue('warn', 'structure', `Unrecognised move record at line ${ln}: “${clip(raw.trim(), 60)}”; skipped.`, { line: ln }); continue; }
      if ((m = raw.match(RX.goal))) { done(0, ln, [+m[1], +m[2]]); continue; }
      if ((m = raw.match(RX.home))) { done(1, ln, [+m[1], +m[2]]); continue; }
      if ((m = raw.match(RX.race))) { done(2, ln, [+m[1], +m[2]]); continue; }
      if (RX.startReturn.test(raw)) { startPhase(1, ln); continue; }
      if (RX.startRace.test(raw)) { startPhase(2, ln); continue; }
      if ((m = raw.match(RX.init))) {
        if (R.moves.length) issue('info', 'structure', `“Initial position” at line ${ln} appears after moves; ignored.`, { line: ln });
        else { R.init = { pos: [+m[1], +m[2]], heading: /^[0-3]$/.test(m[3]) ? +m[3] : null, line: ln }; pos = R.init.pos.slice(); R.markers.start[0].pos = pos.slice(); R.markers.start[0].line = ln; }
        continue;
      }
      if ((m = raw.match(RX.solverStart))) { if (!solverDims) solverDims = [+m[1], +m[2], ln]; continue; }
      if ((m = raw.match(RX.halMsg))) {
        const sev = /error/i.test(m[1]) ? 'error' : 'warn';
        issue(sev, 'hal', `HAL ${m[1].toLowerCase()} at line ${ln}: ${clip(m[2].trim(), 140)}`, { line: ln });
        R.events.push({ type: 'hal', sev, phase: p, line: ln, moveIndex: R.moves.length, text: m[2].trim() });
        continue;
      }
      if ((m = raw.match(RX.halFatal))) {
        issue('error', 'hal', `HAL at line ${ln}: ${clip(m[1].trim(), 140)}`, { line: ln });
        R.events.push({ type: 'hal', sev: 'error', phase: p, line: ln, moveIndex: R.moves.length, text: m[1].trim() });
        continue;
      }
      if ((m = raw.match(RX.failure))) {
        issue('warn', 'run', `Solver reported “${m[1]}” at line ${ln} (${PHASES[p]}).`, { line: ln });
        R.events.push({ type: 'failure', phase: p, line: ln, moveIndex: R.moves.length, text: m[1] });
      }
    }
    if (dump) issue('error', 'integrity', `Dump #${dump.n} (line ${dump.line}) never reached @END — the log is truncated or the dump was interrupted.`, { line: dump.line, dump: dump.n });

    /* ---- maze size and goal ---- */
    if (R.header) { R.w = R.header.w; R.h = R.header.h; R.dimsSource = 'HAL start line ' + R.header.line; }
    else {
      const d0 = R.dumps.find(d => !d.badDims);
      if (d0) { R.w = d0.w; R.h = d0.h; R.dimsSource = '@MAP line ' + d0.line; issue('info', 'structure', `No HAL start line (“mm: HAL …, maze WxH, goal …”); the maze size comes from the @MAP at line ${d0.line} and the goal region is unknown.`); }
      else if (solverDims) { R.w = solverDims[0]; R.h = solverDims[1]; R.dimsSource = '“solver started” line ' + solverDims[2]; issue('info', 'structure', `No HAL start line or map dump; the maze size comes from “solver started” at line ${solverDims[2]}. The goal region is unknown.`); }
    }
    if (!(R.w >= 1 && R.h >= 1 && R.w <= MAX_SIZE && R.h <= MAX_SIZE)) {
      R.ok = false;
      R.fatal = (R.w || R.h)
        ? `The log describes a ${R.w}×${R.h} maze; supported sizes are 1–${MAX_SIZE} cells per side.`
        : 'No maze size found. The log needs the HAL start line (“mm: HAL …, maze WxH, goal (…)-(…)”) or at least one “@MAP … w=W h=H” dump.';
      return R;
    }
    const inb = (x, y) => x >= 0 && y >= 0 && x < R.w && y < R.h;
    if (R.header) {
      let [x0, y0, x1, y1] = R.header.goalRaw;
      if (x0 > x1 || y0 > y1) { issue('warn', 'structure', `Goal corners at line ${R.header.line} are reversed; drawn as (${Math.min(x0, x1)},${Math.min(y0, y1)})–(${Math.max(x0, x1)},${Math.max(y0, y1)}).`, { line: R.header.line });[x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)];[y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)]; }
      if (!inb(x0, y0) || !inb(x1, y1)) issue('error', 'structure', `Goal (${x0},${y0})–(${x1},${y1}) lies outside the ${R.w}×${R.h} maze; the goal region is not drawn.`, { line: R.header.line });
      else R.goal = [x0, y0, x1, y1];
    }
    const inGoal = (x, y) => !!R.goal && x >= R.goal[0] && x <= R.goal[2] && y >= R.goal[1] && y <= R.goal[3];

    /* ---- dump integrity and internal consistency ---- */
    for (const d of R.dumps) {
      const N = d.badDims ? NaN : d.w * d.h;
      d.crcComputed = crc16(d.crcText);
      d.cellCount = Object.keys(d.cells).length;
      d.checks = {
        dims: !d.badDims && d.w === R.w && d.h === R.h,
        terminated: d.terminated,
        countField: d.expectedN === N,
        lineCount: d.expectedN != null && d.crcText.length === d.expectedN,
        complete: d.cellCount === N,
        clean: !d.malformed.length && !d.duplicates.length && !d.outside.length,
        crc: d.crcLogged != null && d.crcLogged === d.crcComputed
      };
      d.valid = Object.keys(d.checks).every(k => d.checks[k]);
      d.missing = [];
      if (!d.badDims) for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (!d.cells[key(x, y)]) d.missing.push([x, y]);
      const tag = `Dump #${d.n} (line ${d.line})`;
      if (!d.badDims && !d.checks.dims) issue('error', 'integrity', `${tag} is ${d.w}×${d.h} but the run is ${R.w}×${R.h}.`, { line: d.line, dump: d.n });
      if (d.terminated && d.expectedN != null && !d.badDims && d.expectedN !== N) issue('error', 'integrity', `${tag}: @END says n=${d.expectedN}, but a ${d.w}×${d.h} dump has ${N} cells.`, { line: d.endLine, dump: d.n });
      if (d.terminated && d.expectedN != null && d.crcText.length !== d.expectedN) issue('error', 'integrity', `${tag}: @END says n=${d.expectedN}, but ${d.crcText.length} @C line(s) were received.`, { line: d.endLine, dump: d.n });
      if (!d.badDims && d.missing.length) issue('error', 'integrity', `${tag} is missing ${d.missing.length} cell record(s): ${listCells(d.missing)}. Their sides are shown as unknown.`, { line: d.line, dump: d.n, cell: d.missing[0] });
      if (d.terminated && d.crcLogged != null && !d.checks.crc) issue('error', 'integrity', `${tag}: CRC mismatch — the log says ${hex4(d.crcLogged)}, recomputed ${hex4(d.crcComputed)} over the received @C text. The dump was edited, corrupted or truncated.`, { line: d.endLine, dump: d.n });
      d.conflicts = []; d.boundaryOpen = []; d.oneSided = 0;
      if (d.badDims) continue;
      for (const k in d.cells) {
        const s = d.cells[k], [x, y] = k.split(',').map(Number);
        for (let dd = 0; dd < 4; dd++) {
          const nx = x + DIRS[dd][0], ny = y + DIRS[dd][1];
          if (nx < 0 || ny < 0 || nx >= d.w || ny >= d.h) { if (s[dd] === '0') d.boundaryOpen.push({ x, y, d: dd }); continue; }
          if (dd > 1) continue;                       // each internal edge once, from its south/west cell
          const t = d.cells[key(nx, ny)];
          if (!t) continue;
          const a = s[dd], b = t[opp(dd)];
          if (a !== '?' && b !== '?' && a !== b) d.conflicts.push({ x, y, d: dd, a, b, nx, ny });
          else if ((a === '?') !== (b === '?')) d.oneSided++;
        }
      }
      d.conflicts.slice(0, 12).forEach(c => issue('warn', 'map', `Dump #${d.n}: the edge between (${c.x},${c.y}) and (${c.nx},${c.ny}) is ${word(c.a)} on the ${DIR_NAMES[c.d]} side but ${word(c.b)} on the ${DIR_NAMES[opp(c.d)]} side.`, { line: d.cellLine[key(c.x, c.y)], dump: d.n, cell: [c.x, c.y] }));
      if (d.conflicts.length > 12) issue('warn', 'map', `Dump #${d.n}: ${d.conflicts.length - 12} more shared-edge conflicts not listed.`, { dump: d.n });
      d.boundaryOpen.slice(0, 8).forEach(b => issue('warn', 'map', `Dump #${d.n}: (${b.x},${b.y}) records its ${DIR_NAMES[b.d]} side — the outer perimeter — as open.`, { line: d.cellLine[key(b.x, b.y)], dump: d.n, cell: [b.x, b.y] }));
      if (d.boundaryOpen.length > 8) issue('warn', 'map', `Dump #${d.n}: ${d.boundaryOpen.length - 8} more open perimeter sides.`, { dump: d.n });
      if (d.oneSided) issue('info', 'map', `Dump #${d.n}: ${d.oneSided} internal edge(s) are known from one side only (the neighbouring record is “?”). Wall updates may not be mirrored to neighbours.`, { dump: d.n });
    }
    if (!R.sawStartMarker && R.dumps.length === 3) {
      R.dumps.forEach((d, i) => { d.phase = i; d.phaseBy = 'order'; });
      issue('info', 'phase', 'No phase markers found; the three dumps are labelled Explore, Return and Race by their order (team convention).');
    }

    /* ---- moves ---- */
    let nonAdj = 0, oob = 0, cross = 0;
    for (const mv of R.moves) {
      mv.inBounds = inb(mv.to[0], mv.to[1]);
      mv.fromIn = inb(mv.from[0], mv.from[1]);
      if (!mv.adjacent) {
        nonAdj++;
        if (nonAdj <= 10) issue('warn', 'route', `Non-adjacent move at line ${mv.line}: (${mv.from}) → (${mv.to}). The route shows a gap here; no path is invented.`, { line: mv.line, cell: mv.inBounds ? mv.to : null });
        R.events.push({ type: 'break', phase: mv.phase, line: mv.line, moveIndex: mv.i + 1, at: mv.to });
      }
      if (!mv.inBounds) { oob++; if (oob <= 10) issue('warn', 'route', `Move at line ${mv.line} goes to (${mv.to}), outside the ${R.w}×${R.h} maze; not drawn.`, { line: mv.line }); }
    }
    if (nonAdj > 10) issue('warn', 'route', `${nonAdj - 10} more non-adjacent moves not listed.`);
    if (oob > 10) issue('warn', 'route', `${oob - 10} more out-of-maze moves not listed.`);
    for (const mv of R.moves) {
      if (!mv.adjacent || !mv.inBounds || !mv.fromIn) continue;
      for (const d of R.dumps) {
        if (!d.checks.dims) continue;
        const a = d.cells[key(mv.from[0], mv.from[1])], b = d.cells[key(mv.to[0], mv.to[1])];
        if ((a && a[mv.dir] === '1') || (b && b[opp(mv.dir)] === '1')) {
          mv.crosses = d.n; cross++;
          if (cross <= 10) issue('warn', 'route', `Move at line ${mv.line}, (${mv.from}) → (${mv.to}), passes through a side recorded as a wall in dump #${d.n}. Either the move record or the map record is wrong.`, { line: mv.line, cell: mv.to, dump: d.n });
          break;
        }
      }
    }
    if (cross > 10) issue('warn', 'route', `${cross - 10} more moves pass through recorded walls.`);
    const last = R.dumps.filter(d => d.checks.dims).pop();
    if (last) {
      const seen = new Set(); let unk = 0;
      for (const mv of R.moves) {
        if (mv.i >= last.moveIndex || !mv.adjacent || !mv.inBounds || !mv.fromIn) continue;
        const ek = edgeId(mv.from[0], mv.from[1], mv.dir);
        if (seen.has(ek)) continue; seen.add(ek);
        const a = (last.cells[key(mv.from[0], mv.from[1])] || [])[mv.dir] || '?', b = (last.cells[key(mv.to[0], mv.to[1])] || [])[opp(mv.dir)] || '?';
        if (a === '?' && b === '?') unk++;
      }
      if (unk) issue('info', 'map', `${unk} edge(s) the robot drove through are still “?” on both sides in dump #${last.n}.`, { dump: last.n });
    }
    let hn = 0, hbad = 0;
    for (const mv of R.moves) if (mv.adjacent && mv.heading != null) { hn++; if (mv.heading !== mv.dir) hbad++; }
    if (hbad) issue('info', 'route', `On ${hbad} of ${hn} moves the recorded heading differs from the direction of travel derived from the positions (heading read as MM_NORTH=0, MM_EAST=1, MM_SOUTH=2, MM_WEST=3).`);
    const hOdd = R.moves.filter(m => m.headingRaw != null && m.heading == null).length;
    if (hOdd) issue('info', 'route', `${hOdd} move(s) carry a heading outside 0–3; shown as recorded.`);

    /* ---- phase markers ---- */
    R.markers.done.forEach((mk, q) => {
      if (!mk) return;
      const probs = [];
      if (mk.at[0] !== mk.tracked[0] || mk.at[1] !== mk.tracked[1]) probs.push(`the last recorded move ended at (${mk.tracked})`);
      if (q === 1) { if (mk.at[0] !== 0 || mk.at[1] !== 0) probs.push('home is (0,0)'); }
      else if (R.goal && !inGoal(mk.at[0], mk.at[1])) probs.push(`(${mk.at}) is outside the goal region`);
      mk.ok = !probs.length; mk.problems = probs;
      if (probs.length) issue('warn', 'phase', `“${DONE_LABEL[q]}” at line ${mk.line} reports (${mk.at}), but ${probs.join(' and ')}.`, { line: mk.line, cell: inb(mk.at[0], mk.at[1]) ? mk.at : null });
    });
    if (!R.moves.length) issue('info', 'route', 'No “Moved forward to (x,y)” records found; routes and replay are unavailable.');
    else for (let q = 0; q < 3; q++) {
      const begun = q === 0 ? R.counts[0] > 0 : !!R.markers.start[q];
      if (begun && !R.markers.done[q]) issue('info', 'phase', `${PHASES[q]} has no completion marker (“${DONE_LABEL[q]}”): the phase did not finish or the log is truncated.`);
    }
    if (!R.dumps.length) issue('warn', 'structure', 'No map dumps (@MAP … @END) found; wall maps are unavailable.');

    /* ---- differences between consecutive dumps ---- */
    const comparable = d => d.checks.dims && d.checks.complete;
    R.deltas = R.dumps.map((d, i) => (i && comparable(R.dumps[i - 1]) && comparable(d)) ? compareDumps(R.dumps[i - 1], d, R.w, R.h) : null);
    R.deltas.forEach((dl, i) => {
      if (!dl) return;
      const d = R.dumps[i], pv = R.dumps[i - 1];
      dl.changed.slice(0, 8).forEach(c => issue('warn', 'map', `Side changed between dump #${pv.n} and #${d.n}: (${c.x},${c.y}) ${DIR_NAMES[c.d]} ${word(c.from)} → ${word(c.to)}.`, { line: d.cellLine[key(c.x, c.y)], dump: d.n, cell: [c.x, c.y] }));
      if (dl.changed.length > 8) issue('warn', 'map', `${dl.changed.length - 8} more sides changed between dump #${pv.n} and #${d.n}.`, { dump: d.n });
      if (dl.lost.length) issue('warn', 'map', `${dl.lost.length} side(s) known in dump #${pv.n} are “?” again in dump #${d.n} (knowledge lost), e.g. (${dl.lost[0].x},${dl.lost[0].y}) ${DIR_NAMES[dl.lost[0].d]}.`, { dump: d.n, cell: [dl.lost[0].x, dl.lost[0].y] });
    });
    R.events.sort((a, b) => a.line - b.line);
    return R;
  }

  const edgeId = (x, y, d) => (d === 2 ? key(x, y - 1) + ':0' : d === 3 ? key(x - 1, y) + ':1' : key(x, y) + ':' + d);

  function compareDumps(a, b, w, h) {
    const out = { newSides: 0, changed: [], lost: [] };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = key(x, y), pa = a.cells[k] || ['?', '?', '?', '?'], pb = b.cells[k] || ['?', '?', '?', '?'];
      for (let d = 0; d < 4; d++) {
        if (pa[d] === '?' && pb[d] !== '?') out.newSides++;
        else if (pa[d] !== '?' && pb[d] === '?') out.lost.push({ x, y, d, from: pa[d] });
        else if (pa[d] !== pb[d]) out.changed.push({ x, y, d, from: pa[d], to: pb[d] });
      }
    }
    return out;
  }

  /* ---- edges: each shared wall once; a = south/west cell side, b = north/east cell side ---- */
  const edgeCache = new Map();
  function edgesOf(w, h) {
    const ck = w + 'x' + h;
    if (edgeCache.has(ck)) return edgeCache.get(ck);
    const E = [];
    for (let ly = 0; ly <= h; ly++) for (let x = 0; x < w; x++) E.push({ o: 'h', lx: x, ly, a: ly > 0 ? { x, y: ly - 1, d: 0 } : null, b: ly < h ? { x, y: ly, d: 2 } : null });
    for (let lx = 0; lx <= w; lx++) for (let y = 0; y < h; y++) E.push({ o: 'v', lx, ly: y, a: lx > 0 ? { x: lx - 1, y, d: 1 } : null, b: lx < w ? { x: lx, y, d: 3 } : null });
    edgeCache.set(ck, E);
    return E;
  }
  const sideOf = (cells, c) => (!c ? null : ((cells && cells[key(c.x, c.y)]) || '????')[c.d]);
  /** state: '1' wall, '0' open, '?' unknown, 'x' the two records disagree */
  function edgeState(cells, e) {
    const va = sideOf(cells, e.a), vb = sideOf(cells, e.b);
    const k = [va, vb].filter(v => v === '0' || v === '1');
    return { va, vb, state: !k.length ? '?' : (k.indexOf('0') >= 0 && k.indexOf('1') >= 0) ? 'x' : k[0] };
  }
  const refSide = (ref, e) => (e.a ? ref.cells[key(e.a.x, e.a.y)][e.a.d] : ref.cells[key(e.b.x, e.b.y)][e.b.d]);
  function edgeDelta(prev, cur, e) {
    let res = null;
    for (const c of [e.a, e.b]) {
      if (!c) continue;
      const pv = sideOf(prev, c), cv = sideOf(cur, c);
      if (pv !== '?' && pv !== cv) return 'changed';
      if (pv === '?' && cv !== '?') res = 'new';
    }
    return res;
  }

  function snapshotStats(R, d, ref) {
    const w = R.w, h = R.h, cells = d ? d.cells : {};
    const S = { sidesTotal: 4 * w * h, sidesKnown: 0, sidesWall: 0, sidesOpen: 0, cellsFull: 0, cellsNone: 0, cellsMissing: 0, edgesTotal: 0, edgesKnown: 0, edgesConflict: 0, edgesWall: 0, edgesOpen: 0, wrong: [], correct: 0, refCompared: false };
    const refOk = !!(ref && ref.w === w && ref.h === h);
    S.refCompared = refOk;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = cells[key(x, y)];
      if (!s) { S.cellsMissing++; S.cellsNone++; continue; }
      let k = 0;
      for (let dd = 0; dd < 4; dd++) {
        if (s[dd] === '?') continue;
        k++; S.sidesKnown++;
        if (s[dd] === '1') S.sidesWall++; else S.sidesOpen++;
        if (refOk) { const r = ref.cells[key(x, y)][dd]; if (r !== s[dd]) S.wrong.push({ x, y, d: dd, map: s[dd], ref: r }); else S.correct++; }
      }
      if (k === 4) S.cellsFull++;
      if (k === 0) S.cellsNone++;
    }
    for (const e of edgesOf(w, h)) {
      S.edgesTotal++;
      const st = edgeState(cells, e).state;
      if (st === '?') continue;
      S.edgesKnown++;
      if (st === 'x') S.edgesConflict++; else if (st === '1') S.edgesWall++; else S.edgesOpen++;
    }
    S.sidesUnknown = S.sidesTotal - S.sidesKnown;
    return S;
  }

  /** Breadth-first search over cell moves (turn cost ignored). Returns the cell list or null. */
  function shortestPath(w, h, passable, start, isGoal) {
    if (!start || start[0] < 0 || start[1] < 0 || start[0] >= w || start[1] >= h) return null;
    const prev = new Map([[key(start[0], start[1]), null]]), q = [start];
    for (let head = 0; head < q.length; head++) {
      const [x, y] = q[head];
      if (isGoal(x, y)) { const path = []; let k = key(x, y); while (k != null) { path.push(k.split(',').map(Number)); k = prev.get(k); } return path.reverse(); }
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nk = key(nx, ny);
        if (prev.has(nk) || !passable(x, y, d)) continue;
        prev.set(nk, key(x, y)); q.push([nx, ny]);
      }
    }
    return null;
  }
  /** Passable only where at least one record says open and neither says wall. */
  const knownOpen = cells => (x, y, d) => {
    const a = (cells[key(x, y)] || '????')[d], b = (cells[key(x + DIRS[d][0], y + DIRS[d][1])] || '????')[opp(d)];
    return (a === '0' || b === '0') && a !== '1' && b !== '1';
  };
  const refOpen = ref => (x, y, d) => ref.cells[key(x, y)][d] === '0';

  function phaseStart(R, p) {
    if (p === 0) return R.init.pos;
    if (R.markers.start[p]) return R.markers.start[p].pos;
    const f = R.moves.find(m => m.phase === p);
    return f ? f.from : null;
  }

  function phaseMetrics(R) {
    const inb = c => !!c && c[0] >= 0 && c[1] >= 0 && c[0] < R.w && c[1] < R.h;
    return [0, 1, 2].map(p => {
      const mv = R.moves.filter(m => m.phase === p);
      const begun = p === 0 ? (mv.length > 0 || !!R.markers.done[0]) : (!!R.markers.start[p] || mv.length > 0);
      const start = phaseStart(R, p);
      const visits = new Map();
      const add = c => { if (inb(c)) { const k = key(c[0], c[1]); visits.set(k, (visits.get(k) || 0) + 1); } };
      if (begun) add(start);
      let dirChanges = 0, reversals = 0, breaks = 0, oob = 0, longest = 0, run = 0, prev = null;
      for (const m of mv) {
        if (!m.adjacent) { breaks++; prev = null; run = 0; }
        if (!m.inBounds) { oob++; prev = null; run = 0; continue; }
        add(m.to);
        if (m.adjacent) {
          if (prev != null && m.dir !== prev) { dirChanges++; if (m.dir === opp(prev)) reversals++; run = 1; } else run++;
          if (run > longest) longest = run;
          prev = m.dir;
        }
      }
      let total = 0; visits.forEach(v => { total += v; });
      return { phase: p, begun, moves: mv.length, start, end: mv.length ? mv[mv.length - 1].to : start, unique: visits.size, revisits: total - visits.size, dirChanges, reversals, breaks, oob, longest, visits };
    });
  }

  /** Checks that need the reference maze and/or a .goal file. */
  function referenceChecks(R, ref, goalFile) {
    const out = [], add = (sev, msg, extra) => out.push(Object.assign({ sev, cat: 'reference', msg }, extra || {}));
    const g = R.goal;
    if (goalFile && g && String(goalFile) !== String(g)) add('warn', `Goal mismatch: the log header says (${g[0]},${g[1]})–(${g[2]},${g[3]}) but the .goal file says (${goalFile[0]},${goalFile[1]})–(${goalFile[2]},${goalFile[3]}). Without a valid mm_goal.txt the simulator HAL uses the centre.`);
    else if (goalFile && !g) add('info', `The log records no goal; the .goal file says (${goalFile[0]},${goalFile[1]})–(${goalFile[2]},${goalFile[3]}).`);
    if (!ref) return out;
    if (ref.w !== R.w || ref.h !== R.h) { add('error', `Reference maze is ${ref.w}×${ref.h} but the log describes ${R.w}×${R.h}; no wall comparison was made.`); return out; }
    let n = 0;
    for (const m of R.moves) {
      if (!m.adjacent || !m.inBounds || !m.fromIn) continue;
      if (ref.cells[key(m.from[0], m.from[1])][m.dir] === '1') { n++; if (n <= 10) add('warn', `Move at line ${m.line}, (${m.from}) → (${m.to}), crosses a wall in the reference maze. The move log, the pose tracking or the reference file is wrong.`, { line: m.line, cell: m.to }); }
    }
    if (n > 10) add('warn', `${n - 10} more moves cross reference walls.`);
    for (const d of R.dumps) {
      if (!d.checks.dims) continue;
      const st = snapshotStats(R, d, ref);
      if (!st.wrong.length) continue;
      add('warn', `Dump #${d.n} (${PHASES[d.phase]}): ${st.wrong.length} known side(s) disagree with the reference maze.`, { dump: d.n, cell: [st.wrong[0].x, st.wrong[0].y] });
      st.wrong.slice(0, 8).forEach(x => add('info', `Dump #${d.n}: (${x.x},${x.y}) ${DIR_NAMES[x.d]} side recorded ${word(x.map)}; the reference has ${word(x.ref)}.`, { dump: d.n, line: d.cellLine[key(x.x, x.y)], cell: [x.x, x.y] }));
      if (st.wrong.length > 8) add('info', `Dump #${d.n}: ${st.wrong.length - 8} more wrong sides (listed in the exported report).`, { dump: d.n });
    }
    return out;
  }

  /* ---- MMS ASCII maze (“+---+” / “|”, posts may be any character, e.g. “o”) ---- */
  function parseMaze(text) {
    let ls = splitLines(text).map(l => l.replace(/\s+$/, ''));
    while (ls.length && !ls[0].trim()) ls.shift();
    while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
    if (ls.length < 3 || ls.length % 2 === 0) throw new Error(`expected an odd number of text rows (2 × height + 1); found ${ls.length}.`);
    const top = ls[0], posts = [];
    for (let i = 0; i < top.length; i++) if (!/[-_= ]/.test(top[i])) posts.push(i);
    if (posts.length < 2 || posts[0] !== 0) throw new Error('the first row must start with a corner post such as “+” or “o” (e.g. “+---+---+”).');
    const s = posts[1] - posts[0];
    if (s < 2 || posts.some((p, i) => p !== i * s)) throw new Error('corner posts in the first row are not evenly spaced.');
    const w = posts.length - 1, h = (ls.length - 1) / 2, width = w * s + 1;
    if (w > MAX_SIZE || h > MAX_SIZE) throw new Error(`the maze is ${w}×${h}; supported sizes are 1–${MAX_SIZE}.`);
    const long = ls.findIndex(l => l.length > width);
    if (long >= 0) throw new Error(`row ${long + 1} is longer than the first row (${width} characters).`);
    ls = ls.map(l => l.padEnd(width, ' '));
    const warnings = []; let ambiguous = 0;
    const H = (r, x) => { const seg = ls[r].slice(x * s + 1, x * s + s); const f = seg.replace(/ /g, '').length; if (f && f < seg.length) ambiguous++; return f * 2 > seg.length ? '1' : '0'; };
    const V = (r, x) => (ls[r][x * s] !== ' ' ? '1' : '0');
    const cells = {};
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const r = 2 * (h - 1 - y);
      cells[key(x, y)] = [H(r, x), V(r + 1, x + 1), H(r + 2, x), V(r + 1, x)];
    }
    if (ambiguous) warnings.push(`${ambiguous} horizontal wall segment(s) are only partly drawn; read by majority.`);
    let open = 0;
    for (let x = 0; x < w; x++) { if (cells[key(x, 0)][2] === '0') open++; if (cells[key(x, h - 1)][0] === '0') open++; }
    for (let y = 0; y < h; y++) { if (cells[key(0, y)][3] === '0') open++; if (cells[key(w - 1, y)][1] === '0') open++; }
    if (open) warnings.push(`the perimeter has ${open} open side(s); MMS mazes are normally closed.`);
    return { w, h, cells, cellWidth: s, warnings };
  }
  const looksLikeMaze = t => { const l = splitLines(t).find(x => x.trim()); return !!l && /^[^\s\-|_]([-_= ]{2,}[^\s\-|_]){1,}\s*$/.test(l.replace(/\s+$/, '')) && /-/.test(l); };
  const looksLikeGoal = t => /^\s*-?\d+[\s,]+-?\d+[\s,]+-?\d+[\s,]+-?\d+\s*$/.test(String(t));
  function parseGoalFile(t) {
    const m = String(t).match(/(-?\d+)[\s,]+(-?\d+)[\s,]+(-?\d+)[\s,]+(-?\d+)/);
    if (!m) throw new Error('expected “x0,y0,x1,y1”.');
    const [a, b, c, d] = m.slice(1).map(Number);
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
  }
  function mazeToAscii(cells, w, h) {
    const wall = (x, y, d) => String(cells[key(x, y)][d]) === '1';
    const out = [];
    for (let y = h - 1; y >= 0; y--) {
      let top = '+', mid = wall(0, y, 3) ? '|' : ' ';
      for (let x = 0; x < w; x++) { top += (wall(x, y, 0) ? '---' : '   ') + '+'; mid += '   ' + (wall(x, y, 1) ? '|' : ' '); }
      out.push(top, mid);
    }
    let bot = '+';
    for (let x = 0; x < w; x++) bot += (wall(x, 0, 2) ? '---' : '   ') + '+';
    out.push(bot);
    return out.join('\n');
  }
  function dumpLines(cells, w, h, version) {
    const c = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.push(`@C ${x} ${y} ${cells[key(x, y)].join(' ')}`);
    return [`@MAP ${version} team=T19 platform=sim w=${w} h=${h}`, ...c, `@END n=${c.length} crc=${hex4(crc16(c))}`];
  }

  /* ==== Synthetic data: demo + test fixtures. Clearly marked; never robot output. ==== */
  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const cloneCells = M => { const o = {}; for (const k in M) o[k] = M[k].slice(); return o; };

  /**
   * Generates a synthetic maze and a synthetic run in the HAL/solver log format.
   * Deliberately simple motion (depth-first explore, re-planning return, BFS race):
   * it only exists to exercise the analyzer, and has nothing to do with WALL·E's solver.
   */
  function simulateRun(o) {
    const w = o.w, h = o.h, goal = o.goal, rnd = mulberry32((o.seed >>> 0) || 1), version = o.version || 'DEMO-SYNTHETIC';
    const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
    const inGoal = (x, y) => x >= goal[0] && x <= goal[2] && y >= goal[1] && y <= goal[3];
    const T = {};
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) T[key(x, y)] = ['1', '1', '1', '1'];
    const carve = (x, y, d) => { T[key(x, y)][d] = '0'; T[key(x + DIRS[d][0], y + DIRS[d][1])][opp(d)] = '0'; };
    const seen = new Set([key(0, 0)]), st = [[0, 0]];
    while (st.length) {
      const [x, y] = st[st.length - 1];
      const c = [0, 1, 2, 3].filter(d => inb(x + DIRS[d][0], y + DIRS[d][1]) && !seen.has(key(x + DIRS[d][0], y + DIRS[d][1])));
      if (!c.length) { st.pop(); continue; }
      const d = c[Math.floor(rnd() * c.length)];
      carve(x, y, d); seen.add(key(x + DIRS[d][0], y + DIRS[d][1])); st.push([x + DIRS[d][0], y + DIRS[d][1]]);
    }
    let extra = Math.round(w * h * (o.loops == null ? 0.12 : o.loops)), guard = 0;
    while (extra > 0 && guard++ < w * h * 40) {
      const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h), d = Math.floor(rnd() * 4);
      if (!inb(x + DIRS[d][0], y + DIRS[d][1]) || T[key(x, y)][d] === '0') continue;
      carve(x, y, d); extra--;
    }
    for (let y = goal[1]; y <= goal[3]; y++) for (let x = goal[0]; x <= goal[2]; x++) { if (x < goal[2]) carve(x, y, 1); if (y < goal[3]) carve(x, y, 0); }

    const M = {};
    for (const k in T) M[k] = ['?', '?', '?', '?'];
    const setSide = (x, y, d, v) => { M[key(x, y)][d] = v; const nx = x + DIRS[d][0], ny = y + DIRS[d][1]; if (inb(nx, ny)) M[key(nx, ny)][opp(d)] = v; };
    for (let x = 0; x < w; x++) { setSide(x, 0, 2, '1'); setSide(x, h - 1, 0, '1'); }
    for (let y = 0; y < h; y++) { setSide(0, y, 3, '1'); setSide(w - 1, y, 1, '1'); }
    const body = [`mm: HAL ${version}, team T19, sim, maze ${w}x${h}, goal (${goal[0]},${goal[1]})-(${goal[2]},${goal[3]})`, `solver started: maze ${w}x${h}`, 'Initial position: x=0, y=0, heading=0'];
    let x = 0, y = 0, hd = 0, step = 0;
    const counts = [0, 0, 0], used = new Set(), snaps = [];
    const sense = () => { for (const r of [0, 1, 3]) { const d = (hd + r) & 3; setSide(x, y, d, T[key(x, y)][d]); } };
    const move = (d, p) => {
      if (T[key(x, y)][d] !== '0') throw new Error('synthetic run tried to drive through a wall');
      used.add(edgeId(x, y, d)); hd = d; x += DIRS[d][0]; y += DIRS[d][1]; counts[p]++;
      body.push(`---------- STEP ${step++} ----------`, `Moved forward to (${x},${y}), heading=${d}`);
    };
    const dirTo = c => DIRS.findIndex(v => v[0] === c[0] - x && v[1] === c[1] - y);
    const gdist = (cx, cy) => Math.max(goal[0] - cx, 0, cx - goal[2]) + Math.max(goal[1] - cy, 0, cy - goal[3]);
    const snap = () => { snaps.push(cloneCells(M)); body.push('\u0000DUMP' + (snaps.length - 1)); };
    const visited = new Set([key(0, 0)]), stack = [[0, 0]];
    for (let g1 = 0; !inGoal(x, y) && g1 < w * h * 8; g1++) {
      sense();
      const cand = [0, 1, 3, 2].map(r => (hd + r) & 3).filter(d => M[key(x, y)][d] === '0' && !visited.has(key(x + DIRS[d][0], y + DIRS[d][1])));
      if (cand.length) {
        cand.sort((a, b) => gdist(x + DIRS[a][0], y + DIRS[a][1]) - gdist(x + DIRS[b][0], y + DIRS[b][1]));
        move(cand[0], 0); visited.add(key(x, y)); stack.push([x, y]);
      } else { stack.pop(); const t = stack[stack.length - 1]; if (!t) break; move(dirTo(t), 0); }
    }
    sense(); body.push(`Goal reached at (${x},${y})`); snap(); body.push('Starting return home');
    for (let g2 = 0; (x || y) && g2 < w * h * 8; g2++) {
      sense();
      const path = shortestPath(w, h, (cx, cy, d) => M[key(cx, cy)][d] !== '1', [x, y], (cx, cy) => cx === 0 && cy === 0);
      if (!path || path.length < 2) break;
      move(dirTo(path[1]), 1);
    }
    sense(); body.push('Returned home at (0,0)'); snap(); body.push('Starting speed run');
    const rp = shortestPath(w, h, knownOpen(M), [0, 0], inGoal);
    if (!rp) body.push('Race stopped: no known path to goal.');
    else { for (let i = 1; i < rp.length; i++) { sense(); move(dirTo(rp[i]), 2); } sense(); body.push(`Race completed at (${x},${y})`); snap(); }
    let injected = null;
    if (o.inject && snaps.length) {
      const S0 = snaps[0], cands = [];
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) for (const d of [0, 1]) {
        const nx = xx + DIRS[d][0], ny = yy + DIRS[d][1];
        if (!inb(nx, ny) || (inGoal(xx, yy) && inGoal(nx, ny))) continue;
        if (S0[key(xx, yy)][d] === '0' && S0[key(nx, ny)][opp(d)] === '0' && !used.has(edgeId(xx, yy, d))) cands.push({ x: xx, y: yy, d });
      }
      if (cands.length) { injected = cands[Math.floor(rnd() * cands.length)]; S0[key(injected.x, injected.y)][injected.d] = '1'; }
    }
    const out = [];
    for (const line of body) { const m = /^\u0000DUMP(\d+)$/.exec(line); if (m) out.push(...dumpLines(snaps[+m[1]], w, h, version)); else out.push(line); }
    const comment = o.comment ? [].concat(o.comment) : [];
    return { w, h, goal, body: out, log: comment.concat(out).join('\n'), maze: mazeToAscii(T, w, h), truth: T, counts, injected, snaps, version };
  }

  function makeDemo() {
    const r = simulateRun({
      w: 8, h: 8, goal: [5, 5, 6, 6], seed: 241, version: 'DEMO-SYNTHETIC', inject: true,
      comment: ['# SYNTHETIC DEMO LOG — generated in the browser by the WALL·E T19 Maze Analyzer.',
        '# It imitates the HAL / solver log format. It is NOT output from WALL·E or from MMS.',
        '# One wall misread is injected into dump #1 on purpose, to demonstrate conflict and mismatch detection.']
    });
    return { log: r.log, maze: r.maze, goalText: r.goal.join(','), injected: r.injected, counts: r.counts };
  }

  /** The original v1 analyzer's built-in demo, kept as a backward-compatibility input. */
  function legacyDemo() {
    const s = ['mm: HAL DEMO, team T19, sim, maze 4x4, goal (2,2)-(2,2)'];
    const paths = [[[0, 1], [0, 2], [1, 2], [1, 3], [2, 3], [2, 2]], [[1, 2], [1, 1], [0, 1], [0, 0]], [[0, 1], [1, 1], [1, 2], [2, 2]]], cells = {};
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) cells[key(x, y)] = [y === 3 ? '1' : '?', x === 3 ? '1' : '?', y === 0 ? '1' : '?', x === 0 ? '1' : '?'];
    cells['0,0'][1] = '1'; cells['1,0'][3] = '1';
    let pos = [0, 0];
    paths.forEach((path, i) => {
      for (const q of path) { const d = DIRS.findIndex(v => v[0] === q[0] - pos[0] && v[1] === q[1] - pos[1]); cells[key(pos[0], pos[1])][d] = '0'; cells[key(q[0], q[1])][(d + 2) % 4] = '0'; s.push(`Moved forward to (${q}), heading=${d}`); pos = q; }
      s.push(['Goal reached at (2,2)', 'Returned home at (0,0)', 'Race completed at (2,2)'][i]);
      const lines = Object.entries(cells).map(([k, a]) => '@C ' + k.replace(',', ' ') + ' ' + a.join(' '));
      s.push('@MAP DEMO team=T19 platform=sim w=4 h=4', ...lines, `@END n=16 crc=${hex4(crc16(lines))}`);
      if (i < 2) s.push(['Starting return home', 'Starting speed run'][i]);
    });
    return s.join('\n');
  }

  function buildFixtures() {
    const F = [];
    const add = (name, kind, text, about) => F.push({ name, kind, text, about });
    const tag = s => `# SYNTHETIC TEST FIXTURE — ${s} Generated by the WALL·E T19 Maze Analyzer self-test. Not robot output.`;
    const V = 'SYNTHETIC-TEST';
    const A = simulateRun({ w: 8, h: 8, goal: [3, 3, 4, 4], seed: 7, version: V });
    add('01_complete_run_8x8.txt', 'log', [tag('complete Explore/Return/Race run, 8x8.'), ...A.body].join('\n'), 'Complete run: HAL header, three phases, three verified dumps.');
    add('01_reference_8x8.txt', 'maze', A.maze, 'MMS ASCII maze matching fixtures 01, 03, 05, 07, 08, 11.');
    const c02 = {};
    for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) c02[key(x, y)] = [y === 2 ? '1' : '?', x === 3 ? '1' : '?', y === 0 ? '1' : '?', x === 0 ? '1' : '?'];
    c02['0,0'][1] = '1'; c02['1,0'][3] = '1'; c02['0,0'][0] = '0'; c02['0,1'][2] = '0';
    add('02_dump_only_4x3.txt', 'log', [tag('one map dump, no HAL header, no moves.'), ...dumpLines(c02, 4, 3, V)].join('\n'), 'Map-dump-only input: size from @MAP, no goal, no routes.');
    const iRet = A.body.findIndex(l => /Starting return home/.test(l));
    let j = iRet + 1, mv = 0;
    while (j < A.body.length && mv < 3) { if (/Moved forward/.test(A.body[j])) mv++; j++; }
    add('03_missing_phases.txt', 'log', [tag('Explore completes; log ends 3 moves into Return; no Race.'), ...A.body.slice(0, j)].join('\n'), 'Incomplete run: Return unfinished, Race absent.');
    const B4 = simulateRun({ w: 4, h: 3, goal: [3, 2, 3, 2], seed: 5, version: V });
    const good4 = dumpLines(B4.truth, 4, 3, V).slice(1, -1);
    const L4 = [tag('malformed, duplicate, orphan and out-of-range records.'), 'mm: HAL SYNTHETIC-TEST, team T19, sim, maze 4x3, goal (3,2)-(3,2)', '@C 0 0 0 1 1 1', '@MAP SYNTHETIC-TEST team=T19 platform=sim w=4 h=3'];
    good4.forEach((l, i) => {
      if (i === 1) L4.push('@C 1 0 0 2 1 1');
      else if (i === 2) L4.push('@C 2 0 1 0 1');
      else { L4.push(l); if (i === 0) L4.push(l); }
    });
    L4.push('@C 7 1 1 1 1 1', '@END n=12', 'Moved forward to (0,1', '@MAP SYNTHETIC-TEST team=T19 platform=sim w=20 h=3', '@END n=60 crc=0000');
    add('04_malformed_records.txt', 'log', L4.join('\n'), 'Bad side value, missing field, duplicate, orphan @C, out-of-range cell, @END without crc, malformed move, unsupported @MAP size.');
    const L5 = A.body.slice(); let mapsSeen = 0, flipped = '';
    for (let i = 0; i < L5.length; i++) {
      if (/^@MAP/.test(L5[i])) mapsSeen++;
      if (mapsSeen === 2 && /^@C 3 3 /.test(L5[i])) { const before = L5[i]; L5[i] = L5[i].replace(/^(@C 3 3 )(\S)/, (_, a, b) => a + (b === '1' ? '0' : '1')); flipped = before + ' → ' + L5[i]; break; }
    }
    add('05_crc_failure.txt', 'log', [tag(`dump #2 edited after printing (${flipped}).`), ...L5].join('\n'), 'One @C line of dump #2 altered: CRC must fail for that dump only.');
    const B6 = simulateRun({ w: 5, h: 3, goal: [4, 0, 4, 0], seed: 11, version: V });
    add('06_rect_5x3_offcentre.txt', 'log', [tag('5x3 rectangular maze, goal (4,0) in a corner.'), ...B6.body].join('\n'), 'Non-square size and an off-centre goal.');
    add('06_reference_5x3.txt', 'maze', B6.maze, 'Matching reference for 06 (also used for the size-mismatch test with 01).');
    const c07 = {};
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) c07[key(x, y)] = x <= 2 ? A.truth[key(x, y)].slice() : ['?', '?', '?', '?'];
    add('07_unknown_walls.txt', 'log', [tag('only columns 0-2 known, everything else "?".'), A.body[0], ...dumpLines(c07, 8, 8, V)].join('\n'), 'Mostly unknown map: unknown sides must never count as wrong.');
    const m3 = A.body.map((l, i) => (/^@MAP/.test(l) ? i : -1)).filter(i => i >= 0)[2];
    const e3 = A.body.findIndex((l, i) => i > m3 && /^@END/.test(l));
    add('08_no_moves.txt', 'log', [tag('header and one dump, no movement records.'), A.body[0], ...A.body.slice(m3, e3 + 1)].join('\n'), 'Missing movement log: map only, replay disabled.');
    add('09_nonadjacent_moves.txt', 'log', [tag('jump, out-of-maze move and a goal marker outside the goal.'), 'mm: HAL SYNTHETIC-TEST, team T19, sim, maze 4x4, goal (3,3)-(3,3)', 'Moved forward to (0,1), heading=0', 'Moved forward to (0,3), heading=0', 'Moved forward to (0,4), heading=0', 'Moved forward to (0,3), heading=2', 'Moved forward to (1,3), heading=1', 'Goal reached at (1,3)'].join('\n'), 'Non-adjacent and out-of-bounds moves are shown as gaps, never joined.');
    const c10 = cloneCells(B4.truth);
    c10['1,1'][1] = '1'; c10['2,1'][3] = '0'; c10['0,0'][3] = '0'; c10['0,0'][1] = '1'; c10['1,0'][3] = '1';
    add('10_shared_wall_conflict.txt', 'log', [tag('valid CRC but contradictory records.'), 'mm: HAL SYNTHETIC-TEST, team T19, sim, maze 4x3, goal (3,2)-(3,2)', 'Moved forward to (1,0), heading=1', ...dumpLines(c10, 4, 3, V)].join('\n'), 'Shared-edge conflict, open perimeter and a move through a recorded wall — with a valid CRC.');
    const c11 = cloneCells(A.snaps[2]); let fl = 0;
    for (let y = 0; y < 8 && fl < 2; y++) for (let x = 0; x < 7 && fl < 2; x++) {
      const a = c11[key(x, y)][1], b = c11[key(x + 1, y)][3];
      if (a !== '?' && a === b) { const v = a === '1' ? '0' : '1'; c11[key(x, y)][1] = v; c11[key(x + 1, y)][3] = v; fl++; }
    }
    add('11_reference_mismatch.txt', 'log', [tag('two edges flipped consistently on both sides; CRC recomputed.'), A.body[0], ...dumpLines(c11, 8, 8, V)].join('\n'), 'Internally consistent but wrong map: only the reference comparison can catch it (4 wrong sides).');
    const B12 = simulateRun({ w: 6, h: 6, goal: [2, 2, 3, 3], seed: 3, version: V });
    add('12_multi_run.txt', 'log', [tag('two runs in one capture (6x6, then 8x8).'), ...B12.body, ...A.body].join('\n'), 'Run selector: two HAL headers in one file.');
    const B13 = simulateRun({ w: 16, h: 16, goal: [7, 7, 8, 8], seed: 19, version: V });
    add('13_full_16x16.txt', 'log', [tag('16x16 full run.'), ...B13.body].join('\n'), 'Largest supported size.');
    add('13_reference_16x16.txt', 'maze', B13.maze, 'Matching reference for 13.');
    add('14_incomplete_dump.txt', 'log', [tag('dump cut off after 7 of 12 cells, no @END.'), 'mm: HAL SYNTHETIC-TEST, team T19, sim, maze 4x3, goal (3,2)-(3,2)', ...dumpLines(B4.truth, 4, 3, V).slice(0, 8)].join('\n'), 'Truncated dump: missing cells and no @END.');
    add('15_reference_o_posts.txt', 'maze', A.maze.split('\n').map((l, i) => l.replace(/\+/g, 'o') + (i % 3 ? '  ' : '')).join('\r\n'), 'Same maze as 01 with “o” posts, CRLF and trailing spaces.');
    add('16_goal_mismatch.goal', 'goal', '6,1,6,1', 'A .goal that disagrees with fixture 01’s header goal (3,3)-(4,4).');
    return F;
  }

  function selfTest() {
    const t0 = now(), res = [];
    let group = '';
    const ok = (name, cond, detail) => res.push({ group, name, pass: !!cond, detail: detail == null ? '' : String(detail) });
    const count = (R, re, sev) => R.issues.filter(i => re.test(i.msg) && (!sev || i.sev === sev)).length;
    const F = buildFixtures(), fx = n => F.find(f => f.name.indexOf(n) === 0).text;
    const nonInfo = R => R.issues.filter(i => i.sev !== 'info').map(i => i.msg).join(' | ');

    group = 'CRC';
    ok('CRC-16/CCITT-FALSE("123456789") = 29B1 (standard check value)', crc16(['123456789']) === 0x29B1, hex4(crc16(['123456789'])));
    ok('No separator between lines, as in mm_common.c', crc16(['1234', '56789']) === 0x29B1);

    group = 'v1 demo log';
    let R = parseLog(legacyDemo());
    ok('The original analyzer’s demo still parses: 4×4, moves 6/4/4', R.ok && R.w === 4 && R.counts.join() === '6,4,4', R.counts.join());
    ok('Its three dumps verify and are phased Explore/Return/Race', R.dumps.length === 3 && R.dumps.every(d => d.valid) && R.dumps.map(d => d.phase).join() === '0,1,2');
    ok('Flagged as synthetic (HAL “DEMO”)', R.synthetic);

    group = '01 complete run';
    R = parseLog(fx('01_complete'));
    const ref8 = parseMaze(fx('01_reference'));
    ok('8×8, goal (3,3)–(4,4) from the HAL header', R.ok && R.w === 8 && R.h === 8 && String(R.goal) === '3,3,4,4', `${R.w}×${R.h} goal ${R.goal}`);
    ok('Three dumps phased Explore/Return/Race by markers', R.dumps.map(d => d.phase).join() === '0,1,2' && R.dumps.every(d => d.phaseBy === 'marker'));
    ok('All dumps pass count and CRC checks', R.dumps.length === 3 && R.dumps.every(d => d.valid));
    ok('All completion markers present and consistent', R.markers.done.every(m => m && m.ok));
    ok('Every move adjacent and inside the maze', R.moves.length > 0 && R.moves.every(m => m.adjacent && m.inBounds), R.moves.length + ' moves');
    ok('No errors or warnings', !nonInfo(R), nonInfo(R));
    ok('Recorded headings match travel direction', !count(R, /recorded heading differs/));
    ok('Reference parses as 8×8', ref8.w === 8 && ref8.h === 8);
    const st01 = snapshotStats(R, R.dumps[2], ref8);
    ok('Race dump: zero wrong known sides vs reference', st01.refCompared && st01.wrong.length === 0, `${st01.wrong.length} wrong / ${st01.sidesKnown} known`);
    ok('No recorded move crosses a reference wall', !referenceChecks(R, ref8).some(i => /crosses a wall/.test(i.msg)));
    const pm = phaseMetrics(R);
    ok('Phase metrics count the same moves as the parser', pm.map(p => p.moves).join() === R.counts.join(), R.counts.join());
    const bfsRef = shortestPath(8, 8, refOpen(ref8), [0, 0], (x, y) => x >= 3 && x <= 4 && y >= 3 && y <= 4);
    ok('Race is never shorter than the reference BFS minimum', bfsRef && R.counts[2] >= bfsRef.length - 1, `race ${R.counts[2]} vs min ${bfsRef ? bfsRef.length - 1 : '—'}`);

    group = '02 dump only';
    R = parseLog(fx('02_dump'));
    ok('Size 4×3 taken from @MAP; goal unknown', R.ok && R.w === 4 && R.h === 3 && R.goal === null);
    ok('Dump verified; no moves', R.dumps.length === 1 && R.dumps[0].valid && R.moves.length === 0);
    ok('Explains missing header and missing moves', count(R, /No HAL start line/) === 1 && count(R, /No “Moved forward/) === 1);

    group = '03 missing phases';
    R = parseLog(fx('03_missing'));
    ok('Explore complete with one verified dump', R.markers.done[0] && R.dumps.length === 1 && R.dumps[0].valid && R.dumps[0].phase === 0);
    ok('Return has 3 moves and no completion; Race absent', R.counts[1] === 3 && !R.markers.done[1] && R.counts[2] === 0 && !R.markers.start[2]);
    ok('Reports Return as incomplete', count(R, /Return has no completion marker/) === 1);

    group = '04 malformed records';
    R = parseLog(fx('04_malformed'));
    ok('Still analyzable (header gives 4×3)', R.ok && R.w === 4 && R.h === 3);
    ok('Two malformed @C lines', count(R, /Malformed @C record/) === 2);
    ok('One duplicate, first record kept', count(R, /Duplicate record/) === 1 && R.dumps[0].duplicates.length === 1);
    ok('One orphan @C and one out-of-range cell', count(R, /outside any @MAP/) === 1 && count(R, /outside the 4×3 dump/) === 1);
    ok('@END without crc and the malformed move are reported', count(R, /@END at line \d+ is malformed/) === 1 && count(R, /Unrecognised move record/) === 1);
    ok('Unsupported @MAP size (w=20) is reported', count(R, /unsupported dimensions/) === 1);
    ok('Dump #1 is not verified', R.dumps[0] && !R.dumps[0].valid && !R.dumps[0].checks.clean);

    group = '05 CRC failure';
    R = parseLog(fx('05_crc'));
    ok('Only dump #2 fails, and only on CRC', R.dumps.length === 3 && R.dumps[0].valid && R.dumps[2].valid && !R.dumps[1].valid && !R.dumps[1].checks.crc && R.dumps[1].checks.complete && R.dumps[1].checks.lineCount);
    ok('CRC mismatch message names both values', count(R, /CRC mismatch — the log says [0-9A-F]{4}, recomputed [0-9A-F]{4}/) === 1);

    group = '06 rectangular, off-centre';
    R = parseLog(fx('06_rect'));
    const ref5 = parseMaze(fx('06_reference'));
    ok('5×3 with goal (4,0)', R.ok && R.w === 5 && R.h === 3 && String(R.goal) === '4,0,4,0');
    ok('Dumps verified, markers consistent', R.dumps.length === 3 && R.dumps.every(d => d.valid) && R.markers.done.every(m => m && m.ok));
    ok('Zero wrong sides vs its reference', snapshotStats(R, R.dumps[2], ref5).wrong.length === 0);
    ok('A 5×3 reference against the 8×8 run is refused', referenceChecks(parseLog(fx('01_complete')), ref5).some(i => i.sev === 'error' && /no wall comparison/.test(i.msg)));
    ok('…and snapshotStats does not compare it', !snapshotStats(parseLog(fx('01_complete')), parseLog(fx('01_complete')).dumps[0], ref5).refCompared);

    group = '07 unknown walls';
    R = parseLog(fx('07_unknown'));
    const st07 = snapshotStats(R, R.dumps[0], ref8);
    ok('96 known sides, 160 unknown', st07.sidesKnown === 96 && st07.sidesUnknown === 160, `${st07.sidesKnown}/${st07.sidesUnknown}`);
    ok('Unknown sides never counted as wrong (0 wrong)', st07.wrong.length === 0);
    ok('One-sided edges reported as info', count(R, /known from one side only/, 'info') === 1);

    group = '08 no moves';
    R = parseLog(fx('08_no_moves'));
    ok('Map only: one verified dump, zero moves', R.ok && R.dumps.length === 1 && R.dumps[0].valid && R.moves.length === 0);

    group = '09 non-adjacent moves';
    R = parseLog(fx('09_nonadj'));
    ok('One non-adjacent and one out-of-maze move reported', count(R, /Non-adjacent move/) === 1 && count(R, /outside the 4×4 maze/) === 1);
    ok('Move flags set: (0,1)→(0,3) not adjacent; (0,4) out of bounds', !R.moves[1].adjacent && !R.moves[2].inBounds);
    ok('Goal marker outside the goal region is flagged', R.markers.done[0] && !R.markers.done[0].ok && count(R, /outside the goal region/) === 1);
    ok('Phase metrics count one route gap', phaseMetrics(R)[0].breaks === 1);

    group = '10 conflicts (valid CRC)';
    R = parseLog(fx('10_shared'));
    ok('CRC passes although the map is contradictory', R.dumps[0].valid);
    ok('One shared-edge conflict at (1,1) East', R.dumps[0].conflicts.length === 1 && R.dumps[0].conflicts[0].x === 1 && R.dumps[0].conflicts[0].d === 1);
    ok('Open perimeter side reported', count(R, /outer perimeter/) === 1);
    ok('Move through a recorded wall reported', count(R, /passes through a side recorded as a wall/) === 1);

    group = '11 reference mismatch';
    R = parseLog(fx('11_reference'));
    const st11 = snapshotStats(R, R.dumps[0], ref8);
    ok('Dump verified and conflict-free', R.dumps[0].valid && R.dumps[0].conflicts.length === 0);
    ok('Exactly 4 wrong known sides vs reference', st11.wrong.length === 4, st11.wrong.length);

    group = '12 multi-run capture';
    const L12 = splitLines(fx('12_multi'));
    R = parseLog(L12);
    ok('Two runs detected; latest (8×8) analyzed by default', R.runs.length === 2 && R.runIndex === 1 && R.w === 8);
    const R0 = parseLog(L12, { run: 0 });
    ok('Run 1 selectable (6×6) with absolute line numbers', R0.w === 6 && R.dumps[0].line > R0.range[1]);

    group = '13 16×16';
    const t13 = now();
    R = parseLog(fx('13_full'));
    const ms13 = now() - t13;
    ok('16×16 parses with three verified dumps', R.ok && R.w === 16 && R.dumps.length === 3 && R.dumps.every(d => d.valid), `${R.moves.length} moves, ${ms13.toFixed(1)} ms`);
    ok('Zero wrong sides vs the 16×16 reference', snapshotStats(R, R.dumps[2], parseMaze(fx('13_reference'))).wrong.length === 0);

    group = '14 incomplete dump';
    R = parseLog(fx('14_incomplete'));
    ok('Dump unterminated, 5 cells missing, unverified', R.dumps[0] && !R.dumps[0].terminated && R.dumps[0].missing.length === 5 && !R.dumps[0].valid);
    ok('Truncation reported', count(R, /never reached @END/) === 1);

    group = '15 reference variants';
    const o = parseMaze(fx('15_reference'));
    ok('“o” posts, CRLF and trailing spaces read identically', JSON.stringify(o.cells) === JSON.stringify(ref8.cells));
    let threw = false;
    try { parseMaze('+--+---+\n|      |\n+--+---+'); } catch (e) { threw = true; }
    ok('A malformed maze is rejected with an error', threw);

    group = '16 goal file';
    ok('.goal disagreeing with the header goal is reported', referenceChecks(parseLog(fx('01_complete')), null, parseGoalFile(fx('16_goal'))).some(i => /Goal mismatch/.test(i.msg)));

    group = 'Demo';
    const demo = makeDemo();
    R = parseLog(demo.log);
    const dref = parseMaze(demo.maze);
    ok('Demo is flagged synthetic', R.synthetic);
    ok('Injected misread → 1 conflict in dump #1', R.dumps[0].conflicts.length === 1);
    ok('…a mismatch vs the demo reference', snapshotStats(R, R.dumps[0], dref).wrong.length === 1);
    ok('…and a corrected side in dump #2', R.deltas[1] && R.deltas[1].changed.length === 1);
    ok('Demo race matches the reference BFS minimum', (() => { const b = shortestPath(8, 8, refOpen(dref), [0, 0], (x, y) => x >= 5 && x <= 6 && y >= 5 && y <= 6); return b && b.length - 1 <= R.counts[2]; })());

    group = 'Performance';
    const lines = [];
    const B = simulateRun({ w: 16, h: 16, goal: [7, 7, 8, 8], seed: 4, version: 'SYNTHETIC-TEST', loops: 0.2 });
    for (const l of B.body) { lines.push(l); for (let k = 0; k < 8; k++) lines.push('Flood fill distances updated'); }
    const walk = ['mm: HAL SYNTHETIC-TEST, team T19, sim, maze 16x16, goal (7,7)-(8,8)'], rnd = mulberry32(99);
    let wx = 0, wy = 0;
    for (let i = 0; i < 5000; i++) { const ds = [0, 1, 2, 3].filter(d => B.truth[key(wx, wy)][d] === '0'); const d = ds[Math.floor(rnd() * ds.length)]; wx += DIRS[d][0]; wy += DIRS[d][1]; walk.push(`Moved forward to (${wx},${wy}), heading=${d}`); }
    const t1 = now(); const RL = parseLog(lines); phaseMetrics(RL); const t2 = now(); const RW = parseLog(walk); phaseMetrics(RW); const t3 = now();
    ok(`${lines.length.toLocaleString('en-US')}-line 16×16 log parsed`, RL.ok && RL.dumps.every(d => d.valid), `${(t2 - t1).toFixed(1)} ms`);
    ok('5,000-move log parsed; every move adjacent', RW.moves.length === 5000 && RW.moves.every(m => m.adjacent), `${(t3 - t2).toFixed(1)} ms`);
    return { results: res, ms: now() - t0, fixtures: F };
  }

export {
    DIRS, DIR_NAMES, DIR_SHORT, PHASES, DONE_LABEL, START_LABEL, MAX_SIZE, key, opp, word, hex4, crc16, splitLines,
    findRuns, parseLog, compareDumps, edgesOf, edgeState, edgeDelta, refSide, snapshotStats, shortestPath, knownOpen, refOpen,
    phaseStart, phaseMetrics, referenceChecks, parseMaze, looksLikeMaze, looksLikeGoal, parseGoalFile, mazeToAscii, dumpLines,
    simulateRun, makeDemo, legacyDemo, buildFixtures, selfTest
};
