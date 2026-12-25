import test from 'node:test';
import assert from 'node:assert/strict';
import { BLEND_GLSL, composite, isMode, MODES, modeIndex } from '../../src/MatPixel/wwwroot/js/pixel/core/blend.js';

const near = (a, b, message) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${message ?? ''} ${a} / ${b}`));

test('seventeen modes, each in the shader', () => {
  assert.equal(MODES.length, 17);
  assert.equal(modeIndex('normal'), 0);
  for (let i = 0; i < MODES.length; i++) { assert.ok(BLEND_GLSL.includes(`if(m==${i})return`)); }
  assert.ok(!isMode('toString') && !isMode(3) && isMode('softLight'));
});

test('over nothing every mode shows the layer as it is, a layer without pixels changes nothing', () => {
  const layer = [0.2, 0.3, 0.1, 0.5], below = [0.4, 0.2, 0.1, 0.8];
  for (const m of MODES) {
    near(composite([0, 0, 0, 0], layer, m), layer, m);
    near(composite(below, [0, 0, 0, 0], m), below, m);
    near(composite(below, layer, m, 0), below, m);
  }
});

test('known values', () => {
  const b = [0.5, 0.25, 1, 1], s = [0.5, 0.5, 0.5, 1];
  near(composite(b, s, 'multiply'), [0.25, 0.125, 0.5, 1]);
  near(composite(b, s, 'screen'), [0.75, 0.625, 1, 1]);
  near(composite(b, s, 'add'), [1, 0.75, 1, 1]);
  near(composite(b, s, 'overlay'), [0.5, 0.25, 1, 1]);
  near(composite(b, s, 'difference'), [0, 0.25, 0.5, 1]);
  near(composite(b, s, 'colorBurn'), [0, 0, 1, 1]);
  near(composite(b, s, 'colorDodge'), [1, 0.5, 1, 1]);
  near(composite(b, s, 'normal', 0.5), [0.5, 0.375, 0.75, 1]);
  // a grey layer takes the colour away, a coloured one leaves the brightness alone
  const grey = composite([0.8, 0.2, 0.4, 1], s, 'saturation');
  assert.ok(Math.abs(grey[0] - grey[1]) < 1e-9);
  const tinted = composite([0.4, 0.4, 0.4, 1], [0.9, 0.1, 0.1, 1], 'color');
  assert.ok(Math.abs(0.3 * tinted[0] + 0.59 * tinted[1] + 0.11 * tinted[2] - 0.4) < 1e-9);
});

test('every mode stays between 0 and 1', () => {
  const levels = [0, 0.001, 0.25, 0.5, 0.75, 1];
  for (const m of MODES) {
    for (const x of levels) { for (const y of levels) { for (const z of levels) {
      for (const v of composite([x, y, z, 1], [z, x, y, 1], m)) { assert.ok(v >= -1e-9 && v <= 1 + 1e-9, `${m} ${x} ${y} ${z}: ${v}`); }
    } } }
  }
});
