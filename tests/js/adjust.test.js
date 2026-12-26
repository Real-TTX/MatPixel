import test from 'node:test';
import assert from 'node:assert/strict';
import * as a from '../../src/MatPixel/wwwroot/js/pixel/core/adjust.js';
import * as e from '../../src/MatPixel/wwwroot/js/pixel/core/effects.js';

const COLOURS = [[0, 0, 0], [1, 1, 1], [0.5, 0.5, 0.5], [0.8, 0.2, 0.1], [0.1, 0.6, 0.9], [0.3, 0.31, 0.29]];

test('an adjustment nobody touched changes nothing', () => {
  for (const type of ['light', 'levels', 'curves', 'colour']) {
    const adjust = a.cleanAdjust({ type });
    for (const c of COLOURS) { a.adjustColour(adjust, c).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 0.003, `${type} ${c} → ${v}`)); }
  }
  const [r, g, b] = a.adjustColour(a.cleanAdjust({ type: 'mono' }), [0.8, 0.2, 0.1]);
  assert.ok(r === g && g === b && r > 0.2 && r < 0.5);
});

test('values stay in their limits, nonsense is refused', () => {
  assert.equal(a.cleanAdjust({ type: 'constructor' }), null);
  assert.equal(a.cleanAdjust(null), null);
  assert.equal(a.cleanAdjust({ type: 'light', brightness: 900, contrast: 'x' }).brightness, 100);
  assert.deepEqual(a.cleanAdjust({ type: 'levels', black: 200, white: 100 }).white, 201);
  assert.deepEqual(a.cleanCurve([[300, 5], [10, -4], [10, 7], 'x']), [[10, 0], [255, 5]]);
  assert.deepEqual(a.cleanCurve([[1, 1]]), [[0, 0], [255, 255]]);
  assert.deepEqual(e.cleanEffects([{ type: 'outline', width: 9000 }, { type: 'shadow', colour: 'red' }, { type: 'nope' }]).map(x => [x.type, x.colour]), [['shadow', '#000000'], ['outline', '#ffffff']]);
});

test('brightness, contrast, levels and curves do what they say', () => {
  const grey = (adjust, v) => a.adjustColour(a.cleanAdjust(adjust), [v, v, v])[0];
  assert.ok(grey({ type: 'light', brightness: 50 }, 0.5) > 0.6);
  assert.equal(grey({ type: 'light', brightness: 50 }, 0), 0);
  assert.equal(grey({ type: 'light', brightness: -50 }, 1), 1);
  assert.ok(grey({ type: 'light', contrast: 50 }, 0.25) < 0.2 && grey({ type: 'light', contrast: 50 }, 0.75) > 0.8);
  assert.ok(Math.abs(grey({ type: 'light', contrast: -100 }, 0.1) - 0.5) < 0.01);
  assert.equal(grey({ type: 'levels', black: 51, white: 204 }, 0.2), 0);
  assert.equal(grey({ type: 'levels', black: 51, white: 204 }, 0.8), 1);
  const table = a.curveTable([[0, 0], [64, 30], [192, 230], [255, 255]]);
  assert.ok(Math.abs(table[64] - 30) < 1e-9 && Math.abs(table[192] - 230) < 1e-9);
  for (let i = 1; i < 256; i++) { assert.ok(table[i] >= table[i - 1]); }
});

test('hue, saturation, lightness', () => {
  const go = (props, c) => a.adjustColour(a.cleanAdjust({ type: 'colour', ...props }), c);
  const near = (x, y) => x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < 1e-6, `${x} is not ${y}`));
  near(go({ hue: 120 }, [1, 0, 0]), [0, 1, 0]);
  near(go({ hue: -120 }, [1, 0, 0]), [0, 0, 1]);
  near(go({ saturation: -100 }, [0.8, 0.2, 0.2]), [0.5, 0.5, 0.5]);
  near(go({ lightness: 100 }, [0.8, 0.2, 0.2]), [1, 1, 1]);
  near(go({ saturation: 100 }, [0.4, 0.4, 0.4]), [0.4, 0.4, 0.4]);
});
