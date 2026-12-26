export function parseLine(line) {
  const [tag, ...fields] = line.split(',');
  const integer = (s, lo, hi) => /^-?\d+$/.test(s ?? '') && Number(s) >= lo && Number(s) <= hi;
  const id = s => integer(s, 1, 2147483647);
  const u32 = s => integer(s, 0, 4294967295);
  const ticks = s => integer(s, -2147483648, 2147483647);
  const byte = s => integer(s, 0, 255);
  const flag = s => /^[01]$/.test(s ?? '');
  const token = s => /^[A-Za-z-]{1,24}$/.test(s ?? '');
  const shapes = {
    H: [id, s => s === 'WALLE', s => s === '1', flag, flag],
    A: [id, token, byte, byte], X: [s => integer(s, 0, 2147483647), token],
    T: [u32, u32, ticks, ticks, ticks, ticks, u32, u32, byte, byte, s => integer(s, 0, 5000)],
    W: [id, s => integer(s, 1, 3), s => integer(s, 0, 15), s => integer(s, 0, 3000000)],
    E: [s => integer(s, 0, 3000000), s => integer(s, 0, 15)],
    Z: [id, s => integer(s, 0, 4096), u32],
    R: [id, token, u32, ticks, ticks, ticks, ticks],
  };
  const checks = shapes[tag];
  // Newer sketches also report their highest PWM.
  if (tag === 'H' && fields.length === 6) checks.push(s => integer(s, 1, 255));
  if (!Array.isArray(checks) || fields.length !== checks.length || !checks.every((check, i) => check(fields[i]))) return null;
  return { tag, fields: fields.map(s => /^-?\d+$/.test(s) ? Number(s) : s) };
}

export class LabSerial {
  constructor(serial, {onFrame, onLoss}) {
    this.serial = serial;
    this.onFrame = onFrame;
    this.onLoss = onLoss;
    this.nextId = 1;
    this.pending = new Map();
    this.closing = false;
    this.verified = false;
  }
  async open() {
    this.port = await this.serial.requestPort();
    await this.port.open({ baudRate: 115200 });
    this.reader = this.port.readable.getReader();
    this.writer = this.port.writable.getWriter();
    this.task = this.read();
    // Some USB bridges reset the ESP32 when the port opens.
    let frame;
    for (let retry = 0; retry < 3; retry++) {
      try { frame = await this.request('HELLO'); break; }
      catch (error) { if (this.closing || retry === 2) throw error; }
    }
    this.verified = true;
    this.heart = setInterval(() => {
      if (this.verified && !this.closing) this.notify('PING').catch(() => this.fail('Serial heartbeat failed.'));
    }, 200);
    return { ready: !!frame[3], distance: !!frame[4], maxPwm: frame[5] ?? 180 };
  }
  async read() {
    const decoder = new TextDecoder();
    let buffer = '', discard = false;
    try {
      while (!this.closing) {
        const {value, done} = await this.reader.read();
        if (done) break;
        for (const char of decoder.decode(value, {stream: true})) {
          if (char === '\n') {
            if (!discard) this.receive(buffer.trim());
            buffer = '';
            discard = false;
          } else if (!discard) {
            buffer += char;
            if (buffer.length > 240) { buffer = ''; discard = true; }
          }
        }
      }
    } catch (error) {
      if (!this.closing) this.fail(error.message);
    } finally {
      if (!this.closing) this.fail('USB connection lost.');
    }
  }
  receive(line) {
    const frame = parseLine(line);
    if (!frame) return;
    const {tag, fields} = frame;
    if (['H', 'A', 'X'].includes(tag)) {
      const request = this.pending.get(fields[0]);
      if (request && (tag === 'X' || (tag === 'H' && request.command === 'HELLO') ||
          (tag === 'A' && fields[1] === request.command))) {
        this.pending.delete(fields[0]);
        clearTimeout(request.timer);
        if (tag === 'X') request.reject(Error('Device rejected command · ' + fields[1]));
        else request.resolve(fields);
      } else if (tag === 'X' && this.verified) this.onFrame(frame);
    } else if (this.verified) this.onFrame(frame);
  }
  write(command, id, args) {
    if (!this.writer || this.closing || !/^[A-Z]{3,8}$/.test(command) ||
        !args.every(Number.isSafeInteger)) return Promise.reject(Error('Invalid or disconnected serial command.'));
    // Web Streams preserve write order; refuse a backed-up queue before it holds stale motor commands.
    if (this.writer.desiredSize <= 0 && command !== 'STOP') return Promise.reject(Error('USB send queue is stalled.'));
    return this.writer.write(new TextEncoder().encode([command, id, ...args].join(' ') + '\n'));
  }
  notify(command) { return this.write(command, this.nextId++, []); }
  request(command, ...args) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error(command === 'HELLO' ? 'WALL.E protocol v1 device did not identify itself.' : 'No acknowledgement for ' + command));
      }, command === 'HELLO' ? 1100 : 600);
      this.pending.set(id, {command, resolve, reject, timer});
      this.write(command, id, args).catch(error => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }
  fail(reason) {
    if (this.closing) return;
    this.close().catch(() => {});
    this.onLoss(reason);
  }
  async close() {
    if (this.closing) return;
    if (this.verified) this.notify('STOP').catch(() => {});
    this.closing = true;
    this.verified = false;
    clearInterval(this.heart);
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(Error('Disconnected.'));
    }
    this.pending.clear();
    if (this.reader) await this.reader.cancel().catch(() => {});
    await this.task;
    this.reader?.releaseLock();
    this.writer?.releaseLock();
    await this.port?.close().catch(() => {});
  }
}
