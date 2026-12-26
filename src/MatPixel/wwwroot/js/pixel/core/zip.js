/* ZIP archives, as much of them as .matpixel and .ora need: entries stored as they are or packed with deflate, no encryption, no archives over 4 GB. Pure, no DOM. */
const text = new TextEncoder();
const LIMIT = 0xffffffff;

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) { n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; } return n >>> 0; });
/** The checksum of ZIP and PNG; `from` goes on where an earlier part ended. */
export function crc32(bytes, from = 0) {
  let c = ~from;
  for (let i = 0; i < bytes.length; i++) { c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); }
  return ~c >>> 0;
}

/** Entries [{ name, bytes: Uint8Array | string, pack }] in this order → a Blob. pack: with deflate (for texts; a PNG is packed already). */
export async function writeZip(entries, type = 'application/zip') {
  const parts = [], central = [];
  let at = 0;
  for (const { name, bytes: content, pack = false } of entries) {
    const bytes = typeof content === 'string' ? text.encode(content) : content, title = text.encode(name), crc = crc32(bytes);
    const body = pack ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : bytes;
    const head = new DataView(new ArrayBuffer(30));
    // 0x0800: names are UTF-8; the date is the first one a ZIP knows, so the same picture always makes the same file
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, pack ? 8 : 0, 2], [10, 0, 2], [12, 0x21, 2], [14, crc, 4], [18, body.length, 4], [22, bytes.length, 4], [26, title.length, 2], [28, 0, 2]].forEach(put(head));
    const entry = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, pack ? 8 : 0, 2], [12, 0, 2], [14, 0x21, 2], [16, crc, 4], [20, body.length, 4], [24, bytes.length, 4], [28, title.length, 2], [42, at, 4]].forEach(put(entry));
    parts.push(head.buffer, title, body);
    central.push(entry.buffer, title);
    at += 30 + title.length + body.length;
    if (at > LIMIT) { throw new Error('large'); }
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, entries.length, 2], [10, entries.length, 2], [12, size, 4], [16, at, 4]].forEach(put(end));
  return new Blob([...parts, ...central, end.buffer], { type });
}
const put = view => ([at, value, size]) => (size === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true));

/** Opens an archive: Map from the name to { size, read(most) }. Throws an Error with 'unreadable'. */
export async function readZip(blob) {
  const bad = () => new Error('unreadable'), part = async (from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
  const from = Math.max(0, blob.size - 65557), tail = await part(from, blob.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) { end--; }
  if (end < 0) { throw bad(); }
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if (start + size > blob.size) { throw bad(); }
  const list = await part(start, start + size), names = new TextDecoder(), out = new Map();
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== 0x02014b50) { throw bad(); }
    const [method, packed, full, n, extra, comment, place] = [list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint32(at + 24, true), list.getUint16(at + 28, true), list.getUint16(at + 30, true), list.getUint16(at + 32, true), list.getUint32(at + 42, true)];
    if (at + 46 + n > list.byteLength) { throw bad(); }
    const name = names.decode(new Uint8Array(list.buffer, at + 46, n));
    out.set(name, { size: full, read: async (most = LIMIT) => {
      if (full > most || (method !== 0 && method !== 8)) { throw bad(); }
      const head = await part(place, place + 30);
      if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) { throw bad(); }
      const first = place + 30 + head.getUint16(26, true) + head.getUint16(28, true), body = blob.slice(first, first + packed);
      if (method === 0) { return new Uint8Array(await body.arrayBuffer()); }
      // never more than the archive says, however it is packed
      const bytes = new Uint8Array(full), reader = body.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (let to = 0; ;) {
        const { done, value } = await reader.read();
        if (done) { return bytes; }
        if (to + value.length > full) { reader.cancel(); throw bad(); }
        bytes.set(value, to); to += value.length;
      }
    } });
    at += 46 + n + extra + comment;
  }
  return out;
}
