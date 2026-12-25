/* A snapshot is the pixels of one tile at one moment, and it never changes: a stroke makes new ones. A document is a list of layers of snapshots, so undo is
   "show the older document", a duplicated layer costs nothing, and the graphics card only holds a cache (gpu.js).
   Its bytes are RGBA, 8 bit, colours times alpha, the top row first. They are one of:
   - solid    one colour (a number): nothing to store; 0 is an empty tile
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
  constructor(w, h) {
    this.id = ++counter;
    this.w = w; this.h = h;
    this.solid = null; this.raw = null; this.packed = null; this.pending = null;
    /** What to show when the graphics card forgets the pixels before they were read. */
    this.fallback = null;
    /** The name of the copy in the browser's storage (ui/drafts.js). */
    this.stored = null;
  }

  static solid(w, h, colour) { const s = new Snapshot(w, h); s.solid = colour >>> 0; return s; }

  static from(w, h, bytes) { return new Snapshot(w, h).settle(bytes); }

  /** The bytes are here. */
  settle(bytes) {
    this.pending = null; this.fallback = null;
    const colour = uniform(bytes);
    if (colour === null) { this.raw = bytes; } else { this.solid = colour; this.raw = null; }
    return this;
  }

  get isEmpty() { return this.solid === 0; }

  /** What it costs in memory. */
  get bytes() {
    return (this.raw || this.pending ? this.w * this.h * 4 : 0) + (this.packed ? this.packed.bytes.byteLength : 0);
  }

  /** The bytes when they are at hand without waiting, else null. */
  now() {
    if (this.pending) { this.pending.finish(); }
    if (this.raw) { return this.raw; }
    return this.solid === null ? null : new Uint8Array(new Uint32Array(this.w * this.h).fill(this.solid).buffer);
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
