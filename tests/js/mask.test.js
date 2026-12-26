import test from 'node:test';
import assert from 'node:assert/strict';
import * as mask from '../../src/MatPixel/wwwroot/js/pixel/core/mask.js';
import { flood } from '../../src/MatPixel/wwwroot/js/pixel/core/flood.js';

const W = 1300, H = 700;
const at = (tiles, x, y) => mask.valueAt(tiles, x, y);
const sum = tiles => [...tiles.values()].reduce((n, s) => n + (s.solid !== null ? s.solid * s.w * s.h : s.now().reduce((a, b) => a + b, 0)), 0) / 255;

test('a rectangle on whole pixels is exact, over the borders of tiles and of the picture', () => {
  const t = mask.polygon(mask.rectangle({ x: 500, y: 510, w: 100, h: 20 }), W, H);
  assert.equal(sum(t), 2000);
  assert.deepEqual([at(t, 499, 515), at(t, 500, 510), at(t, 599, 529), at(t, 600, 529), at(t, 550, 530)], [0, 255, 255, 0, 0]);
  assert.equal(sum(mask.polygon(mask.rectangle({ x: -50, y: -20, w: 100, h: 60 }), W, H)), 50 * 40);
  assert.equal(sum(mask.polygon(mask.rectangle({ x: W - 30, y: H - 10, w: 100, h: 60 }), W, H)), 300);
  assert.equal(mask.polygon(mask.rectangle({ x: W + 30, y: 0, w: 100, h: 60 }), W, H).size, 0);
});

test('half a pixel is half chosen; slanted edges and circles have the right area', () => {
  const half = mask.polygon(mask.rectangle({ x: 10.5, y: 10, w: 2, h: 1 }), W, H);
  assert.deepEqual([at(half, 10, 10), at(half, 11, 10), at(half, 12, 10)], [128, 255, 128]);
  const triangle = mask.polygon([{ x: 100, y: 100 }, { x: 900, y: 130 }, { x: 300, y: 600 }], W, H);
  const area = Math.abs(800 * 500 - 200 * 30) / 2;
  assert.ok(Math.abs(sum(triangle) - area) < 40, `${sum(triangle)} of ${area}`);
  // the other direction gives the same
  const back = mask.polygon([{ x: 300, y: 600 }, { x: 900, y: 130 }, { x: 100, y: 100 }], W, H);
  assert.ok(Math.abs(sum(back) - sum(triangle)) < 1);
  const circle = mask.polygon(mask.ellipse({ x: 400, y: 100, w: 500, h: 500 }), W, H);
  assert.ok(Math.abs(sum(circle) - Math.PI * 250 * 250) < 60);
  for (const s of triangle.values()) { if (s.raw) { s.raw.forEach(v => assert.ok(v >= 0 && v <= 255)); } }
});

test('add, subtract, intersect, the other way round', () => {
  const a = mask.combine(null, mask.polygon(mask.rectangle({ x: 0, y: 0, w: 600, h: 600 }), W, H), 'replace', W, H);
  const other = mask.polygon(mask.rectangle({ x: 500, y: 500, w: 200, h: 200 }), W, H);
  assert.deepEqual(a.bounds, { x: 0, y: 0, w: 600, h: 600 });
  assert.equal(sum(mask.combine(a, other, 'add', W, H).tiles), 360000 + 40000 - 10000);
  assert.equal(sum(mask.combine(a, other, 'subtract', W, H).tiles), 350000);
  const both = mask.combine(a, other, 'intersect', W, H);
  assert.equal(sum(both.tiles), 10000);
  assert.deepEqual(both.bounds, { x: 500, y: 500, w: 100, h: 100 });
  assert.equal(mask.combine(a, a.tiles, 'subtract', W, H), null);
  assert.equal(mask.combine(null, other, 'subtract', W, H), null);
  assert.equal(sum(mask.invertTiles(a.tiles, W, H)), W * H - 360000);
  assert.equal(sum(mask.everything(W, H).tiles), W * H);
});

test('the wand: one colour over several tiles, connected or everywhere, with tolerance', () => {
  const RED = 0xff0000ff, NEAR = 0xff0a00ff, BLUE = 0xffff0000;
  const tile = new Uint32Array(512 * 512).fill(RED);
  // a wall of blue from the top to the bottom of the second tile, a hole in it
  for (let y = 0; y < 512; y++) { if (y !== 300) { tile[y * 512 + 200] = BLUE; } }
  tile[5] = NEAR;
  const tiles = new Map([[0, RED], [1, tile], [2, BLUE], [1024, BLUE], [1025, BLUE], [1026, BLUE]]);
  const count = out => [...out].reduce((n, [key, v]) => n + (v === 255 ? (key % 1024 === 2 ? 276 : 512) * (key >= 1024 ? 188 : 512) : v.reduce((a, b) => a + b / 255, 0)), 0);
  const all = flood({ width: W, height: H, tiles, x: 3, y: 3 });
  assert.equal(count(all), 512 * 512 * 2 - 511 - 1);
  assert.equal(count(flood({ width: W, height: H, tiles, x: 3, y: 3, tolerance: 10 })), 512 * 512 * 2 - 511);
  tile[300 * 512 + 200] = BLUE;
  assert.equal(count(flood({ width: W, height: H, tiles, x: 3, y: 3, tolerance: 10 })), 512 * 512 + 512 * 200);
  assert.equal(count(flood({ width: W, height: H, tiles, x: 3, y: 3, tolerance: 10, connected: false })), 512 * 512 * 2 - 512);
  // an empty layer
  assert.equal(count(flood({ width: W, height: H, tiles: new Map(), x: 700, y: 600 })), W * H);
});
