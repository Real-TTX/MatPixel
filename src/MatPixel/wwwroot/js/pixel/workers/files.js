/* Archives with layers (core/ora.js) and their PNGs. Writing: image → tile, tile, … → close for every picture, then zip. Reading: open. Jobs run one after the other. */
import { premultiply, unpremultiply } from '../core/codec.js';
import { readOwn, readStack } from '../core/ora.js';
import { RowWriter, TileWriter } from '../core/pieces.js';
import { joined, plainPng, PngWriter, readRows } from '../core/png.js';
import { readZip, writeZip } from '../core/zip.js';

const images = new Map(), archives = new Map();
let next = 0;

const steps = {
  begin() { archives.set(++next, []); return next; },
  drop({ archive }) { archives.delete(archive); return true; },
  text({ archive, name, text, pack }) { archives.get(archive).push({ name, bytes: text, pack }); return true; },

  /** A PNG of a rectangle of the picture: its tiles follow in their order. */
  image({ box, channels, rest }) {
    const png = new PngWriter(box.w, box.h, channels);
    images.set(++next, { png, rows: new RowWriter(box, channels, (bytes, count) => png.rows(channels === 4 ? unpremultiply(bytes) : bytes, count), rest) });
    return next;
  },
  async tile({ image, rect, pixels }) { await images.get(image).rows.tile(rect, pixels); return true; },
  /** The PNG goes into an archive, or back to the window (a Blob). */
  async close({ image, archive, name }) {
    const { png, rows } = images.get(image);
    images.delete(image);
    await rows.end();
    const parts = await png.end();
    if (archive === undefined) { return new Blob(parts, { type: 'image/png' }); }
    archives.get(archive).push({ name, bytes: joined(parts) });
    return true;
  },
  async zip({ archive, type, order }) {
    const entries = archives.get(archive);
    archives.delete(archive);
    const place = e => { const i = order.indexOf(e.name); return i < 0 ? order.length : i; };
    return writeZip(entries.map((e, i) => [e, i]).sort(([a, i], [b, j]) => place(a) - place(b) || i - j).map(([e]) => e), type);
  },

  async open({ file, part }) {
    const zip = await readZip(file), text = async name => new TextDecoder().decode(await zip.get(name).read(64e6));
    const list = zip.has('matpixel.json') ? readOwn(await text('matpixel.json')) : zip.has('stack.xml') ? readStack(await text('stack.xml')) : null;
    if (!list) { throw new Error('unreadable'); }
    for (const [i, { plain, planes }] of list.layers.entries()) {
      for (const [plane, at] of Object.entries(planes)) {
        if (!at) { continue; }
        const entry = zip.get(at.src);
        if (!entry) { throw new Error('unreadable'); }
        const one = plane === 'mask', out = new TileWriter(list.width, list.height, one ? 1 : 4, (key, w, h, bytes) => part({ layer: i, plane, key, w, h, bytes: one ? bytes : premultiply(bytes) }), one && plain.mask.rest !== 0 ? 255 : 0);
        await read(await entry.read(2e9), one ? 1 : 4, (x, y, w, h, bytes) => { out.put(at.x + x, at.y + y, w, h, bytes); out.upTo(at.y + y + h); });
        out.end();
      }
    }
    return { ...list, layers: list.layers.map(({ plain }) => ({ plain })), own: zip.has('matpixel.json') };
  }
};

/** The pixels of a PNG, some rows at a time, with the channels somebody wants. What the own reader does not know goes through the browser. */
async function read(bytes, want, put) {
  const png = plainPng(bytes);
  if (png) {
    const { width, channels } = png;
    await readRows(png, (y, count, rows) => put(0, y, width, count, convert(rows, channels, want)));
    return;
  }
  const bitmap = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => { throw new Error('unreadable'); });
  const band = 512, canvas = new OffscreenCanvas(bitmap.width, Math.min(band, bitmap.height)), ctx = canvas.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < bitmap.height; y += band) {
    const h = Math.min(band, bitmap.height - y);
    ctx.clearRect(0, 0, canvas.width, band);
    ctx.drawImage(bitmap, 0, -y);
    put(0, y, bitmap.width, h, convert(new Uint8Array(ctx.getImageData(0, 0, bitmap.width, h).data.buffer), 4, want));
  }
  bitmap.close();
}

function convert(bytes, have, want) {
  if (have === want) { return bytes; }
  const count = bytes.length / have, out = new Uint8Array(count * want);
  for (let i = 0; i < count; i++) {
    if (want === 1) { out[i] = bytes[i * have]; continue; }
    out[i * 4] = bytes[i * have]; out[i * 4 + 1] = bytes[i * have + (have > 1 ? 1 : 0)]; out[i * 4 + 2] = bytes[i * have + (have > 1 ? 2 : 0)]; out[i * 4 + 3] = 255;
  }
  return out;
}

let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  const { job } = data;
  chain = chain.then(async () => {
    try { self.postMessage({ job, result: await steps[data.do]({ ...data, part: p => self.postMessage({ job, part: p }, [p.bytes.buffer]) }) }); } catch (e) { self.postMessage({ job, error: e.message || 'failed' }); }
  });
};
