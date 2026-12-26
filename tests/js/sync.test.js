/* The settings that are the same everywhere (ui/sync.js): what one computer reads must never look like a change of its own. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
globalThis.window = { addEventListener() {} };
const { Sync } = await import('../../src/MatPixel/wwwroot/js/pixel/ui/sync.js');

/** A computer whose settings are one number, and what it says to the server. */
function computer(server, size = 1) {
  const app = { size, on: (_, run) => { app.changed = run; }, told: () => ({ size: app.size }), take: value => { app.size = value.size; app.changed(); } };
  const service = { puts: [], json: async (_, options) => { if (options) { if (server.away) { throw new Error('away'); } service.puts.push(options.json.value.size); server.value = options.json.value; server.stamp = String(++server.count); } return { value: server.value, stamp: server.stamp }; } };
  const sync = new Sync(app, service); sync.send.cancel();
  return { app, service, sync, set(value) { app.size = value; app.changed(); sync.send.cancel(); } };
}
const fresh = value => { kept.clear(); return { value, stamp: value ? '1' : '', count: 1 }; };

test('what was read is not a change, also when the app stores it a moment later', async () => {
  const it = computer(fresh({ size: 21 }));
  await it.sync.start(); it.app.changed(); it.sync.send.cancel();
  assert.equal(it.app.size, 21); assert.equal(it.sync.dirty, false); assert.deepEqual(it.service.puts, []);
});

test('a computer nobody touched takes what is newer', async () => {
  const server = fresh({ size: 21 }), first = computer(server);
  await first.sync.start(); first.app.changed(); first.sync.send.cancel();
  server.value = { size: 55 }; server.stamp = '9';
  const again = computer(server, 21); await again.sync.start();
  assert.equal(again.app.size, 55); assert.deepEqual(again.service.puts, []);
});

test('a real change goes to the server, once', async () => {
  const it = computer(fresh({ size: 21 }));
  await it.sync.start(); it.set(30); assert.equal(it.sync.dirty, true);
  await it.sync.push(); it.app.changed(); it.sync.send.cancel();
  assert.equal(it.sync.dirty, false); assert.deepEqual(it.service.puts, [30]);
});

test('what could not be sent is sent the next time', async () => {
  const server = fresh({ size: 21 }), it = computer(server);
  await it.sync.start(); it.set(30); server.away = true; await it.sync.push(); assert.equal(it.sync.dirty, true);
  server.away = false; const again = computer(server, 30); await again.sync.start();
  assert.deepEqual(again.service.puts, [30]); assert.equal(again.sync.dirty, false);
});

test('a change made before the first answer of the server stays', async () => {
  const it = computer(fresh({ size: 21 }));
  it.app.size = 40;     // the app announces it a moment later
  await it.sync.start(); assert.equal(it.app.size, 40); assert.deepEqual(it.service.puts, [40]);
});

test('the first computer tells an empty server', async () => {
  const it = computer(fresh(null), 7);
  await it.sync.start(); assert.deepEqual(it.service.puts, [7]);
});
