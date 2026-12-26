/* Files in and out. Decoding, encoding and packing happen in workers, so the window never stands still. */
import { Jobs } from './jobs.js';
import { Snapshot, setPacker } from './snapshot.js';
import { activeLayer, boundsOf, makeDocument, makeLayer } from './document.js';
import { describe } from './layers.js';
import { assemble, MIME, writeOwn, writeStack } from './ora.js';
import { tileRect, tilesIn, union } from './tiles.js';

const worker = name => new Jobs(new URL(`../workers/${name}.js`, import.meta.url));
const packer = worker('pack'), decoder = worker('decode'), encoder = worker('encode'), archiver = worker('files'), photoshop = worker('psd'), flooder = worker('flood');

/** From now on the history packs in the worker. */
export function usePacker() {
  setPacker({
    pack: (bytes, against) => packer.run({ do: 'pack', bytes, against }),
    unpack: (bytes, against) => packer.run({ do: 'unpack', bytes, against })
  });
}

/** Tiles for the browser's storage. */
export const pack = bytes => packer.run({ do: 'pack', bytes, against: null });
export const unpack = bytes => packer.run({ do: 'unpack', bytes, against: null });

// ---- opening --------------------------------------------------------------------------------------------------------------------------

/** What a file is by its first bytes: 'psd', 'archive' (.matpixel, .ora) or 'picture'. */
export async function kindOf(file) {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer()), sign = String.fromCharCode(...b);
  return sign === '8BPS' ? 'psd' : sign === 'PK\u0003\u0004' ? 'archive' : 'picture';
}

/** A picture file → { width, height, tiles }. `into` is the open picture ({ width, height }) it becomes a layer of. Throws an Error with 'unreadable', 'side' or 'pixels'. */
export async function openPicture(file, into = null) {
  const tiles = new Map();
  const { width, height } = await decoder.run({ file, into: into && { width: into.width, height: into.height } }, {
    part: ({ key, w, h, bytes }) => { const s = Snapshot.from(w, h, bytes); if (!s.isEmpty) { tiles.set(key, s); } }
  });
  return { width, height, tiles };
}

/** A file with layers → { doc, own (it is a .matpixel), lost (something MatPixel does not know) }. Throws like openPicture, and 'newer' for a file of a later version. */
export async function openLayers(file, kind) {
  const planes = new Map();
  const read = await (kind === 'psd' ? photoshop : archiver).run({ do: 'open', file }, {
    part: ({ layer, plane, key, w, h, bytes }) => {
      const s = Snapshot.from(w, h, bytes, plane === 'mask' ? 1 : 4), name = `${layer}/${plane}`;
      if (plane !== 'mask' && s.isEmpty) { return; }
      if (!planes.has(name)) { planes.set(name, new Map()); }
      planes.get(name).set(key, s);
    }
  });
  const doc = assemble(read, (i, plane) => planes.get(`${i}/${plane}`));
  if (!doc) { throw new Error('unreadable'); }
  return { doc, own: !!read.own, lost: !!read.lost };
}

/** Whatever it is → { doc, own, lost }; a flat picture has one layer with this name. */
export async function openFile(file, name) {
  const kind = await kindOf(file);
  if (kind !== 'picture') { return openLayers(file, kind); }
  const { width, height, tiles } = await openPicture(file);
  return { doc: makeDocument(width, height, [makeLayer({ name, tiles })]), own: false, lost: false };
}

// ---- saving ----------------------------------------------------------------------------------------------------------------------------

/** The finished picture as a file. type: 'image/png', 'image/jpeg' (on white) or 'image/webp', the last two with a quality from 0 to 1. Throws 'type' when the browser cannot write it, and
    'clear' when something is transparent although it has to be solid. */
export async function savePicture(engine, doc, { type, quality, solid = false }) {
  const file = await encoder.run({ do: 'start', width: doc.width, height: doc.height, type, quality, solid });
  try {
    await engine.tiles(doc, (rect, bytes) => encoder.run({ do: 'tile', file, rect, bytes }, { transfer: [bytes.buffer] }));
  } catch (e) {
    await encoder.run({ do: 'drop', file });
    throw e;
  }
  return encoder.run({ do: 'end', file });
}

/** Hands tiles to a worker as one picture: its number there. */
async function send(jobs, tiles, box, doc, channels, rest = 0) {
  const image = await jobs.run({ do: 'image', box, channels, rest });
  for (const key of tilesIn(box, doc.width, doc.height)) {
    const s = tiles.get(key);
    if (s) { await jobs.run({ do: 'tile', image, rect: tileRect(key, doc.width, doc.height), pixels: s.solid !== null ? s.solid : await s.read() }); }
  }
  return image;
}

/** The same for what the graphics card mixes from some layers. */
async function sendMixed(jobs, engine, doc, layers, box = { x: 0, y: 0, w: doc.width, h: doc.height }) {
  const image = await jobs.run({ do: 'image', box, channels: 4, rest: 0 });
  await engine.tiles(doc, (rect, pixels) => jobs.run({ do: 'tile', image, rect, pixels }, { transfer: [pixels.buffer] }), layers, box);
  return image;
}

const alone = layer => ({ ...layer, visible: true, opacity: 1, blend: 'normal', parent: null, under: new Map() });
/** The tiles of a mask that say something else than its rest. */
const maskBox = (mask, doc) => [...mask.tiles.keys()].reduce((all, key) => union(all, tileRect(key, doc.width, doc.height)), null);

/** The document as a .matpixel file, or (own: false) as an OpenRaster file for other programs. */
export async function saveArchive(engine, doc, { own = true } = {}) {
  await engine.prepare(doc);
  const jobs = archiver, archive = await jobs.run({ do: 'begin' }), images = new Map();
  const file = async (name, image) => { await jobs.run({ do: 'close', image, archive, name }); };
  try {
    await jobs.run({ do: 'text', archive, name: 'mimetype', text: MIME });
    let n = 0;
    const plane = async (tiles, box, channels = 4, rest = 0) => {
      if (!box) { return null; }
      const src = `data/${String(++n).padStart(3, '0')}.png`;
      await file(src, await send(jobs, tiles, box, doc, channels, rest));
      return { src, x: box.x, y: box.y };
    };
    for (const l of doc.layers) {
      if (l.kind === 'group' || l.kind === 'adjust') {
        if (own && l.mask) { images.set(l.id, { mask: await plane(l.mask.tiles, maskBox(l.mask, doc), 1, l.mask.rest) }); }
        continue;
      }
      const box = boundsOf(l.tiles, doc.width, doc.height), cut = l.mask?.on && box;
      const at = { pixels: own || !cut ? await plane(l.tiles, box) : null, under: await plane(l.under, boundsOf(l.under, doc.width, doc.height)), mask: own && l.mask ? await plane(l.mask.tiles, maskBox(l.mask, doc), 1, l.mask.rest) : null };
      at.seen = at.pixels;
      if (cut) {
        at.seen = { src: `data/${String(++n).padStart(3, '0')}.png`, x: box.x, y: box.y };
        await file(at.seen.src, await sendMixed(jobs, engine, doc, [alone(l)], box));
      }
      // an empty layer is one transparent pixel for the others
      at.seen ||= { ...await plane(new Map(), { x: 0, y: 0, w: 1, h: 1 }) };
      images.set(l.id, at);
    }
    await file('mergedimage.png', await sendMixed(jobs, engine, doc, doc.layers));
    const small = await engine.small(doc, doc.layers, 256), whole = { x: 0, y: 0, w: small.width, h: small.height }, image = await jobs.run({ do: 'image', box: whole, channels: 4, rest: 0 });
    await jobs.run({ do: 'tile', image, rect: whole, pixels: small.bytes });
    await file('Thumbnails/thumbnail.png', image);
    await jobs.run({ do: 'text', archive, name: 'stack.xml', text: writeStack(doc, images), pack: true });
    if (own) { await jobs.run({ do: 'text', archive, name: 'matpixel.json', text: writeOwn(doc, images), pack: true }); }
    return await jobs.run({ do: 'zip', archive, type: own ? 'application/x-matpixel' : MIME, order: ['mimetype', 'stack.xml', 'matpixel.json'] });
  } catch (e) {
    await jobs.run({ do: 'drop', archive });
    throw e;
  }
}

/** The document as a PSD file. */
export async function savePsd(engine, doc) {
  await engine.prepare(doc);
  const jobs = photoshop, planes = [];
  try {
    for (const l of doc.layers) {
      const box = l.kind === 'group' || l.kind === 'adjust' ? null : boundsOf(l.tiles, doc.width, doc.height), around = l.mask && maskBox(l.mask, doc), at = {};
      if (box) { at.pixels = await send(jobs, l.tiles, box, doc, 4); await jobs.run({ do: 'close', image: at.pixels }); }
      if (around) { at.mask = await send(jobs, l.mask.tiles, around, doc, 1, l.mask.rest); await jobs.run({ do: 'close', image: at.mask }); }
      planes.push([l.id, at]);
    }
    const merged = await sendMixed(jobs, engine, doc, doc.layers);
    await jobs.run({ do: 'close', image: merged });
    return await jobs.run({ do: 'write', doc: { width: doc.width, height: doc.height, layers: doc.layers.map(describe) }, planes, merged });
  } catch (e) {
    await jobs.run({ do: 'drop' });
    throw e;
  }
}

/** A few pixels of the graphics card as a PNG (a preview, the clipboard). */
export async function smallPng({ width, height, bytes }) {
  const box = { x: 0, y: 0, w: width, h: height }, image = await archiver.run({ do: 'image', box, channels: 4, rest: 0 });
  await archiver.run({ do: 'tile', image, rect: box, pixels: bytes });
  return archiver.run({ do: 'close', image });
}

/** The same as a JPG, or as a PNG when something is transparent. */
export async function viewPicture({ width, height, bytes }) {
  const rect = { x: 0, y: 0, w: width, h: height }, write = async (type, tile) => {
    const file = await encoder.run({ do: 'start', width, height, type, quality: 0.86, solid: true });
    await encoder.run({ do: 'tile', file, rect, bytes: tile });
    return encoder.run({ do: 'end', file });
  };
  try { return await write('image/jpeg', bytes); } catch (e) { if (e.message !== 'clear') { throw e; } return write('image/png', bytes); }
}

/** Tiles of the size of a document as a PNG of a part of it. */
export async function tilesPng(tiles, box, doc) {
  const image = await send(archiver, tiles, box, doc, 4);
  return archiver.run({ do: 'close', image });
}

// ---- the wand and the bucket ---------------------------------------------------------------------------------------------------------------

/** Everything of nearly the same colour as the pixel at (x, y): tiles with one channel. */
export async function flood(engine, doc, { x, y, tolerance, connected, all }) {
  const from = await engine.pixels(doc, all ? doc.layers : [activeLayer(doc)]);
  const out = await flooder.run({ width: doc.width, height: doc.height, x, y, tolerance, connected, tiles: [...from].map(([key, s]) => [key, s.solid !== null ? s.solid : s.now()]) });
  return new Map(out.map(([key, p]) => { const t = tileRect(key, doc.width, doc.height); return [key, p === 255 ? Snapshot.solid(t.w, t.h, 255, 1) : Snapshot.from(t.w, t.h, p, 1)]; }));
}
