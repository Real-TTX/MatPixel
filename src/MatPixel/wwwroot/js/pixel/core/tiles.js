/* The grid of the picture: every layer is cut into tiles of 512 x 512 pixels. A tile at the right or bottom edge is only as large as the picture reaches.
   Pure functions, no pixels here. A rectangle is { x, y, w, h } in pixels of the picture. */

export const TILE = 512;
/** The largest picture: one side, and all pixels together. */
export const MAX_SIDE = 20000;
export const MAX_PIXELS = 120e6;

const STRIDE = 1024;
export const tileKey = (tx, ty) => ty * STRIDE + tx;
export const tileOf = key => ({ tx: key % STRIDE, ty: Math.floor(key / STRIDE) });

export const grid = (width, height) => ({ cols: Math.ceil(width / TILE), rows: Math.ceil(height / TILE) });

/** The place of a tile in the picture. */
export function tileRect(key, width, height) {
  const { tx, ty } = tileOf(key);
  const x = tx * TILE, y = ty * TILE;
  return { x, y, w: Math.min(TILE, width - x), h: Math.min(TILE, height - y) };
}

/** The keys of the tiles a rectangle touches, row by row. */
export function tilesIn(rect, width, height) {
  const r = intersect(rect, { x: 0, y: 0, w: width, h: height });
  const keys = [];
  if (!r) { return keys; }
  const x1 = Math.ceil((r.x + r.w) / TILE), y1 = Math.ceil((r.y + r.h) / TILE);
  for (let ty = Math.floor(r.y / TILE); ty < y1; ty++) {
    for (let tx = Math.floor(r.x / TILE); tx < x1; tx++) { keys.push(tileKey(tx, ty)); }
  }
  return keys;
}

export const allTiles = (width, height) => tilesIn({ x: 0, y: 0, w: width, h: height }, width, height);

export function intersect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

export function union(a, b) {
  if (!a) { return b; }
  if (!b) { return a; }
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export const inflate = (r, by) => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/** Whole pixels that cover the rectangle. */
export function outward(r) {
  const x = Math.floor(r.x), y = Math.floor(r.y);
  return { x, y, w: Math.ceil(r.x + r.w) - x, h: Math.ceil(r.y + r.h) - y };
}

/** Why a size is refused ('empty', 'side', 'pixels'), or null when the picture may have it. */
export function sizeProblem(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) { return 'empty'; }
  if (width > MAX_SIDE || height > MAX_SIDE) { return 'side'; }
  return width * height > MAX_PIXELS ? 'pixels' : null;
}
