/* The engine shows a document on a canvas and draws strokes into it. It knows nothing of history, files or panels: the app gives it a document (show), and a
   finished stroke or a merge gives back a new one.

   While somebody paints only one layer changes. So the layers below the active one are kept as one picture, and those above it too when all of them are
   "normal" (mixing them first gives the same result only then); a brush mixes three pictures, however many layers there are, and only where the brush was. */
import { Gpu } from './gpu.js';
import { Stroke } from './stroke.js';
import { activeLayer, indexOf, replaceLayer, setTiles, snapshots } from './document.js';
import { inflate, union } from './tiles.js';

const sameView = (a, b) => a && b && a.z === b.z && a.x === b.x && a.y === b.y;
const sameList = (a, b) => a && a.length === b.length && a.every((l, i) => l === b[i]);

export class Engine {
  /** @param on { zoom(view), lost(), restored() }, all optional */
  constructor(canvas, { budget, on = {} } = {}) {
    this.canvas = canvas;
    this.on = on;
    this.gpu = new Gpu(canvas, { budget });
    this.doc = null;
    this.view = { z: 1, x: 0, y: 0 };
    this.look = { desk: [0.1, 0.1, 0.1], light: [1, 1, 1], dark: [0.87, 0.87, 0.87], ratio: 1 };
    this.stroke = null;
    this.path = null;
    this.queue = [];
    this.dirty = 'all';    // 'all', a rectangle of the picture, or null
    this.shown = null;     // the view the composed picture was made with
    this.below = null;     // { view, layers } of the kept pictures
    this.above = null;
    this.raf = 0;
    this.timer = 0;
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.stroke = this.path = null;
      this.queue = [];
      this.gpu.forget();
      this.on.lost?.();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.gpu.start();
      this.invalidate();
      this.on.restored?.();
    });
  }

  invalidate() { this.dirty = 'all'; this.shown = this.below = this.above = null; this.render(); }

  /** The size of the canvas in screen pixels. */
  resize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) { return; }
    this.canvas.width = w; this.canvas.height = h;
    this.invalidate();
    // at once: a canvas is empty after its size changed
    this.frame();
  }

  setLook(look) { this.look = { ...this.look, ...look }; this.render(); }

  setView(view) {
    if (sameView(this.view, view)) { return; }
    this.view = view;
    this.on.zoom?.(view);
    this.render();
  }

  /** Shows a document. `rect` says which part of it changed (default: anything). */
  show(doc, rect = null) {
    const same = this.doc && doc && this.doc.width === doc.width && this.doc.height === doc.height;
    this.doc = doc;
    this.dirty = rect && same && this.dirty !== 'all' ? union(this.dirty, rect) : 'all';
    this.render();
  }

  /** Unpacks what a document needs, so that it can be shown without gaps. */
  async prepare(doc) {
    const wait = [];
    // a texture that is still there can be shown at once, its bytes may come later
    for (const s of snapshots(doc)) { const held = s.hold(); if (!this.gpu.cache.has(s)) { wait.push(held); } }
    await Promise.all(wait);
  }

  render() {
    if (this.raf) { return; }
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(); });
  }

  // ---- one frame -----------------------------------------------------------------------------------------------------------

  frame() {
    const { gpu, doc, view } = this;
    if (!doc || gpu.lost || !this.canvas.width) { return; }
    gpu.frame++;
    if (this.stroke && this.queue.length) { this.dirty = this.dirty === 'all' ? 'all' : union(this.dirty, this.drawQueue()); }
    const w = this.canvas.width, h = this.canvas.height;
    const target = gpu.target('view', w, h);
    if (!sameView(this.shown, view)) {
      gpu.compose(target, doc, doc.layers, view, { stroke: this.stroke });
      this.shown = view;
    } else if (this.dirty) { this.update(target, w, h); }
    this.dirty = null;
    gpu.present(target, doc, view, this.look);
    if (gpu.missing.size) { this.fetch(); }
    gpu.evict();
    this.listen();
  }

  /** The same view, something changed: only the active layer is mixed again, between the kept pictures of the others. */
  update(target, w, h) {
    const { gpu, doc, view } = this;
    const i = indexOf(doc, doc.active);
    const lower = doc.layers.slice(0, i), upper = doc.layers.slice(i + 1);
    const region = this.dirty === 'all' ? { x: 0, y: 0, w, h }
      : inflate({ x: this.dirty.x * view.z + view.x, y: this.dirty.y * view.z + view.y, w: this.dirty.w * view.z, h: this.dirty.h * view.z }, 4);
    if (lower.length) {
      const kept = gpu.target('below', w, h);
      if (!this.below || !sameView(this.below.view, view) || !sameList(this.below.layers, lower)) {
        gpu.compose(kept, doc, lower, view);
        this.below = { view, layers: lower };
      }
      gpu.copy(kept, target, region);
    }
    gpu.compose(target, doc, [doc.layers[i]], view, { region, clear: !lower.length, stroke: this.stroke });
    if (!upper.length) { return; }
    if (upper.some(l => l.visible && l.blend !== 'normal')) { gpu.compose(target, doc, upper, view, { region, clear: false }); return; }
    const kept = gpu.target('above', w, h);
    if (!this.above || !sameView(this.above.view, view) || !sameList(this.above.layers, upper)) {
      gpu.compose(kept, doc, upper, view);
      this.above = { view, layers: upper };
    }
    gpu.over(kept, target, region);
  }

  /** Tiles that were packed: unpack them and draw again. */
  async fetch() {
    const wanted = [...this.gpu.missing];
    this.gpu.missing.clear();
    await Promise.all(wanted.map(s => s.hold()));
    this.invalidate();
  }

  /** Looks for pixels that are on their way from the graphics card, also when nothing is drawn. */
  listen() {
    if (this.timer || !this.gpu.reads.length) { return; }
    this.timer = setTimeout(() => { this.timer = 0; if (!this.gpu.lost) { this.gpu.poll(); } this.listen(); }, 8);
  }

  /** Reads everything that is still on its way, now. */
  settle() { while (this.gpu.reads.length) { this.gpu.finish(this.gpu.reads[0]); } }

  // ---- strokes --------------------------------------------------------------------------------------------------------------

  /** brush: { erase, colour: [r, g, b] from 0 to 1, size, hardness, opacity, pressure } */
  beginStroke(brush, point) {
    if (this.gpu.lost || !this.doc) { return; }
    this.cancelStroke();
    this.stroke = this.gpu.stroke({ ...brush, layerId: this.doc.active });
    this.path = new Stroke(brush);
    this.moveStroke([point]);
  }

  moveStroke(points) {
    if (!this.stroke) { return; }
    this.queue.push(...this.path.add(points));
    this.render();
  }

  drawQueue() {
    const pieces = this.queue;
    this.queue = [];
    return this.gpu.drawPieces(this.stroke, this.doc, pieces);
  }

  /** The stroke is finished: { doc, rect } with the new document, or null when it touched nothing. */
  endStroke() {
    if (!this.stroke) { return null; }
    this.queue.push(...this.path.end());
    if (this.queue.length) { this.drawQueue(); }
    const { stroke, doc } = this;
    this.stroke = this.path = null;
    const tiles = this.gpu.bake(stroke, doc, activeLayer(doc));
    this.gpu.endStroke(stroke);
    this.listen();
    if (!tiles.size) { this.invalidate(); return null; }
    return { doc: setTiles(doc, stroke.layerId, tiles), rect: stroke.bounds };
  }

  cancelStroke() {
    if (!this.stroke) { return; }
    this.gpu.endStroke(this.stroke);
    this.stroke = this.path = null;
    this.queue = [];
    this.show(this.doc);
  }

  // ---- for the app ------------------------------------------------------------------------------------------------------------

  /** The document with a layer and the one below it as one. */
  merge(doc, id) {
    const i = indexOf(doc, id);
    if (i < 1 || this.gpu.lost) { return doc; }
    const lower = doc.layers[i - 1], upper = doc.layers[i];
    if (!upper.visible || !lower.visible) { return doc; }
    const merged = { ...lower, opacity: 1, tiles: this.gpu.merge(doc, lower, upper) };
    this.listen();
    const without = { ...doc, layers: doc.layers.filter(l => l !== upper), active: lower.id };
    return replaceLayer(without, merged);
  }

  small(doc, layers, most) { const p = this.gpu.small(doc, layers, most); this.listen(); return p; }

  async tiles(doc, each) {
    await this.prepare(doc);
    const work = this.gpu.tiles(doc, async (rect, bytes) => { await each(rect, bytes); setTimeout(() => this.listen()); });
    this.listen();
    return work;
  }

  pixel(x, y) {
    const { doc } = this;
    return !doc || this.gpu.lost || x < 0 || y < 0 || x >= doc.width || y >= doc.height ? null : this.gpu.pixel(doc, x, y);
  }
}
