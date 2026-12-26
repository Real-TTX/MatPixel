/* A picture file → tiles of RGBA, colours times alpha. The browser reads the file (whatever format it knows), turned the way the camera held it and in sRGB; TIFF files no browser but
   Safari knows are read by lib/utif.
   { file }        its own size
   { file, into }  for a picture that is open ({ width, height }): in its middle, made smaller when it does not fit */
import { premultiply } from '../core/codec.js';
import { sizeProblem, tileRect, tilesIn, TILE } from '../core/tiles.js';

/** Turned and mirrored as the tag "Orientation" of a TIFF says: [a, b, c, d] of the matrix, and whether width and height change places. */
const TURNS = { 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1], 4: [1, 0, 0, -1], 5: [0, 1, 1, 0], 6: [0, 1, -1, 0], 7: [0, -1, -1, 0], 8: [0, -1, 1, 0] };

async function tiff(file) {
  await import('../../../lib/pako/pako-inflate.js');
  await import('../../../lib/utif/utif.js');
  const { UTIF } = self, buffer = await file.arrayBuffer(), pages = UTIF.decode(buffer), page = pages.find(p => p.t256 && p.t257);
  if (!page) { throw new Error('unreadable'); }
  const problem = sizeProblem(page.t256[0], page.t257[0]);
  if (problem) { throw new Error(problem === 'empty' ? 'unreadable' : problem); }
  UTIF.decodeImage(buffer, page, pages);
  const { width, height } = page, plain = await createImageBitmap(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(page).buffer), width, height)), turn = TURNS[page.t274?.[0]];
  if (!turn) { return plain; }
  const [a, b, c, d] = turn, w = a ? width : height, h = a ? height : width, canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d');
  ctx.setTransform(a, b, c, d, a + c < 0 ? w : 0, b + d < 0 ? h : 0);
  ctx.drawImage(plain, 0, 0);
  plain.close();
  return canvas.transferToImageBitmap();
}

async function bitmapOf(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* not a picture for the browser */ }
  const [a, b, c, d] = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!((a === 73 && b === 73 && c === 42 && d === 0) || (a === 77 && b === 77 && c === 0 && d === 42))) { throw new Error('unreadable'); }
  try { return await tiff(file); } catch (e) { throw ['side', 'pixels'].includes(e.message) ? e : new Error('unreadable', { cause: e }); }
}

self.onmessage = async ({ data }) => {
  const { job, file, into } = data;
  let bitmap = null;
  try {
    bitmap = await bitmapOf(file);
    const problem = sizeProblem(bitmap.width, bitmap.height);
    if (problem) { throw new Error(problem); }
    let place = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
    if (into) {
      const z = Math.min(1, into.width / bitmap.width, into.height / bitmap.height);
      const w = Math.max(1, Math.round(bitmap.width * z)), h = Math.max(1, Math.round(bitmap.height * z));
      if (z < 1) {
        const small = await createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
        bitmap.close();
        bitmap = small;
      }
      place = { x: Math.floor((into.width - w) / 2), y: Math.floor((into.height - h) / 2), w, h };
    }
    const { width, height } = into || bitmap;
    const canvas = new OffscreenCanvas(TILE, TILE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (const key of tilesIn(place, width, height)) {
      const t = tileRect(key, width, height);
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bitmap, place.x - t.x, place.y - t.y);
      const bytes = premultiply(new Uint8Array(ctx.getImageData(0, 0, t.w, t.h).data.buffer));
      self.postMessage({ job, part: { key, w: t.w, h: t.h, bytes } }, [bytes.buffer]);
    }
    self.postMessage({ job, result: { width, height } });
  } catch (e) { self.postMessage({ job, error: e.message || 'unreadable' }); } finally { bitmap?.close(); }
};
