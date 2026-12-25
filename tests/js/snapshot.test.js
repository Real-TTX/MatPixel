import test from 'node:test';
import assert from 'node:assert/strict';
import * as codec from '../../src/MatPixel/wwwroot/js/pixel/core/codec.js';
import { Snapshot } from '../../src/MatPixel/wwwroot/js/pixel/core/snapshot.js';

/** Bytes without a pattern, the same in every run. */
function noise(n, seed = 1) {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; out[i] = x >>> 11; }
  return out;
}

test('packing gives the same bytes back, and against a similar tile it is tiny', async () => {
  const a = noise(512 * 512 * 4), b = a.slice();
  for (let i = 40000; i < 44000; i++) { b[i] = 7; }
  const alone = await codec.pack(a), difference = await codec.pack(a, b);
  assert.ok(difference.length < alone.length / 100, `${difference.length} of ${alone.length}`);
  assert.deepEqual(await codec.unpack(alone), a);
  assert.deepEqual(await codec.unpack(difference, b), a);
});

test('colours times alpha and back', () => {
  const plain = new Uint8Array([200, 100, 50, 255, 200, 100, 50, 128, 9, 9, 9, 0]);
  const times = codec.premultiply(plain.slice());
  assert.deepEqual([...times], [200, 100, 50, 255, 100, 50, 25, 128, 0, 0, 0, 0]);
  const back = codec.unpremultiply(times);
  assert.deepEqual([...back.slice(0, 4)], [200, 100, 50, 255]);
  for (let i = 4; i < 7; i++) { assert.ok(Math.abs(back[i] - plain[i]) <= 1); }
});

test('a tile of one colour costs nothing, an empty one is known as empty', () => {
  const red = Snapshot.from(4, 4, new Uint8Array(new Uint32Array(16).fill(0xff0000ff).buffer));
  assert.equal(red.solid, 0xff0000ff);
  assert.equal(red.bytes, 0);
  assert.deepEqual([...red.now().slice(0, 4)], [255, 0, 0, 255]);
  assert.ok(Snapshot.from(4, 4, new Uint8Array(64)).isEmpty);
  assert.ok(!red.isEmpty);
});

test('a chain of packed tiles unpacks to what each of them was', async () => {
  const states = [noise(16 * 16 * 4)];
  for (let i = 1; i < 5; i++) { const next = states[i - 1].slice(); next[i * 50] ^= 0xff; states.push(next); }
  const snaps = states.map(b => Snapshot.from(16, 16, b.slice()));
  for (let i = 0; i < 4; i++) { await snaps[i].shrink(snaps[i + 1]); }
  assert.equal(snaps[0].raw, null);
  assert.equal(snaps[0].now(), null);
  assert.ok(snaps[0].bytes < 300);
  for (let i = 0; i < 5; i++) { assert.deepEqual(await snaps[i].read(), states[i]); }
  await snaps[1].hold();
  assert.deepEqual(snaps[1].now(), states[1]);
  // packed once, it only lets go of its bytes
  const { packed } = snaps[1];
  await snaps[1].shrink(snaps[2]);
  assert.equal(snaps[1].packed, packed);
  assert.equal(snaps[1].raw, null);
});

test('a tile that is still on the graphics card is read when somebody needs it', async () => {
  const s = new Snapshot(2, 2);
  s.pending = { finish() { s.settle(new Uint8Array(16).fill(3)); } };
  assert.equal(s.bytes, 16);
  assert.deepEqual([...(await s.read())], new Array(16).fill(3));
  assert.equal(s.pending, null);
});
