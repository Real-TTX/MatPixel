/* Files: opening, saving, exporting and the clipboard. Where a picture is kept is one of
   { kind: 'host', id, name, stamp }        a file the app around the editor reads and writes (host.js)
   { kind: 'handle', handle, name, stamp }  a file the browser may write to (Chrome, Edge)
   null                                     nowhere yet; a browser without that right only downloads
   Only a .matpixel is saved into again: every other format would lose something, so it asks for a new file. */
import { el } from './dom.js';
import { t } from './texts.js';
import { openFile, saveArchive, savePicture, savePsd, smallPng } from '../core/io.js';
import { pasteOwn } from './edit.js';
import { reasonOf } from './app.js';

const { MatUi } = window;
export const ACCEPT = 'image/*,.psd,.ora,.matpixel,.tif,.tiff,.heic,.heif';
const TYPES = { matpixel: ['application/x-matpixel', '.matpixel'] };

/** Says what could not be opened. */
export function tell(problems) {
  for (const { name, reason } of problems) {
    MatUi.toast({ side: t('Js.Problem.FileSide', name), pixels: t('Js.Problem.FilePixels', name), newer: t('Js.Problem.FileNewer', name), gone: t('Js.Problem.FileGone', name), away: t('Js.Problem.FileAway', name), denied: t('Js.Problem.FileDenied', name) }[reason] || t('Js.Problem.File', name), { tone: 'danger' });
  }
}

const problemOf = (e, name) => ({ gone: t('Js.Problem.FileGone', name), away: t('Js.Problem.FileAway', name), denied: t('Js.Problem.FileDenied', name) }[e.message] || t('Js.Problem.Save'));

/** A file with a way back into it. */
export async function fromHandle(handle) {
  const file = await handle.getFile();
  file.source = { kind: 'handle', handle, name: file.name, stamp: file.lastModified };
  return file;
}

export async function pick(app, asLayer) {
  if (app.host) {
    try { tell(await app.open(await app.host.open(asLayer), { asLayer })); } catch (e) { tell([{ name: '', reason: reasonOf(e) }]); }
    return;
  }
  if (window.showOpenFilePicker) {
    let handles;
    try { handles = await window.showOpenFilePicker({ multiple: true, id: 'matpixel' }); } catch (e) { if (e.name === 'AbortError') { return; } handles = null; }
    if (handles) { tell(await app.open(await Promise.all(handles.map(fromHandle)), { asLayer })); return; }
  }
  const input = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  input.addEventListener('change', async () => { const files = [...input.files]; input.remove(); tell(await app.open(files, { asLayer })); });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input);
  input.click();
}

// ---- saving ----------------------------------------------------------------------------------------------------------------------------------

export const fileName = name => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/[. ]+$/, '') || 'MatPixel';
const plain = name => name.replace(/\.[^.]+$/, '');

export function download(blob, name) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

const overwrite = name => MatUi.confirm(t('Js.Save.Changed', name), { title: t('Js.Cmd.Save'), ok: t('Js.Save.Overwrite'), danger: true });

/** Where a new file goes, or null when somebody changed their mind; { kind: 'download' } when the browser has no better way. */
async function place(app, name) {
  if (app.host) { const file = await app.host.saveAs(name, 'matpixel'); return file && { kind: 'host', id: file.id, name: file.name, stamp: file.stamp }; }
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: `${fileName(name)}.matpixel`, id: 'matpixel', types: [{ description: 'MatPixel', accept: { [TYPES.matpixel[0]]: [TYPES.matpixel[1]] } }] });
      return { kind: 'handle', handle, name: handle.name, stamp: null };
    } catch (e) { if (e.name === 'AbortError') { return null; } }
  }
  return { kind: 'download', name: `${fileName(name)}.matpixel` };
}

/** Writes the bytes: the file with its new stamp, or null when somebody would rather keep what is there. */
async function write(app, file, blob, force = false) {
  if (file.kind === 'download') { download(blob, file.name); return null; }
  if (file.kind === 'host') {
    try { const done = await app.host.write(file, blob, { force }); return { ...file, name: done.name, stamp: done.stamp }; } catch (e) {
      if (e.message !== 'changed') { throw e; }
      return await overwrite(file.name) ? write(app, file, blob, true) : undefined;
    }
  }
  const { handle, stamp } = file;
  if (await handle.requestPermission?.({ mode: 'readwrite' }) === 'denied') { throw new Error('denied'); }
  if (stamp !== null && !force) {
    const now = await handle.getFile().catch(() => null);
    if (now && now.lastModified !== stamp && !await overwrite(file.name)) { return undefined; }
  }
  const stream = await handle.createWritable();
  await stream.write(blob); await stream.close();
  return { ...file, stamp: (await handle.getFile()).lastModified };
}

/** Saves the picture as a .matpixel; ask: into another file. True when it is saved. */
export async function save(app, { ask = false, picture = app.picture } = {}) {
  let file = ask ? null : picture.file;
  try {
    file ??= await place(app, picture.name);
    if (!file) { return false; }
    const { doc, revision } = picture.history;
    const done = await app.work(async () => {
      const written = await write(app, file, await saveArchive(app.engine, doc));
      if (written) {
        if (written.kind === 'host') { small(app, doc).then(png => app.host.preview(written, png)).catch(e => console.warn('preview', e)); }
        return written;
      }
      return written;
    });
    if (done === undefined) { return false; }
    picture.saved = revision;
    if (done) { picture.file = done; picture.name = plain(done.name).slice(0, 120) || picture.name; }
    app.emit('pictures'); app.emit('files'); app.emit('changed', picture);
    MatUi.toast(t('Js.Save.Done', done ? done.name : file.name), { tone: 'success' });
    return true;
  } catch (e) {
    console.warn('save', e);
    // the file went away: the next time it asks for another place
    if (e.message === 'gone') { picture.file = null; }
    MatUi.toast(problemOf(e, file?.name ?? picture.name), { tone: 'danger' });
    return false;
  }
}

const asking = new Map();      // the files there is a question about → what they are now

/** Somebody else changed a file that is open here (another computer on the NAS): asks whether to take what it has now. */
export async function reload(app, { id, name, stamp }) {
  const find = () => app.pictures.find(p => p.file?.kind === 'host' && p.file.id === id), picture = find();
  if (!picture || picture.file.stamp === stamp) { return; }
  // it changed once more while the question is still there: one answer is enough
  if (asking.has(id)) { asking.set(id, stamp); return; }
  asking.set(id, stamp);
  const yes = await MatUi.confirm(app.isUnsaved(picture) ? t('Js.Changed.Unsaved', name) : t('Js.Changed.Text', name), { title: t('Js.Changed.Title'), ok: t('Js.Changed.Load') }), now = asking.get(id);
  asking.delete(id);
  if (!yes || find() !== picture) { return; }
  await app.work(async () => {
    try {
      const [file] = await app.host.load([{ id, name, stamp: now }]), { doc } = await openFile(file, picture.name);
      await app.select(picture);
      app.settle();
      app.commit(doc, { text: t('Js.Changed.Load'), icon: 'refresh' });
      picture.file = file.source; picture.saved = picture.history.revision;
      app.fit(); app.emit('files'); app.emit('changed', picture);
    } catch (e) { tell([{ name, reason: reasonOf(e) }]); }
  });
}

const small = async (app, doc) => { await app.engine.prepare(doc); return smallPng(await app.engine.small(doc, doc.layers, 320)); };

// ---- exporting ---------------------------------------------------------------------------------------------------------------------------------

/** What can be written here; Safari has no WebP of its own, the app helps out. */
export async function exportTypes(app) {
  const probe = new OffscreenCanvas(1, 1);
  probe.getContext('2d');
  const webp = app.host?.writes.includes('webp') || (await probe.convertToBlob({ type: 'image/webp' })).type === 'image/webp';
  return ['png', 'jpg', ...(webp ? ['webp'] : []), 'psd', 'ora'];
}

async function made(app, doc, type, quality) {
  if (type === 'psd') { return savePsd(app.engine, doc); }
  if (type === 'ora') { return saveArchive(app.engine, doc, { own: false }); }
  if (type !== 'webp') { return savePicture(app.engine, doc, { type: type === 'jpg' ? 'image/jpeg' : 'image/png', quality }); }
  try { return await savePicture(app.engine, doc, { type: 'image/webp', quality }); } catch (e) {
    if (e.message !== 'type' || !app.host) { throw e; }
    return app.host.encode(await savePicture(app.engine, doc, { type: 'image/png' }), 'webp', quality);
  }
}

/** Exports the picture: '' when it worked, null when somebody changed their mind, else what went wrong. */
export async function exportAs(app, { type, quality, name }) {
  const { picture } = app, { doc, revision } = picture.history;
  try {
    const file = app.host ? await app.host.saveAs(name, type) : null;
    if (app.host && !file) { return null; }
    const blob = await app.work(() => made(app, doc, type, quality));
    if (file) { await app.host.write(file, blob, { force: true }); MatUi.toast(t('Js.Save.Done', file.name), { tone: 'success' }); } else { download(blob, `${fileName(name)}.${type}`); }
    picture.exported = revision;
    app.emit('files'); app.emit('changed', picture);
    return '';
  } catch (e) { console.warn('export', e); return ['gone', 'away', 'denied'].includes(e.message) ? problemOf(e, name) : t('Js.Problem.Export'); }
}

// ---- the clipboard -------------------------------------------------------------------------------------------------------------------------------

export function startClipboard(app) {
  app.clip = null; app.clipFresh = false;
  // whoever goes to another window may copy something there: then that counts
  window.addEventListener('blur', () => { app.clipFresh = false; });
  app.clipboard = {
    /** png: the promise of a file. */
    async write(png) {
      if (app.host) { await app.host.setClipboard(await png); return; }
      if (navigator.clipboard?.write && window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); }
    },
    async read() {
      if (app.host) { return app.host.clipboard(); }
      for (const item of await navigator.clipboard?.read?.() || []) { const type = item.types.find(k => k.startsWith('image/')); if (type) { return item.getType(type); } }
      return null;
    }
  };
}

/** Pictures from the clipboard become layers, or a new picture when nothing is open. files: what the browser brought along. */
export async function paste(app, files = null) {
  app.settle();
  if (app.clip && app.clipFresh) { await app.work(() => pasteOwn(app)); return; }
  let blobs = files;
  if (!blobs) { try { const blob = await app.clipboard.read(); blobs = blob ? [blob] : []; } catch (e) { console.info('paste', e); blobs = []; } }
  // a picture from the clipboard is called "image.png" by every browser: no name at all
  if (blobs.length) { tell(await app.open(blobs.map(b => new File([b], '', { type: b.type })), { asLayer: !!app.doc })); } else if (app.clip) { await app.work(() => pasteOwn(app)); } else { MatUi.toast(t('Js.Paste.Nothing'), { tone: 'info' }); }
}
