/* PSD files with ag-psd (lib/ag-psd). Writing: image → tile, tile, … → close for every plane, then write. Reading: open. Jobs run one after the other. */
import '../../../lib/ag-psd/ag-psd.js';
import { premultiply, unpremultiply } from '../core/codec.js';
import { RowWriter, TileWriter } from '../core/pieces.js';
import { joined } from '../core/png.js';
import { fromPsd, toPsd } from '../core/psd.js';

const { agPsd } = self, images = new Map();
let next = 0;
// without a page the library does not know how to make a picture, and would leave the pixels of every layer out
agPsd.initializeCanvas((w, h) => new OffscreenCanvas(w, h), (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }));

const steps = {
  image({ box, channels, rest }) {
    const parts = [];
    images.set(++next, { box, parts, rows: new RowWriter(box, channels, bytes => { parts.push(channels === 4 ? unpremultiply(bytes) : bytes); }, rest) });
    return next;
  },
  async tile({ image, rect, pixels }) { await images.get(image).rows.tile(rect, pixels); return true; },
  async close({ image }) { await images.get(image).rows.end(); return true; },
  drop() { images.clear(); return true; },
  /** planes: [[id of a layer, { pixels, mask }]] with the numbers of images; merged: that of the finished picture */
  write({ doc, planes, merged }) {
    const at = n => { if (!n) { return null; } const { box, parts } = images.get(n); images.delete(n); return { ...box, bytes: joined(parts) }; };
    const tree = toPsd(doc, new Map(planes.map(([id, { pixels, mask }]) => [id, { pixels: at(pixels), mask: at(mask) }])), at(merged));
    images.clear();
    return new Blob([agPsd.writePsd(tree, { noBackground: true })], { type: 'image/vnd.adobe.photoshop' });
  },
  async open({ file, part }) {
    let psd;
    const read = async options => agPsd.readPsd(await file.arrayBuffer(), { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true, imageResourcesWhitelist: [], ...options });
    try { psd = await read({ skipCompositeImageData: true }); if (!psd.children?.length) { psd = await read({}); } } catch (e) { throw new Error('unreadable', { cause: e }); }
    const { width, height, layers, lost } = fromPsd(psd);
    for (const [i, { plain, planes }] of layers.entries()) {
      for (const [plane, p] of Object.entries(planes)) {
        if (!p) { continue; }
        const one = plane === 'mask', out = new TileWriter(width, height, one ? 1 : 4, (key, w, h, bytes) => part({ layer: i, plane, key, w, h, bytes: one ? bytes : premultiply(bytes) }), one && plain.mask.rest ? 255 : 0);
        out.put(p.x, p.y, p.w, p.h, p.bytes);
        out.end();
        planes[plane] = null;
      }
    }
    return { width, height, active: null, layers: layers.map(({ plain }) => ({ plain })), lost };
  }
};

let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  const { job } = data;
  chain = chain.then(async () => {
    try { self.postMessage({ job, result: await steps[data.do]({ ...data, part: p => self.postMessage({ job, part: p }, [p.bytes.buffer]) }) }); } catch (e) { self.postMessage({ job, error: e.message || 'failed' }); }
  });
};
