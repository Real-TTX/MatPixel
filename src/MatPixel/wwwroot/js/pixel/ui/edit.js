/* What somebody can do to the picture: selection, clipboard, layers, masks, adjustments, effects, the whole picture. Every function takes the app and makes one step of the history.
   Whoever calls them has settled what was open (app.settle). */
import * as d from '../core/document.js';
import { cleanAdjust } from '../core/adjust.js';
import { cleanEffects } from '../core/effects.js';
import { fromHex, toHex, toNumber } from '../core/color.js';
import { moveShape, moveText, shapeTiles, textTiles } from '../core/draw.js';
import { cleanFill, describe, restore } from '../core/layers.js';
import { coveredBy, everything, invertTiles, selectionOf } from '../core/mask.js';
import { apply, move, multiply, rotate, scale } from '../core/matrix.js';
import { openPicture, tilesPng } from '../core/io.js';
import { belowOf } from '../core/engine.js';
import { t } from './texts.js';

const say = (text, tone = 'warning') => window.MatUi.toast(text, { tone });
export const share = ({ r, g, b }) => [r / 255, g / 255, b / 255];
/** What a colour means on a mask: black hides, white shows; what is nearly black or white counts as it. */
export function maskValue({ r, g, b }) { const v = (r * 0.299 + g * 0.587 + b * 0.114) / 255; return v < 0.12 ? 0 : v > 0.88 ? 1 : v; }

// ---- may somebody paint here? ----------------------------------------------------------------------------------------------------------

/** The document somebody can paint into, or null after saying why not. An adjustment or a group has no pixels: there the brush paints on its mask, which it gets now.
    mask: false for what cannot go onto a mask. */
export function paintable(app, { mask = true } = {}) {
  const { doc, layer } = app;
  if (!layer || app.engine.gpu.lost) { return null; }
  if (d.isLocked(doc, layer)) { say(t('Js.Paint.Locked', layer.name)); return null; }
  if (!d.isShown(doc, layer)) { say(t('Js.Paint.Hidden', layer.name)); return null; }
  if (doc.onMask && mask) { return layer.mask.on ? doc : d.replaceLayer(doc, { ...layer, mask: { ...layer.mask, on: true } }); }
  if (layer.kind === 'adjust' || layer.kind === 'group') {
    if (!mask) { say(t('Js.Paint.NoPixels', layer.name)); return null; }
    return { ...d.replaceLayer(doc, { ...layer, mask: layer.mask || newMask() }), onMask: true };
  }
  if (layer.kind !== 'pixels') { say(t('Js.Paint.Pixels', layer.name)); return null; }
  return doc.onMask ? { ...doc, onMask: false } : doc;
}

const newMask = (selection = null) => (selection ? { tiles: selection.tiles, rest: 0, on: true } : { tiles: new Map(), rest: 255, on: true });

// ---- selection -----------------------------------------------------------------------------------------------------------------------------

export function choose(app, selection, step = { text: t('Js.Step.Select'), icon: 'square-dashed' }) {
  if (!selection && !app.doc.selection) { return; }
  app.commit(d.select(app.doc, selection), step);
}
export const selectAll = app => choose(app, everything(app.doc.width, app.doc.height));
export const deselect = app => choose(app, null, { text: t('Js.Step.Deselect'), icon: 'square-dashed' });
export function invertSelection(app) {
  const { doc } = app;
  choose(app, doc.selection ? selectionOf(invertTiles(doc.selection.tiles, doc.width, doc.height), doc.width, doc.height) : everything(doc.width, doc.height), { text: t('Js.Step.Invert'), icon: 'contrast' });
}
export function featherSelection(app, radius) { choose(app, app.engine.feather(app.doc, app.doc.selection, radius), { text: t('Js.Step.Feather'), icon: 'feather' }); }
export function selectContent(app) {
  const { doc, layer } = app, chosen = selectionOf(doc.onMask ? layer.mask.tiles : coveredBy(layer.tiles), doc.width, doc.height);
  if (chosen) { choose(app, chosen); } else { say(t('Js.Select.Nothing')); }
}

/** Deletes what is chosen; a text or a form without a selection goes as a whole. */
export function clear(app) {
  if (!app.doc.selection && ['text', 'shape'].includes(app.layer.kind)) { removeLayer(app); return; }
  const doc = paintable(app);
  const done = doc && app.engine.fill(doc, { erase: true, value: 0 });
  if (done) { app.commit(done.doc, { text: t('Js.Step.Clear'), icon: 'trash' }, done.rect); }
}
export function fillWith(app, which = 'fore') {
  const doc = paintable(app);
  const done = doc && app.engine.fill(doc, { colour: share(app[which]), value: maskValue(app[which]) });
  if (done) { app.commit(done.doc, { text: t('Js.Step.Fill'), icon: 'fill' }, done.rect); }
}

// ---- clipboard --------------------------------------------------------------------------------------------------------------------------------

/** The part of the picture an operation works on: what is chosen of a layer (or of everything), as tiles. */
async function taken(app, merged) {
  const { doc, layer, engine } = app;
  await engine.prepare(doc);
  const layers = merged ? doc.layers : [{ ...layer, visible: true, opacity: 1, blend: 'normal', parent: null, mask: null, under: new Map() }];
  if (!doc.selection && !merged) { return { tiles: layer.tiles, box: d.boundsOf(layer.tiles, doc.width, doc.height) }; }
  const all = merged ? engine.flatten({ ...doc, selection: null }, layers, d.makeLayer()).layers[0].tiles : layer.tiles;
  if (!doc.selection) { return { tiles: all, box: { x: 0, y: 0, w: doc.width, h: doc.height } }; }
  const only = d.makeLayer({ tiles: all, mask: { ...doc.selection, on: true } }), cut = engine.flatten({ ...doc, layers: [only], selection: null }, [only], only).layers[0].tiles;
  await engine.prepare({ layers: [{ ...only, tiles: cut, mask: null }] });
  return { tiles: cut, box: d.boundsOf(cut, doc.width, doc.height) };
}

export async function copy(app, { merged = false } = {}) {
  const { doc, layer } = app, whole = !merged && !doc.selection, work = taken(app, merged);
  // asked for at once: a browser only lets somebody write to the clipboard right after a key or a click
  const png = work.then(({ tiles, box }) => { if (!box) { throw new Error('nothing'); } return tilesPng(tiles, box, doc); });
  const written = app.clipboard.write(png).catch(e => { if (e.message !== 'nothing') { console.info('copy', e); } });
  const { tiles, box } = await work;
  if (!box) { say(t('Js.Select.Nothing')); return false; }
  app.clip = { width: doc.width, height: doc.height, tiles, layer: whole ? describe(layer) : null, png: () => png };
  app.clipFresh = true;
  await written;
  return true;
}

export async function cut(app) {
  const { doc, layer } = app;
  if (!doc.selection && layer.kind !== 'pixels') { if (await copy(app) && app.doc === doc) { removeLayer(app); } return; }
  if (!paintable(app) || !await copy(app) || app.doc !== doc) { return; }
  const done = app.engine.fill({ ...doc, onMask: false }, { erase: true });
  if (done) { app.commit(done.doc, { text: t('Js.Step.Cut'), icon: 'cut' }, done.rect); }
}

/** What was copied here becomes a layer: in a picture of the same size where it was, else in the middle. */
export async function pasteOwn(app) {
  const { clip, doc } = app, step = { text: t('Js.Step.Paste'), icon: 'paste' };
  if (!clip) { return false; }
  if (!doc) { await app.open([new File([await clip.png()], '', { type: 'image/png' })]); return true; }
  let layer;
  if (clip.width === doc.width && clip.height === doc.height) {
    layer = clip.layer ? restore({ ...clip.layer, id: d.newId(), parent: null, locked: false, mask: null }, { tiles: clip.tiles }) : d.makeLayer({ name: app.nextName(), tiles: clip.tiles });
  } else { layer = d.makeLayer({ name: app.nextName(), tiles: (await openPicture(await clip.png(), doc)).tiles }); }
  if (app.doc !== doc) { return true; }
  const next = d.addLayer(d.select(doc, null), layer);
  app.commit(layer.effects.length ? app.engine.refresh(next, layer.id) : next, step);
  return true;
}

/** What is chosen as a layer of its own. */
export async function toNewLayer(app) {
  const { doc, layer } = app;
  const { tiles, box } = await taken(app, false);
  if (!box || app.doc !== doc) { if (!box) { say(t('Js.Select.Nothing')); } return; }
  app.commit(d.addLayer(d.select(doc, null), d.makeLayer({ name: t('Js.Layer.Copy', layer.name).slice(0, 80), tiles })), { text: t('Js.Step.ToLayer'), icon: 'copy-plus' });
}

// ---- layers -----------------------------------------------------------------------------------------------------------------------------------

export const addLayer = app => app.commit(d.addLayer(app.doc, d.makeLayer({ name: app.nextName() })), { text: t('Js.Step.AddLayer'), icon: 'plus' });
export const duplicateLayer = app => app.commit(d.duplicateLayer(app.doc, app.doc.active, t('Js.Layer.Copy', app.layer.name).slice(0, 80)), { text: t('Js.Step.DuplicateLayer'), icon: 'copy-plus' });
export function removeLayer(app) {
  const next = d.removeLayer(app.doc, app.doc.active);
  if (next !== app.doc) { app.commit(next, { text: t('Js.Step.RemoveLayer'), icon: 'trash' }); return; }
  // the last one stays, empty
  if (app.layer.kind !== 'pixels') { app.commit(d.replaceLayer(app.doc, d.makeLayer({ id: app.layer.id, name: app.layer.name })), { text: t('Js.Step.RemoveLayer'), icon: 'trash' }); }
}
export const moveLayer = (app, id, anchor, where) => { app.settle(); app.commit(d.moveLayer(app.doc, id, anchor, where), { text: t('Js.Step.MoveLayer'), icon: 'layers' }); };
export const shiftLayer = (app, id, up) => { app.settle(); app.commit(d.shiftLayer(app.doc, id, up), { text: t('Js.Step.MoveLayer'), icon: 'layers' }); };
export const groupLayer = app => app.commit(d.groupLayer(app.doc, app.doc.active, d.makeLayer({ kind: 'group', name: t('Js.Layer.Group') })), { text: t('Js.Step.Group'), icon: 'folder-plus' });
export const ungroup = app => app.commit(d.ungroup(app.doc, app.doc.active), { text: t('Js.Step.Ungroup'), icon: 'ungroup' });

/** Can the active layer go into the one below? Both have to be seen, or something would vanish or appear. A group alone becomes one layer. */
export function canMerge(app) {
  const { doc, layer } = app;
  if (!layer) { return false; }
  const below = belowOf(doc, layer);
  return layer.visible && (below ? below.visible && below.kind !== 'adjust' : layer.kind === 'group' && d.insideOf(doc, layer.id).length > 0);
}
export function mergeLayer(app) { app.commit(app.engine.merge(app.doc, app.doc.active), { text: t('Js.Step.Merge'), icon: 'merge' }); }
export function flattenAll(app) {
  const { doc } = app;
  app.commit(app.engine.flatten(doc, doc.layers, d.makeLayer({ name: t('Js.Layer.Background') })), { text: t('Js.Step.Flatten'), icon: 'merge' });
}
export function toPixels(app) {
  const { doc, layer } = app;
  if (layer.kind === 'group') { mergeGroup(app); return; }
  app.commit(d.replaceLayer(doc, d.toPixels(layer)), { text: t('Js.Step.ToPixels'), icon: 'grid' });
}
function mergeGroup(app) {
  const { doc, layer } = app, layers = [...d.insideOf(doc, layer.id), layer];
  if (layers.length > 1) { app.commit(app.engine.flatten(doc, layers, layer), { text: t('Js.Step.Merge'), icon: 'merge' }); }
}

export function setLayer(app, id, props) {
  app.settle();
  const step = 'visible' in props ? { text: props.visible ? t('Js.Step.ShowLayer') : t('Js.Step.HideLayer'), icon: props.visible ? 'eye' : 'eye-off' }
    : 'locked' in props ? { text: props.locked ? t('Js.Step.Lock') : t('Js.Step.Unlock'), icon: props.locked ? 'lock' : 'unlock' }
      : 'opacity' in props ? { text: t('Js.Step.Opacity'), icon: 'droplet' }
        : 'blend' in props ? { text: t('Js.Step.Blend'), icon: 'blend' } : { text: t('Js.Step.RenameLayer'), icon: 'layers' };
  app.commit(d.setLayer(app.doc, id, props), step, null, 'opacity' in props || 'blend' in props ? `${Object.keys(props)[0]} ${id}` : null);
}

// ---- masks ----------------------------------------------------------------------------------------------------------------------------------------

const setMask = (app, mask, step, more = {}) => app.commit({ ...d.replaceLayer(app.doc, { ...app.layer, mask }), ...more }, step);
/** A mask that shows what is chosen, or everything. */
export function addMask(app) { setMask(app, newMask(app.doc.selection), { text: t('Js.Step.AddMask'), icon: 'mask' }, { onMask: true, selection: null }); }
export const removeMask = app => setMask(app, null, { text: t('Js.Step.RemoveMask'), icon: 'mask' }, { onMask: false });
export const switchMask = app => setMask(app, { ...app.layer.mask, on: !app.layer.mask.on }, { text: app.layer.mask.on ? t('Js.Step.MaskOff') : t('Js.Step.MaskOn'), icon: 'mask' });
export function invertMask(app) {
  const { doc, layer: { mask } } = app;
  setMask(app, { ...mask, rest: 0, tiles: invertTiles(mask.tiles, doc.width, doc.height, mask.rest) }, { text: t('Js.Step.InvertMask'), icon: 'contrast' });
}

// ---- adjustments, fills, effects ------------------------------------------------------------------------------------------------------------------

export const ADJUST = {
  light: { text: 'Js.Adjust.Light', icon: 'sun' }, levels: { text: 'Js.Adjust.Levels', icon: 'levels' }, curves: { text: 'Js.Adjust.Curves', icon: 'spline' },
  colour: { text: 'Js.Adjust.Colour', icon: 'droplets' }, mono: { text: 'Js.Adjust.Mono', icon: 'contrast' }
};
const take = (doc, layer) => ({ ...d.addLayer(doc, { ...layer, mask: doc.selection ? newMask(doc.selection) : null }), selection: null });

/** A new adjustment above the active layer; what is chosen becomes its mask. */
export function addAdjust(app, type) {
  app.commit(take(app.doc, d.makeLayer({ kind: 'adjust', name: t(ADJUST[type].text), adjust: cleanAdjust({ type }) })), { text: t(ADJUST[type].text), icon: ADJUST[type].icon });
}
export const withAdjust = (doc, id, adjust) => d.replaceLayer(doc, { ...d.layerOf(doc, id), adjust: cleanAdjust(adjust) });

const paintOf = f => {
  const a = share(fromHex(f.a)), b = share(fromHex(f.b));
  return { kind: f.kind, a: [...a, f.from], b: [...b, f.to], line: f.line };
};
/** The pixels of a fill. */
export const fillTiles = (engine, fill, size) => (fill.kind === 'colour' ? d.solidTiles(size.width, size.height, toNumber(fromHex(fill.a))) : engine.paintTiles({ ...size, layers: [], selection: null }, paintOf(fill)));
export function addFill(app) {
  const fill = cleanFill({ kind: 'colour', a: toHex(app.fore) });
  app.commit(take(app.doc, d.makeLayer({ kind: 'fill', name: t('Js.Layer.Fill'), fill, tiles: fillTiles(app.engine, fill, app.doc) })), { text: t('Js.Step.AddFill'), icon: 'fill' });
}
export function setFill(app, fill, key = null) {
  const { doc, layer } = app, next = cleanFill({ ...layer.fill, ...fill });
  app.commit(d.replaceLayer(doc, { ...layer, fill: next, tiles: fillTiles(app.engine, next, doc) }), { text: t('Js.Step.Fill'), icon: 'fill' }, null, key);
}

export const withEffects = (doc, id, effects) => d.replaceLayer(doc, { ...d.layerOf(doc, id), effects: cleanEffects(effects) });
export function setEffects(app, effects, key = null) {
  const { doc, layer } = app;
  app.commit(app.engine.refresh(withEffects(doc, layer.id, effects), layer.id), { text: t('Js.Step.Effects'), icon: 'sparkles' }, null, key);
}

/** A text or a form with other values: its pixels are drawn again. */
export function redrawn(app, doc, layer) {
  const tiles = layer.kind === 'text' ? textTiles(layer.text, doc.width, doc.height) : shapeTiles(layer.shape, doc.width, doc.height);
  return app.engine.refresh(d.replaceLayer(doc, { ...layer, tiles }), layer.id);
}

// ---- the whole picture --------------------------------------------------------------------------------------------------------------------------------

/** How text, forms and fills look in a picture that is remade: drawn new, so they stay sharp. */
export const redrawIn = engine => (layer, matrix, size) => {
  if (layer.kind === 'text') { const text = moveText(layer.text, matrix); return { text, tiles: textTiles(text, size.width, size.height) }; }
  if (layer.kind === 'shape') { const shape = moveShape(layer.shape, matrix); return { shape, tiles: shapeTiles(shape, size.width, size.height) }; }
  if (layer.kind === 'fill') {
    const [x0, y0, x1, y1] = layer.fill.kind === 'colour' ? [0, 0, 1, 1] : layer.fill.line, a = apply(matrix, x0, y0), b = apply(matrix, x1, y1);
    const fill = layer.fill.kind === 'colour' ? layer.fill : { ...layer.fill, line: [a.x, a.y, b.x, b.y] };
    return { fill, tiles: fillTiles(engine, fill, size) };
  }
  return null;
};

/** The picture in another size, everything in it moved by a matrix. */
export function remake(app, width, height, matrix, step, { crisp = false } = {}) {
  return app.work(async () => {
    const { doc, engine, picture } = app;
    await engine.prepare(doc);
    if (app.doc !== doc) { return; }
    app.commit(engine.remake(doc, width, height, matrix, { crisp, redraw: redrawIn(engine) }), step);
    if (app.picture === picture) { app.fit(); }
  });
}
export function turn(app, quarters) {
  const { width: w, height: h } = app.doc, a = quarters * Math.PI / 2;
  const [size, back] = quarters === 1 ? [[h, w], move(h, 0)] : quarters === -1 ? [[h, w], move(0, w)] : [[w, h], move(w, h)];
  return remake(app, ...size, multiply(back, rotate(a)), { text: t('Js.Step.Rotate'), icon: quarters === -1 ? 'restore' : 'rotate-cw' }, { crisp: true });
}
export function flip(app, across) {
  const { width: w, height: h } = app.doc;
  return remake(app, w, h, across ? multiply(move(w, 0), scale(-1, 1)) : multiply(move(0, h), scale(1, -1)), { text: t('Js.Step.Flip'), icon: across ? 'flip-h' : 'flip-v' }, { crisp: true });
}
export const cropTo = (app, r) => remake(app, r.w, r.h, move(-r.x, -r.y), { text: t('Js.Step.Crop'), icon: 'crop' }, { crisp: true });
export const cropToSelection = app => cropTo(app, app.doc.selection.bounds);
export const resize = (app, width, height, crisp) => remake(app, width, height, scale(width / app.doc.width, height / app.doc.height), { text: t('Js.Step.Resize'), icon: 'scaling' }, { crisp });
/** x, y: where the old picture lies in the new one: 0 left or top, 0.5 the middle, 1 right or bottom. */
export const setCanvas = (app, width, height, x, y) => remake(app, width, height, move(Math.round((width - app.doc.width) * x), Math.round((height - app.doc.height) * y)), { text: t('Js.Step.Canvas'), icon: 'expand' }, { crisp: true });
