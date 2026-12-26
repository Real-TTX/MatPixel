/* Between tiles and pictures that come row by row (PNG, PSD, TIFF). Pure, no DOM. */
import { intersect, tileRect, tilesIn, TILE } from './tiles.js';

/** Puts pieces of pixels into tiles: put(x, y, w, h, bytes), then end(). emit(key, w, h, bytes) gets every tile that was touched; rest fills what nobody drew. */
export class TileWriter {
  constructor(width, height, channels, emit, rest = 0) { Object.assign(this, { width, height, channels, emit, rest, open: new Map() }); }

  put(x, y, w, h, bytes) {
    const { width, height, channels: n, open } = this;
    for (const key of tilesIn({ x, y, w, h }, width, height)) {
      const t = tileRect(key, width, height), r = intersect(t, { x, y, w, h });
      let to = open.get(key);
      if (!to) { to = new Uint8Array(t.w * t.h * n); if (this.rest) { to.fill(this.rest); } open.set(key, to); }
      for (let row = r.y; row < r.y + r.h; row++) {
        const from = ((row - y) * w + r.x - x) * n;
        to.set(bytes.subarray(from, from + r.w * n), ((row - t.y) * t.w + r.x - t.x) * n);
      }
    }
  }

  /** Gives away the tiles that end above a row: nothing more comes for them. */
  upTo(y) {
    for (const [key, bytes] of [...this.open]) {
      const t = tileRect(key, this.width, this.height);
      if (t.y + t.h <= y) { this.open.delete(key); this.emit(key, t.w, t.h, bytes); }
    }
  }

  end() { this.upTo(Infinity); }
}

/** The other way: tiles in their order (row by row) → full rows of a rectangle. rows(bytes, count) gets them band by band. */
export class RowWriter {
  constructor(box, channels, rows, rest = 0) { Object.assign(this, { box, channels, rows, rest, band: -1, bytes: null }); }

  /** The part of the rectangle in a row of tiles. */
  part(ty) { return intersect(this.box, { x: this.box.x, y: ty * TILE, w: this.box.w, h: TILE }); }

  async start(ty) {
    while (this.band < ty) {
      await this.flush();
      this.band = this.band < 0 ? Math.floor(this.box.y / TILE) : this.band + 1;
      const p = this.part(this.band);
      this.bytes = p && new Uint8Array(p.w * p.h * this.channels);
      if (this.rest && this.bytes) { this.bytes.fill(this.rest); }
    }
  }

  async flush() {
    if (!this.bytes) { return; }
    const { bytes } = this;
    this.bytes = null;
    await this.rows(bytes, this.part(this.band).h);
  }

  /** rect: the place of the tile; pixels: its bytes, or one colour as a number. */
  async tile(rect, pixels) {
    await this.start(Math.floor(rect.y / TILE));
    const { box, bytes, channels: n } = this, r = intersect(rect, box);
    if (!r) { return; }
    const top = this.part(this.band).y;
    if (typeof pixels === 'number') {
      if (n === 1) { for (let y = r.y; y < r.y + r.h; y++) { const at = (y - top) * box.w + r.x - box.x; bytes.fill(pixels, at, at + r.w); } return; }
      const words = new Uint32Array(bytes.buffer);
      for (let y = r.y; y < r.y + r.h; y++) { const at = (y - top) * box.w + r.x - box.x; words.fill(pixels, at, at + r.w); }
      return;
    }
    for (let y = r.y; y < r.y + r.h; y++) {
      const from = ((y - rect.y) * rect.w + r.x - rect.x) * n;
      bytes.set(pixels.subarray(from, from + r.w * n), ((y - top) * box.w + r.x - box.x) * n);
    }
  }

  async end() {
    await this.start(Math.floor((this.box.y + this.box.h - 1) / TILE));
    await this.flush();
  }
}

