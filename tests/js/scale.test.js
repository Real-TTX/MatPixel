import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, valueAt, written } from '../../src/MatPixel/wwwroot/js/pixel/core/scale.js';

const size = { min: 1, max: 1000, step: 1, power: 2.6, unit: 'px' }, opacity = { min: 0.01, max: 1, step: 0.01, times: 100, unit: '%' };

// the same table stands in the tests of MatPixel Desktop
test('a place on the slider and the value of it', () => {
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1].map(p => valueAt(size, p)), [1, 28, 166, 474, 1000]);
  assert.deepEqual([0, 0.284, 0.5, 1, 2, -1].map(p => valueAt(opacity, p)), [0.01, 0.29, 0.51, 1, 1, 0.01]);
});

test('back again it is the same value', () => {
  for (const option of [size, opacity, { min: 0, max: 255, step: 1 }]) { for (let p = 0; p <= 1; p += 0.05) { const value = valueAt(option, p); assert.equal(valueAt(option, placeOf(option, value)), value); } }
  assert.equal(placeOf(size, 5000), 1);
});

test('how it is written', () => {
  assert.deepEqual([written(size, 24), written(opacity, 0.8), written({ times: 100 / 255, unit: '%' }, 24), written({}, 3)], ['24 px', '80 %', '9 %', '3']);
  const signed = { signed: true }, hue = { signed: true, unit: '°' }, gamma = { step: 0.01, digits: 2 };
  assert.deepEqual([written(signed, 5), written(signed, -5), written(signed, 0), written(signed, -0.4), written(hue, -30), written({ unit: '°' }, 90), written(gamma, 1), written(gamma, 0.35), written({ unit: 'px' }, -6)], ['+5', '−5', '0', '0', '−30°', '90°', '1.00', '0.35', '−6 px']);
});
