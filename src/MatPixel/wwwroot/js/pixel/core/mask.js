/* Selections and masks: tiles with one channel (0 to 255). A selection is { tiles, rest: 0, bounds }; a mask of a layer has the same tiles. Shapes are drawn as polygons with
   exact coverage at their edges, so there is one way to draw and every shape has smooth edges. Pure, no DOM. */
import { Snapshot } from './snapshot.js';
import { boundsOf, solidTiles, withTiles } from './document.js';
import { allTiles, tileRect, TILE, tilesIn } from './tiles.js';

/** A selection of these tiles, or null when nothing is chosen. The bytes have to be at hand. */
export function selectionOf(tiles, width, height) {
  const chosen = withTiles(new Map(), tiles), bounds = boundsOf(chosen, width, height);
  return bounds && { tiles: chosen, rest: 0, bounds };
}

export const everything = (width, height) => ({ tiles: solidTiles(width, height, 255, 1), rest: 0, bounds: { x: 0, y: 0, w: width, h: height } });

export const rectangle = r => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];

export function ellipse(r) {
  const n = Math.max(24, Math.min(720, Math.ceil(Math.sqrt(Math.max(r.w, r.h)) * 8)));
  return Array.from({ length: n }, (_, i) => {
    const a = i / n * 2 * Math.PI;
    return { x: r.x + r.w / 2 * (1 + Math.cos(a)), y: r.y + r.h / 2 * (1 + Math.sin(a)) };
  });
}

/** A closed line of points as tiles: how much of every pixel lies inside. */
export function polygon(points, width, height) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs))), right = Math.min(width, Math.ceil(Math.max(...xs)));
  const top = Math.max(0, Math.floor(Math.min(...ys))), bottom = Math.min(height, Math.ceil(Math.max(...ys)));
  const out = new Map();
  if (points.length < 3 || right <= left || bottom <= top) { return out; }
  const w = right - left, sums = new Float32Array((w + 2) * TILE);
  for (let band = Math.floor(top / TILE); band * TILE < bottom; band++) {
    const y0 = band * TILE, h = Math.min(TILE, height - y0);
    sums.fill(0);
    points.forEach((a, i) => { const b = points[(i + 1) % points.length]; edge(sums, w, h, a.x - left, a.y - y0, b.x - left, b.y - y0); });
    for (const key of tilesIn({ x: left, y: Math.max(top, y0), w, h: Math.min(bottom, y0 + h) - Math.max(top, y0) }, width, height)) {
      const t = tileRect(key, width, height);
      out.set(key, new Uint8Array(t.w * t.h));
    }
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = 0; x < w; x++) {
        sum += sums[y * (w + 2) + x];
        const value = Math.min(1, Math.abs(sum)) * 255 + 0.5 | 0;
        if (!value) { continue; }
        const at = left + x, tx = Math.floor(at / TILE), tile = out.get(band * 1024 + tx);
        tile[y * Math.min(TILE, width - tx * TILE) + at - tx * TILE] = value;
      }
    }
  }
  for (const [key, bytes] of out) { const t = tileRect(key, width, height); out.set(key, Snapshot.from(t.w, t.h, bytes, 1)); }
  return out;
}

/** What one edge of a polygon adds to the coverage: the pixels right of it get its height, the pixel it goes through a part of it (the sums along a row are the coverage). */
function edge(sums, w, h, ax, ay, bx, by) {
  if (ay === by) { return; }
  const down = ay < by, [x0, y0, x1, y1] = down ? [ax, ay, bx, by] : [bx, by, ax, ay], slope = (x1 - x0) / (y1 - y0);
  const inside = v => Math.max(0, Math.min(w, v));
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    const from = Math.max(y, y0), to = Math.min(y + 1, y1), d = (to - from) * (down ? 1 : -1);
    const p = inside(x0 + (from - y0) * slope), q = inside(x0 + (to - y0) * slope), l = Math.min(p, q), r = Math.max(p, q);
    const first = Math.floor(l), last = Math.ceil(r), row = y * (w + 2);
    if (last <= first + 1) {
      const middle = (l + r) / 2 - first;
      sums[row + first] += d * (1 - middle);
      sums[row + first + 1] += d * middle;
      continue;
    }
    // over several pixels: the sums up to a pixel are the area right of the edge in it
    let before = 0, area = 0;
    for (let x = first; x < last; x++) {
      const a = Math.max(l, x), b = Math.min(r, x + 1), part = (b - a) / (r - l), next = before + part * (x + 1 - (a + b) / 2);
      sums[row + x] += d * (next - area);
      area = next;
      before += part;
    }
    sums[row + last] += d * (1 - area);
  }
}

const OPS = { add: (a, b) => Math.max(a, b), subtract: (a, b) => Math.min(a, 255 - b), intersect: (a, b) => Math.min(a, b) };

/** Two selections as one. op: 'replace', 'add', 'subtract' or 'intersect'; both may be null. */
export function combine(before, tiles, op, width, height) {
  if (op === 'replace' || (op === 'add' && !before)) { return selectionOf(tiles, width, height); }
  if (!before) { return null; }
  const mix = OPS[op], out = new Map(before.tiles);
  for (const key of op === 'intersect' ? [...before.tiles.keys()] : tiles.keys()) {
    const t = tileRect(key, width, height), a = before.tiles.get(key), b = tiles.get(key);
    if (!a && op !== 'add') { continue; }
    if ((!a || a.solid !== null) && (!b || b.solid !== null)) { out.set(key, Snapshot.solid(t.w, t.h, mix(a ? a.solid : 0, b ? b.solid : 0), 1)); continue; }
    if (!b) { if (op === 'intersect') { out.delete(key); } continue; }
    if (!a) { out.set(key, b); continue; }
    const x = a.now(), y = b.now(), bytes = new Uint8Array(x.length);
    for (let i = 0; i < bytes.length; i++) { bytes[i] = mix(x[i], y[i]); }
    out.set(key, Snapshot.from(t.w, t.h, bytes, 1));
  }
  return selectionOf(out, width, height);
}

/** The other way round, for every tile of the picture. */
export function invertTiles(tiles, width, height, rest = 0) {
  return new Map(allTiles(width, height).map(key => {
    const t = tileRect(key, width, height), s = tiles.get(key);
    if (!s || s.solid !== null) { return [key, Snapshot.solid(t.w, t.h, 255 - (s ? s.solid : rest), 1)]; }
    return [key, Snapshot.from(t.w, t.h, s.now().map(v => 255 - v), 1)];
  }));
}

/** What a layer covers, as tiles of one channel. */
export function coveredBy(tiles) {
  return new Map([...tiles].map(([key, s]) => {
    if (s.solid !== null) { return [key, Snapshot.solid(s.w, s.h, s.solid >>> 24, 1)]; }
    const bytes = s.now(), out = new Uint8Array(s.w * s.h);
    for (let i = 0; i < out.length; i++) { out[i] = bytes[i * 4 + 3]; }
    return [key, Snapshot.from(s.w, s.h, out, 1)];
  }));
}

/** The value of one pixel. */
export function valueAt(tiles, x, y, rest = 0) {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE), s = tiles.get(ty * 1024 + tx);
  return !s ? rest : s.solid !== null ? s.solid : s.now()[(Math.floor(y) - ty * TILE) * s.w + Math.floor(x) - tx * TILE];
}
