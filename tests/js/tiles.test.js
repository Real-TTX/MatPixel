import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../../src/MatPixel/wwwroot/js/pixel/core/tiles.js';

test('a picture is cut into tiles, the last ones only as large as the picture reaches', () => {
  assert.deepEqual(t.grid(6000, 4000), { cols: 12, rows: 8 });
  assert.equal(t.allTiles(6000, 4000).length, 96);
  assert.deepEqual(t.tileRect(t.tileKey(11, 7), 6000, 4000), { x: 5632, y: 3584, w: 368, h: 416 });
  assert.deepEqual(t.tileOf(t.tileKey(11, 7)), { tx: 11, ty: 7 });
  const area = t.allTiles(1300, 700).map(k => t.tileRect(k, 1300, 700)).reduce((sum, r) => sum + r.w * r.h, 0);
  assert.equal(area, 1300 * 700);
});

test('a rectangle touches only its tiles and never one outside of the picture', () => {
  assert.deepEqual(t.tilesIn({ x: 500, y: 10, w: 20, h: 5 }, 1000, 1000), [t.tileKey(0, 0), t.tileKey(1, 0)]);
  assert.deepEqual(t.tilesIn({ x: 0, y: 0, w: 512, h: 512 }, 1000, 1000), [t.tileKey(0, 0)]);
  assert.deepEqual(t.tilesIn({ x: -100, y: -100, w: 50, h: 50 }, 1000, 1000), []);
  assert.deepEqual(t.tilesIn({ x: 900, y: 900, w: 5000, h: 5000 }, 1000, 1000), [t.tileKey(1, 1)]);
});

test('rectangles', () => {
  assert.equal(t.intersect({ x: 0, y: 0, w: 5, h: 5 }, { x: 5, y: 0, w: 5, h: 5 }), null);
  assert.deepEqual(t.union(null, { x: 1, y: 2, w: 3, h: 4 }), { x: 1, y: 2, w: 3, h: 4 });
  assert.deepEqual(t.union({ x: 0, y: 0, w: 1, h: 1 }, { x: 9, y: -1, w: 1, h: 1 }), { x: 0, y: -1, w: 10, h: 2 });
  assert.deepEqual(t.outward({ x: 0.5, y: -0.5, w: 1, h: 1 }), { x: 0, y: -1, w: 2, h: 2 });
});

test('sizes a picture may not have', () => {
  assert.equal(t.sizeProblem(6000, 4000), null);
  assert.equal(t.sizeProblem(0, 10), 'empty');
  assert.equal(t.sizeProblem(10.5, 10), 'empty');
  assert.equal(t.sizeProblem(t.MAX_SIDE + 1, 10), 'side');
  assert.equal(t.sizeProblem(20000, 20000), 'pixels');
});
