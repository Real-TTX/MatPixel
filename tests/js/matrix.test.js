import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../src/MatPixel/wwwroot/js/pixel/core/matrix.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const at = (matrix, x, y, ex, ey) => { const p = m.apply(matrix, x, y); near(p.x, ex); near(p.y, ey); };

test('moving, scaling, turning, one after the other', () => {
  at(m.multiply(m.move(10, 0), m.scale(2)), 3, 4, 16, 8);
  at(m.around(m.rotate(Math.PI / 2), 5, 5), 5, 0, 10, 5);
  assert.deepEqual(m.rotate(Math.PI / 2).map(v => v + 0), [0, -1, 0, 1, 0, 0, 0, 0, 1]);
  assert.deepEqual(m.rotate(-Math.PI / 2).map(v => v + 0), [0, 1, 0, -1, 0, 0, 0, 0, 1]);
});

test('the way back', () => {
  const t = m.multiply(m.move(30, -7), m.rotate(0.7), m.scale(3, 0.5));
  const p = m.apply(t, 12, 34);
  at(m.inverse(t), p.x, p.y, 12, 34);
  assert.equal(m.inverse(m.scale(0, 1)), null);
});

test('a rectangle to four corners, also with depth', () => {
  const r = { x: 10, y: 20, w: 100, h: 50 }, corners = [{ x: 0, y: 0 }, { x: 200, y: 30 }, { x: 150, y: 190 }, { x: 20, y: 120 }];
  const t = m.fromCorners(r, corners);
  m.corners(r, t).forEach((p, i) => { near(p.x, corners[i].x, 1e-4); near(p.y, corners[i].y, 1e-4); });
  assert.ok(!m.isAffine(t));
  assert.ok(m.isAffine(m.fromCorners(r, m.corners(r, m.move(5, 5)))));
  // corners that cross make no shape
  assert.equal(m.fromCorners(r, [corners[0], corners[2], corners[1], corners[3]]), null);
});
