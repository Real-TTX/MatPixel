/* PNG, written and read without a canvas: a canvas rounds the colours of transparent pixels, and a file has to give back exactly what went in. Row by row, so a large picture needs
   little memory. Written: 8 bit RGBA, and grey for masks. Read: 8 bit grey, RGB, RGBA; everything else is a case for the browser (plainPng says which it is). Pure, no DOM. */
import { crc32 } from './zip.js';

const SIGN = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

function chunk(name, bytes) {
  const out = new Uint8Array(bytes.length + 12), view = new DataView(out.buffer);
  view.setUint32(0, bytes.length);
  for (let i = 0; i < 4; i++) { out[4 + i] = name.charCodeAt(i); }
  out.set(bytes, 8);
  view.setUint32(bytes.length + 8, crc32(out.subarray(4, bytes.length + 8)));
  return out;
}

const paeth = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };

/** One row into `out` (one byte for the filter, then the row) with the filter that promises the smallest file, judged by a part of the row. */
function filter(row, above, n, out, at) {
  const w = row.length, step = Math.max(1, Math.floor(w / 512)), sums = [0, 0, 0];
  const cost = v => (v & 255) < 128 ? v & 255 : 256 - (v & 255);
  for (let i = n; i < w; i += step) {
    const x = row[i], a = row[i - n], b = above[i], c = above[i - n];
    sums[0] += cost(x - a); sums[1] += cost(x - b); sums[2] += cost(x - paeth(a, b, c));
  }
  const kind = sums[1] <= sums[0] && sums[1] <= sums[2] ? 2 : sums[0] <= sums[2] ? 1 : 4;
  out[at++] = kind;
  if (kind === 2) { for (let i = 0; i < w; i++) { out[at + i] = row[i] - above[i]; } return; }
  if (kind === 1) { for (let i = 0; i < n; i++) { out[at + i] = row[i]; } for (let i = n; i < w; i++) { out[at + i] = row[i] - row[i - n]; } return; }
  for (let i = 0; i < n; i++) { out[at + i] = row[i] - above[i]; }
  for (let i = n; i < w; i++) { out[at + i] = row[i] - paeth(row[i - n], above[i], above[i - n]); }
}

export class PngWriter {
  /** channels: 4 = RGBA (plain colours, not times alpha), 1 = grey */
  constructor(width, height, channels) {
    const head = new Uint8Array(13), view = new DataView(head.buffer);
    view.setUint32(0, width); view.setUint32(4, height);
    head[8] = 8; head[9] = channels === 1 ? 0 : 6;
    this.size = width * channels; this.channels = channels;
    this.above = new Uint8Array(this.size);
    this.parts = [SIGN, chunk('IHDR', head), chunk('sRGB', new Uint8Array(1))];
    const stream = new CompressionStream('deflate');
    this.writer = stream.writable.getWriter();
    this.done = (async () => { for (const reader = stream.readable.getReader(); ;) { const { done, value } = await reader.read(); if (done) { return; } this.parts.push(chunk('IDAT', value)); } })();
  }

  async rows(bytes, count) {
    const { size, channels } = this, out = new Uint8Array((size + 1) * count);
    for (let y = 0; y < count; y++) {
      const row = bytes.subarray(y * size, (y + 1) * size);
      filter(row, this.above, channels, out, y * (size + 1));
      this.above = row;
    }
    this.above = this.above.slice();
    await this.writer.write(out);
  }

  /** The file as pieces. */
  async end() {
    await this.writer.close();
    await this.done;
    return [...this.parts, chunk('IEND', new Uint8Array(0))];
  }
}

/** Joins pieces to one array. */
export function joined(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** What a PNG is: { width, height, channels: 1 | 3 | 4, data: [IDAT …] }, or null when this reader does not know its kind. */
export function plainPng(bytes) {
  if (bytes.length < 33 || SIGN.some((b, i) => bytes[i] !== b)) { return null; }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), data = [];
  const channels = { 0: 1, 2: 3, 6: 4 }[bytes[25]];
  if (bytes[24] !== 8 || !channels || bytes[28]) { return null; }
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (at + 12 + size > bytes.length) { return null; }
    if (name === 'tRNS') { return null; }
    if (name === 'IDAT') { data.push(bytes.subarray(at + 8, at + 8 + size)); }
    if (name === 'IEND') { break; }
    at += 12 + size;
  }
  return { width: view.getUint32(16), height: view.getUint32(20), channels, data };
}

/** Reads its rows: each(y, count, bytes) gets some at a time, channels bytes for each pixel. Throws an Error with 'unreadable'. */
export async function readRows({ width, height, channels: n, data }, each, most = 256) {
  const size = width * n, reader = new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let above = new Uint8Array(size), row = new Uint8Array(size + 1), filled = 0, y = 0, band = new Uint8Array(size * Math.min(most, height)), inBand = 0;
  try {
    while (y < height) {
      const { done, value } = await reader.read();
      if (done) { break; }
      for (let at = 0; at < value.length && y < height;) {
        const take = Math.min(size + 1 - filled, value.length - at);
        row.set(value.subarray(at, at + take), filled);
        filled += take; at += take;
        if (filled <= size) { continue; }
        filled = 0;
        const out = band.subarray(inBand * size, (inBand + 1) * size);
        plain(row, above, n, out);
        above = out; y++; inBand++;
        if (inBand * size === band.length || y === height) {
          await each(y - inBand, inBand, band.subarray(0, inBand * size));
          above = above.slice(); inBand = 0;
          band = new Uint8Array(size * Math.min(most, Math.max(1, height - y)));
        }
      }
    }
  } catch (e) { throw new Error('unreadable', { cause: e }); } finally { reader.cancel().catch(() => { /* read to its end */ }); }
  if (y < height) { throw new Error('unreadable'); }
}

function plain(row, above, n, out) {
  const kind = row[0], w = out.length;
  if (kind > 4) { throw new Error('filter'); }
  if (kind === 0) { out.set(row.subarray(1)); return; }
  if (kind === 2) { for (let i = 0; i < w; i++) { out[i] = row[i + 1] + above[i]; } return; }
  for (let i = 0; i < w; i++) {
    const a = i < n ? 0 : out[i - n], b = above[i];
    out[i] = row[i + 1] + (kind === 1 ? a : kind === 3 ? (a + b) >> 1 : paeth(a, b, i < n ? 0 : above[i - n]));
  }
}
