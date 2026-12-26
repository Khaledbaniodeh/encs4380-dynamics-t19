// Keeps the measurements in this browser (IndexedDB), so a reload loses nothing. Nothing is sent anywhere.
import { emptyHistory, KINDS } from './data.mjs?v=10';

export const CHUNK = 500;
const NAME = 'walle-m4', LOCK = 'walle-m4-writer';
const finished = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error ?? Error('Storage failed.')); });
const answer = request => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(Error('Storage did not answer.')), ms))]);

async function openDb() {
  if (!globalThis.indexedDB) throw Error('No storage in this browser.');
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => { for (const name of ['rows', 'files', 'meta']) request.result.createObjectStore(name); };
  return within(answer(request), 3000);
}
async function readAll(db) {
  const tx = db.transaction(['rows', 'files', 'meta']), history = emptyHistory(), first = {}, last = {}, view = {};
  const both = name => { const store = tx.objectStore(name); return Promise.all([answer(store.getAllKeys()), answer(store.getAll())]); };
  const [[keys, chunks], [, files], [names, values]] = await Promise.all([both('rows'), both('files'), both('meta')]);
  keys.forEach(([kind, n], i) => { if (!history[kind]) return; first[kind] ??= n; last[kind] = n; for (const row of chunks[i]) history[kind].push(row); });
  return { history, files: files.sort((a, b) => a.id - b.id), view: values[names.indexOf('view')] ?? view, first };
}
// For the report page, which only reads.
export async function loadSaved() { const db = await openDb(); try { return await within(readAll(db), 5000); } finally { db.close(); } }

export class Keeper {
  constructor({ onState }) { Object.assign(this, { onState, db: null, first: {}, kept: {}, dirty: new Set(), timer: null, ready: false }); }
  // Only one tab writes. A second tab can read and export, but it would overwrite the first one.
  async open() {
    this.db = await openDb();
    this.db.onversionchange = () => this.db.close();
    const saved = await within(readAll(this.db), 5000);
    this.first = saved.first; for (const k of KINDS) { this.first[k] ??= 0; this.kept[k] = saved.history[k].length; }
    this.history = saved.history;
    this.ready = await this.lock(); this.onState(this.ready ? 'on' : 'other-tab');
    return saved;
  }
  lock() {
    if (!navigator.locks) return Promise.resolve(true);
    return new Promise(done => {
      const wait = new AbortController(), timer = setTimeout(() => wait.abort(), 1500);
      navigator.locks.request(LOCK, { signal: wait.signal }, () => { clearTimeout(timer); done(true); return new Promise(() => {}); }).catch(() => done(false));
    });
  }
  mark(kind, rewrite = false) {
    if (!this.ready) return;
    if (rewrite) this.kept[kind] = 0;
    this.dirty.add(kind); this.timer ??= setTimeout(() => this.flush(), 1200);
  }
  // Call after the oldest full chunk was cut from the front of a long list.
  dropped(kind) { if (!this.ready) return; this.gone = [...this.gone ?? [], [kind, this.first[kind]]]; this.first[kind]++; this.kept[kind] = Math.max(0, this.kept[kind] - CHUNK); this.mark(kind); }
  async flush() {
    clearTimeout(this.timer); this.timer = null;
    if (!this.ready || !this.dirty.size) return;
    const kinds = [...this.dirty], gone = this.gone ?? []; this.dirty.clear(); this.gone = [];
    try {
      const tx = this.db.transaction('rows', 'readwrite'), store = tx.objectStore('rows'), end = finished(tx);
      for (const key of gone) store.delete(key);
      for (const kind of kinds) {
        const rows = this.history[kind], base = this.first[kind];
        if (rows.length < this.kept[kind] || !this.kept[kind]) { store.delete(IDBKeyRange.bound([kind, 0], [kind, Infinity])); this.kept[kind] = 0; }
        for (let n = Math.floor(this.kept[kind] / CHUNK); n * CHUNK < rows.length; n++) store.put(rows.slice(n * CHUNK, (n + 1) * CHUNK), [kind, base + n]);
        this.kept[kind] = rows.length;
      }
      await end; this.onState('saved');
    } catch (error) { this.fail(error); }
  }
  async put(name, key, value) {
    if (!this.ready) return;
    try { const tx = this.db.transaction(name, 'readwrite'), end = finished(tx); value === undefined ? tx.objectStore(name).delete(key) : tx.objectStore(name).put(value, key); await end; this.onState('saved'); } catch (error) { this.fail(error); }
  }
  fail(error) { this.ready = false; this.onState(error?.name === 'QuotaExceededError' ? 'full' : 'failed'); }
  async wipe() { const tx = this.db.transaction(['rows', 'files', 'meta'], 'readwrite'), end = finished(tx); for (const name of ['rows', 'files', 'meta']) tx.objectStore(name).clear(); await end; for (const k of KINDS) { this.first[k] = 0; this.kept[k] = 0; } this.dirty.clear(); this.gone = []; }
}
