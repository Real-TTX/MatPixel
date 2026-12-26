import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../../src/MatPixel/wwwroot/js/pixel/core/document.js';
import { History } from '../../src/MatPixel/wwwroot/js/pixel/core/history.js';
import { Snapshot } from '../../src/MatPixel/wwwroot/js/pixel/core/snapshot.js';

const WHITE = 0xffffffff;
const make = () => d.makeDocument(1000, 600, [d.filledLayer(1000, 600, WHITE, { name: 'Background' })]);
const pixels = (value, size = 1024) => Snapshot.from(16, 16, Uint8Array.from({ length: size }, (_, i) => (i + value) & 255));

test('layers: add, duplicate, move, remove; nothing is changed in place', () => {
  const a = make();
  const b = d.addLayer(a, d.makeLayer({ name: 'One' }));
  assert.equal(a.layers.length, 1);
  assert.deepEqual(b.layers.map(l => l.name), ['Background', 'One']);
  assert.equal(d.activeLayer(b).name, 'One');
  const c = d.duplicateLayer(b, a.layers[0].id, 'Copy');
  assert.deepEqual(c.layers.map(l => l.name), ['Background', 'Copy', 'One']);
  assert.equal(c.layers[1].tiles, a.layers[0].tiles);
  assert.notEqual(c.layers[1].id, a.layers[0].id);
  const moved = d.moveLayer(c, c.layers[0].id, c.layers[2].id, 'above');
  assert.deepEqual(moved.layers.map(l => l.name), ['Copy', 'One', 'Background']);
  assert.equal(d.moveLayer(c, c.layers[0].id, c.layers[1].id, 'below'), c);
  assert.deepEqual(d.shiftLayer(c, c.layers[0].id, true).layers.map(l => l.name), ['Copy', 'Background', 'One']);
  assert.equal(d.shiftLayer(c, c.layers[0].id, false), c);
  const less = d.removeLayer(c, c.active);
  assert.deepEqual(less.layers.map(l => l.name), ['Background', 'One']);
  assert.equal(d.activeLayer(less).name, 'Background');
  assert.equal(d.removeLayer(a, a.layers[0].id), a);
});

test('properties of a layer: only what makes sense', () => {
  const a = make(), id = a.layers[0].id;
  assert.equal(d.setLayer(a, id, { opacity: 1, blend: 'normal' }), a);
  assert.equal(d.setLayer(a, id, { opacity: 7 }), a);
  assert.equal(d.setLayer(a, id, { opacity: -1 }).layers[0].opacity, 0);
  assert.equal(d.setLayer(a, id, { blend: 'multiply' }).layers[0].blend, 'multiply');
  assert.equal(d.setLayer(a, id, { blend: 'constructor' }), a);
  assert.equal(d.setLayer(a, id, { name: '   ' }), a);
  assert.equal(d.setLayer(a, 'nobody', { opacity: 0.5 }), a);
});

test('empty tiles are left out', () => {
  const a = d.makeDocument(1000, 600, [d.makeLayer()]);
  const b = d.setTiles(a, a.active, new Map([[0, pixels(1)], [1, Snapshot.solid(16, 16, 0)]]));
  assert.deepEqual([...d.activeLayer(b).tiles.keys()], [0]);
  assert.equal(d.activeLayer(d.setTiles(b, b.active, new Map([[0, null]]))).tiles.size, 0);
});

test('undo, redo, a new step drops what was ahead', () => {
  const a = make(), h = new History(a, 'open');
  const b = d.addLayer(a, d.makeLayer({ name: 'One' }));
  assert.ok(h.commit(b, 'add'));
  assert.ok(!h.commit(b, 'nothing'));
  assert.ok(h.canUndo && !h.canRedo);
  assert.ok(h.undo());
  assert.equal(h.doc, a);
  assert.ok(!h.undo());
  assert.ok(h.redo());
  assert.equal(h.doc, b);
  h.goTo(0);
  h.commit(d.setLayer(a, a.active, { opacity: 0.5 }), 'opacity');
  assert.deepEqual(h.labels, ['open', 'opacity']);
  // which layer is active is no step
  const revision = h.revision;
  h.replace(d.activate(h.doc, h.doc.active));
  assert.equal(h.revision, revision);
});

test('the history costs only the tiles a step replaced, and stays in its budget', async () => {
  let doc = make();
  const id = doc.active, h = new History(doc, 'open', { budget: 5 * 1024 });
  assert.equal(h.bytes, 0);
  for (let i = 0; i < 4; i++) { h.commit(doc = d.setTiles(doc, id, new Map([[0, pixels(i)]])), `stroke ${i}`); }
  assert.equal(h.bytes, 3 * 1024);
  assert.equal(h.reachable().size, 2 + 2 + 4);
  for (let i = 4; i < 12; i++) { h.commit(doc = d.setTiles(doc, id, new Map([[0, pixels(i)]])), `stroke ${i}`); }
  assert.ok(h.bytes <= 5 * 1024);
  assert.equal(h.labels.at(-1), 'stroke 11');
  assert.ok(h.canUndo);
  // the far steps get small, the pixels stay the same
  const before = await d.layerOf(h.entries[0].doc, id).tiles.get(0).read();
  await h.shrink();
  assert.equal(d.layerOf(h.entries[0].doc, id).tiles.get(0).raw, null);
  assert.ok(h.bytes < 3.5 * 1024);
  assert.deepEqual(await d.layerOf(h.entries[0].doc, id).tiles.get(0).read(), before);
  h.goTo(0);
  await h.shrink();
  assert.deepEqual(await d.layerOf(h.entries.at(-1).doc, id).tiles.get(0).read(), await pixels(11).read());
});

test('the number of steps is limited, too', () => {
  let doc = make();
  const h = new History(doc, 'open', { limit: 5 });
  for (let i = 0; i < 20; i++) { h.commit(doc = d.setLayer(doc, doc.active, { name: `n${i}` }), `s${i}`); }
  assert.equal(h.entries.length, 5);
  assert.equal(h.index, 4);
});

/** Bottom to top: Background, [ A, [ B ] Inner ] Outer, Top */
function nested() {
  let doc = make();
  for (const name of ['A', 'B', 'Top']) { doc = d.addLayer(doc, d.makeLayer({ name })); }
  const id = name => doc.layers.find(l => l.name === name).id;
  doc = d.groupLayer(doc, id('B'), d.makeLayer({ kind: 'group', name: 'Inner' }));
  doc = d.groupLayer(doc, id('A'), d.makeLayer({ kind: 'group', name: 'Outer' }));
  doc = d.moveLayer(doc, id('Inner'), id('Outer'), 'into');
  return { doc, id: name => doc.layers.find(l => l.name === name).id };
}
const names = doc => doc.layers.map(l => l.name).join(' ');

test('groups: layers of a group stay together, whatever happens to it', () => {
  const { doc, id } = nested();
  assert.equal(names(doc), 'Background A B Inner Outer Top');
  const [background, outer, top] = d.tree(doc.layers);
  assert.deepEqual([background.layer.name, outer.layer.name, top.layer.name], ['Background', 'Outer', 'Top']);
  assert.deepEqual(outer.nodes.map(n => n.layer.name), ['A', 'Inner']);
  assert.deepEqual(d.parentsOf(doc, d.layerOf(doc, id('B'))).map(l => l.name), ['Inner', 'Outer']);
  assert.equal(names(d.moveLayer(doc, id('Outer'), id('Background'), 'below')), 'A B Inner Outer Background Top');
  assert.equal(d.moveLayer(doc, id('Outer'), id('B'), 'above'), doc);
  // out of the group and into it again
  const out = d.moveLayer(doc, id('B'), id('Top'), 'above');
  assert.equal(names(out), 'Background A Inner Outer Top B');
  assert.equal(d.layerOf(out, id('B')).parent, null);
  assert.equal(names(d.shiftLayer(d.shiftLayer(doc, id('A'), true), id('A'), true)), 'Background B Inner Outer A Top');
  const copy = d.duplicateLayer(doc, id('Outer'), 'Outer 2');
  assert.equal(names(copy), 'Background A B Inner Outer A B Inner Outer 2 Top');
  assert.equal(new Set(copy.layers.map(l => l.id)).size, copy.layers.length);
  assert.deepEqual(d.tree(copy.layers).map(n => n.layer.name), ['Background', 'Outer', 'Outer 2', 'Top']);
  assert.equal(names(d.removeLayer(doc, id('Outer'))), 'Background Top');
  assert.equal(names(d.ungroup(doc, id('Outer'))), 'Background A B Inner Top');
  assert.equal(d.isShown(d.setLayer(doc, id('Outer'), { visible: false }), d.layerOf(doc, id('B'))), false);
  // a new layer comes into the group of the active one
  assert.equal(d.activeLayer(d.addLayer(d.activate(doc, id('B')), d.makeLayer({ name: 'New' }))).parent, id('Inner'));
});

test('a mask: its rest is left out, an empty tile stays', () => {
  const a = make(), layer = a.layers[0], doc = d.replaceLayer(a, { ...layer, mask: { tiles: new Map(), rest: 255, on: true } });
  const b = d.setMaskTiles(doc, layer.id, new Map([[0, Snapshot.solid(512, 512, 0, 1)], [1, Snapshot.solid(488, 512, 255, 1)]]));
  assert.deepEqual([...b.layers[0].mask.tiles.keys()], [0]);
  assert.equal(d.activate(b, layer.id, true).onMask, true);
  assert.equal(d.activate(a, layer.id, true).onMask, false);
  // the history knows the tiles of masks and selections
  const h = new History(a, 'open');
  h.commit(b, 'mask');
  h.commit(d.select(b, { tiles: new Map([[1, pixels(3)]]), rest: 0, bounds: { x: 0, y: 0, w: 5, h: 5 } }), 'select');
  assert.equal(h.reachable().size, 6);
  assert.equal(d.changes(a, h.doc).length, 2);
});

test('where the pixels of a layer are', () => {
  const a = d.makeDocument(1000, 600, [d.makeLayer()]), bytes = new Uint8Array(512 * 512 * 4);
  bytes[(100 * 512 + 20) * 4 + 3] = 9; bytes[(300 * 512 + 7) * 4 + 3] = 9;
  const b = d.setTiles(a, a.active, new Map([[0, Snapshot.from(512, 512, bytes)], [1, Snapshot.solid(488, 512, WHITE)]]));
  assert.deepEqual(d.boundsOf(new Map([[0, b.layers[0].tiles.get(0)]]), 1000, 600), { x: 7, y: 100, w: 14, h: 201 });
  assert.deepEqual(d.boundsOf(b.layers[0].tiles, 1000, 600), { x: 7, y: 0, w: 993, h: 512 });
  assert.equal(d.boundsOf(a.layers[0].tiles, 1000, 600), null);
});
