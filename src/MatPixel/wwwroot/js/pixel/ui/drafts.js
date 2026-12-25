/* The open pictures live in the browser (IndexedDB): a reload, a crash or a closed window loses nothing. Kept is what is shown, not the history.
   pictures  { id, name, width, height, active, layers: [{ …, tiles: [[key, colour | null, name of the tile | null]] }], view, exported, small, order }
   tiles     "<picture>/<number>" → the packed bytes of a snapshot. A snapshot never changes, so each one is written once.
   Two windows of the editor do not get into each other's way: a picture belongs to one of them (claims.js), another one leaves it alone. */
import { pack } from '../core/io.js';
import { History } from '../core/history.js';
import { Snapshot } from '../core/snapshot.js';
import { snapshots } from '../core/document.js';
import { tileRect } from '../core/tiles.js';
import { isMode } from '../core/blend.js';
import { newId } from './app.js';
import { Claims } from './claims.js';
import { later } from './dom.js';
import { t } from './texts.js';

const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const finished = tx => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('aborted')); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const tilesOf = id => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);

async function openStore() {
  const request = indexedDB.open('matpixel', 1);
  request.onupgradeneeded = () => { request.result.createObjectStore('pictures', { keyPath: 'id' }); request.result.createObjectStore('tiles'); };
  return done(request);
}

export class Drafts {
  constructor(app) {
    this.app = app;
    this.db = null;
    this.claims = new Claims();
    this.kept = new Map();     // picture → { release, names: Map(name of a tile → snapshot), next, timer }
    this.running = Promise.resolve();
    this.open = 0;             // pictures with something that is not written yet
    app.on('changed', () => this.soon(app.picture));
    app.on('closed', picture => this.remove(picture));
    document.addEventListener('visibilitychange', () => { if (document.hidden) { for (const k of this.kept.values()) { if (k.dirty) { k.save.now(); } } } });
    window.addEventListener('beforeunload', e => { if ([...this.kept.values()].some(k => k.dirty) || (!this.db && app.pictures.length)) { e.preventDefault(); } });
  }

  state(name) { if (this.app.saving !== name) { this.app.saving = name; this.app.emit('saving'); } }

  /** Opens the storage and the pictures that were open the last time. */
  async start() {
    try { this.db = await openStore(); } catch (e) { console.warn('drafts', e); this.state('off'); return; }
    const records = (await done(this.db.transaction('pictures').objectStore('pictures').getAll())).sort((a, b) => a.order - b.order);
    let last = null;
    const releases = await Promise.all(records.map(r => this.claim(r.id)));
    for (const [i, record] of records.entries()) {
      const release = releases[i];
      if (!release) { continue; }
      try {
        const picture = await this.read(record, release);
        this.app.pictures.push(picture);
        if (!last || record.shown > last.shown) { last = { picture, shown: record.shown }; }
      } catch (e) { console.warn('drafts', record.id, e); release(); }
    }
    if (last && !this.app.picture) { await this.app.select(last.picture); this.state('saved'); }
  }

  claim(id) { return this.claims.take(id, () => this.lost(id)); }

  /** Another window took a picture because this one was asleep: here it goes on as a picture of its own. */
  lost(id) {
    const picture = [...this.kept.keys()].find(p => p.id === id);
    if (!picture) { return; }
    const entry = this.kept.get(picture);
    entry.save.cancel();
    for (const s of entry.names.values()) { s.stored = null; }
    this.kept.delete(picture);
    picture.id = newId();
    this.soon(picture);
  }

  async read(record, release) {
    const store = this.db.transaction('tiles').objectStore('tiles');
    const [keys, values] = await Promise.all([done(store.getAllKeys(tilesOf(record.id))), done(store.getAll(tilesOf(record.id)))]);
    const { width, height } = record, bytes = new Map(keys.map((k, i) => [k, values[i]])), names = new Map();
    const layers = record.layers.map(l => ({
      id: l.id, name: String(l.name), visible: !!l.visible, opacity: Math.max(0, Math.min(1, Number(l.opacity))), blend: isMode(l.blend) ? l.blend : 'normal',
      tiles: new Map(l.tiles.map(([key, colour, name]) => {
        const r = tileRect(key, width, height);
        if (name === null) { return [key, Snapshot.solid(r.w, r.h, colour)]; }
        if (!names.has(name)) {
          if (!bytes.has(name)) { throw new Error(`tile ${name}`); }
          const s = new Snapshot(r.w, r.h);
          s.packed = { bytes: bytes.get(name), against: null };
          s.stored = name;
          names.set(name, s);
        }
        return [key, names.get(name)];
      }))
    }));
    const picture = { id: record.id, name: record.name, view: record.view, exported: record.exported ? 0 : -1, small: record.small, history: new History({ width, height, layers, active: record.active }, { text: t('Js.Step.Kept'), icon: 'history' }) };
    this.kept.set(picture, this.entry(picture, release, names));
    return picture;
  }

  entry(picture, release, names = new Map()) {
    const next = Math.max(0, ...[...names.keys()].map(n => Number(n.split('/')[1]) + 1));
    return { release, names, next, dirty: false, save: later(900, () => { this.running = this.running.then(() => this.write(picture)); return this.running; }) };
  }

  soon(picture) {
    if (!picture || !this.db) { return; }
    if (!this.kept.has(picture)) {
      const entry = this.entry(picture, null);
      this.kept.set(picture, entry);
      this.claim(picture.id).then(release => { if (picture.closed) { release?.(); } else { entry.release = release; } });
    }
    const entry = this.kept.get(picture);
    entry.dirty = true;
    this.state('saving');
    entry.save();
  }

  async write(picture) {
    const entry = this.kept.get(picture), { db, app } = this;
    const over = () => picture.closed || this.kept.get(picture) !== entry;
    if (!entry || over()) { return; }
    entry.dirty = false;
    const { doc, revision } = picture.history;
    try {
      const used = new Set();
      for (const s of new Set(snapshots(doc))) {
        // pixels that are still on their way from the graphics card come by themselves; asking for them now would stop a stroke
        while (s.pending && !over()) { await wait(30); }
        if (over()) { return; }
        if (s.solid !== null) { continue; }
        if (!s.stored) {
          const bytes = await pack(await s.read());
          if (over()) { return; }
          const name = `${picture.id}/${entry.next++}`;
          const tx = db.transaction('tiles', 'readwrite');
          tx.objectStore('tiles').put(bytes, name);
          await finished(tx);
          if (over()) { return; }
          s.stored = name;
          entry.names.set(name, s);
        }
        used.add(s.stored);
      }
      if (over()) { return; }
      const tx = db.transaction(['pictures', 'tiles'], 'readwrite');
      tx.objectStore('pictures').put({
        id: picture.id, name: picture.name, width: doc.width, height: doc.height, active: doc.active, order: app.pictures.indexOf(picture), shown: Date.now(),
        view: picture.fitted ? null : app.picture === picture ? app.engine.view : picture.view, exported: picture.exported === revision, small: picture.small,
        layers: doc.layers.map(l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, tiles: [...l.tiles].map(([key, s]) => [key, s.solid, s.solid === null ? s.stored : null]) }))
      });
      // what only the history has goes; it is written again if somebody goes back to it
      const gone = [...entry.names].filter(([name]) => !used.has(name));
      for (const [name] of gone) { tx.objectStore('tiles').delete(name); }
      await finished(tx);
      for (const [name, s] of gone) { s.stored = null; entry.names.delete(name); }
      if (![...this.kept.values()].some(k => k.dirty)) { this.state('saved'); }
    } catch (e) {
      console.warn('drafts', e);
      entry.dirty = true;
      if (!picture.closed) { this.state('failed'); }
    }
  }

  async remove(picture) {
    const entry = this.kept.get(picture);
    if (!entry) { return; }
    entry.save.cancel();
    entry.dirty = false;
    this.kept.delete(picture);
    await this.running;
    try {
      const tx = this.db.transaction(['pictures', 'tiles'], 'readwrite');
      tx.objectStore('pictures').delete(picture.id);
      tx.objectStore('tiles').delete(tilesOf(picture.id));
      await finished(tx);
    } catch (e) { console.warn('drafts', e); }
    entry.release?.();
  }
}
