/* Colours: hex, RGB and HSV, and the colours of a picture. A colour is { r, g, b } from 0 to 255. Pure, no DOM. */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const two = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');

export const toHex = ({ r, g, b }) => `#${two(r)}${two(g)}${two(b)}`;

/** "#ff5470", "ff5470", "#f57" → a colour, anything else → null. */
export function fromHex(text) {
  const m = /^\s*#?([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(text || '');
  if (!m) { return null; }
  const h = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1];
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

/** h from 0 to 360, s and v from 0 to 1. A grey has no hue: `hue` is what the wheel keeps showing then. */
export function toHsv({ r, g, b }, hue = 0) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = hue;
  if (d > 0) {
    if (max === r) { h = ((g - b) / d + 6) % 6; } else if (max === g) { h = (b - r) / d + 2; } else { h = (r - g) / d + 4; }
    h *= 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max / 255 };
}

export function fromHsv({ h, s, v }) {
  const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
  return { r: Math.round(f(5)), g: Math.round(f(3)), b: Math.round(f(1)) };
}

/** The colour as the number of a snapshot (opaque). */
export const toNumber = ({ r, g, b }) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** The most typical colours of RGBA pixels: boxes of similar colours are cut in half until there are enough. Transparent pixels do not count. */
export function palette(bytes, count = 8) {
  const all = [];
  for (let i = 0; i < bytes.length; i += 4) { if (bytes[i + 3] > 200) { all.push([bytes[i], bytes[i + 1], bytes[i + 2]]); } }
  if (!all.length) { return []; }
  const range = box => {
    let best = { channel: 0, size: -1 };
    for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0;
      for (const p of box) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); }
      if (hi - lo > best.size) { best = { channel: c, size: hi - lo }; }
    }
    return best;
  };
  const boxes = [{ box: all, ...range(all) }];
  while (boxes.length < count) {
    boxes.sort((a, b) => b.size * Math.sqrt(b.box.length) - a.size * Math.sqrt(a.box.length));
    const { box, channel, size } = boxes[0];
    if (size < 12) { break; }
    box.sort((a, b) => a[channel] - b[channel]);
    // the middle, moved so that equal values stay together
    let cut = box.length >> 1;
    while (cut < box.length && box[cut][channel] === box[cut - 1][channel]) { cut++; }
    if (cut === box.length) { cut = box.findIndex(p => p[channel] === box[box.length - 1][channel]); }
    const parts = [box.slice(0, cut), box.slice(cut)];
    boxes.splice(0, 1, ...parts.map(p => ({ box: p, ...range(p) })));
  }
  const mean = box => { const s = [0, 0, 0]; for (const p of box) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return s.map(v => v / box.length); };
  return boxes.map(({ box }) => { const [r, g, b] = mean(box); return { r, g, b }; })
    .sort((a, b) => (b.r * 0.3 + b.g * 0.59 + b.b * 0.11) - (a.r * 0.3 + a.g * 0.59 + a.b * 0.11))
    .map(toHex).filter((hex, i, list) => list.indexOf(hex) === i);
}
