/* From one pixel to everything of nearly the same colour: the magic wand and the bucket. Pure, works tile by tile, runs in a worker. */
import { TILE, tileKey, tileRect } from './tiles.js';

/** @param tiles Map from the key of a tile to its colours as Uint32Array, or a number when it has only one; a missing tile is empty
    @param tolerance how far a channel may be away, 0 to 255
    @returns a Map from the key to one byte per pixel (255 = chosen), or 255 for a whole tile */
export function flood({ width, height, tiles, x, y, tolerance = 0, connected = true }) {
  const cols = Math.ceil(width / TILE), rows = Math.ceil(height / TILE), parts = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const key = tileKey(tx, ty), t = tileRect(key, width, height), pixels = tiles.get(key) ?? 0;
      parts.push({ key, tx, ty, w: t.w, h: t.h, pixels: typeof pixels === 'number' ? null : pixels, solid: typeof pixels === 'number' ? pixels : 0, out: null, whole: false });
    }
  }
  const partAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= cols || ty >= rows ? null : parts[ty * cols + tx]);
  const start = partAt(Math.floor(x / TILE), Math.floor(y / TILE));
  if (!start) { return new Map(); }
  const sx = Math.floor(x) - start.tx * TILE, sy = Math.floor(y) - start.ty * TILE;
  const wanted = start.pixels ? start.pixels[sy * start.w + sx] : start.solid;
  const r = wanted & 255, g = wanted >>> 8 & 255, b = wanted >>> 16 & 255, a = wanted >>> 24;
  const same = c => c === wanted || (Math.abs((c & 255) - r) <= tolerance && Math.abs((c >>> 8 & 255) - g) <= tolerance
    && Math.abs((c >>> 16 & 255) - b) <= tolerance && Math.abs((c >>> 24) - a) <= tolerance);

  if (!connected) {
    for (const p of parts) {
      if (!p.pixels) { p.whole = same(p.solid); continue; }
      p.out = new Uint8Array(p.w * p.h);
      for (let i = 0; i < p.out.length; i++) { if (same(p.pixels[i])) { p.out[i] = 255; } }
    }
  } else {
    const stack = [[start, sx, sy]];
    while (stack.length) {
      const [p, px, py] = stack.pop();
      if (p.whole) { continue; }
      if (!p.pixels) {
        // one colour: the whole tile at once, then every pixel along its edges
        if (!same(p.solid)) { continue; }
        p.whole = true;
        const left = partAt(p.tx - 1, p.ty), right = partAt(p.tx + 1, p.ty), up = partAt(p.tx, p.ty - 1), down = partAt(p.tx, p.ty + 1);
        for (let i = 0; i < p.h; i++) { if (left) { stack.push([left, left.w - 1, i]); } if (right) { stack.push([right, 0, i]); } }
        for (let i = 0; i < p.w; i++) { if (up) { stack.push([up, i, up.h - 1]); } if (down) { stack.push([down, i, 0]); } }
        continue;
      }
      const { pixels, w, h } = p, out = p.out || (p.out = new Uint8Array(w * h)), row = py * w;
      if (out[row + px] || !same(pixels[row + px])) { continue; }
      let from = px, to = px;
      while (from > 0 && !out[row + from - 1] && same(pixels[row + from - 1])) { from--; }
      while (to < w - 1 && !out[row + to + 1] && same(pixels[row + to + 1])) { to++; }
      out.fill(255, row + from, row + to + 1);
      if (from === 0) { const n = partAt(p.tx - 1, p.ty); if (n) { stack.push([n, n.w - 1, py]); } }
      if (to === w - 1) { const n = partAt(p.tx + 1, p.ty); if (n) { stack.push([n, 0, py]); } }
      for (const dy of [-1, 1]) {
        const inside = py + dy >= 0 && py + dy < h, n = inside ? p : partAt(p.tx, p.ty + dy);
        if (!n) { continue; }
        const line = inside ? py + dy : dy < 0 ? n.h - 1 : 0;
        if (!n.pixels) { stack.push([n, from, line]); continue; }
        // one start per run of the same colour in the next row
        for (let i = from, open = false; i <= to; i++) {
          const fits = !(n.out && n.out[line * n.w + i]) && same(n.pixels[line * n.w + i]);
          if (fits && !open) { stack.push([n, i, line]); }
          open = fits;
        }
      }
    }
  }
  return new Map(parts.filter(p => p.whole || p.out).map(p => [p.key, p.whole ? 255 : p.out]));
}
