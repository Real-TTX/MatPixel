/* The tiles of the finished picture → a PNG or JPG file. */
import { unpremultiply } from '../core/codec.js';

const files = new Map();
let next = 0;

const steps = {
  start({ width, height, type, quality, solid }) {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: type !== 'image/jpeg' });
    if (!ctx) { throw new Error('memory'); }
    files.set(++next, { canvas, ctx, type, quality, solid, clear: false });
    return next;
  },
  tile({ file, rect, bytes }) {
    const f = files.get(file), { ctx, type } = f;
    if (type === 'image/jpeg') {
      // a JPG has no transparency: the picture lies on white
      for (let i = 0; i < bytes.length; i += 4) {
        const rest = 255 - bytes[i + 3];
        if (rest) {
          f.clear = true; bytes[i] += rest; bytes[i + 1] += rest; bytes[i + 2] += rest; bytes[i + 3] = 255; }
      }
    } else { unpremultiply(bytes); }
    ctx.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer), rect.w, rect.h), rect.x, rect.y);
    return true;
  },
  async end({ file }) {
    const { canvas, type, quality, solid, clear } = files.get(file);
    files.delete(file);
    if (solid && clear) { throw new Error('clear'); }
    const blob = await canvas.convertToBlob({ type, quality });
    if (blob.type !== type) { throw new Error('type'); }
    return blob;
  },
  drop({ file }) { files.delete(file); return true; }
};

self.onmessage = async ({ data }) => {
  try { self.postMessage({ job: data.job, result: await steps[data.do](data) }); } catch (e) { self.postMessage({ job: data.job, error: e.message || 'encode' }); }
};
