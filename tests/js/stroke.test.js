import test from 'node:test';
import assert from 'node:assert/strict';
import { boundsOf, coverage, Stroke } from '../../src/MatPixel/wwwroot/js/pixel/core/stroke.js';

test('a click is a dot', () => {
  const s = new Stroke({ size: 10 });
  assert.deepEqual(s.add([{ x: 5, y: 6 }]), [{ x0: 5, y0: 6, r0: 5, x1: 5, y1: 6, r1: 5 }]);
  assert.deepEqual(s.end(), []);
});

test('the pieces hang together from the first point to the last', () => {
  const s = new Stroke({ size: 40 });
  const points = Array.from({ length: 30 }, (_, i) => ({ x: i * 20, y: 100 + 80 * Math.sin(i / 3) }));
  const pieces = [...s.add(points.slice(0, 11)), ...s.add(points.slice(11)), ...s.end()];
  for (let i = 1; i < pieces.length; i++) {
    assert.equal(pieces[i].x0, pieces[i - 1].x1);
    assert.equal(pieces[i].y0, pieces[i - 1].y1);
  }
  assert.deepEqual([pieces.at(-1).x1, pieces.at(-1).y1], [points.at(-1).x, points.at(-1).y]);
  assert.ok(pieces.length < 200, `${pieces.length} pieces`);
});

test('a straight line needs one piece per point', () => {
  const s = new Stroke({ size: 40 });
  assert.equal(s.add([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 300, y: 0 }]).length, 4);
});

test('the pressure of a pen makes the stroke thinner, a mouse has none', () => {
  const [dot] = new Stroke({ size: 40, pressure: true }).add([{ x: 0, y: 0, pressure: 0.5 }]);
  assert.equal(dot.r0, 10);
  assert.equal(new Stroke({ size: 40 }).add([{ x: 0, y: 0, pressure: 0.1 }])[0].r0, 20);
  assert.equal(new Stroke({ size: 1, pressure: true }).add([{ x: 0, y: 0, pressure: 0 }])[0].r0, 0.5);
});

test('a hand that rests adds nothing', () => {
  const s = new Stroke({ size: 10 });
  s.add([{ x: 5, y: 5 }]);
  assert.deepEqual(s.add([{ x: 5.1, y: 5 }, { x: 5, y: 5.1 }]), []);
});

test('coverage: full inside, a soft edge of one pixel, none outside', () => {
  assert.equal(coverage(0, 0.5, 1), 1);
  assert.equal(coverage(1, 0.5, 1), 0);
  assert.equal(coverage(10, 10, 1), 0.5);
  assert.equal(coverage(9, 10, 1), 1);
  assert.equal(coverage(11, 10, 1), 0);
  assert.ok(coverage(50, 100, 0) > 0.4 && coverage(50, 100, 0) < 0.6);
  assert.equal(coverage(101, 100, 0), 0);
});

test('the bounds hold the whole piece', () => {
  assert.deepEqual(boundsOf({ x0: 10, y0: 10, r0: 2, x1: 20, y1: 0, r1: 5 }), { x: 3.5, y: -6.5, w: 23, h: 23 });
});

test('a corner back is drawn to its tip', () => {
  const s = new Stroke({ size: 10 });
  const pieces = [...s.add([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 1 }]), ...s.end()];
  assert.equal(Math.max(...pieces.map(p => p.x1)), 100);
});
