/* The engine shows a document on a canvas and draws into it: strokes, fills, gradients, moved pixels, filters. It knows nothing of history, files or panels: the app gives it a
   document (show), and whatever is finished gives back a new one.

   While somebody paints only one layer changes. So everything below the active layer is kept as one picture, and what is above it too when all of that is "normal" (mixing it
   first gives the same result only then); a brush mixes three pictures, however many layers there are, and only where the brush was. */
import { Gpu, isOpen } from './gpu.js';
import { Stroke } from './stroke.js';
import * as d from './document.js';
import { allTiles, inflate, intersect, outward, tilesIn, union } from './tiles.js';
import { around4, corners, IDENTITY, inverse, isSame, isShift, move } from './matrix.js';
import { applyFilter, drawEffects, feather } from './filters.js';
import { selectionOf } from './mask.js';

const sameView = (a, b) => a && b && a.z === b.z && a.x === b.x && a.y === b.y;
const sameList = (a, b) => a && a.length === b.length && a.every((l, i) => l === b[i]);
const whole = doc => ({ x: 0, y: 0, w: doc.width, h: doc.height });

/** What lies on each other, from the bottom to the top: single layers, and groups that are mixed for themselves with all of their layers. */
export function unitsOf(layers) {
  const out = [];
  const go = nodes => {
    for (const { layer, nodes: inside } of nodes) {
      if (!layer.visible) { continue; }
      if (inside && isOpen(layer)) { go(inside); } else { out.push({ layer, layers: inside ? [...flat(inside), layer] : [layer] }); }
    }
  };
  go(d.tree(layers));
  return out;
}
const flat = nodes => nodes.flatMap(({ layer, nodes: inside }) => (inside ? [...flat(inside), layer] : [layer]));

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
    this.chosen = null;    // { view, selection } of the line around the selection
    this.shift = { x: 0, y: 0 };   // the selection while somebody moves it
    this.quiet = false;    // no line around the selection
    this.warp = null;      // pixels that are being moved
    this.raf = 0;
    this.timer = 0;
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.stroke = this.path = this.warp = null;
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

  invalidate() { this.dirty = 'all'; this.shown = this.below = this.above = this.chosen = null; this.render(); }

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
    for (const s of d.snapshots(doc)) { const held = s.hold(); if (!this.gpu.cache.has(s)) { wait.push(held); } }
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
    if (this.stroke && this.path && this.isMoving) {
      this.isMoving = false;
      const changed = [gpu.dropTail(this.stroke), this.drawQueue(), gpu.drawTail(this.stroke, doc, this.path.rest())].filter(Boolean);
      if (this.dirty !== 'all') { this.dirty = [this.dirty, ...changed].filter(Boolean).reduce((a, b) => union(a, b), null); }
    }
    const w = this.canvas.width, h = this.canvas.height;
    const target = gpu.target('view', w, h);
    if (!sameView(this.shown, view)) {
      gpu.compose(target, doc, doc.layers, view, { stroke: this.stroke });
      this.shown = view;
    } else if (this.dirty) { this.update(target, w, h); }
    this.dirty = null;
    gpu.present(target, doc, view, this.look, this.ants(w, h));
    if (gpu.missing.size) { this.fetch(); }
    gpu.evict();
    this.listen();
  }

  /** The same view, something changed: only the active layer (or the group it is in) is mixed again, between the kept pictures of the others. */
  update(target, w, h) {
    const { gpu, doc, view } = this;
    const region = this.dirty === 'all' ? { x: 0, y: 0, w, h }
      : inflate({ x: this.dirty.x * view.z + view.x, y: this.dirty.y * view.z + view.y, w: this.dirty.w * view.z, h: this.dirty.h * view.z }, 4);
    const units = unitsOf(doc.layers), i = units.findIndex(u => u.layers.some(l => l.id === doc.active)), { stroke } = this;
    if (i < 0) { gpu.compose(target, doc, doc.layers, view, { region, stroke }); return; }
    const lower = units.slice(0, i).flatMap(u => u.layers), upper = units.slice(i + 1), upperLayers = upper.flatMap(u => u.layers);
    if (lower.length) {
      const kept = gpu.target('below', w, h);
      if (!this.below || !sameView(this.below.view, view) || !sameList(this.below.layers, lower)) {
        gpu.compose(kept, doc, lower, view);
        this.below = { view, layers: lower };
      }
      gpu.copy(kept, target, region);
    }
    gpu.compose(target, doc, units[i].layers, view, { region, clear: !lower.length, stroke });
    if (!upper.length) { return; }
    if (upper.some(({ layer }) => layer.blend !== 'normal' || layer.kind === 'adjust')) { gpu.compose(target, doc, upperLayers, view, { region, clear: false }); return; }
    const kept = gpu.target('above', w, h);
    if (!this.above || !sameView(this.above.view, view) || !sameList(this.above.layers, upperLayers)) {
      gpu.compose(kept, doc, upperLayers, view);
      this.above = { view, layers: upperLayers };
    }
    gpu.over(kept, target, region);
  }

  /** The line around the selection: it runs, so the next frame comes by itself. */
  ants(w, h) {
    const { gpu, doc, view, shift } = this, { selection } = doc;
    if (!selection || this.quiet) { return null; }
    const target = gpu.target('ants', w, h, gpu.gl.R8), moved = shift.x || shift.y ? { z: view.z, x: view.x + shift.x * view.z, y: view.y + shift.y * view.z } : view;
    if (!this.chosen || !sameView(this.chosen.view, moved) || this.chosen.selection !== selection) {
      gpu.maskPicture(target, doc, selection, moved);
      this.chosen = { view: moved, selection };
    }
    if (!this.march) { this.march = setTimeout(() => { this.march = 0; this.render(); }, 125); }
    return { target, time: Math.floor(performance.now() / 125) % 8 };
  }

  setQuiet(quiet) { if (this.quiet !== quiet) { this.quiet = quiet; this.render(); } }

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

  /** brush: { erase, colour: [r, g, b] from 0 to 1, size, hardness, opacity, pressure, from }; from: { x, y, all } = how far away the clone stamp takes its pixels, from this layer
      or from all of them. On a mask `value` counts: 0 hides, 1 shows. */
  beginStroke(brush, point) {
    const { doc, gpu } = this;
    if (gpu.lost || !doc) { return; }
    this.cancelStroke();
    let paint = null;
    if (brush.from && !doc.onMask) {
      const sheet = this.sheetOf(doc, brush.from.all ? null : d.activeLayer(doc));
      if (!sheet) { this.fetch(); return; }
      paint = { kind: 'sheet', sheet, warp: move(-brush.from.x, -brush.from.y) };
    }
    this.stroke = gpu.stroke({ ...brush, paint, layerId: doc.active, onMask: doc.onMask, value: brush.erase ? 0 : brush.value ?? 1, selection: doc.selection });
    this.path = new Stroke(brush);
    this.moveStroke([point]);
  }

  /** The pixels of a layer, or of the finished picture, as a sheet. */
  sheetOf(doc, layer) {
    const { gpu } = this;
    if (layer) { return gpu.sheet(layer.tiles, doc.width, doc.height); }
    const tiles = gpu.newTiles(doc, allTiles(doc.width, doc.height), (target, view) => gpu.compose(target, doc, doc.layers, view), { read: false });
    const sheet = gpu.sheet(tiles, doc.width, doc.height);
    for (const s of tiles.values()) { gpu.drop(s); }
    return sheet;
  }

  moveStroke(points) {
    if (!this.path) { return; }
    this.queue.push(...this.path.add(points));
    this.isMoving = true;
    this.render();
  }

  drawQueue() {
    const pieces = this.queue;
    this.queue = [];
    return this.gpu.drawPieces(this.stroke, this.doc, pieces);
  }

  /** The stroke is finished: { doc, rect } with the new document, or null when it touched nothing. */
  endStroke() {
    if (!this.stroke || !this.path) { return null; }
    this.gpu.dropTail(this.stroke);
    this.queue.push(...this.path.end());
    if (this.queue.length) { this.drawQueue(); }
    const { stroke, doc } = this;
    this.stroke = this.path = null;
    return this.keep(doc, stroke, stroke.bounds);
  }

  /** What a stroke changed becomes part of the document. */
  keep(doc, stroke, rect) {
    const { gpu } = this, layer = d.layerOf(doc, stroke.layerId), tiles = rect ? gpu.bake(stroke, doc, layer) : new Map();
    gpu.endStroke(stroke);
    this.listen();
    if (!tiles.size) { this.invalidate(); return null; }
    const next = stroke.onMask ? d.setMaskTiles(doc, layer.id, tiles) : d.setTiles(doc, layer.id, tiles);
    const reach = layer.effects.length ? 1000 : 0;
    return { doc: this.refresh(next, layer.id, rect), rect: reach ? inflate(rect, reach) : rect };
  }

  cancelStroke() {
    if (!this.stroke || this.warp) { return; }
    this.gpu.endStroke(this.stroke);
    this.stroke = this.path = null;
    this.queue = [];
    this.show(this.doc);
  }

  /** The effects around a layer after its pixels changed (rect: where). */
  refresh(doc, id, rect = null) {
    const layer = d.layerOf(doc, id);
    if (!layer.effects.length && !layer.under.size) { return doc; }
    const under = drawEffects(this.gpu, doc, layer, rect);
    this.listen();
    return d.replaceLayer(doc, { ...layer, under });
  }

  /** How the effects of a layer would look, for the part that is on the screen; drop() afterwards. */
  withLook(doc, id) {
    const layer = d.layerOf(doc, id), under = drawEffects(this.gpu, doc, layer, null, { read: false, seen: this.seen });
    return { doc: d.replaceLayer(doc, { ...layer, under }), drop: () => { for (const s of under.values()) { this.gpu.drop(s); } } };
  }

  /** The part of the picture on the screen. */
  get seen() { const { view, canvas } = this; return { x: -view.x / view.z, y: -view.y / view.z, w: canvas.width / view.z, h: canvas.height / view.z }; }

  // ---- paint that covers everything chosen: a gradient while it is drawn, a fill at once ------------------------------------------

  /** Shows paint on the active layer (on its mask: grey, from 0 = hides to 1 = shows) until keepPaint() or cancelStroke(). */
  showPaint(paint, opacity = 1) {
    const { doc, gpu } = this;
    if (gpu.lost || !doc) { return; }
    if (this.stroke) { Object.assign(this.stroke, { paint, opacity }); } else { this.stroke = gpu.stroke({ layerId: doc.active, onMask: doc.onMask, selection: doc.selection, all: true, paint, opacity }); }
    this.show(doc, doc.selection ? doc.selection.bounds : whole(doc));
  }

  keepPaint() {
    const { stroke, doc } = this;
    if (!stroke || !stroke.all || this.warp) { return null; }
    this.stroke = null;
    return this.keep(doc, stroke, doc.selection ? doc.selection.bounds : whole(doc));
  }

  /** Fills what is chosen (or everything, or what `tiles` cover) with a colour [r, g, b], or takes it away (erase). On a mask `value` counts. */
  fill(doc, { colour, erase = false, value = 1, opacity = 1, tiles = null, onMask = doc.onMask }) {
    const stroke = this.gpu.stroke({ layerId: doc.active, onMask, value, erase, colour, opacity, selection: doc.selection, all: !tiles });
    if (tiles) { this.gpu.coverWith(stroke, doc, tiles); }
    return this.keep(doc, stroke, tiles ? stroke.bounds : doc.selection ? doc.selection.bounds : whole(doc));
  }

  /** Paint as tiles of its own: how a fill layer looks. */
  paintTiles(doc, paint) {
    const tiles = this.gpu.bake(this.gpu.stroke({ layerId: 'fill', all: true, paint }), doc, d.makeLayer({ id: 'fill' }));
    this.listen();
    return tiles;
  }

  // ---- moving pixels ---------------------------------------------------------------------------------------------------------------

  /** Takes what is chosen on the active layer (or all of it) into the hand: { bounds } of it, or null when there is nothing. The layer looks as if the pixels were gone until
      setWarp() says where they are now; endWarp() puts them down, cancelWarp() back. onlyLook: the app draws the layer itself in the end (text, shapes). */
  beginWarp({ onlyLook = false, crisp = false } = {}) {
    const { doc, gpu } = this, layer = d.activeLayer(doc);
    if (gpu.lost || !layer.tiles.size) { return null; }
    this.cancelStroke();
    const selection = onlyLook ? null : doc.selection, plain = { ...layer, kind: 'pixels', visible: true, opacity: 1, blend: 'normal', parent: null, under: new Map() };
    let lifted = layer.tiles, left = new Map(), bounds;
    if (selection) {
      const keys = [...selection.tiles.keys()].filter(key => layer.tiles.has(key));
      if (!keys.length) { return null; }
      lifted = gpu.newTiles(doc, keys, (target, view) => gpu.compose(target, doc, [{ ...plain, mask: { ...selection, on: true } }], view));
      bounds = d.boundsOf(lifted, doc.width, doc.height);
      const hole = gpu.bake(gpu.stroke({ layerId: layer.id, erase: true, all: true, selection }), doc, layer);
      left = d.withTiles(layer.tiles, hole);
    } else { bounds = d.boundsOf(layer.tiles, doc.width, doc.height); }
    if (!bounds) { return null; }
    const sheet = gpu.sheet(lifted, doc.width, doc.height), moves = !selection && layer.mask;
    const keepSheet = moves ? gpu.sheet(layer.mask.tiles, doc.width, doc.height, 1) : null;
    if (!sheet || (moves && !keepSheet)) { gpu.dropSheet(sheet); this.fetch(); return null; }
    const base = d.replaceLayer(doc, { ...layer, tiles: left, under: new Map() });
    // what it looks like while it moves has the effects in it
    let look = sheet;
    if (layer.under.size) {
      const tiles = gpu.newTiles(doc, allTiles(doc.width, doc.height), (target, view) => gpu.compose(target, doc, [{ ...plain, under: layer.under, mask: null }], view), { read: false });
      look = gpu.sheet(tiles, doc.width, doc.height);
      for (const s of tiles.values()) { gpu.drop(s); }
    }
    this.warp = { doc, base, layer, selection, bounds, sheet, matrix: IDENTITY, crisp };
    this.stroke = gpu.stroke({ layerId: layer.id, all: true, paint: { kind: 'sheet', sheet: look, warp: IDENTITY, crisp }, keepSheet, keepRest: layer.mask?.rest });
    this.listen();
    this.show(base);
    return { bounds };
  }

  /** Where the pixels are now: the matrix from where they were (matrix.js). */
  setWarp(matrix) {
    const back = inverse(matrix);
    if (!this.warp || !back) { return; }
    this.warp.matrix = matrix;
    this.stroke.paint.warp = back;
    this.show(this.doc);
  }

  /** The pixels stay where they are: { doc, rect }, or null when nothing moved. */
  endWarp() {
    const { warp, stroke, gpu } = this;
    if (!warp) { return null; }
    this.warp = this.stroke = null;
    const { doc, base, layer, selection, bounds, sheet, matrix } = warp;
    if (isSame(matrix, IDENTITY)) { this.letGo(warp, stroke); this.show(doc); return null; }
    const to = reached(bounds, matrix, base), put = { ...stroke, paint: { ...stroke.paint, sheet, most: 32 } };
    let next = to ? d.setTiles(base, layer.id, gpu.bake(put, base, d.layerOf(base, layer.id), to)) : base;
    if (stroke.keepSheet) { next = d.setMaskTiles(next, layer.id, gpu.bakeKeep(put, doc, layer)); }
    if (selection) { next = { ...next, selection: this.warpSelection(doc, selection, matrix) }; }
    this.letGo(warp, stroke);
    next = this.refresh(next, layer.id);
    this.listen();
    return { doc: next, rect: null };
  }

  cancelWarp() {
    const { warp, stroke } = this;
    if (!warp) { return; }
    this.warp = this.stroke = null;
    this.letGo(warp, stroke);
    this.show(warp.doc);
  }

  letGo(warp, stroke) {
    if (stroke.paint.sheet !== warp.sheet) { this.gpu.dropSheet(warp.sheet); }
    this.gpu.endStroke(stroke);
  }

  /** The selection after everything in it moved. */
  warpSelection(doc, selection, matrix) {
    const { gpu } = this, to = reached(selection.bounds, matrix, doc);
    if (!to) { return null; }
    const keepSheet = gpu.sheet(selection.tiles, doc.width, doc.height, 1);
    if (!keepSheet) { return selection; }
    const stroke = gpu.stroke({ layerId: '', all: true, keepSheet, keepRest: 0, paint: { kind: 'sheet', warp: inverse(matrix), most: 32 } });
    const tiles = gpu.newTiles(doc, tilesIn(to, doc.width, doc.height), (target, view) => gpu.maskPicture(target, doc, selection, view, stroke), { channels: 1 });
    gpu.endStroke(stroke);
    this.listen();
    return { tiles, rest: 0, bounds: to };
  }

  /** Shows the selection somewhere else while somebody moves it. */
  shiftSelection(x, y) { this.shift = { x, y }; this.render(); }

  // ---- the whole picture ----------------------------------------------------------------------------------------------------------------

  /** Every layer, mask and the selection in a picture of another size, moved by a matrix. redraw(layer, matrix) may answer for layers that are not made of pixels. */
  remake(doc, width, height, matrix, { crisp = false, redraw = () => null } = {}) {
    const { gpu } = this, warp = inverse(matrix), size = { width, height }, keys = allTiles(width, height), plain = isSame(matrix, IDENTITY);
    const pixels = tiles => {
      if (!tiles.size) { return tiles; }
      const sheet = gpu.sheet(tiles, doc.width, doc.height), stroke = gpu.stroke({ layerId: 'new', all: true, paint: { kind: 'sheet', sheet, warp, most: 32, crisp } });
      const out = gpu.newTiles(size, keys, (target, view) => gpu.compose(target, size, [d.makeLayer({ id: 'new' })], view, { stroke }));
      gpu.endStroke(stroke);
      return out;
    };
    const mask = (m, rest = m.rest) => {
      const keepSheet = gpu.sheet(m.tiles, doc.width, doc.height, 1), stroke = gpu.stroke({ layerId: '', all: true, keepSheet, keepRest: rest, paint: { kind: 'sheet', warp, most: 32, crisp } });
      const tiles = gpu.newTiles(size, keys, (target, view) => gpu.maskPicture(target, size, m, view, stroke), { channels: 1 });
      gpu.endStroke(stroke);
      return { ...m, tiles };
    };
    let next = { ...size, active: doc.active, onMask: doc.onMask, layers: doc.layers.map(layer => {
      const own = redraw(layer, matrix, size);
      return { ...layer, ...(own || { tiles: pixels(layer.tiles) }), mask: layer.mask && mask(layer.mask), under: new Map() };
    }), selection: null };
    if (doc.selection && !plain) {
      const to = intersect(around4(corners(doc.selection.bounds, matrix)), whole(size));
      if (to) { next.selection = { ...mask(doc.selection, 0), bounds: outward(to) }; }
    }
    for (const l of doc.layers) { next = this.refresh(next, l.id); }
    this.listen();
    return next;
  }

  // ---- filters and selections ------------------------------------------------------------------------------------------------------------

  /** The document with a filter on the active layer. look: only to see it, for the part that is on the screen; drop() afterwards. */
  filter(doc, filter, { look = false } = {}) {
    const layer = d.activeLayer(doc), { gpu } = this;
    const tiles = applyFilter(gpu, doc, layer, filter, doc.selection, { read: !look, seen: look ? this.seen : null });
    this.listen();
    const next = d.replaceLayer(doc, { ...layer, tiles: new Map([...layer.tiles, ...tiles]) });
    return { doc: look ? next : this.refresh(next, layer.id), drop: () => { for (const s of tiles.values()) { gpu.drop(s); } } };
  }

  feather(doc, selection, radius) {
    const tiles = feather(this.gpu, doc, selection, radius);
    this.listen();
    return selectionOf(tiles, doc.width, doc.height);
  }

  /** The bytes of the tiles of some layers mixed, or of one layer alone: Map from the key to a snapshot that can be read at once. */
  async pixels(doc, layers) {
    await this.prepare(doc);
    const alone = layers.length === 1 && layers[0];
    const tiles = alone ? alone.tiles : this.gpu.newTiles(doc, allTiles(doc.width, doc.height), (target, view) => this.gpu.compose(target, doc, layers, view));
    await Promise.all([...tiles.values()].map(s => s.hold()));
    for (const s of tiles.values()) { s.now(); if (!alone) { this.gpu.drop(s); } }
    return tiles;
  }

  // ---- for the app ------------------------------------------------------------------------------------------------------------

  /** Some layers become one in the place of the last of them: `into` says which layer it is afterwards. */
  flatten(doc, layers, into) {
    const { gpu } = this, places = [];
    for (const l of layers) { for (const key of [...l.tiles.keys(), ...l.under.keys()]) { places.push(key); } }
    const tiles = gpu.flat(doc, layers, [...new Set(places)], key => into.tiles.get(key));
    this.listen();
    const gone = new Set(layers), at = doc.layers.indexOf(layers[layers.length - 1]), out = doc.layers.filter(l => !gone.has(l));
    const { text, shape, fill, adjust, ...rest } = into;
    const merged = { ...rest, kind: 'pixels', visible: true, opacity: 1, blend: into.blend === 'through' ? 'normal' : into.blend, mask: null, effects: [], under: new Map(), tiles: d.withTiles(new Map(), tiles) };
    out.splice(at - layers.length + 1, 0, merged);
    return { ...doc, layers: out, active: merged.id, onMask: false };
  }

  /** The document with a layer (or group) and the one below it as one, a group alone as one layer. */
  merge(doc, id) {
    const layer = d.layerOf(doc, id), below = belowOf(doc, layer);
    if (!layer || this.gpu.lost) { return doc; }
    const own = l => [...d.insideOf(doc, l.id), l];
    if (!below) { return layer.kind === 'group' && d.insideOf(doc, id).length ? this.flatten(doc, own(layer), layer) : doc; }
    if (!layer.visible || !below.visible) { return doc; }
    const lower = own(below), upper = own(layer);
    // the lower one keeps its blend mode towards what is below it, so it is mixed plainly here; its opacity and its mask are worked in
    const plain = lower.map(l => (l === below ? { ...l, blend: 'normal' } : l));
    const swapped = { ...doc, layers: doc.layers.map(l => (l === below ? plain[plain.length - 1] : l)) };
    return this.flatten(swapped, [...plain, ...upper], { ...below });
  }

  small(doc, layers, most, mask = null) { const p = this.gpu.small(doc, layers, most, mask); this.listen(); return p; }

  /** The bytes of the finished picture (or of some layers, or of a part of it), tile by tile. */
  async tiles(doc, each, layers = doc.layers, box = null) {
    await this.prepare(doc);
    const work = this.gpu.tiles(doc, async (rect, bytes) => { await each(rect, bytes); setTimeout(() => this.listen()); }, layers, box);
    this.listen();
    return work;
  }

  pixel(x, y, layers = this.doc?.layers) {
    const { doc } = this;
    return !doc || this.gpu.lost || x < 0 || y < 0 || x >= doc.width || y >= doc.height ? null : this.gpu.pixel(doc, x, y, layers);
  }
}

/** The layer right below another one in the same group. */
export function belowOf(doc, layer) {
  const beside = doc.layers.filter(l => l.parent === layer?.parent);
  return beside[beside.indexOf(layer) - 1] || null;
}

/** The part of the picture some pixels reach after a matrix: exactly when they only move by whole pixels, else with what the edges get between them. */
const reached = (bounds, matrix, doc) => intersect(outward(inflate(around4(corners(bounds, matrix)), isShift(matrix) ? 0 : 2)), whole(doc));
