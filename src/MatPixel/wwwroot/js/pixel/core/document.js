/* The document: { width, height, layers, active, onMask, selection }. Nothing here is changed in place: every function gives a new document that shares what stayed the
   same. Pure, no DOM.
   layers     from the bottom to the top. A layer is { id, kind, name, visible, locked, opacity, blend, parent, tiles, mask, effects, under } and, by its kind, what it is
              made of:  pixels  ·  text { text }  ·  shape { shape }  ·  fill { fill }  ·  adjust { adjust } (no pixels: it changes what is below)  ·  group (no pixels).
              tiles is a Map from the key of a tile (tiles.js) to a snapshot; a missing tile is empty. Text, shapes and fills have their finished pixels in tiles too, so
              whoever only wants to see or save the picture need not know what they are made of.
              parent is the id of the group a layer is in, or null; the layers of a group lie directly below it in the list.
   mask       null or { tiles, rest, on }: one channel, 255 shows, 0 hides; rest is the value of a missing tile
   effects    what lies around the content (effects.js); under are its finished pixels, drawn below those of the layer
   onMask     the brush paints on the mask of the active layer
   selection  null or { tiles, rest: 0, bounds }: a mask of the whole picture */
import { Snapshot } from './snapshot.js';
import { allTiles, tileRect, union } from './tiles.js';
import { isMode } from './blend.js';

let counter = 0;
export const newId = () => `l${Date.now().toString(36)}${(counter++).toString(36)}`;

export const KINDS = ['pixels', 'text', 'shape', 'fill', 'adjust', 'group'];

export const makeLayer = (props = {}) => ({
  id: newId(), kind: 'pixels', name: '', visible: true, locked: false, opacity: 1, blend: props.kind === 'group' ? 'through' : 'normal', parent: null,
  tiles: new Map(), mask: null, effects: [], under: new Map(), ...props
});

/** A layer filled with one colour (a number, see snapshot.js). */
export const filledLayer = (width, height, colour, props) => makeLayer({ ...props, tiles: solidTiles(width, height, colour) });

export const solidTiles = (width, height, colour, channels = 4) => new Map(allTiles(width, height).map(key => {
  const r = tileRect(key, width, height);
  return [key, Snapshot.solid(r.w, r.h, colour, channels)];
}));

export const makeDocument = (width, height, layers) => ({ width, height, layers, active: layers[layers.length - 1].id, onMask: false, selection: null });

export const indexOf = (doc, id) => doc.layers.findIndex(l => l.id === id);
export const layerOf = (doc, id) => doc.layers.find(l => l.id === id) || null;
export const activeLayer = doc => layerOf(doc, doc.active);

export function activate(doc, id, onMask = false) {
  const layer = layerOf(doc, id), mask = onMask && !!layer?.mask;
  return !layer || (doc.active === id && doc.onMask === mask) ? doc : { ...doc, active: id, onMask: mask };
}

export const select = (doc, selection) => (doc.selection === selection ? doc : { ...doc, selection });

// ---- groups -------------------------------------------------------------------------------------------------------------------

/** The layers as a tree from the bottom to the top: [{ layer, nodes }], nodes only for groups. A layer whose group is not in the list stands for itself. */
export function tree(layers) {
  let known = trees.get(layers);
  if (known) { return known; }
  const ids = new Set(layers.map(l => l.id)), below = new Map([[null, []]]);
  for (const l of layers) {
    const parent = l.parent !== null && ids.has(l.parent) ? l.parent : null;
    if (!below.has(parent)) { below.set(parent, []); }
    below.get(parent).push(l);
  }
  const nodes = parent => (below.get(parent) || []).map(layer => (layer.kind === 'group' ? { layer, nodes: nodes(layer.id) } : { layer, nodes: null }));
  trees.set(layers, known = nodes(null));
  return known;
}
const trees = new WeakMap();

/** The first and the last place of a layer with everything that is in it. */
export function blockOf(doc, id) {
  const end = indexOf(doc, id), inside = new Set([id]);
  let start = end;
  while (start > 0 && inside.has(doc.layers[start - 1].parent)) { start--; inside.add(doc.layers[start].id); }
  return [start, end];
}

export const insideOf = (doc, id) => { const [from, to] = blockOf(doc, id); return doc.layers.slice(from, to); };

/** The groups a layer is in, the nearest first. */
export function parentsOf(doc, layer) {
  const out = [];
  for (let p = layer && layerOf(doc, layer.parent); p; p = layerOf(doc, p.parent)) { out.push(p); }
  return out;
}

/** Can it be seen? A layer in a hidden group cannot. */
export const isShown = (doc, layer) => layer.visible && parentsOf(doc, layer).every(p => p.visible);
export const isLocked = (doc, layer) => layer.locked || parentsOf(doc, layer).some(p => p.locked);

/** Puts a layer above another one (default: above the active one), into the same group, and makes it the active one. */
export function addLayer(doc, layer, aboveId = doc.active) {
  const layers = doc.layers.slice(), above = layerOf(doc, aboveId);
  layers.splice(indexOf(doc, aboveId) + 1, 0, { ...layer, parent: above ? above.parent : null });
  return { ...doc, layers, active: layer.id, onMask: false };
}

export function duplicateLayer(doc, id, name) {
  const [from, to] = blockOf(doc, id), block = doc.layers.slice(from, to + 1), ids = new Map(block.map(l => [l.id, newId()]));
  const copies = block.map(l => ({ ...l, id: ids.get(l.id), parent: ids.get(l.parent) ?? l.parent, name: l.id === id ? name : l.name }));
  const layers = doc.layers.slice();
  layers.splice(to + 1, 0, ...copies);
  return { ...doc, layers, active: ids.get(id), onMask: false };
}

/** Takes a layer away, a group with everything in it. The last one stays: a picture always has one. */
export function removeLayer(doc, id) {
  if (indexOf(doc, id) < 0) { return doc; }
  const [from, to] = blockOf(doc, id);
  if (to - from + 1 === doc.layers.length) { return doc; }
  const gone = new Set(doc.layers.slice(from, to + 1).map(l => l.id)), layers = doc.layers.filter(l => !gone.has(l.id));
  if (!gone.has(doc.active)) { return { ...doc, layers }; }
  return { ...doc, layers, active: layers[Math.max(0, from - 1)].id, onMask: false };
}

/** Moves a layer (with what is in it) next to another one. where: 'above', 'below', or 'into' for the top of a group. */
export function moveLayer(doc, id, anchorId, where) {
  const layer = layerOf(doc, id), anchor = layerOf(doc, anchorId);
  if (!layer || !anchor || id === anchorId || (where === 'into' && anchor.kind !== 'group')) { return doc; }
  const [from, to] = blockOf(doc, id), at = indexOf(doc, anchorId);
  if (at >= from && at <= to) { return doc; }
  const block = doc.layers.slice(from, to + 1), rest = { ...doc, layers: doc.layers.filter((l, i) => i < from || i > to) };
  const [first, last] = blockOf(rest, anchorId);
  const place = where === 'above' ? last + 1 : where === 'below' ? first : last;
  const parent = where === 'into' ? anchorId : anchor.parent;
  block[block.length - 1] = layer.parent === parent ? layer : { ...layer, parent };
  rest.layers.splice(place, 0, ...block);
  return rest.layers.every((l, i) => l === doc.layers[i]) ? doc : rest;
}

/** One step up or down among its neighbours; at the end of a group it leaves the group. */
export function shiftLayer(doc, id, up) {
  const layer = layerOf(doc, id), beside = doc.layers.filter(l => l.parent === layer?.parent), next = beside[beside.indexOf(layer) + (up ? 1 : -1)];
  if (!layer) { return doc; }
  if (next) { return moveLayer(doc, id, next.id, up ? 'above' : 'below'); }
  return layer.parent ? moveLayer(doc, id, layer.parent, up ? 'above' : 'below') : doc;
}

/** Puts a layer into a new group in its place. */
export function groupLayer(doc, id, group) {
  const layer = layerOf(doc, id), layers = doc.layers.slice(), at = indexOf(doc, id);
  layers.splice(at, 1, { ...layer, parent: group.id }, { ...group, parent: layer.parent });
  return { ...doc, layers, active: group.id, onMask: false };
}

/** The layers of a group take its place. */
export function ungroup(doc, id) {
  const group = layerOf(doc, id);
  if (group?.kind !== 'group') { return doc; }
  const layers = doc.layers.filter(l => l !== group).map(l => (l.parent === id ? { ...l, parent: group.parent } : l));
  if (!layers.length) { return doc; }
  return { ...doc, layers, active: layers[Math.max(0, indexOf(doc, id) - 1)].id, onMask: false };
}

// ---- one layer ---------------------------------------------------------------------------------------------------------------------

/** Changes name, visible, locked, opacity or blend; what does not make sense is left as it was. */
export function setLayer(doc, id, props) {
  const layer = layerOf(doc, id);
  if (!layer) { return doc; }
  const next = { ...layer };
  if (typeof props.name === 'string' && props.name.trim()) { next.name = props.name.trim().slice(0, 80); }
  if (typeof props.visible === 'boolean') { next.visible = props.visible; }
  if (typeof props.locked === 'boolean') { next.locked = props.locked; }
  if (Number.isFinite(props.opacity)) { next.opacity = Math.max(0, Math.min(1, props.opacity)); }
  if (isMode(props.blend) || (props.blend === 'through' && layer.kind === 'group')) { next.blend = props.blend; }
  const same = ['name', 'visible', 'locked', 'opacity', 'blend'].every(k => next[k] === layer[k]);
  return same ? doc : replaceLayer(doc, next);
}

export const replaceLayer = (doc, layer) => ({ ...doc, layers: doc.layers.map(l => (l.id === layer.id ? layer : l)) });

/** New snapshots for some tiles: a Map from key to snapshot; null takes the tile away. */
export function withTiles(tiles, changes) {
  const next = new Map(tiles);
  for (const [key, snapshot] of changes) { if (snapshot && !snapshot.isEmpty) { next.set(key, snapshot); } else { next.delete(key); } }
  return next;
}

export const setTiles = (doc, id, changes) => { const layer = layerOf(doc, id); return replaceLayer(doc, { ...layer, tiles: withTiles(layer.tiles, changes) }); };

/** The same for its mask, where an empty tile means something: it hides. */
export function setMaskTiles(doc, id, changes) {
  const layer = layerOf(doc, id), tiles = new Map(layer.mask.tiles);
  for (const [key, s] of changes) { if (s.solid === layer.mask.rest) { tiles.delete(key); } else { tiles.set(key, s); } }
  return replaceLayer(doc, { ...layer, mask: { ...layer.mask, tiles } });
}

/** A layer as plain pixels: what a text, a shape or a fill looks like stays, what it was made of goes. */
export function toPixels(layer) {
  const { text, shape, fill, ...rest } = layer;
  return { ...rest, kind: 'pixels' };
}

/** The part of the picture with content in some tiles, or null. The bytes have to be at hand (Engine.prepare). */
export function boundsOf(tiles, width, height) {
  let all = null;
  for (const [key, s] of tiles) {
    const b = s.box;
    if (b) { const t = tileRect(key, width, height); all = union(all, { x: t.x + b.x, y: t.y + b.y, w: b.w, h: b.h }); }
  }
  return all;
}

// ---- snapshots ------------------------------------------------------------------------------------------------------------------------

/** Every Map of tiles in the document with a name of its own. */
export function* planes(doc) {
  for (const l of doc.layers) {
    if (l.tiles?.size) { yield [`${l.id}/pixels`, l.tiles]; }
    if (l.mask) { yield [`${l.id}/mask`, l.mask.tiles]; }
    if (l.under?.size) { yield [`${l.id}/under`, l.under]; }
  }
  if (doc.selection) { yield ['/selection', doc.selection.tiles]; }
}

/** Every snapshot of the document. */
export function* snapshots(doc) { for (const [, tiles] of planes(doc)) { yield* tiles.values(); } }

/** The tiles that differ between two documents: [{ before, after }], one of them may be missing. */
export function changes(from, to) {
  const out = [], old = new Map(planes(from));
  for (const [name, tiles] of planes(to)) {
    const was = old.get(name);
    old.delete(name);
    if (was === tiles) { continue; }
    for (const [key, after] of tiles) {
      const before = was?.get(key);
      if (before !== after) { out.push({ before, after }); }
    }
    if (was) { for (const [key, before] of was) { if (!tiles.has(key)) { out.push({ before }); } } }
  }
  for (const gone of old.values()) { for (const before of gone.values()) { out.push({ before }); } }
  return out;
}
