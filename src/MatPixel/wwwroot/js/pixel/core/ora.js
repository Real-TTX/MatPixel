/* The two archives with layers: OpenRaster (.ora) and .matpixel, which is an OpenRaster file with matpixel.json beside it. Here is what stands in their texts; the pixels are PNGs
   (workers/files.js puts everything together, files.js knows the way there). Pure, no DOM.
     mimetype · stack.xml · mergedimage.png · Thumbnails/thumbnail.png · data/<number>.png …  · matpixel.json
   matpixel.json { version, width, height, active, layers: [{ … (layers.js), pixels, under: { src, x, y } | null, mask: { rest, on, src, x, y } }] }, layers from the bottom to the top.
   Everybody else reads stack.xml: there a layer with a mask points to a picture with the mask worked in, effects are a layer of their own, adjustments are missing. */
import { describe, mend, restore } from './layers.js';
import { insideOf, newId, tree } from './document.js';
import { sizeProblem } from './tiles.js';
import { readXml, writeXml } from './xml.js';

export const MIME = 'image/openraster';
export const VERSION = 1;

const OPS = {
  normal: 'svg:src-over', multiply: 'svg:multiply', darken: 'svg:darken', colorBurn: 'svg:color-burn', lighten: 'svg:lighten', screen: 'svg:screen', colorDodge: 'svg:color-dodge', add: 'svg:plus',
  overlay: 'svg:overlay', softLight: 'svg:soft-light', hardLight: 'svg:hard-light', difference: 'svg:difference', hue: 'svg:hue', saturation: 'svg:saturation', color: 'svg:color', luminosity: 'svg:luminosity'
};
const MODES = new Map(Object.entries(OPS).map(([mode, op]) => [op, mode]));

/** stack.xml. images: Map from the id of a layer to { seen, under }, each { src, x, y } or null. */
export function writeStack(doc, images) {
  const shared = l => ({ name: l.name, opacity: +l.opacity.toFixed(4), visibility: l.visible ? 'visible' : 'hidden', 'composite-op': OPS[l.blend] || OPS.normal });
  // the topmost comes first here
  const list = nodes => [...nodes].reverse().flatMap(({ layer, nodes: inside }) => {
    if (inside) { return [{ name: 'stack', at: { ...shared(layer), isolation: layer.blend === 'through' ? 'auto' : 'isolate' }, inside: list(inside) }]; }
    const { seen, under } = images.get(layer.id) || {};
    return [seen && { name: 'layer', at: { ...shared(layer), src: seen.src, x: seen.x, y: seen.y } },
      under && { name: 'layer', at: { ...shared(layer), name: `${layer.name} (effects)`, 'composite-op': OPS.normal, src: under.src, x: under.x, y: under.y } }].filter(Boolean);
  });
  return writeXml({ name: 'image', at: { version: '0.0.3', w: doc.width, h: doc.height, xres: 72, yres: 72 }, inside: [{ name: 'stack', at: {}, inside: list(tree(doc.layers)) }] });
}

/** → { width, height, active: null, layers: [{ plain, planes: { pixels: { src, x, y } } }] } from the bottom to the top. */
export function readStack(text) {
  const image = readXml(text), width = Number(image.at.w), height = Number(image.at.h), root = image.inside.find(n => n.name === 'stack');
  if (image.name !== 'image' || !root) { throw new Error('unreadable'); }
  check(width, height);
  const layers = [], share = v => (v === undefined ? 1 : Number(v)), whole = v => Math.round(Number(v) || 0);
  const go = (stack, parent, dx, dy) => {
    for (const n of [...stack.inside].reverse()) {
      if (n.name !== 'layer' && n.name !== 'stack') { continue; }
      const id = newId(), x = dx + whole(n.at.x), y = dy + whole(n.at.y), group = n.name === 'stack', op = MODES.get(n.at['composite-op']) || 'normal';
      const plain = { id, kind: group ? 'group' : 'pixels', name: n.at.name || '', visible: n.at.visibility !== 'hidden', opacity: share(n.at.opacity), blend: group && op === 'normal' && n.at.isolation !== 'isolate' ? 'through' : op, parent };
      if (group) { go(n, id, x, y); layers.push({ plain, planes: {} }); } else { layers.push({ plain, planes: { pixels: n.at.src ? { src: n.at.src, x, y } : null } }); }
    }
  };
  go(root, null, 0, 0);
  return { width, height, active: null, layers };
}

function check(width, height) {
  const problem = sizeProblem(width, height);
  if (problem) { throw new Error(problem === 'empty' ? 'unreadable' : problem); }
}

/** matpixel.json. images: Map from the id of a layer to { pixels, under, mask }, each { src, x, y } or null. */
export function writeOwn(doc, images) {
  return JSON.stringify({ version: VERSION, width: doc.width, height: doc.height, active: doc.active, layers: doc.layers.map(l => {
    const { pixels = null, under = null, mask = null } = images.get(l.id) || {}, plain = describe(l);
    return { ...plain, pixels, under, ...(plain.mask && { mask: { ...plain.mask, ...mask } }) };
  }) }, null, 1);
}

export function readOwn(text) {
  let own;
  try { own = JSON.parse(text); } catch { throw new Error('unreadable'); }
  if (own?.version > VERSION) { throw new Error('newer'); }
  if (own?.version !== VERSION || !Array.isArray(own.layers) || !own.layers.length) { throw new Error('unreadable'); }
  check(own.width, own.height);
  const place = p => (p && typeof p.src === 'string' ? { src: p.src, x: Math.round(Number(p.x) || 0), y: Math.round(Number(p.y) || 0) } : null);
  return { width: own.width, height: own.height, active: own.active, layers: own.layers.map(plain => ({ plain, planes: { pixels: place(plain?.pixels), under: place(plain?.under), mask: plain?.mask ? place(plain.mask) : null } })) };
}

/** What was read → a document. tiles(i, plane) gives the tiles somebody put together for layer i. null when there is no layer at all. */
export function assemble({ width, height, active, layers }, tiles) {
  const list = mend(layers.map(({ plain }, i) => restore(plain, { tiles: tiles(i, 'pixels') || new Map(), under: tiles(i, 'under') || new Map(), mask: plain?.mask ? tiles(i, 'mask') || new Map() : null })));
  if (!list.length) { return null; }
  const doc = { width, height, layers: list, active: list[list.length - 1].id, onMask: false, selection: null };
  // groups without anything in them say nothing
  const empty = new Set(list.filter(l => l.kind === 'group' && !insideOf(doc, l.id).length).map(l => l.id));
  if (empty.size && empty.size < list.length) { doc.layers = list.filter(l => !empty.has(l.id)); }
  doc.active = doc.layers.some(l => l.id === active) ? active : doc.layers[doc.layers.length - 1].id;
  return doc;
}
