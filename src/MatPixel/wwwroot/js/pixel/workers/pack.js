/* Packs and unpacks tiles (core/codec.js) beside the window. */
import { pack, unpack } from '../core/codec.js';

self.onmessage = async ({ data }) => {
  try {
    const result = await (data.do === 'pack' ? pack : unpack)(data.bytes, data.against);
    self.postMessage({ job: data.job, result }, [result.buffer]);
  } catch (e) { self.postMessage({ job: data.job, error: e.message || 'pack' }); }
};
