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
  const moved = d.moveLayer(c, c.layers[0].id, 9);
  assert.deepEqual(moved.layers.map(l => l.name), ['Copy', 'One', 'Background']);
  assert.equal(d.moveLayer(c, c.layers[0].id, 0), c);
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
