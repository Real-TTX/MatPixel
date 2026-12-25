/* A picture file → tiles of RGBA, colours times alpha. The browser reads the file (whatever format it knows), turned the way the camera held it and in sRGB.
   { file }        its own size
   { file, into }  for a picture that is open ({ width, height }): in its middle, made smaller when it does not fit */
import { premultiply } from '../core/codec.js';
import { sizeProblem, tileRect, tilesIn, TILE } from '../core/tiles.js';

self.onmessage = async ({ data }) => {
  const { job, file, into } = data;
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch { self.postMessage({ job, error: 'unreadable' }); return; }
  try {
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
  } catch (e) { self.postMessage({ job, error: e.message || 'unreadable' }); } finally { bitmap.close(); }
};
