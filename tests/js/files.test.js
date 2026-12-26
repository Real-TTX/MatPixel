/* ZIP, PNG, XML and what stands in a .matpixel or OpenRaster file. */
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
const at = name => import(`../../src/MatPixel/wwwroot/js/pixel/core/${name}.js`);

const noise = (n, seed = 7) => { const b = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 16; } return b; };

test('zip: what goes in comes out, stored and packed, with names in every script', async () => {
  const { writeZip, readZip } = await at('zip');
  const a = noise(5000), blob = await writeZip([{ name: 'mimetype', bytes: 'image/openraster' }, { name: 'data/Übung 図.png', bytes: a }, { name: 'long.txt', bytes: 'ab'.repeat(20000), pack: true }]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.subarray(30, 54)), 'mimetypeimage/openraster');   // where other programs look for it
  assert.ok(bytes.length < 7000);
  const zip = await readZip(blob);
  assert.deepEqual([...zip.keys()], ['mimetype', 'data/Übung 図.png', 'long.txt']);
  assert.deepEqual(await zip.get('data/Übung 図.png').read(), a);
  assert.equal(new TextDecoder().decode(await zip.get('long.txt').read()), 'ab'.repeat(20000));
  await assert.rejects(zip.get('long.txt').read(1000), /unreadable/);
});

test('zip: broken files are refused, and one that unpacks to more than it says', async () => {
  const { writeZip, readZip } = await at('zip');
  await assert.rejects(readZip(new Blob(['no archive at all'])), /unreadable/);
  const bytes = new Uint8Array(await (await writeZip([{ name: 'a', bytes: '0'.repeat(9000), pack: true }])).arrayBuffer());
  await assert.rejects(readZip(new Blob([bytes.subarray(0, bytes.length - 30)])), /unreadable/);
  const view = new DataView(bytes.buffer), central = view.getUint32(bytes.length - 6, true);
  view.setUint32(central + 24, 100, true);
  await assert.rejects((await readZip(new Blob([bytes]))).get('a').read(), /unreadable/);
});

test('png: every pixel comes back, in RGBA and in grey', async () => {
  const { PngWriter, plainPng, readRows, joined } = await at('png');
  for (const [w, h, n, fill] of [[37, 700, 4, 'noise'], [300, 40, 1, 'noise'], [64, 64, 4, 'ramp'], [1, 1, 4, 'ramp']]) {
    const pixels = fill === 'noise' ? noise(w * h * n) : Uint8Array.from({ length: w * h * n }, (_, i) => i / 7);
    const png = new PngWriter(w, h, n);
    for (let y = 0; y < h; y += 256) { const c = Math.min(256, h - y); await png.rows(pixels.slice(y * w * n, (y + c) * w * n), c); }
    const file = joined(await png.end()), read = plainPng(file), out = new Uint8Array(w * h * n);
    assert.deepEqual([read.width, read.height, read.channels], [w, h, n]);
    await readRows(read, (y, count, bytes) => out.set(bytes, y * w * n), 100);
    assert.deepEqual(out, pixels);
  }
});

test('png: reads all five filters, leaves the rare kinds to the browser and refuses a broken one', async () => {
  const { plainPng, readRows } = await at('png'), { crc32 } = await at('zip');
  const chunk = (name, data) => { const b = Buffer.concat([Buffer.alloc(4), Buffer.from(name), data, Buffer.alloc(4)]); b.writeUInt32BE(data.length); b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4); return b; };
  const head = (w, h, depth, kind, lace = 0) => { const b = Buffer.alloc(13); b.writeUInt32BE(w); b.writeUInt32BE(h, 4); b[8] = depth; b[9] = kind; b[12] = lace; return chunk('IHDR', b); };
  const file = (...c) => new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...c, chunk('IEND', Buffer.alloc(0))]));
  // rows of 3 RGB pixels whose bytes are all 10, 20, 30 … written with the filters 0 to 4
  const rows = [[0, 10, 20, 30, 40, 50, 60, 70, 80, 90], [1, 10, 20, 30, 30, 30, 30, 30, 30, 30], [2, 0, 0, 0, 0, 0, 0, 0, 0, 0], [3, 5, 10, 15, 15, 15, 15, 15, 15, 15], [4, 0, 0, 0, 0, 0, 0, 0, 0, 0]];
  const png = plainPng(file(head(3, 5, 8, 2), chunk('IDAT', zlib.deflateSync(Buffer.from(rows.flat()))))), got = [];
  await readRows(png, (y, count, bytes) => got.push(...bytes));
  assert.deepEqual(got, Array.from({ length: 5 }, () => [10, 20, 30, 40, 50, 60, 70, 80, 90]).flat());
  assert.equal(plainPng(file(head(3, 5, 16, 6))), null);
  assert.equal(plainPng(file(head(3, 5, 8, 3))), null);
  assert.equal(plainPng(file(head(3, 5, 8, 6, 1))), null);
  assert.equal(plainPng(new Uint8Array(50)), null);
  await assert.rejects(readRows(plainPng(file(head(3, 9, 8, 2), chunk('IDAT', zlib.deflateSync(Buffer.from(rows.flat()))))), () => {}), /unreadable/);
});

test('rows and tiles: a picture taken apart and put together is the same', async () => {
  const { RowWriter, TileWriter } = await at('pieces'), { tileRect, tilesIn } = await at('tiles');
  const W = 1100, H = 1050, box = { x: 40, y: 500, w: 1000, h: 540 }, tiles = new Map(), pixels = noise(box.w * box.h);
  const writer = new TileWriter(W, H, 1, (key, w, h, bytes) => tiles.set(key, bytes), 255);
  for (let y = 0; y < box.h; y += 100) { const c = Math.min(100, box.h - y); writer.put(box.x, box.y + y, box.w, c, pixels.subarray(y * box.w, (y + c) * box.w)); writer.upTo(box.y + y + c); }
  writer.end();
  assert.equal(tiles.size, 9);
  assert.equal(tiles.get(0)[0], 255);
  const out = [], rows = new RowWriter(box, 1, bytes => { out.push(bytes); }, 255);
  for (const key of tilesIn(box, W, H)) { await rows.tile(tileRect(key, W, H), tiles.get(key)); }
  await rows.end();
  assert.equal(Buffer.compare(Buffer.concat(out), Buffer.from(pixels)), 0);
  const empty = [], none = new RowWriter({ x: 0, y: 0, w: 3, h: 600 }, 1, bytes => { empty.push(...bytes); }, 9);
  await none.end();
  assert.deepEqual([empty.length, new Set(empty).size, empty[0]], [1800, 1, 9]);
});

test('xml: reads what other programs write, refuses what is broken', async () => {
  const { readXml, writeXml } = await at('xml');
  const x = readXml(`<?xml version='1.0' encoding='UTF-8'?>\n<!-- <a> --><image w="3" h='4'><stack name="A &amp; B &#228; &quot;"><layer src="x.png"/></stack ></image>`.replace('</stack >', '</stack>'));
  assert.deepEqual([x.name, x.at.w, x.at.h, x.inside[0].at.name, x.inside[0].inside[0].at.src], ['image', '3', '4', 'A & B ä "', 'x.png']);
  const tree = { name: 'a', at: { t: '<&">\n\u0001ü', none: null }, inside: [{ name: 'b', at: {}, inside: [] }] };
  assert.equal(readXml(writeXml(tree)).at.t, '<&">\nü');
  for (const bad of ['', '<a>', '<a></b>', '<a/><b/>']) { assert.throws(() => readXml(bad), /unreadable/); }
});

test('a document in matpixel.json and stack.xml comes back', async () => {
  const { assemble, readOwn, readStack, writeOwn, writeStack } = await at('ora'), d = await at('document'), { Snapshot } = await at('snapshot');
  const { cleanAdjust } = await at('adjust'), { cleanEffects } = await at('effects');
  const group = d.makeLayer({ kind: 'group', name: 'Gruppe', blend: 'multiply', opacity: 0.5 });
  const layers = [d.filledLayer(700, 600, 0xff0000ff, { name: 'Grund' }), d.makeLayer({ name: 'Bild "<1>"', parent: group.id, blend: 'screen', locked: true, mask: { tiles: new Map([[0, Snapshot.solid(512, 512, 9, 1)]]), rest: 0, on: false } }), group,
    d.makeLayer({ kind: 'adjust', name: 'Heller', adjust: cleanAdjust({ type: 'light', brightness: 20 }) }), d.makeLayer({ kind: 'text', name: 'Hallo', visible: false, effects: cleanEffects([{ type: 'shadow' }]), text: { content: 'Hallo\nWelt', font: 'Inter', size: 40 } })];
  const doc = { ...d.makeDocument(700, 600, layers), active: layers[1].id };
  const images = new Map(layers.map((l, i) => [l.kind === 'adjust' ? '' : l.id, { pixels: { src: `data/${i}.png`, x: i, y: 2 * i }, seen: { src: `data/${i}.png`, x: i, y: 2 * i }, under: i === 4 ? { src: 'data/u.png', x: 0, y: 0 } : null, mask: i === 1 ? { src: 'data/m.png', x: 0, y: 0 } : null }]));
  const own = readOwn(writeOwn(doc, images)), back = assemble(own, (i, plane) => (plane === 'pixels' && i === 0 ? layers[0].tiles : plane === 'mask' ? layers[1].mask.tiles : null));
  assert.deepEqual(back.layers.map(l => [l.name, l.kind, l.blend, l.opacity, l.visible, l.locked]), layers.map(l => [l.name, l.kind, l.blend, l.opacity, l.visible, l.locked]));
  assert.equal(back.active, layers[1].id);
  assert.equal(d.parentsOf(back, back.layers[1])[0].name, 'Gruppe');
  assert.deepEqual([back.layers[1].mask.rest, back.layers[1].mask.on, back.layers[1].mask.tiles.size], [0, false, 1]);
  assert.equal(back.layers[3].adjust.brightness, 20);
  assert.equal(back.layers[4].text.content, 'Hallo\nWelt');
  assert.equal(back.layers[4].effects[0].type, 'shadow');
  assert.deepEqual(own.layers[4].planes.under, { src: 'data/u.png', x: 0, y: 0 });

  const text = writeStack(doc, images), other = readStack(text), seen = assemble(other, () => null);
  assert.match(text, /isolation="isolate"/);
  assert.deepEqual(seen.layers.map(l => [l.name, l.kind, l.blend, l.visible]), [['Grund', 'pixels', 'normal', true], ['Bild "<1>"', 'pixels', 'screen', true], ['Gruppe', 'group', 'multiply', true], ['Hallo (effects)', 'pixels', 'normal', false], ['Hallo', 'pixels', 'normal', false]]);
  assert.deepEqual(other.layers[1].planes.pixels, { src: 'data/1.png', x: 1, y: 2 });
});

test('files of strangers: circles, doubles, nonsense and later versions', async () => {
  const { assemble, readOwn, readStack } = await at('ora');
  const doc = layers => assemble(readOwn(JSON.stringify({ version: 1, width: 10, height: 10, active: 'nobody', layers })), () => null);
  const odd = doc([{ id: 'a', kind: 'group', parent: 'b' }, { id: 'b', kind: 'group', parent: 'a' }, { id: 'c', parent: 'c' }, { id: 'c', parent: 'x' }, { id: 'e', kind: 'adjust', adjust: { type: 'magic' }, opacity: 7, blend: 'nope' }, { id: 'f', kind: 'pixels', parent: 'b' }, null]);
  assert.equal(new Set(odd.layers.map(l => l.id)).size, odd.layers.length);
  assert.ok(odd.layers.every(l => l.parent === null || odd.layers.some(p => p.id === l.parent && p.kind === 'group')));
  const e = odd.layers.find(l => l.id === 'e');
  assert.deepEqual([e.kind, e.opacity, e.blend], ['pixels', 1, 'normal']);
  assert.throws(() => readOwn('{"version":2}'), /newer/);
  assert.throws(() => readOwn('{"version":1,"layers":[]}'), /unreadable/);
  assert.throws(() => readOwn('{"version":1,"width":1,"height":30000,"layers":[{}]}'), /side/);
  assert.throws(() => readStack('<image w="0" h="1"><stack/></image>'), /unreadable/);
});

test('psd: the tree there and back', async () => {
  const { toPsd, fromPsd } = await at('psd'), d = await at('document'), { describe } = await at('layers'), { cleanAdjust } = await at('adjust'), { cleanEffects } = await at('effects');
  const group = d.makeLayer({ kind: 'group', name: 'G' }), adjusts = [{ type: 'light', brightness: 30, contrast: -40 }, { type: 'levels', black: 10, white: 200, gamma: 1.5, from: 5, to: 250 }, { type: 'curves', all: [[0, 0], [90, 60], [255, 255]], blue: [[0, 40], [255, 255]] }, { type: 'colour', hue: 40, saturation: -20, lightness: 10 }, { type: 'mono', red: 50, green: 40, blue: 10 }].map(cleanAdjust);
  const effects = cleanEffects([{ type: 'shadow', x: 12, y: 5, blur: 20, opacity: 0.4, colour: '#102030' }, { type: 'glow', size: 9 }, { type: 'outline', width: 3, colour: '#ff0000' }]);
  const layers = [d.makeLayer({ name: 'unten', locked: true }), d.makeLayer({ name: 'oben', parent: group.id, blend: 'add', effects, mask: { tiles: new Map(), rest: 0, on: true } }), group, ...adjusts.map(adjust => d.makeLayer({ kind: 'adjust', adjust }))];
  const p = { x: 3, y: 4, w: 2, h: 1, bytes: Uint8Array.of(1, 2, 3, 255, 4, 5, 6, 0) };
  const tree = toPsd({ width: 20, height: 10, layers: layers.map(describe) }, new Map([[layers[0].id, { pixels: p }], [layers[1].id, { pixels: p, mask: { x: 1, y: 1, w: 2, h: 1, bytes: Uint8Array.of(7, 255) } }]]), { x: 0, y: 0, w: 1, h: 1, bytes: new Uint8Array(4) });
  assert.deepEqual(tree.children.map(c => c.name), ['unten', 'G', '', '', '', '', '']);
  const back = fromPsd(tree);
  assert.deepEqual(back.layers.slice(0, 3).map(l => [l.plain.name, l.plain.kind, l.plain.blend, l.plain.locked]), [['unten', 'pixels', 'normal', true], ['oben', 'pixels', 'add', false], ['G', 'group', 'through', false]]);
  assert.deepEqual([...back.layers[1].planes.pixels.bytes], [...p.bytes]);
  assert.deepEqual([back.layers[1].planes.mask.x, ...back.layers[1].planes.mask.bytes, back.layers[1].plain.mask.rest], [1, 7, 255, 0]);
  assert.deepEqual(cleanEffects(back.layers[1].plain.effects), effects);
  assert.deepEqual(back.layers.slice(3).map(l => l.plain.adjust), adjusts);
  assert.equal(back.lost, false);
  assert.equal(fromPsd({ width: 2, height: 2, children: [{ name: 'x', adjustment: { type: 'invert' } }, { name: 'y' }] }).lost, true);
});
