/* Files in and out. Decoding, encoding and packing happen in workers, so the window never stands still. */
import { Jobs } from './jobs.js';
import { Snapshot, setPacker } from './snapshot.js';

const packer = new Jobs(new URL('../workers/pack.js', import.meta.url));
const decoder = new Jobs(new URL('../workers/decode.js', import.meta.url));
const encoder = new Jobs(new URL('../workers/encode.js', import.meta.url));

/** From now on the history packs in the worker. */
export function usePacker() {
  setPacker({
    pack: (bytes, against) => packer.run({ do: 'pack', bytes, against }),
    unpack: (bytes, against) => packer.run({ do: 'unpack', bytes, against })
  });
}

/** Tiles for the browser's storage. */
export const pack = bytes => packer.run({ do: 'pack', bytes, against: null });
export const unpack = bytes => packer.run({ do: 'unpack', bytes, against: null });

/** A picture file → { width, height, tiles }. `into` is the open picture ({ width, height }) it becomes a layer of. Throws an Error with 'unreadable', 'side' or 'pixels'. */
export async function openPicture(file, into = null) {
  const tiles = new Map();
  const { width, height } = await decoder.run({ file, into: into && { width: into.width, height: into.height } }, {
    part: ({ key, w, h, bytes }) => { const s = Snapshot.from(w, h, bytes); if (!s.isEmpty) { tiles.set(key, s); } }
  });
  return { width, height, tiles };
}

/** The finished picture as a file. type: 'image/png' or 'image/jpeg' (then with a quality from 0 to 1, on white). */
export async function savePicture(engine, doc, { type, quality }) {
  const file = await encoder.run({ do: 'start', width: doc.width, height: doc.height, type, quality });
  try {
    await engine.tiles(doc, (rect, bytes) => encoder.run({ do: 'tile', file, rect, bytes }, { transfer: [bytes.buffer] }));
  } catch (e) {
    await encoder.run({ do: 'drop', file });
    throw e;
  }
  return encoder.run({ do: 'end', file });
}
