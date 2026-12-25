/* Bytes of a tile, packed for the history and for the copy the browser keeps. Runs in the worker (workers/pack.js) and in the tests; no DOM.
   "against" another tile: only the difference is packed, so a tile a thin stroke went through costs about as much as the stroke. */

async function through(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** a ^ b into a new array; both have the same length, a multiple of four. */
export function difference(a, b) {
  const out = new Uint32Array(a.byteLength >> 2);
  const x = new Uint32Array(a.buffer, a.byteOffset, out.length), y = new Uint32Array(b.buffer, b.byteOffset, out.length);
  for (let i = 0; i < out.length; i++) { out[i] = x[i] ^ y[i]; }
  return new Uint8Array(out.buffer);
}

export const pack = (bytes, against = null) => through(against ? difference(bytes, against) : bytes, new CompressionStream('deflate-raw'));

export async function unpack(packed, against = null) {
  const bytes = await through(packed, new DecompressionStream('deflate-raw'));
  return against ? difference(bytes, against) : bytes;
}

/** The one colour of a tile as a number (RGBA, little endian), or null when it has more than one. */
export function uniform(bytes) {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);
  const first = words[0];
  for (let i = 1; i < words.length; i++) { if (words[i] !== first) { return null; } }
  return first;
}

/** Colours times alpha, in place (what the engine works with). */
export function premultiply(bytes) {
  for (let i = 3; i < bytes.length; i += 4) {
    const a = bytes[i];
    if (a === 255) { continue; }
    bytes[i - 3] = Math.round(bytes[i - 3] * a / 255);
    bytes[i - 2] = Math.round(bytes[i - 2] * a / 255);
    bytes[i - 1] = Math.round(bytes[i - 1] * a / 255);
  }
  return bytes;
}

/** Back to plain colours, in place (what a file holds). */
export function unpremultiply(bytes) {
  for (let i = 3; i < bytes.length; i += 4) {
    const a = bytes[i];
    if (a === 255 || a === 0) { continue; }
    bytes[i - 3] = Math.min(255, Math.round(bytes[i - 3] * 255 / a));
    bytes[i - 2] = Math.min(255, Math.round(bytes[i - 2] * 255 / a));
    bytes[i - 1] = Math.min(255, Math.round(bytes[i - 1] * 255 / a));
  }
  return bytes;
}
