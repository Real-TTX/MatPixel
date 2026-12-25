/* A picture file → tiles of RGBA, colours times alpha. The browser reads the file (whatever format it knows), turned the way the camera held it and in sRGB. */
import { premultiply } from '../core/codec.js';
import { allTiles, sizeProblem, tileRect, TILE } from '../core/tiles.js';

self.onmessage = async ({ data }) => {
  const { job, file } = data;
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch { self.postMessage({ job, error: 'unreadable' }); return; }
  try {
    const { width, height } = bitmap;
    const problem = sizeProblem(width, height);
    if (problem) { throw new Error(problem); }
    const canvas = new OffscreenCanvas(TILE, TILE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (const key of allTiles(width, height)) {
      const t = tileRect(key, width, height);
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bitmap, t.x, t.y, t.w, t.h, 0, 0, t.w, t.h);
      const bytes = premultiply(new Uint8Array(ctx.getImageData(0, 0, t.w, t.h).data.buffer));
      self.postMessage({ job, part: { key, w: t.w, h: t.h, bytes } }, [bytes.buffer]);
    }
    self.postMessage({ job, result: { width, height } });
  } catch (e) { self.postMessage({ job, error: e.message || 'unreadable' }); } finally { bitmap.close(); }
};
