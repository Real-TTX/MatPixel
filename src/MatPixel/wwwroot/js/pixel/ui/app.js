/* What is open and what is chosen: the pictures with their histories, the tool, the colours. The parts of the window call the functions here (and those of edit.js, which change the
   picture) and listen to what changed:
   pictures  the list, which one is shown, a name     document  the picture shown: its pixels, layers, history, active layer, selection     view  zoom and place
   tool      the tool or its settings                 colour    the two colours             session   something is open that waits for "Apply" (below)
   saving, busy, panels, layout, shown     places  where pictures can go to and come from     settings  something that is the same on every computer (sync.js) */
import { Engine } from '../core/engine.js';
import { History } from '../core/history.js';
import * as d from '../core/document.js';
import * as v from '../core/view.js';
import { openFile, openPicture, savePicture, usePacker } from '../core/io.js';
import { toNumber } from '../core/color.js';
import { ALIGNS, FORMS } from '../core/draw.js';
import { t } from './texts.js';
import { later } from './dom.js';
import { cleanEdit } from './places.js';

const KEEP = 'mp-tools', LAYOUT = 'mp-layout', EXPORT = 'mp-export';
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export const MAX_SIZE = 1000;
/** Every tool with its settings: [start, least, most] of a number, a list of words (the first is the start), true or false, or a text. */
export const SETTINGS = {
  move: {},
  select: { form: ['rect', 'ellipse', 'lasso', 'wand'], op: ['replace', 'add', 'subtract', 'intersect'], feather: [0, 0, 100], tolerance: [24, 0, 255], connected: true, all: true },
  crop: { ratio: ['free', 'keep', '1:1', '3:2', '4:3', '16:9', '9:16'] },
  brush: { size: [24, 1, MAX_SIZE], hardness: [0.8, 0, 1], opacity: [1, 0.01, 1] },
  eraser: { size: [60, 1, MAX_SIZE], hardness: [0.8, 0, 1], opacity: [1, 0.01, 1] },
  clone: { size: [80, 1, MAX_SIZE], hardness: [0.5, 0, 1], opacity: [1, 0.01, 1], aligned: true, all: false },
  fill: { tolerance: [24, 0, 255], opacity: [1, 0.01, 1], connected: true, all: true },
  gradient: { form: ['linear', 'radial'], to: ['back', 'none'], opacity: [1, 0.01, 1] },
  text: { font: 'Inter', size: [72, 4, 2000], bold: false, italic: false, align: ALIGNS, line: [1.2, 0.7, 3] },
  shape: { form: FORMS, fill: true, stroke: false, width: [6, 1, 300], radius: [0, 0, 1000], points: [5, 3, 20] },
  pipette: {},
  hand: {}
};
export const TOOLS = Object.keys(SETTINGS);

const startOf = s => (Array.isArray(s) ? s[0] : s);
/** A setting in its limits, or undefined when it makes no sense. */
function fitting(kind, value) {
  if (Array.isArray(kind) && typeof kind[0] === 'number') { return Number.isFinite(value) ? clamp(value, kind[1], kind[2]) : undefined; }
  if (Array.isArray(kind)) { return kind.includes(value) ? value : undefined; }
  return typeof value === typeof kind ? value : undefined;
}
/** What a problem with a file is called; anything unknown means that it cannot be read. */
const REASONS = ['unreadable', 'side', 'pixels', 'newer', 'gone', 'away', 'denied', 'signin'];
export const reasonOf = e => (REASONS.includes(e.message) ? e.message : 'unreadable');

export class App {
  constructor(canvas, config) {
    this.config = config;
    this.listeners = new Map();
    this.engine = new Engine(canvas, { on: { zoom: () => this.emit('view'), lost: () => { this.session = null; this.emit('session'); this.emit('card', false); }, restored: () => this.emit('card', true) } });
    usePacker();
    this.pictures = [];
    this.picture = null;
    this.busy = 0;
    this.saving = 'none';
    /** What the app around the editor says of a pen the browser takes for a mouse: { pressure, wipes }, else null. */
    this.pen = null;
    this.panels = true;
    this.floating = false;     // the bars: at the edges like in the other Mat apps, or floating above the picture
    this.tool = 'brush';
    this.tools = Object.fromEntries(TOOLS.map(name => [name, Object.fromEntries(Object.entries(SETTINGS[name]).map(([key, s]) => [key, startOf(s)]))]));
    this.fore = { r: 20, g: 20, b: 22 };
    this.back = { r: 255, g: 255, b: 255 };
    this.lastExport = { type: 'png', quality: 90 };
    /** Something that is open until somebody says "Apply" or goes on with something else: moved pixels, a gradient, a text being written, a filter, the frame of the crop.
        { apply(), cancel(), leave() — what happens when somebody just goes on (default: apply), passive — undo goes past it, draft — the layer it shows } */
    this.session = null;
    /** The part of the canvas no panel covers, in its pixels; the window knows it. */
    this.free = () => ({ x: 0, y: 0, w: canvas.width, h: canvas.height });
    this.recall();
    this.tidy = later(4000, () => this.clean());
    this.remember = later(400, () => {
      const { tool, tools, fore, back } = this;
      try { localStorage.setItem(KEEP, JSON.stringify({ tool, tools, fore, back })); } catch { /* private window: it starts with the defaults next time */ }
      this.emit('settings');
    });
  }

  on(names, run) { for (const name of names.split(' ')) { if (!this.listeners.has(name)) { this.listeners.set(name, []); } this.listeners.get(name).push(run); } }
  emit(name, detail) { for (const run of this.listeners.get(name) || []) { run(detail); } }

  recall() {
    try {
      this.floating = localStorage.getItem(LAYOUT) === 'floating';
      const kept = JSON.parse(localStorage.getItem(KEEP) || '{}');
      if (TOOLS.includes(kept.tool)) { this.tool = kept.tool; }
      this.fill(kept);
      this.fill({ export: JSON.parse(localStorage.getItem(EXPORT) || '{}') });
    } catch { /* the defaults */ }
  }

  /** Settings from outside, each one only when it makes sense. */
  fill(kept) {
    for (const name of TOOLS) {
      for (const [key, kind] of Object.entries(SETTINGS[name])) {
        // before there were more tools the brush and the eraser stood on the top level
        const value = fitting(kind, (kept.tools || kept)[name]?.[key]);
        if (value !== undefined) { this.tools[name][key] = value; }
      }
    }
    this.tools.select.op = 'replace';
    for (const name of ['fore', 'back']) { if (['r', 'g', 'b'].every(c => Number.isFinite(kept[name]?.[c]))) { this[name] = Object.fromEntries(['r', 'g', 'b'].map(c => [c, clamp(Math.round(kept[name][c]), 0, 255)])); } }
    const { type, quality } = kept.export || {};
    if (['png', 'jpg', 'webp', 'psd', 'ora'].includes(type)) { this.lastExport = { type, quality: Number.isFinite(quality) ? clamp(quality, 40, 100) : 90 }; }
  }

  /** What is the same on every computer (sync.js); the tool in the hand is not part of it. */
  told() { const { tools, fore, back, floating, lastExport } = this; return { tools, fore, back, layout: floating ? 'floating' : 'docked', export: lastExport }; }

  /** The settings of another computer. */
  take(value) {
    this.fill({ tools: {}, ...value });
    this.setFloating(value.layout === 'floating');
    this.setExport(this.lastExport);
    this.remember();
    this.emit('tool'); this.emit('colour', 'fore'); this.emit('colour', 'back');
  }

  setExport(kept) {
    this.lastExport = kept;
    try { localStorage.setItem(EXPORT, JSON.stringify(kept)); } catch { /* private window */ }
    this.emit('settings');
  }

  get doc() { return this.picture ? this.picture.history.doc : null; }
  get layer() { return this.doc ? d.activeLayer(this.doc) : null; }
  get history() { return this.picture ? this.picture.history : null; }

  async work(run) {
    this.busy++; this.emit('busy');
    try { return await run(); } finally { this.busy--; this.emit('busy'); }
  }

  // ---- something open -----------------------------------------------------------------------------------------------------

  begin(session) { this.settle(); this.session = session; this.emit('session'); return session; }

  /** Ends what is open, because somebody goes on with something else. */
  settle() {
    const { session } = this;
    if (!session) { return; }
    this.session = null;
    (session.leave || session.apply).call(session);
    this.emit('session');
  }

  apply() {
    const { session } = this;
    if (session) { this.session = null; session.apply(); this.emit('session'); }
  }

  cancel() {
    const { session } = this;
    if (session) { this.session = null; session.cancel(); this.emit('session'); }
  }

  // ---- pictures ------------------------------------------------------------------------------------------------------------

  /** Takes a document in and shows it. kept: what drafts.js knows of it from before. saved and exported: the revision a file has. edit: the app that wants a finished copy back (places.js). */
  async add(doc, name, step, kept = {}) {
    const picture = { id: newId(), name, view: null, history: new History(doc, step), exported: 0, saved: 0, file: null, edit: null, ...kept };
    this.pictures.push(picture);
    await this.select(picture);
    return picture;
  }

  async create({ name, width, height, background }) {
    const layer = background === null ? d.makeLayer({ name: t('Js.Layer.Numbered', 1) })
      : d.filledLayer(width, height, toNumber(background), { name: t('Js.Layer.Background') });
    const picture = await this.add(d.makeDocument(width, height, [layer]), name, { text: t('Js.Step.New'), icon: 'file-new' });
    this.changed();
    return picture;
  }

  async select(picture) {
    if (this.picture === picture) { return; }
    if (this.picture) { this.settle(); this.engine.cancelStroke(); this.picture.view = this.engine.view; }
    this.picture = picture;
    this.emit('pictures'); this.emit('document');
    if (!picture) { this.engine.show(null); return; }
    const { doc } = this;
    await this.engine.prepare(doc);
    if (this.picture !== picture) { return; }
    this.engine.show(this.doc);
    if (picture.view) { this.setView(picture.view); } else { this.fit(); }
    this.emit('shown');
  }

  async close(picture = this.picture) {
    if (picture === this.picture) { this.cancel(); }
    const i = this.pictures.indexOf(picture);
    if (i < 0) { return; }
    this.pictures.splice(i, 1);
    picture.closed = true;
    this.emit('closed', picture);
    if (this.picture === picture) { this.picture = null; await this.select(this.pictures[Math.min(i, this.pictures.length - 1)] || null); }
    this.emit('pictures');
    this.tidy();
  }

  rename(name) {
    const clean = name.trim().slice(0, 120);
    if (!clean || !this.picture) { return; }
    this.picture.name = clean;
    this.emit('pictures'); this.emit('changed');
  }

  /** Would something be lost if a picture went? */
  isUnsaved(picture) { const { revision } = picture.history; return revision !== picture.saved && revision !== picture.exported; }

  /** Opens files, each as a picture of its own or as a layer of the open one. A file may bring where it comes from (file.source, for saving into it again) and how to get
      a PNG of it when the browser cannot read it (file.asPng). Gives the problems: [{ name, reason }]. */
  open(files, { asLayer = false } = {}) {
    this.settle();
    return this.work(async () => {
      const problems = [];
      for (const file of files) {
        const name = (file.name || '').replace(/\.[^.]+$/, '');
        const target = asLayer ? this.picture : null;
        try {
          if (target) {
            const tiles = await this.reading(file, async f => {
              const read = await openFile(f, name);
              if (read.doc.width === target.history.doc.width && read.doc.height === target.history.doc.height && read.doc.layers.length === 1) { return read.doc.layers[0].tiles; }
              const flat = read.doc.layers.length > 1 || read.own ? new File([await savePicture(this.engine, read.doc, { type: 'image/png' })], f.name) : f;
              return (await openPicture(flat, target.history.doc)).tiles;
            });
            if (this.picture !== target) { continue; }
            this.commit(d.addLayer(this.doc, d.makeLayer({ name: name || this.nextName(), tiles })), { text: t('Js.Step.Image'), icon: 'image-plus' });
          } else {
            const { doc, own, lost } = await this.reading(file, f => openFile(f, t('Js.Layer.Background')));
            await this.add(doc, name || t('Js.Picture.Untitled'), { text: t('Js.Step.Open'), icon: 'folder-open' }, { file: own ? file.source || null : null, edit: cleanEdit(file.edit, file.name) });
            this.changed();
            if (lost) { window.MatUi.toast(t('Js.Open.Lost'), { tone: 'info' }); }
          }
        } catch (e) { console.warn('open', e); problems.push({ name: file.name || t('Js.Picture.Untitled'), reason: reasonOf(e) }); }
      }
      return problems;
    });
  }

  async reading(file, read) {
    try { return await read(file); } catch (e) {
      if (e.message !== 'unreadable' || !file.asPng) { throw e; }
      return read(new File([await file.asPng()], file.name, { type: 'image/png' }));
    }
  }

  // ---- steps -----------------------------------------------------------------------------------------------------------------

  /** A step of the history. rect: the part of the picture that changed, when it is known. key: a value that is still being changed – the next step with the same key within
      a second goes on with this one. */
  commit(doc, step, rect = null, key = null) {
    const { history } = this, last = history.last;
    const goesOn = key && last?.key === key && performance.now() - last.at < 1000 && last.entry === history.entries[history.index] && history.amend(doc);
    if (!goesOn && !history.commit(doc, step)) { this.engine.show(this.doc); return false; }
    history.last = { key, at: performance.now(), entry: history.entries[history.index] };
    this.engine.show(doc, rect);
    this.changed();
    return true;
  }

  changed() { this.emit('document'); this.emit('changed'); this.tidy(); }

  /** Shows how something would look, without a step (a slider that is being dragged). */
  preview(doc) { this.engine.show(doc); }

  undo() { return this.go(this.history.index - 1); }
  redo() { return this.go(this.history.index + 1); }

  async go(index) {
    // what is open is the last thing somebody did
    if (this.session && !this.session.passive) { this.cancel(); return; }
    this.cancel();
    const { history } = this;
    this.engine.cancelStroke();
    if (!history.goTo(index)) { this.emit('document'); return; }
    const { doc } = history;
    this.changed();
    await this.engine.prepare(doc);
    if (this.doc === doc && !this.session) { this.engine.show(doc); }
  }

  /** Memory: packs what only the history needs and lets go of what nobody needs. */
  async clean() {
    if (this.engine.stroke || (this.session && !this.session.passive)) { this.tidy(); return; }
    const needed = new Set();
    for (const p of this.pictures) { for (const s of p.history.reachable()) { needed.add(s); } }
    if (!this.engine.gpu.lost) { this.engine.gpu.sweep(needed); }
    for (const p of [...this.pictures]) { await p.history.shrink(p === this.picture ? 2 : 1); }
  }

  // ---- layers ------------------------------------------------------------------------------------------------------------------

  nextName() {
    for (let n = this.doc.layers.length; ; n++) { const name = t('Js.Layer.Numbered', n + 1); if (!this.doc.layers.some(l => l.name === name)) { return name; } }
  }

  activate(id, onMask = false) {
    if (d.activate(this.doc, id, onMask) === this.doc) { return; }
    this.settle();
    const doc = d.activate(this.doc, id, onMask);
    this.history.replace(doc);
    this.engine.show(doc);
    this.emit('document'); this.emit('changed');
  }

  // ---- view ----------------------------------------------------------------------------------------------------------------------

  setView(view) {
    if (!this.doc) { return; }
    if (this.picture) { this.picture.fitted = false; }
    this.engine.setView(v.keepInSight(view, this.doc.width, this.doc.height, this.free()));
  }

  fit() {
    if (!this.doc) { return; }
    this.engine.setView(v.fit(this.doc.width, this.doc.height, this.free()));
    this.picture.fitted = true;
  }

  /** Zooms to a value, around a point of the canvas (default: the middle of the free part). */
  zoom(z, at = null) {
    const f = this.free();
    const p = at || { x: f.x + f.w / 2, y: f.y + f.h / 2 };
    if (this.doc) { this.setView(v.zoomAt(this.engine.view, z, p.x, p.y)); }
  }

  step(direction) { this.zoom(v.nextStep(this.engine.view.z, direction)); }

  setFloating(floating) {
    this.floating = floating;
    try { localStorage.setItem(LAYOUT, floating ? 'floating' : 'docked'); } catch { /* private window */ }
    this.emit('layout'); this.emit('settings');
  }

  /** Called by the app around the editor (docs/HOST.md, "A pen on a Mac") before the browser hears of the same movement. pressure: 0 to 1, null when it is a mouse again. */
  takePen(pressure, wipes = false) { this.pen = Number.isFinite(pressure) ? { pressure: Math.max(0, Math.min(1, pressure)), wipes: wipes === true } : null; }

  setPanels(shown) { this.panels = shown; this.emit('panels'); }

  // ---- tool and colours ---------------------------------------------------------------------------------------------------------------

  setTool(tool) {
    if (this.tool !== tool) { this.settle(); }
    this.tool = tool; this.emit('tool'); this.remember();
  }

  /** The settings of the brush, the eraser or the clone stamp, whichever is chosen; null for the other tools. */
  get settings() { return SETTINGS[this.tool].hardness ? this.tools[this.tool] : null; }

  /** The layer whose text or form the settings and the colours belong to at the moment (its tool is chosen), or null. */
  get subject() {
    const layer = this.session?.draft || this.layer;
    return layer && ((layer.kind === 'text' && this.tool === 'text') || (layer.kind === 'shape' && this.tool === 'shape')) ? layer : null;
  }

  /** What the bar with the settings shows. */
  get shown() {
    const { subject } = this, own = this.tools[this.tool];
    if (subject?.kind === 'text') { return { ...own, ...subject.text }; }
    if (subject?.kind === 'shape') { const { shape } = subject; return { ...own, ...shape, fill: !!shape.fill, stroke: !!shape.stroke }; }
    return own;
  }

  /** live: the slider is still moving. */
  setSetting(key, value, live = false) {
    const kind = SETTINGS[this.tool][key], fits = kind === undefined ? undefined : fitting(kind, key === 'size' && this.settings ? Math.round(value) : value);
    if (fits === undefined) { return; }
    this.tools[this.tool][key] = fits;
    if (this.subject) { this.emit('setting', { key, value: fits, live }); }
    this.emit('tool'); this.remember();
  }

  /** A little larger or smaller: steps that feel the same at every size. */
  stepSize(direction) {
    if (!this.settings) { return; }
    const { size } = this.settings;
    this.setSetting('size', direction > 0 ? Math.max(size + 1, size * 1.15) : Math.min(size - 1, size / 1.15));
  }

  setColour(which, colour) { this[which] = colour; this.emit('colour', which); this.remember(); }
  swapColours() { [this.fore, this.back] = [this.back, this.fore]; this.emit('colour', 'fore'); this.remember(); }
}
