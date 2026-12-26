/* A snapshot is the pixels of one tile at one moment, and it never changes: a stroke makes new ones. A document is a list of layers of snapshots, so undo is
   "show the older document", a duplicated layer costs nothing, and the graphics card only holds a cache (gpu.js).
   Its bytes are RGBA, 8 bit, colours times alpha, the top row first; a snapshot of a mask has one channel instead of four. They are one of:
   - solid    one colour (a number; of a mask 0 to 255): nothing to store; 0 is an empty tile
   - raw      the bytes in memory
   - packed   deflated, maybe against a newer snapshot of the same tile (codec.js)
   - pending  still on the graphics card: { finish() } reads them now, whatever it costs */
import * as codec from './codec.js';
import { uniform } from './codec.js';

let counter = 0;

/** Who packs: the worker in the browser (setPacker), the functions themselves in the tests. */
let packer = { pack: codec.pack, unpack: codec.unpack };
export function setPacker(p) { packer = p; }

export class Snapshot {
  constructor(w, h, channels = 4) {
    this.id = ++counter;
    this.w = w; this.h = h; this.channels = channels;
    this.solid = null; this.raw = null; this.packed = null; this.pending = null;
    /** What to show when the graphics card forgets the pixels before they were read. */
    this.fallback = null;
    /** The name of the copy in the browser's storage (ui/drafts.js). */
    this.stored = null;
    this.area = undefined;
  }

  static solid(w, h, colour, channels = 4) { const s = new Snapshot(w, h, channels); s.solid = colour >>> 0; return s; }

  static from(w, h, bytes, channels = 4) { return new Snapshot(w, h, channels).settle(bytes); }

  /** The bytes are here. */
  settle(bytes) {
    this.pending = null; this.fallback = null;
    const colour = uniform(bytes, this.channels);
    if (colour === null) { this.raw = bytes; } else { this.solid = colour; this.raw = null; }
    return this;
  }

  get isEmpty() { return this.solid === 0; }

  /** What it costs in memory. */
  get bytes() {
    return (this.raw || this.pending ? this.w * this.h * this.channels : 0) + (this.packed ? this.packed.bytes.byteLength : 0);
  }

  /** The part of the tile that is not empty as { x, y, w, h }, or null; only when the bytes are at hand. */
  get box() {
    if (this.area === undefined) { this.area = this.solid !== null ? (this.solid ? { x: 0, y: 0, w: this.w, h: this.h } : null) : boxOf(this.now(), this.w, this.h, this.channels); }
    return this.area;
  }

  /** The bytes when they are at hand without waiting, else null. */
  now() {
    if (this.pending) { this.pending.finish(); }
    if (this.raw) { return this.raw; }
    if (this.solid === null) { return null; }
    return this.channels === 1 ? new Uint8Array(this.w * this.h).fill(this.solid) : new Uint8Array(new Uint32Array(this.w * this.h).fill(this.solid).buffer);
  }

  async read() {
    const bytes = this.now();
    if (bytes) { return bytes; }
    const { against } = this.packed;
    return packer.unpack(this.packed.bytes, against ? await against.read() : null);
  }

  /** Unpacks it for use: after this now() answers. */
  async hold() {
    if (this.raw || this.solid !== null || this.pending) { return; }
    const bytes = await this.read();
    if (!this.raw) { this.raw = bytes; }
  }

  /** Makes it small while only the history needs it. `against` is the newer snapshot of the tile (or null). */
  async shrink(against) {
    if (this.pending || this.solid !== null || !this.raw) { return; }
    if (this.packed && this.packed.against === against) { this.raw = null; return; }
    const base = against && against.w === this.w && against.h === this.h ? await against.read() : null;
    const raw = this.raw;
    if (!raw) { return; }
    const bytes = await packer.pack(raw, base);
    this.packed = { bytes, against: base ? against : null };
    this.raw = null;
  }
}

/** The smallest rectangle around everything that is not empty (alpha, or the value of a mask). */
function boxOf(bytes, w, h, channels) {
  const seen = (x, y) => bytes[(y * w + x) * channels + channels - 1] !== 0;
  const row = y => { for (let x = 0; x < w; x++) { if (seen(x, y)) { return true; } } return false; };
  let top = 0, bottom = h - 1, left = w, right = -1;
  while (top < h && !row(top)) { top++; }
  if (top === h) { return null; }
  while (!row(bottom)) { bottom--; }
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < left; x++) { if (seen(x, y)) { left = x; break; } }
    for (let x = w - 1; x > right; x--) { if (seen(x, y)) { right = x; break; } }
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
