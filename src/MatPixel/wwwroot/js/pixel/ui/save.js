/* Files: opening, saving, exporting and the clipboard. Where a picture is kept is one of
   { kind: 'host', id, name, stamp, place } a file the app around the editor reads and writes: on this computer (place: null) or in one of its places (places.js)
   { kind: 'web', id, name, stamp, place }  one of "My pictures" on the server
   { kind: 'handle', handle, name, stamp }  a file the browser may write to (Chrome, Edge)
   null                                     nowhere yet; a browser without that right only downloads
   Only a .matpixel is saved into again: every other format would lose something, so it asks for a new file. A photo of another app (picture.edit) goes back to it as a finished copy. */
import { el } from './dom.js';
import { t } from './texts.js';
import { openFile, saveArchive, savePicture, savePsd, smallPng, viewPicture } from '../core/io.js';
import { openFrom, saveTo } from './browse.js';
import { confirm, whileAsking } from './dialog.js';
import { cleanEdit, isKept } from './places.js';
import { pasteOwn } from './edit.js';
import { reasonOf } from './app.js';

const { MatUi } = window;
export const ACCEPT = 'image/*,.psd,.ora,.matpixel,.tif,.tiff,.heic,.heif';
const TYPES = { matpixel: ['application/x-matpixel', '.matpixel'] };

/** Says what could not be opened. told: the sentence of another app. */
export function tell(problems) {
  for (const { name, reason, told } of problems) {
    MatUi.toast(told || { signin: t('Js.Problem.SignIn'), side: t('Js.Problem.FileSide', name), pixels: t('Js.Problem.FilePixels', name), newer: t('Js.Problem.FileNewer', name), gone: t('Js.Problem.FileGone', name), away: t('Js.Problem.FileAway', name), denied: t('Js.Problem.FileDenied', name) }[reason] || t('Js.Problem.File', name), { tone: 'danger' });
  }
}

const problemOf = (e, name) => ({ gone: t('Js.Problem.FileGone', name), away: t('Js.Problem.FileAway', name), denied: t('Js.Problem.FileDenied', name), signin: t('Js.Problem.SignIn'), full: t('Js.Problem.Full') }[e.message] || t('Js.Problem.Save'));

/** A file with a way back into it. */
export async function fromHandle(handle) {
  const file = await handle.getFile();
  file.source = { kind: 'handle', handle, name: file.name, stamp: file.lastModified };
  return file;
}

/** "Open": with places the dialog of browse.js, else the one of the system. at: the place it begins with. */
export async function pick(app, asLayer, at = null) {
  if (app.host?.draws('dialogs')) { await pickThere(app, asLayer, at); return; }
  if (app.places && (await app.places.now()).length) {
    openFrom(app, { asLayer, at, computer: () => pickHere(app, asLayer), open: async (files, problems = null) => tell(problems || await app.open(files, { asLayer })) });
    return;
  }
  await pickHere(app, asLayer);
}

/** One of "My pictures" by its key (/Editor#picture=…), or the photo of another app by the id of its session (/Editor#edit=…). */
export async function openAddress(app, { picture, edit }) {
  const there = app.pictures.find(p => (edit ? p.edit?.id === edit : p.file?.kind === 'web' && p.file.id === picture));
  if (there) { await app.select(there); return; }
  try {
    if (picture) { tell(await app.open(await app.places.open('mine', [picture]))); return; }
    await app.work(async () => {
      const { file } = await app.service.json(`edits/${edit}`), bytes = await (await app.service.ask(`edits/${edit}/content`)).blob();
      tell(await app.open([Object.assign(new File([bytes], file.name), { edit: cleanEdit(file.edit, file.name) })]));
    });
  } catch (e) { console.warn('address', e); MatUi.toast(e.told || (e.message === 'signin' ? t('Js.Problem.SignIn') : edit ? t('Js.Problem.Edit') : t('Js.Problem.FileGone', t('Js.Picture.Untitled'))), { tone: 'danger' }); }
}

/** The app around the editor has the dialog with the places. */
async function pickThere(app, asLayer, at) {
  try { tell(await app.open(await whileAsking(app, () => app.host.browse({ asLayer, place: at })), { asLayer })); } catch (e) { tell([{ name: '', reason: reasonOf(e), told: e.told }]); }
}

async function pickHere(app, asLayer) {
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

const asking = new Map();      // the files there is a question about → what they are now
const overwrite = (app, name) => confirm(app, t('Js.Save.Changed', name), { title: t('Js.Cmd.Save'), ok: t('Js.Save.Overwrite'), danger: true });

/** Where a new file goes, or null when somebody changed their mind; { kind: 'download' } when the browser has no better way. where: { only, computer } of browse.js. */
async function place(app, name, where) {
  if (app.host?.draws('dialogs')) { const file = await whileAsking(app, () => app.host.saveTo(name, where)); return file && app.places.source(file); }
  if (app.places && (await app.places.now()).some(p => p.saves)) {
    const to = await saveTo(app, name, where);
    if (!to) { return null; }
    if (to.place) { return app.places.saveAs(to.place, to.name, to.folder); }
    name = to.name;
  }
  if (app.host) { const file = await app.host.saveAs(name, 'matpixel'); return file && { kind: 'host', id: file.id, name: file.name, stamp: file.stamp, place: null }; }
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
  if (isKept(file)) {
    try { return await app.places.write(file, blob, { force }); } catch (e) {
      if (e.message !== 'changed') { throw e; }
      return await overwrite(app, file.name) ? write(app, file, blob, true) : undefined;
    }
  }
  const { handle, stamp } = file;
  if (await handle.requestPermission?.({ mode: 'readwrite' }) === 'denied') { throw new Error('denied'); }
  if (stamp !== null && !force) {
    const now = await handle.getFile().catch(() => null);
    if (now && now.lastModified !== stamp && !await overwrite(app, file.name)) { return undefined; }
  }
  const stream = await handle.createWritable();
  await stream.write(blob); await stream.close();
  return { ...file, stamp: (await handle.getFile()).lastModified };
}

/** Saves the picture as a .matpixel; ask: into another file. A photo of another app that has no file of its own goes back to that app. True when it is saved. */
export async function save(app, { ask = false, picture = app.picture, ...where } = {}) {
  if (!ask && !picture.file && picture.edit) { return give(app, picture); }
  let file = ask ? null : picture.file, held = null;
  try {
    file ??= await place(app, picture.name, where);
    if (!file) { return false; }
    const { doc, revision } = picture.history;
    // the app may tell the page of a change while it saves: whoever saves is asked once, by write(), and not a second time by reload()
    if (asking.has(file.id)) { return false; }
    if (isKept(file)) { asking.set(file.id, file.stamp); held = file.id; }
    const done = await app.work(async () => {
      const written = await write(app, file, await saveArchive(app.engine, doc));
      if (written) {
        if (isKept(written)) { beside(app, doc, written).catch(e => console.warn('preview', e)); }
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
  } finally {
    if (held) {
      const now = asking.get(held);
      asking.delete(held);
      // told of a change meanwhile, and nothing was written: now is the time to offer it
      if (now !== file.stamp && picture.file === file) { reload(app, { id: held, name: file.name, stamp: now }); }
    }
  }
}

/** The small picture for lists, and for a place with links the one somebody with the link sees. */
async function beside(app, doc, file) {
  await app.engine.prepare(doc);
  await app.places.preview(file, await smallPng(await app.engine.small(doc, doc.layers, 320)));
  if (app.places.linkable(file)) { await app.places.view(file, await viewPicture(await app.engine.small(doc, doc.layers, 2048))); }
}

/** Gives the finished picture back to the app it came from: a JPG, or a PNG when it was one or something is transparent. True when it is there. */
export async function give(app, picture = app.picture) {
  const { edit } = picture, { doc, revision } = picture.history, png = edit.saves.includes('png'), jpg = edit.saves.includes('jpg');
  try {
    const done = await app.work(async () => {
      let blob = null;
      if (jpg && !(png && /\.png$/i.test(edit.name))) {
        try { blob = await savePicture(app.engine, doc, { type: 'image/jpeg', quality: 0.95, solid: png }); } catch (e) { if (e.message !== 'clear') { throw e; } }
      }
      return app.service.json(`edits/${edit.id}`, { method: 'PUT', body: blob || await savePicture(app.engine, doc, { type: 'image/png' }) });
    });
    picture.exported = revision;
    picture.edit = cleanEdit({ ...edit, url: done?.url || edit.url });
    app.emit('files'); app.emit('changed', picture);
    MatUi.toast(t('Js.Give.Done', edit.app, done?.name || edit.title), { tone: 'success' });
    return true;
  } catch (e) {
    console.warn('give', e);
    MatUi.toast(e.told || { gone: t('Js.Give.Gone', edit.app), away: t('Js.Give.Away', edit.app), denied: t('Js.Give.Denied', edit.app), full: t('Js.Give.Full', edit.app) }[e.message] || t('Js.Give.Failed', edit.app), { tone: 'danger' });
    return false;
  }
}


/** Somebody else changed a file that is open here (another computer on the NAS): asks whether to take what it has now. */
export async function reload(app, { id, name, stamp }) {
  const find = () => app.pictures.find(p => p.file?.kind === 'host' && p.file.id === id), picture = find();
  if (!picture || picture.file.stamp === stamp) { return; }
  // it changed once more while the question is still there: one answer is enough
  if (asking.has(id)) { asking.set(id, stamp); return; }
  asking.set(id, stamp);
  const yes = await confirm(app, app.isUnsaved(picture) ? t('Js.Changed.Unsaved', name) : t('Js.Changed.Text', name), { title: t('Js.Changed.Title'), ok: t('Js.Changed.Load') }), now = asking.get(id);
  asking.delete(id);
  if (!yes || find() !== picture) { return; }
  await app.work(async () => {
    try {
      const [file] = await app.host.load([{ id, name, stamp: now, place: picture.file.place }]), { doc } = await openFile(file, picture.name);
      await app.select(picture);
      app.settle();
      app.commit(doc, { text: t('Js.Changed.Load'), icon: 'refresh' });
      picture.file = file.source; picture.saved = picture.history.revision;
      app.fit(); app.emit('files'); app.emit('changed', picture);
    } catch (e) { tell([{ name, reason: reasonOf(e) }]); }
  });
}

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
    const file = app.host ? await whileAsking(app, () => app.host.saveAs(name, type)) : null;
    if (app.host && !file) { return null; }
    const blob = await app.work(() => made(app, doc, type, quality));
    if (file) { await app.places.write(file, blob, { force: true }); MatUi.toast(t('Js.Save.Done', file.name), { tone: 'success' }); } else { download(blob, `${fileName(name)}.${type}`); }
    picture.exported = revision;
    app.emit('files'); app.emit('changed', picture);
    return '';
  } catch (e) { console.warn('export', e); return ['gone', 'away', 'denied', 'full'].includes(e.message) ? problemOf(e, name) : t('Js.Problem.Export'); }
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
