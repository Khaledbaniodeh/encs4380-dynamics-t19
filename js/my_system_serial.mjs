// Browser transport only. Python owns calibration, RPM and model calculations.
export class LineBuffer {
  constructor(onLine, onInvalid = () => {}) {
    this.pending = ''; this.onLine = onLine; this.onInvalid = onInvalid;
    this.discarding = false;
  }
  push(text) {
    for (const char of text) {
      if (char === '\n' || char === '\r') {
        if (!this.discarding && this.pending.trim()) this.onLine(this.pending.trim());
        this.pending = ''; this.discarding = false;
      } else if (!this.discarding) {
        this.pending += char;
        if (this.pending.length > 4096) {
          this.pending = ''; this.discarding = true; this.onInvalid('Serial line exceeded 4096 characters.');
        }
      }
    }
  }
}

export function parseReading(line) {
  const parts = line.split(',');
  if (![3, 4].includes(parts.length) || parts.some(p => !p.trim())) return null;
  const values = parts.map(Number);
  const [time, pwm, count] = values;
  if (!values.every(Number.isFinite) || !Number.isSafeInteger(time) || time < 0 ||
      !Number.isSafeInteger(count) || count < 0 || pwm < 0 || pwm > 100) return null;
  return [time, pwm, count]; // Never trust legacy RPM when the profile changes.
}

export class MotorConnection {
  constructor(serial, { onLine, onDisconnect, onInvalid }) {
    this.serial = serial; this.onLine = onLine;
    this.onDisconnect = onDisconnect; this.onInvalid = onInvalid || (() => {});
    this.port = null; this.writer = null; this.reader = null;
    this.readTask = null; this.closing = false; this.queue = Promise.resolve();
  }
  async connect() {
    if (this.port) throw Error('A device is already connected.');
    // requestPort stays directly inside the user's Connect click.
    const port = await this.serial.requestPort();
    await port.open({ baudRate: 115200 });
    this.port = port; this.closing = false;
    this.writer = port.writable.getWriter();
    this.reader = port.readable.getReader();
    this.readTask = this.readLoop();
  }
  async readLoop() {
    const decoder = new TextDecoder();
    const lines = new LineBuffer(this.onLine, this.onInvalid);
    try {
      while (!this.closing) {
        const { value, done } = await this.reader.read();
        if (done) break;
        lines.push(decoder.decode(value, { stream: true }));
      }
    } catch (error) {
      if (!this.closing) this.onInvalid('Serial read failed: ' + error.message);
    } finally {
      if (!this.closing) this.onDisconnect();
    }
  }
  send(command) {
    if (!this.writer) return Promise.reject(Error('Arduino is disconnected.'));
    if (!/^(?:[scxhma?]|p\d{1,3}|d\d{4,5}|l\d{1,3}|[nrki]\d{1,8}(?:\.\d{1,6})?)$/.test(command))
      return Promise.reject(Error('Invalid motor command.'));
    const writer = this.writer;
    const write = this.queue.catch(() => {}).then(() => writer.write(new TextEncoder().encode(command + '\n')));
    this.queue = write;
    return write;
  }
  async close() {
    this.closing = true;
    // Best effort. The firmware has an independent 3-second heartbeat timeout.
    try { if (this.writer) await this.send('x'); } catch (_) { /* cable may be gone */ }
    try { if (this.reader) await this.reader.cancel(); } catch (_) {}
    try { if (this.readTask) await this.readTask; } catch (_) {}
    try { if (this.reader) this.reader.releaseLock(); } catch (_) {}
    try { if (this.writer) this.writer.releaseLock(); } catch (_) {}
    try { if (this.port) await this.port.close(); } catch (_) {}
    this.port = this.writer = this.reader = this.readTask = null;
  }
}

