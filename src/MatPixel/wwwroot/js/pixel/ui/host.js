/* The app around the editor (MatPixel Desktop), as docs/HOST.md describes it. In a browser there is none: app.host is null then. */
import { later } from './dom.js';

const HEAD = { 'X-MatPixel': '1' };

/** A request; an answer that is not good becomes an Error with the code of the app: gone, away, denied, changed (with `file`), unreadable, failed. */
async function ask(path, { method = 'GET', json, body, headers } = {}) {
  let answer;
  try {
    answer = await fetch(`/host/${path}`, { method, body: json === undefined ? body : JSON.stringify(json), headers: { ...HEAD, ...(json === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } });
  } catch { throw new Error('failed'); }
  if (answer.ok) { return answer; }
  const told = await answer.json().catch(() => ({}));
  throw Object.assign(new Error(told.error || 'failed'), { file: told.file });
}
const json = async (path, options) => { const answer = await ask(path, options); return answer.status === 204 ? null : answer.json(); };
const post = (path, value) => json(path, { method: 'POST', json: value ?? {} });

export class Host {
  constructor(app, { name, os, reads = [], writes = [] }) {
    Object.assign(this, { app, name, os, reads, writes });
    this.tell = later(250, () => this.state());
    this.told = '';
    app.on('pictures document busy saving files', this.tell);
  }

  /** Files of the app as files of the page. source: where they come from, asPng: what the browser does when it cannot read them. */
  async load(files) {
    return Promise.all(files.map(async f => {
      const answer = await ask(`files/${f.id}`), stamp = answer.headers.get('X-Stamp') || f.stamp, file = new File([await answer.blob()], f.name);
      file.source = { kind: 'host', id: f.id, name: f.name, stamp };
      const ending = f.name.split('.').pop().toLowerCase();
      if (this.reads.includes(ending)) { file.asPng = async () => (await ask(`files/${f.id}/picture`)).blob(); }
      return file;
    }));
  }

  async open(asLayer) { return this.load(await post('open', { asLayer })); }
  /** { id, name, stamp } of the place somebody chose, or null. */
  saveAs(name, type) { return post('save-as', { name, type }); }
  async write(file, blob, { force = false } = {}) { return json(`files/${file.id}`, { method: 'PUT', body: blob, headers: { 'X-Stamp': force ? '*' : file.stamp } }); }
  preview(file, png) { return ask(`files/${file.id}/preview`, { method: 'PUT', body: png }); }
  async encode(png, type, quality) { return (await ask(`encode?type=${type}&quality=${Math.round(quality * 100)}`, { method: 'POST', body: png })).blob(); }
  async clipboard() { const answer = await ask('clipboard'); return answer.status === 204 ? null : answer.blob(); }
  setClipboard(png) { return ask('clipboard', { method: 'PUT', body: png }); }
  fonts() { return json('fonts'); }
  show(page) { return post('show', { page }); }

  state() {
    const { app } = this, files = app.pictures.filter(p => p.file?.kind === 'host').map(p => ({ id: p.file.id, stamp: p.file.stamp }));
    const now = { name: app.picture?.name ?? '', pictures: app.pictures.length, unsaved: app.pictures.filter(p => app.isUnsaved(p)).length, busy: app.busy > 0, files }, text = JSON.stringify(now);
    if (this.told === text) { return; }
    this.told = text;
    post('state', now).catch(e => { this.told = ''; console.warn('host', e); });
  }

  /** What the app tells the page. on: { open(files), new(), paste(), changed(file), theme(name), close() }. */
  listen(on) {
    const events = new EventSource('/host/events');
    // files and pictures come one after the other; everything else runs at once: "close" must not wait for a question somebody has not answered yet
    let last = Promise.resolve();
    for (const [name, run] of Object.entries(on)) {
      const go = data => Promise.resolve().then(() => run(JSON.parse(data || '{}'))).catch(error => console.warn('host', name, error));
      // "open" is also what the connection itself calls out, without data
      events.addEventListener(name, ({ data }) => { if (typeof data !== 'string') { return; } if (name === 'open' || name === 'paste') { last = last.then(() => go(data)); } else { go(data); } });
    }
  }

  closed() { return post('closed'); }
}
