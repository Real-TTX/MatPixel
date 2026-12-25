import test from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../../src/MatPixel/wwwroot/js/pixel/core/view.js';

const free = { x: 100, y: 50, w: 1000, h: 800 };

test('fit shows the whole picture in the free part, never larger than 100 %', () => {
  const big = v.fit(6000, 4000, free);
  assert.equal(big.z, 1 / 6);
  assert.deepEqual([big.x, big.y], [100, Math.round(50 + (800 - 4000 / 6) / 2)]);
  assert.deepEqual(v.fit(200, 100, free), { z: 1, x: 500, y: 400 });
});

test('zooming keeps the point under the pointer', () => {
  const a = { z: 0.5, x: 10, y: 20 };
  const b = v.zoomAt(a, 4, 300, 200);
  const p = v.toPicture(a, 300, 200), q = v.toPicture(b, 300, 200);
  assert.ok(Math.abs(p.x - q.x) < 0.2 && Math.abs(p.y - q.y) < 0.2);
  assert.equal(v.zoomAt(a, 1000, 0, 0).z, v.MAX_ZOOM);
  assert.equal(v.zoomAt(a, 0, 0, 0).z, v.MIN_ZOOM);
});

test('the steps of the zoom', () => {
  assert.equal(v.nextStep(1, 1), 1.5);
  assert.equal(v.nextStep(1, -1), 0.67);
  assert.equal(v.nextStep(0.4, 1), 0.5);
  assert.equal(v.nextStep(64, 1), 64);
  assert.equal(v.nextStep(0.01, -1), 0.01);
});

test('the picture cannot be lost out of sight', () => {
  const far = v.keepInSight({ z: 1, x: 9000, y: -9000 }, 2000, 1000, free);
  assert.deepEqual(far, { z: 1, x: 1020, y: -870 });
  const inside = { z: 1, x: 200, y: 100 };
  assert.deepEqual(v.keepInSight(inside, 2000, 1000, free), inside);
});
