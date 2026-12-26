/* Effects and filters (effects.js) on the graphics card. Every tile is computed for itself from a piece of the layer with room around it, so nothing larger than a tile and its
   surroundings is ever needed, and in between there are more than 8 bit, so soft edges stay smooth. */
import { reachOf, reachOfEffects, reachOfFilter, sigmaOf } from './effects.js';
import { fromHex } from './color.js';
import { inflate, intersect, tileKey, tileRect, tilesIn, TILE, union } from './tiles.js';

/** Above this width of the bell curve the picture is halved first: the same look for a fraction of the work. */
const WIDEST = 8;

function pass(gpu, name, target, source, limit, set = {}) {
  const { gl } = gpu, { program, at } = gpu.programs[name];
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  if (target.fbo === gpu.tileFbo) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0); }
  gl.viewport(0, 0, target.w, target.h);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindVertexArray(gpu.vao);
  gl.useProgram(program);
  gpu.bind(0, source.tex);
  gl.uniform2f(at.uSize, source.w, source.h);
  gl.uniform4f(at.uLimit, ...limit);
  for (const [key, value] of Object.entries(set)) {
    if (Array.isArray(value)) { gl[`uniform${value.length}f`](at[key], ...value); }
    else if (WHOLE.has(key)) { gl.uniform1i(at[key], value); } else { gl.uniform1f(at[key], value); }
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const WHOLE = new Set(['uReach', 'uSecond', 'uKind']);

/** The layers around a tile: a square with `pad` pixels more on every side. limit: where the picture is in it. */
function piece(gpu, doc, layers, t, pad) {
  const size = TILE + 2 * pad, target = gpu.target('piece', size, size);
  gpu.compose(target, doc, layers, { z: 1, x: pad - t.x, y: pad - t.y });
  return { ...target, ...limits(doc, t, pad, size) };
}

/** The soft version of a piece, perhaps smaller than it (scale). */
function soften(gpu, source, sigma, limit) {
  let from = source, scale = 1;
  while (sigma > WIDEST) {
    const half = gpu.target(`half${scale}`, from.w / 2, from.h / 2, gpu.fine);
    pass(gpu, 'half', half, from, limit);
    limit = limit.map(v => Math.floor((v - 0.5) / 2) + 0.5);
    from = half; scale *= 2; sigma /= 2;
  }
  const a = gpu.target(`soft${scale}a`, from.w, from.h, gpu.fine), b = gpu.target(`soft${scale}b`, from.w, from.h, gpu.fine);
  pass(gpu, 'blur', a, from, limit, { uStep: [1, 0], uSigma: sigma });
  pass(gpu, 'blur', b, a, limit, { uStep: [0, 1], uSigma: sigma });
  return { ...b, scale, limit };
}

/** Room around a piece: enough, and halving it five times still gives whole pixels. */
const room = reach => Math.ceil(reach / 32) * 32;
const ownPixels = layer => ({ ...layer, kind: 'pixels', visible: true, opacity: 1, blend: 'normal', parent: null, under: new Map() });
const placesOf = (tiles, doc) => [...tiles.keys()].reduce((all, key) => union(all, tileRect(key, doc.width, doc.height)), null);
const whole = doc => ({ x: 0, y: 0, w: doc.width, h: doc.height });

function done(gpu) { for (const name of Object.keys(gpu.targets)) { if (/^(piece|half|soft|near)/.test(name)) { gpu.release(name); } } }

/** What the effects of a layer look like (its `under`). rect: only there something changed; the rest stays as it was. seen: only this part, for looking at it first. */
export function drawEffects(gpu, doc, layer, rect = null, { read = true, seen = null } = {}) {
  const reach = reachOfEffects(layer.effects), content = placesOf(layer.tiles, doc), pad = room(reach), { gl } = gpu;
  const reached = content && layer.effects.length ? intersect(inflate(content, reach), whole(doc)) : null;
  const old = rect ? layer.under : new Map(), around = rect || seen, area = reached && (around ? intersect(rect ? inflate(rect, reach) : seen, reached) : reached);
  const keep = new Map([...old].filter(([key]) => reached && intersect(tileRect(key, doc.width, doc.height), reached)));
  if (!area) { return keep; }
  const plain = [ownPixels(layer)];
  const fresh = gpu.newTiles(doc, tilesIn(area, doc.width, doc.height), (target, view, t) => {
    const from = piece(gpu, doc, plain, t, pad);
    const onto = (source, limit, set) => {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      pass(gpu, 'tint', target, source, limit, set);
      gl.disable(gl.BLEND);
    };
    gl.disable(gl.BLEND);
    layer.effects.forEach((e, i) => {
      const c = fromHex(e.colour), uA = [c.r / 255, c.g / 255, c.b / 255, e.opacity];
      if (e.type === 'outline') {
        const reachable = Math.ceil(e.width) + 1, a = gpu.target('near1', from.w, from.h, gpu.fine), b = gpu.target('near2', from.w, from.h, gpu.fine);
        pass(gpu, 'near', a, from, from.whole, { uReach: reachable, uSecond: 0 });
        pass(gpu, 'near', b, a, from.whole, { uReach: reachable, uSecond: 1 });
        clear(i);
        onto(b, from.whole, { uFrom: [pad, pad], uScale: 1, uWidth: e.width, uKind: 1, uGain: 1, uA });
        return;
      }
      const shadow = e.type === 'shadow', soft = soften(gpu, from, Math.max(0.01, sigmaOf(shadow ? e.blur : e.size)), from.whole);
      clear(i);
      onto(soft, soft.limit, { uFrom: [pad - (shadow ? e.x : 0), pad - (shadow ? e.y : 0)], uScale: soft.scale, uWidth: 0, uKind: 0, uGain: shadow ? 1 : 2, uA });
    });
    function clear(i) {
      if (i) { return; }
      gpu.aim(target, { x: 0, y: 0, w: target.w, h: target.h });
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }, { before: key => old.get(key), read });
  done(gpu);
  return new Map([...keep, ...fresh]);
}

/** The pixels of a layer after a filter: new tiles where something changed. seen: only this part of the picture (for looking at it first). */
export function applyFilter(gpu, doc, layer, filter, selection, { read = true, seen = null } = {}) {
  const content = placesOf(layer.tiles, doc), reach = reachOfFilter(filter), pad = room(reach);
  let area = content && intersect(inflate(content, filter.type === 'noise' ? 0 : reach), whole(doc));
  for (const r of [selection?.bounds, seen]) { area = area && r ? intersect(area, r) : area; }
  if (!area) { return new Map(); }
  const plain = [{ ...ownPixels(layer), mask: null }], { gl } = gpu;
  const keys = tilesIn(area, doc.width, doc.height).filter(key => !selection || selection.tiles.has(key));
  const tiles = gpu.newTiles(doc, keys, (target, view, t) => {
    const from = piece(gpu, doc, plain, t, pad), uFrom = [pad, pad];
    gl.disable(gl.BLEND);
    let made = { ...from, scale: 1 }, set = { uKind: 0, uAmount: 1 };
    if (filter.type === 'blur') { made = soften(gpu, from, sigmaOf(filter.radius), from.limit); }
    if (filter.type === 'sharpen') { made = soften(gpu, from, sigmaOf(filter.radius), from.limit); set = { uKind: 1, uAmount: filter.amount / 100 }; }
    if (filter.type === 'noise') { set = { uKind: 2, uAmount: (filter.mono >= 0.5 ? -1 : 1) * filter.amount / 100 }; }
    if (filter.type === 'pixels') {
      const a = gpu.target('soft1a', from.w, from.h, gpu.fine), b = gpu.target('soft1b', from.w, from.h, gpu.fine), corner = [pad - t.x, pad - t.y], uBlock = Math.round(filter.size);
      pass(gpu, 'block', a, from, from.limit, { uStep: [1, 0], uFrom: corner, uBlock });
      pass(gpu, 'block', b, a, from.limit, { uStep: [0, 1], uFrom: corner, uBlock });
      made = { ...b, scale: 1, limit: from.limit };
    }
    gpu.bind(2, from.tex);
    gpu.bind(4, selection ? gpu.maskAt(selection, keyAt(t), false) || gpu.black : gpu.white);
    pass(gpu, 'filter', target, made, made.limit, { uFrom, uScale: made.scale, uTileSize: [t.w, t.h], uPlace: [t.x, t.y], ...set });
  }, { before: key => layer.tiles.get(key), read });
  done(gpu);
  return tiles;
}

const keyAt = t => tileKey(t.x / TILE, t.y / TILE);

/** A soft edge for a selection. */
export function feather(gpu, doc, selection, radius) {
  const reach = reachOf(radius), pad = room(reach), area = intersect(inflate(selection.bounds, reach), whole(doc));
  const { gl } = gpu, size = TILE + 2 * pad;
  const tiles = gpu.newTiles(doc, tilesIn(area, doc.width, doc.height), (target, view, t) => {
    const from = gpu.target('piece', size, size), at = { z: 1, x: pad - t.x, y: pad - t.y };
    gpu.maskPicture(from, doc, selection, at);
    const { limit } = limits(doc, t, pad, size), soft = soften(gpu, from, sigmaOf(radius), limit);
    gpu.bind(2, from.tex);
    gpu.bind(4, gpu.white);
    gl.disable(gl.BLEND);
    pass(gpu, 'filter', target, soft, soft.limit, { uFrom: [pad, pad], uScale: soft.scale, uTileSize: [t.w, t.h], uPlace: [t.x, t.y], uKind: 0, uAmount: 1 });
  }, { channels: 1 });
  done(gpu);
  return tiles;
}

function limits(doc, t, pad, size) {
  const within = v => Math.min(size - 0.5, Math.max(0.5, v));
  return { whole: [0.5, 0.5, size - 0.5, size - 0.5], limit: [within(pad - t.x + 0.5), within(pad - t.y + 0.5), within(pad - t.x + doc.width - 0.5), within(pad - t.y + doc.height - 0.5)] };
}
