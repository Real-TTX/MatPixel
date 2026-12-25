/* What is open and what is chosen: the pictures with their histories, the tool, the colours. Everything the window can do to a picture is a function here; the parts
   of the window call them and listen to what changed:
   pictures  the list, which one is shown, a name     document  the picture shown: its pixels, layers, history, active layer     view  zoom and place
   tool      the tool or its settings                 colour    the two colours                                                  saving, busy, panels, layout */
import { Engine } from '../core/engine.js';
import { History } from '../core/history.js';
import * as d from '../core/document.js';
import * as v from '../core/view.js';
import { openPicture, savePicture, usePacker } from '../core/io.js';
import { toNumber } from '../core/color.js';
import { t } from './texts.js';
import { later } from './dom.js';

const KEEP = 'mp-tools', LAYOUT = 'mp-layout';
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export const TOOLS = ['brush', 'eraser', 'pipette', 'hand'];
export const MAX_SIZE = 1000;

export class App {
  constructor(canvas, config) {
    this.config = config;
    this.listeners = new Map();
    this.engine = new Engine(canvas, { on: { zoom: () => this.emit('view'), lost: () => this.emit('card', false), restored: () => this.emit('card', true) } });
    usePacker();
    this.pictures = [];
    this.picture = null;
    this.busy = 0;
    this.saving = 'none';
    this.panels = true;
    this.floating = false;     // the bars: at the edges like in the other Mat apps, or floating above the picture
    this.tool = 'brush';
    this.brush = { size: 24, hardness: 0.8, opacity: 1 };
    this.eraser = { size: 60, hardness: 0.8, opacity: 1 };
    this.fore = { r: 20, g: 20, b: 22 };
    this.back = { r: 255, g: 255, b: 255 };
    /** The part of the canvas no panel covers, in its pixels; the window knows it. */
    this.free = () => ({ x: 0, y: 0, w: canvas.width, h: canvas.height });
    this.recall();
    this.tidy = later(4000, () => this.clean());
    this.remember = later(400, () => {
      const { tool, brush, eraser, fore, back } = this;
      try { localStorage.setItem(KEEP, JSON.stringify({ tool, brush, eraser, fore, back })); } catch { /* private window: it starts with the defaults next time */ }
    });
  }

  on(names, run) { for (const name of names.split(' ')) { if (!this.listeners.has(name)) { this.listeners.set(name, []); } this.listeners.get(name).push(run); } }
  emit(name, detail) { for (const run of this.listeners.get(name) || []) { run(detail); } }

  recall() {
    try {
      this.floating = localStorage.getItem(LAYOUT) === 'floating';
      const kept = JSON.parse(localStorage.getItem(KEEP) || '{}');
      if (TOOLS.includes(kept.tool)) { this.tool = kept.tool; }
      for (const name of ['brush', 'eraser']) { for (const key of ['size', 'hardness', 'opacity']) { if (Number.isFinite(kept[name]?.[key])) { this[name][key] = kept[name][key]; } } }
      for (const name of ['fore', 'back']) { if (['r', 'g', 'b'].every(c => Number.isFinite(kept[name]?.[c]))) { this[name] = kept[name]; } }
    } catch { /* the defaults */ }
  }

  get doc() { return this.picture ? this.picture.history.doc : null; }
  get layer() { return this.doc ? d.activeLayer(this.doc) : null; }
  get history() { return this.picture ? this.picture.history : null; }

  async work(run) {
    this.busy++; this.emit('busy');
    try { return await run(); } finally { this.busy--; this.emit('busy'); }
  }

  // ---- pictures ------------------------------------------------------------------------------------------------------------

  /** Takes a document in and shows it. kept: what drafts.js knows of it from before. */
  async add(doc, name, step, kept = {}) {
    const picture = { id: newId(), name, view: null, history: new History(doc, step), exported: 0, ...kept };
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
    if (this.picture) { this.engine.cancelStroke(); this.picture.view = this.engine.view; }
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

  /** Opens files, each as a picture of its own or as layers of the open one. Gives the problems: [{ name, reason }]. */
  open(files, { asLayer = false } = {}) {
    return this.work(async () => {
      const problems = [];
      for (const file of files) {
        const name = (file.name || '').replace(/\.[^.]+$/, '');
        const target = asLayer ? this.picture : null;
        try {
          if (target) {
            const { tiles } = await openPicture(file, target.history.doc);
            if (this.picture !== target) { continue; }
            this.commit(d.addLayer(this.doc, d.makeLayer({ name: name || this.nextName(), tiles })), { text: t('Js.Step.Image'), icon: 'image-plus' });
          } else {
            const { width, height, tiles } = await openPicture(file);
            await this.add(d.makeDocument(width, height, [d.makeLayer({ name: t('Js.Layer.Background'), tiles })]), name || t('Js.Picture.Untitled'), { text: t('Js.Step.Open'), icon: 'folder-open' });
            this.changed();
          }
        } catch (e) { problems.push({ name: file.name || t('Js.Picture.Untitled'), reason: ['unreadable', 'side', 'pixels'].includes(e.message) ? e.message : 'unreadable' }); }
      }
      return problems;
    });
  }

  /** The picture as a file. */
  export({ type, quality }) {
    const { picture, doc } = this, { revision } = this.history;
    return this.work(async () => {
      const blob = await savePicture(this.engine, doc, { type, quality });
      picture.exported = revision;
      return blob;
    });
  }

  // ---- steps -----------------------------------------------------------------------------------------------------------------

  /** A step of the history. rect: the part of the picture that changed, when it is known. */
  commit(doc, step, rect = null) {
    if (!this.history.commit(doc, step)) { this.engine.show(this.doc); return false; }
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
    const { history } = this;
    this.engine.cancelStroke();
    if (!history.goTo(index)) { return; }
    const { doc } = history;
    this.changed();
    await this.engine.prepare(doc);
    if (this.doc === doc) { this.engine.show(doc); }
  }

  /** Memory: packs what only the history needs and lets go of what nobody needs. */
  async clean() {
    if (this.engine.stroke) { this.tidy(); return; }
    const needed = new Set();
    for (const p of this.pictures) { for (const s of p.history.reachable()) { needed.add(s); } }
    if (!this.engine.gpu.lost) { this.engine.gpu.sweep(needed); }
    for (const p of [...this.pictures]) { await p.history.shrink(p === this.picture ? 2 : 1); }
  }

  // ---- layers ------------------------------------------------------------------------------------------------------------------

  nextName() {
    for (let n = this.doc.layers.length; ; n++) { const name = t('Js.Layer.Numbered', n + 1); if (!this.doc.layers.some(l => l.name === name)) { return name; } }
  }

  activate(id) {
    const doc = d.activate(this.doc, id);
    if (doc === this.doc) { return; }
    this.history.replace(doc);
    this.engine.show(doc);
    this.emit('document'); this.emit('changed');
  }

  addLayer() { this.commit(d.addLayer(this.doc, d.makeLayer({ name: this.nextName() })), { text: t('Js.Step.AddLayer'), icon: 'plus' }); }
  duplicateLayer() { this.commit(d.duplicateLayer(this.doc, this.doc.active, t('Js.Layer.Copy', this.layer.name).slice(0, 80)), { text: t('Js.Step.DuplicateLayer'), icon: 'copy-plus' }); }
  removeLayer() { this.commit(d.removeLayer(this.doc, this.doc.active), { text: t('Js.Step.RemoveLayer'), icon: 'trash' }); }
  moveLayer(id, to) { this.commit(d.moveLayer(this.doc, id, to), { text: t('Js.Step.MoveLayer'), icon: 'layers' }); }

  /** Can the active layer go into the one below? Both have to be seen, or something would vanish or appear. */
  get canMerge() {
    if (!this.doc) { return false; }
    const i = d.indexOf(this.doc, this.doc.active);
    return i > 0 && this.doc.layers[i].visible && this.doc.layers[i - 1].visible;
  }

  mergeLayer() { if (this.canMerge) { this.commit(this.engine.merge(this.doc, this.doc.active), { text: t('Js.Step.Merge'), icon: 'merge' }); } }

  setLayer(id, props) {
    const step = 'visible' in props ? { text: props.visible ? t('Js.Step.ShowLayer') : t('Js.Step.HideLayer'), icon: props.visible ? 'eye' : 'eye-off' }
      : 'opacity' in props ? { text: t('Js.Step.Opacity'), icon: 'droplet' }
        : 'blend' in props ? { text: t('Js.Step.Blend'), icon: 'blend' } : { text: t('Js.Step.RenameLayer'), icon: 'layers' };
    this.commit(d.setLayer(this.doc, id, props), step);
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
    this.emit('layout');
  }

  setPanels(shown) { this.panels = shown; this.emit('panels'); }

  // ---- tool and colours ---------------------------------------------------------------------------------------------------------------

  setTool(tool) { this.tool = tool; this.emit('tool'); this.remember(); }

  /** The settings of the brush or the eraser, whichever is chosen; null for the other tools. */
  get settings() { return this.tool === 'brush' ? this.brush : this.tool === 'eraser' ? this.eraser : null; }

  setSetting(key, value) {
    if (!this.settings || !Number.isFinite(value)) { return; }
    this.settings[key] = key === 'size' ? clamp(Math.round(value), 1, MAX_SIZE) : clamp(value, key === 'opacity' ? 0.01 : 0, 1);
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
