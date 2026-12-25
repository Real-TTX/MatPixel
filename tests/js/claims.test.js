import test from 'node:test';
import assert from 'node:assert/strict';
import { Claims } from '../../src/MatPixel/wwwroot/js/pixel/ui/claims.js';

let number = 0;
/** Windows of one browser without locks, as over plain HTTP. */
const windows = (t, count) => {
  const channel = `test-${number++}`;
  return Array.from({ length: count }, () => { const w = new Claims({ locks: null, channel }); t.after(() => w.close()); return w; });
};

test('a picture belongs to one window until it gives it back', async t => {
  const [a, b] = windows(t, 2);
  const release = await a.take('p');
  assert.ok(release);
  assert.equal(await b.take('p'), null);
  assert.ok(await b.take('q'), 'another picture is free');
  release();
  assert.ok(await b.take('p'));
});

test('of windows that ask at the same moment, or shortly after each other, one gets it', async t => {
  const [a, b, c] = windows(t, 3);
  const later = new Promise(r => setTimeout(r, 100)).then(() => c.take('p'));
  assert.equal((await Promise.all([a.take('p'), b.take('p'), later])).filter(Boolean).length, 1);
});

test('a window that was asleep hears that another one took its picture', async t => {
  const [a, b] = windows(t, 2);
  let lost = 0;
  await a.take('p', () => { lost++; });
  await new Promise(r => setTimeout(r, 50));   // b has heard of it
  const hear = a.channel.onmessage, missed = [];
  a.channel.onmessage = e => missed.push(e);
  assert.ok(await b.take('p'));
  await new Promise(r => setTimeout(r, 50));
  missed.forEach(hear);
  assert.equal(lost, 1);
  assert.equal(a.mine.has('p'), false);
});

test('with locks the browser decides', async () => {
  const held = new Set();
  const locks = { request: async (name, options, use) => { if (held.has(name)) { return use(null); } held.add(name); await use({ name }); held.delete(name); } };
  const a = new Claims({ locks }), b = new Claims({ locks });
  const release = await a.take('p');
  assert.equal(await b.take('p'), null);
  release();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(await b.take('p'));
});
