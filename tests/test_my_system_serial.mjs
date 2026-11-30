import test from 'node:test';
import assert from 'node:assert/strict';
import { LineBuffer, MotorConnection, parseReading } from '../js/my_system_serial.mjs';

test('fragmented CR/LF lines survive USB chunk boundaries', () => {
  const lines = [];
  const b = new LineBuffer(line => lines.push(line));
  b.push('20,0,'); b.push('0\r\n40,39.22,8\n# FI'); b.push('NISHED\r');
  assert.deepEqual(lines, ['20,0,0', '40,39.22,8', '# FINISHED']);
});
test('oversized line is discarded, next clean line is retained', () => {
  const lines = [], errors = [];
  const b = new LineBuffer(line => lines.push(line), error => errors.push(error));
  b.push('a'.repeat(5000) + '\n20,0,0\n');
  assert.deepEqual(lines, ['20,0,0']); assert.equal(errors.length, 1);
});
test('only valid raw measurement fields are accepted', () => {
  assert.deepEqual(parseReading('20,39.22,8,9999'), [20, 39.22, 8]);
  assert.deepEqual(parseReading('0,0,0'), [0, 0, 0]);
  for (const line of ['20,,8', '-1,0,0', '20,101,8', '20,39,-2', '20.5,39,2', '20,39,2.5', '��garbage', '20,NaN,4'])
    assert.equal(parseReading(line), null, line);
});
function fakeDevice() {
  const writes = [], received = [], problems = [];
  let input, disconnected = 0;
  const port = {
    readable: new ReadableStream({ start(c) { input = c; } }),
    writable: new WritableStream({ write(bytes) { writes.push(new TextDecoder().decode(bytes)); } }),
    async open(options) { assert.equal(options.baudRate, 115200); },
    async close() { port.closed = true; }
  };
  const device = new MotorConnection({ async requestPort() { return port; } }, {
    onLine: line => received.push(line), onDisconnect: () => disconnected++, onInvalid: e => problems.push(e)
  });
  return { device, port, writes, received, problems, push: text => input.enqueue(new TextEncoder().encode(text)), end: () => input.close(), disconnected: () => disconnected };
}
test('connection never starts motor and serial commands stay ordered', async () => {
  const f = fakeDevice(); await f.device.connect();
  assert.deepEqual(f.writes, []);
  await Promise.all([f.device.send('p100'), f.device.send('d1000'), f.device.send('c')]);
  assert.deepEqual(f.writes, ['p100\n', 'd1000\n', 'c\n']);
  f.push('# READY MOTOR_'); f.push('LAB_V2\n0,0,0\n');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(f.received, ['# READY MOTOR_LAB_V2', '0,0,0']);
  await f.device.close(); assert.equal(f.writes.at(-1), 'x\n'); assert.equal(f.port.closed, true);
  assert.equal(f.disconnected(), 0);
});
test('unexpected stream closure is reported, then explicit cleanup releases locks', async () => {
  const f = fakeDevice(); await f.device.connect(); f.end();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(f.disconnected(), 1); await f.device.close();
  assert.equal(f.port.readable.locked, false); assert.equal(f.port.writable.locked, false);
});
test('unrecognized or injected commands are never written', async () => {
  const f = fakeDevice(); await f.device.connect();
  for (const cmd of ['p100\ns', 'anything', 'd-1', 's\nx']) await assert.rejects(f.device.send(cmd));
  assert.deepEqual(f.writes, []); await f.device.close();
});
