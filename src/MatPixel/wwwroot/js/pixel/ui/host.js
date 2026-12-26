/* The app around the editor (MatPixel Desktop), as docs/HOST.md describes it. In a browser there is none: app.host is null then. */
import { later } from './dom.js';

export class Host {
  constructor(app, service, { name, os, reads = [], writes = [], native = [] }) {
    Object.assign(this, { app, service, name, os, reads, writes, native });
    this.tell = later(250, () => this.state());
    this.told = '';
    app.on('pictures document busy saving files', this.tell);
  }

  /** Does the app draw this part of the window itself? (native.js) */
  draws(part) { return this.native.includes(part); }

  /** The dialog of the system: files, as places.js loads them. */
  async open(asLayer) { return this.load(await this.service.post('open', { asLayer })); }
  load(files) { return this.app.places.load(files, this.reads); }
  /** { id, name, stamp } of the place somebody chose, or null. */
  saveAs(name, type) { return this.service.post('save-as', { name, type }); }
  // with the part "dialogs" the app asks where with a dialog of its own, its places and this computer in one
  async browse({ asLayer, place }) { return this.load(await this.service.post('dialogs/open', { asLayer, place })); }
  saveTo(name, { only = null, computer = true } = {}) { return this.service.post('dialogs/save-as', { name, links: !!only, computer }); }
  share(file) { return this.service.post('dialogs/link', { id: file.id }); }
  async encode(png, type, quality) { return (await this.service.ask(`encode?type=${type}&quality=${Math.round(quality * 100)}`, { method: 'POST', body: png })).blob(); }
  async clipboard() { const answer = await this.service.ask('clipboard'); return answer.status === 204 ? null : answer.blob(); }
  setClipboard(png) { return this.service.ask('clipboard', { method: 'PUT', body: png }); }
  fonts() { return this.service.json('fonts'); }
  show(page) { return this.service.post('show', { page }); }

  state() {
    const { app } = this, files = app.pictures.filter(p => p.file?.kind === 'host').map(p => ({ id: p.file.id, stamp: p.file.stamp }));
    const now = { name: app.picture?.name ?? '', pictures: app.pictures.length, unsaved: app.pictures.filter(p => app.isUnsaved(p)).length, busy: app.busy > 0, files }, text = JSON.stringify(now);
    if (this.told === text) { return; }
    this.told = text;
    this.service.post('state', now).catch(e => { this.told = ''; console.warn('host', e); });
  }

  /** What the app tells the page. on: { open(files), new(), paste(), changed(file), theme(name), places(), browse(place), settings(value), run(id), picture(id, close), close() }. */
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

  closed() { return this.service.post('closed'); }
}
