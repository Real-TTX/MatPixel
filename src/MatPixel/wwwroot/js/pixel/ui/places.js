/* The places a picture can come from and go to besides this computer (docs/HOST.md): My pictures on the server, the Drive of MatCloud, the photos of MatPhoto. In the program they are its
   connections, in the browser the server is the only one, for somebody who is signed in. Emits "places" when they changed. */
import { t } from './texts.js';

const text = (value, most = 200) => (typeof value === 'string' ? value.slice(0, most) : '');
const web = url => { try { return ['http:', 'https:'].includes(new URL(url, location).protocol) ? url : null; } catch { return null; } };

/** What a file knows of its place, or null. */
export const cleanPlace = p => (p && typeof p.id === 'string' ? { id: p.id, kind: text(p.kind, 20), name: text(p.name), page: web(text(p.page, 2000) || null) } : null);
/** The photo of another app that wants a finished copy back (docs/EDIT.md), or null. name: of the file it was. */
export const cleanEdit = (e, name = '') => (e && typeof e.id === 'string' && e.id ? {
  id: e.id, app: text(e.app, 60) || 'MatPhoto', title: text(e.title), place: text(e.place), saves: ['jpg', 'png'].filter(s => e.saves?.includes?.(s)), url: web(text(e.url, 2000) || null), name: text(e.name || name)
} : null);

/** A file somebody else keeps, for which only a request can write. */
export const isKept = file => file?.kind === 'host' || file?.kind === 'web';

export class Places {
  constructor(app, service, kind) {
    Object.assign(this, { app, service, kind });    // kind: 'host' or 'web', of the files that come from here
    this.list = [];
    this.links = new Set();    // the places whose pictures can get a link
  }

  async refresh() {
    try {
      const { places } = await this.service.json('places');
      this.list = places.filter(p => typeof p.id === 'string').map(p => ({ id: p.id, kind: text(p.kind, 20), name: this.kind === 'web' ? t('Js.Menu.Pictures') : text(p.name), state: text(p.state, 20) || 'ok', saves: !!p.saves, folders: !!p.folders, search: !!p.search, links: !!p.links }));
    } catch (e) { if (e.message !== 'failed') { console.info('places', e.message); } this.list = []; }
    this.links = new Set(this.list.filter(p => p.links).map(p => p.id));
    this.app.emit('places');
  }

  /** The places there are now; somebody who was offline a moment ago gets them too. */
  async now() { if (!this.list.length) { await this.refresh(); } return this.list; }
  get saving() { return this.list.filter(p => p.saves); }
  get canLink() { return this.list.some(p => p.links); }
  linkable(file) { return !!file?.place && this.links.has(file.place.id); }

  items(place, { folder = '', q = '', offset = 0, limit = 60 } = {}) { return this.service.json(`places/${place}/items?${new URLSearchParams({ folder, q, offset, limit })}`); }
  picture(place, key, version) { return `${this.service.base}places/${place}/pictures/${encodeURIComponent(key)}?v=${encodeURIComponent(version)}`; }

  source(f, stamp = f.stamp) { return { kind: this.kind, id: f.id, name: f.name, stamp, place: cleanPlace(f.place) }; }

  /** Files as the service tells them → files of the page. source: where they are kept, edit: the app that wants them back, asPng: what is done when the browser cannot read them. */
  load(files, reads = []) {
    return Promise.all(files.map(async f => {
      const answer = await this.service.ask(`files/${f.id}`), file = new File([await answer.blob()], f.name);
      file.source = this.source(f, answer.headers.get('X-Stamp') || f.stamp);
      file.edit = cleanEdit(f.edit, f.name);
      if (reads.includes(f.name.split('.').pop().toLowerCase())) { file.asPng = async () => (await this.service.ask(`files/${f.id}/picture`)).blob(); }
      return file;
    }));
  }

  async open(place, keys) {
    const told = await this.service.post(`places/${place}/open`, { keys }), files = Array.isArray(told) ? told : told.files;
    return this.load(files, this.app.host?.reads);
  }

  async saveAs(place, name, folder = null) { return this.source(await this.service.post(`places/${place}/save-as`, { name, folder }), ''); }

  /** Writes the bytes: the file with its new stamp. Throws 'changed' when somebody else was faster. */
  async write(file, blob, { force = false } = {}) {
    const done = await this.service.json(`files/${file.id}`, { method: 'PUT', body: blob, headers: { 'X-Stamp': force ? '*' : file.stamp } });
    return { ...file, name: done.name, stamp: done.stamp, place: cleanPlace(done.place) || file.place };
  }
  preview(file, png) { return this.service.ask(`files/${file.id}/preview`, { method: 'PUT', body: png }); }
  view(file, picture) { return this.service.ask(`files/${file.id}/view`, { method: 'PUT', body: picture }); }

  link(file) { return this.service.json(`files/${file.id}/link`); }
  setLink(file, { download, days }) { return this.service.json(`files/${file.id}/link`, { method: 'PUT', json: { download, days } }); }
  endLink(file) { return this.service.ask(`files/${file.id}/link`, { method: 'DELETE' }); }
  mailLink(file, to, words) { return this.service.ask(`files/${file.id}/link/mail`, { method: 'POST', json: { to, text: words } }); }

  /** Opens an address of a connection: in the browser of the system, or in a tab of this one. */
  visit(url) {
    if (this.kind === 'host') { this.service.post('visit', { url }).catch(e => console.warn('visit', e)); return; }
    // the server may call itself by another address than the one this browser is signed in at
    const at = new URL(url, location);
    window.open(at.pathname.startsWith('/Pictures/') ? at.pathname : at.href, '_blank', 'noopener');
  }
}
