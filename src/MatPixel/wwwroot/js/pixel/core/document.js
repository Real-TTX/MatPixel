/* The document: { width, height, layers, active }. The layers run from the bottom to the top; a layer is { id, name, visible, opacity, blend, tiles }, its tiles
   a Map from the key of a tile (tiles.js) to a snapshot; a missing tile is empty. Nothing here is changed in place: every function gives a new document that
   shares what stayed the same. Pure, no DOM. */
import { Snapshot } from './snapshot.js';
import { allTiles, tileRect } from './tiles.js';
import { isMode } from './blend.js';

let counter = 0;
const newId = () => `l${Date.now().toString(36)}${(counter++).toString(36)}`;

export const makeLayer = (props = {}) => ({ id: newId(), name: '', visible: true, opacity: 1, blend: 'normal', tiles: new Map(), ...props });

/** A layer filled with one colour (a number, see snapshot.js). */
export function filledLayer(width, height, colour, props) {
  const tiles = new Map(allTiles(width, height).map(key => {
    const r = tileRect(key, width, height);
    return [key, Snapshot.solid(r.w, r.h, colour)];
  }));
  return makeLayer({ ...props, tiles });
}

export const makeDocument = (width, height, layers) => ({ width, height, layers, active: layers[layers.length - 1].id });

export const indexOf = (doc, id) => doc.layers.findIndex(l => l.id === id);
export const layerOf = (doc, id) => doc.layers.find(l => l.id === id) || null;
export const activeLayer = doc => layerOf(doc, doc.active);

export const activate = (doc, id) => (doc.active === id || !layerOf(doc, id) ? doc : { ...doc, active: id });

/** Puts a layer above another one (default: above the active one) and makes it the active one. */
export function addLayer(doc, layer, aboveId = doc.active) {
  const layers = doc.layers.slice();
  layers.splice(indexOf(doc, aboveId) + 1, 0, layer);
  return { ...doc, layers, active: layer.id };
}

export function duplicateLayer(doc, id, name) {
  const layer = layerOf(doc, id);
  return addLayer(doc, { ...layer, id: newId(), name }, id);
}

/** The last layer stays: a picture always has one. */
export function removeLayer(doc, id) {
  const i = indexOf(doc, id);
  if (i < 0 || doc.layers.length === 1) { return doc; }
  const layers = doc.layers.filter(l => l.id !== id);
  return { ...doc, layers, active: doc.active === id ? layers[Math.max(0, i - 1)].id : doc.active };
}

/** Moves a layer to a place counted from the bottom. */
export function moveLayer(doc, id, to) {
  const from = indexOf(doc, id);
  const place = Math.max(0, Math.min(doc.layers.length - 1, to));
  if (from < 0 || from === place) { return doc; }
  const layers = doc.layers.slice();
  layers.splice(place, 0, ...layers.splice(from, 1));
  return { ...doc, layers };
}

/** Changes name, visible, opacity or blend; what does not make sense is left as it was. */
export function setLayer(doc, id, props) {
  const layer = layerOf(doc, id);
  if (!layer) { return doc; }
  const next = { ...layer };
  if (typeof props.name === 'string' && props.name.trim()) { next.name = props.name.trim().slice(0, 80); }
  if (typeof props.visible === 'boolean') { next.visible = props.visible; }
  if (Number.isFinite(props.opacity)) { next.opacity = Math.max(0, Math.min(1, props.opacity)); }
  if (isMode(props.blend)) { next.blend = props.blend; }
  const same = ['name', 'visible', 'opacity', 'blend'].every(k => next[k] === layer[k]);
  return same ? doc : replaceLayer(doc, next);
}

export const replaceLayer = (doc, layer) => ({ ...doc, layers: doc.layers.map(l => (l.id === layer.id ? layer : l)) });

/** New snapshots for some tiles of a layer: a Map from key to snapshot; null takes the tile away. */
export function setTiles(doc, id, changes) {
  const layer = layerOf(doc, id);
  const tiles = new Map(layer.tiles);
  for (const [key, snapshot] of changes) {
    if (snapshot && !snapshot.isEmpty) { tiles.set(key, snapshot); } else { tiles.delete(key); }
  }
  return replaceLayer(doc, { ...layer, tiles });
}

/** Every snapshot of the document. */
export function* snapshots(doc) {
  for (const layer of doc.layers) { yield* layer.tiles.values(); }
}

/** The tiles that differ between two documents: [{ before, after }], one of them may be missing. */
export function changes(from, to) {
  const out = [];
  const old = new Map(from.layers.map(l => [l.id, l]));
  for (const layer of to.layers) {
    const was = old.get(layer.id);
    old.delete(layer.id);
    if (was && was.tiles === layer.tiles) { continue; }
    for (const [key, after] of layer.tiles) {
      const before = was ? was.tiles.get(key) : undefined;
      if (before !== after) { out.push({ before, after }); }
    }
    if (was) { for (const [key, before] of was.tiles) { if (!layer.tiles.has(key)) { out.push({ before }); } } }
  }
  for (const gone of old.values()) { for (const before of gone.tiles.values()) { out.push({ before }); } }
  return out;
}
