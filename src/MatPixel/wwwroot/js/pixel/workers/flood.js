/* The magic wand and the bucket (core/flood.js) beside the window. tiles: [[key, bytes or one colour as a number]] → [[key, bytes or 255]] */
import { flood } from '../core/flood.js';

self.onmessage = ({ data }) => {
  const { job, tiles, ...ask } = data;
  try {
    const out = [...flood({ ...ask, tiles: new Map(tiles.map(([key, p]) => [key, typeof p === 'number' ? p : new Uint32Array(p.buffer, p.byteOffset, p.byteLength >> 2)])) })];
    self.postMessage({ job, result: out }, out.map(([, p]) => p.buffer).filter(Boolean));
  } catch (e) { self.postMessage({ job, error: e.message || 'flood' }); }
};
