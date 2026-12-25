import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../../src/MatPixel/wwwroot/js/pixel/core/color.js';

test('hex', () => {
  assert.deepEqual(c.fromHex('#ff5470'), { r: 255, g: 84, b: 112 });
  assert.deepEqual(c.fromHex(' F57 '), { r: 255, g: 85, b: 119 });
  for (const bad of ['', '#12', 'red', '#12345', null, '#gggggg']) { assert.equal(c.fromHex(bad), null); }
  assert.equal(c.toHex({ r: 255, g: 84.4, b: 300 }), '#ff54ff');
  assert.equal(c.toNumber({ r: 1, g: 2, b: 3 }), 0xff030201);
});

test('RGB to HSV and back', () => {
  for (const r of [0, 17, 128, 255]) { for (const g of [0, 99, 255]) { for (const b of [0, 31, 200, 255]) {
    assert.deepEqual(c.fromHsv(c.toHsv({ r, g, b })), { r, g, b });
  } } }
  assert.equal(c.toHsv({ r: 9, g: 9, b: 9 }, 210).h, 210);
});

test('the colours of a picture', () => {
  const pixels = [];
  const put = (n, ...p) => { for (let i = 0; i < n; i++) { pixels.push(...p); } };
  put(600, 250, 250, 250, 255); put(300, 200, 30, 30, 255); put(100, 20, 40, 160, 255); put(50, 0, 255, 0, 0);
  const found = c.palette(new Uint8Array(pixels), 8);
  assert.deepEqual(found, ['#fafafa', '#c81e1e', '#1428a0']);
  assert.deepEqual(c.palette(new Uint8Array(400), 8), []);
  const many = new Uint8Array(4 * 4096);
  for (let i = 0; i < 4096; i++) { many.set([(i & 15) * 17, ((i >> 4) & 15) * 17, (i >> 8) * 17, 255], i * 4); }
  assert.equal(c.palette(many, 8).length, 8);
});
