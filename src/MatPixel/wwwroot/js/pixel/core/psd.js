/* A document and the tree ag-psd reads and writes. Pure: the pixels are handed in and out as { x, y, w, h, bytes } (RGBA, plain colours) or, for masks, one byte per pixel.
   Text, shapes and fills go out as pixels. Shadow, glow and outline and the adjustments go out as Photoshop's own; it computes them a little differently. */
import { tree, newId } from './document.js';
import { cleanAdjust } from './adjust.js';
import { sizeProblem } from './tiles.js';

const MODES = {
  normal: 'normal', multiply: 'multiply', darken: 'darken', colorBurn: 'color burn', lighten: 'lighten', screen: 'screen', colorDodge: 'color dodge', add: 'linear dodge', overlay: 'overlay',
  softLight: 'soft light', hardLight: 'hard light', difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity', through: 'pass through'
};
const BACK = { ...Object.fromEntries(Object.entries(MODES).map(([a, b]) => [b, a])), 'linear burn': 'colorBurn', 'darker color': 'darken', 'lighter color': 'lighten', 'linear light': 'hardLight', 'vivid light': 'hardLight', 'pin light': 'hardLight' };

const px = v => ({ units: 'Pixels', value: Math.round(v) });
const toRgb = c => ({ r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16) });
const toHex = c => (c && Number.isFinite(c.r) ? `#${[c.r, c.g, c.b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}` : '#000000');
const whole = a => (Number.isFinite(a) ? a : 0);

// ---- effects ----------------------------------------------------------------------------------------------------------------------------

function effectsOut(list) {
  const out = {};
  for (const e of list) {
    const shared = { enabled: true, present: true, showInDialog: true, color: toRgb(e.colour), opacity: e.opacity, blendMode: 'normal' };
    // the light comes from the other side of the shadow
    if (e.type === 'shadow') { out.dropShadow = [{ ...shared, size: px(e.blur), distance: px(Math.hypot(e.x, e.y)), angle: Math.round(Math.atan2(e.y, -e.x) * 180 / Math.PI), useGlobalLight: false, choke: px(0), antialiased: true, layerConceals: true }]; }
    if (e.type === 'glow') { out.outerGlow = { ...shared, size: px(e.size), choke: px(0), technique: 'softer', antialiased: true, range: 50, jitter: 0, noise: 0 }; }
    if (e.type === 'outline') { out.stroke = [{ ...shared, size: px(e.width), position: 'outside', fillType: 'color' }]; }
  }
  return out;
}

function effectsIn(e) {
  if (!e || e.disabled) { return []; }
  const on = v => (Array.isArray(v) ? v : [v]).find(i => i && i.enabled !== false && i.present !== false), out = [];
  const shadow = on(e.dropShadow), glow = on(e.outerGlow), line = on(e.stroke);
  if (shadow) {
    const a = whole(shadow.angle) * Math.PI / 180, d = whole(shadow.distance?.value);
    out.push({ type: 'shadow', x: Math.round(-Math.cos(a) * d), y: Math.round(Math.sin(a) * d), blur: whole(shadow.size?.value), opacity: shadow.opacity ?? 1, colour: toHex(shadow.color) });
  }
  if (glow) { out.push({ type: 'glow', size: whole(glow.size?.value), opacity: glow.opacity ?? 1, colour: toHex(glow.color) }); }
  if (line && (line.fillType ?? 'color') === 'color') { out.push({ type: 'outline', width: whole(line.size?.value), opacity: line.opacity ?? 1, colour: toHex(line.color) }); }
  return out;
}

// ---- adjustments ------------------------------------------------------------------------------------------------------------------------

function adjustOut(a) {
  const curve = points => points.map(([input, output]) => ({ input, output }));
  switch (a.type) {
    case 'light': return { type: 'brightness/contrast', brightness: Math.round(a.brightness), contrast: Math.round(a.contrast > 0 ? a.contrast : a.contrast / 2), meanValue: 127, useLegacy: false, labColorOnly: false, auto: false };
    case 'levels': return { type: 'levels', channels: [{ shadowInput: Math.round(a.black), highlightInput: Math.round(a.white), shadowOutput: Math.round(a.from), highlightOutput: Math.round(a.to), midtoneInput: a.gamma }] };
    case 'curves': return { type: 'curves', channels: [a.all, a.red, a.green, a.blue].map(curve) };
    case 'colour': return { type: 'hue/saturation', master: { hue: Math.round(a.hue), saturation: Math.round(a.saturation), lightness: Math.round(a.lightness) } };
    default: return { type: 'channel mixer', monochrome: true, gray: { red: Math.round(a.red), green: Math.round(a.green), blue: Math.round(a.blue), constant: 0 } };
  }
}

/** Photoshop's adjustment as ours, or null for a kind MatPixel does not have. */
function adjustIn(a) {
  const curve = c => (Array.isArray(c) && c.length > 1 ? c.map(p => [p.input, p.output]) : undefined);
  switch (a?.type) {
    case 'brightness/contrast': return cleanAdjust({ type: 'light', brightness: a.brightness, contrast: a.contrast < 0 ? a.contrast * 2 : a.contrast });
    case 'levels': { const c = a.channels?.[0]; return cleanAdjust({ type: 'levels', black: c?.shadowInput, white: c?.highlightInput, from: c?.shadowOutput, to: c?.highlightOutput, gamma: c?.midtoneInput }); }
    case 'curves': { const [all, red, green, blue] = a.channels || []; return cleanAdjust({ type: 'curves', all: curve(all), red: curve(red), green: curve(green), blue: curve(blue) }); }
    case 'hue/saturation': return a.colorize ? null : cleanAdjust({ type: 'colour', ...a.master });
    case 'channel mixer': return a.monochrome ? cleanAdjust({ type: 'mono', red: a.gray?.red, green: a.gray?.green, blue: a.gray?.blue }) : null;
    case 'black & white': return cleanAdjust({ type: 'mono' });
    default: return null;
  }
}

// ---- the tree ------------------------------------------------------------------------------------------------------------------------------

const picture = p => ({ left: p.x, top: p.y, right: p.x + p.w, bottom: p.y + p.h, imageData: { width: p.w, height: p.h, data: new Uint8ClampedArray(p.bytes.buffer, p.bytes.byteOffset, p.bytes.byteLength) } });
const grey = p => { const out = new Uint8Array(p.w * p.h * 4); for (let i = 0; i < p.bytes.length; i++) { out.fill(p.bytes[i], i * 4, i * 4 + 3); out[i * 4 + 3] = 255; } return { ...p, bytes: out }; };

/** The tree for writePsd. doc: the document as described by layers.js (with its layers' parents); planes: Map from the id of a layer to { pixels, mask }; merged: the finished picture. */
export function toPsd(doc, planes, merged) {
  const children = nodes => nodes.map(({ layer: l, nodes: inside }) => {
    const { pixels, mask } = planes.get(l.id) || {}, out = { name: l.name, opacity: l.opacity, hidden: !l.visible, blendMode: MODES[l.blend] || 'normal' };
    if (l.locked) { out.protected = { transparency: true, composite: true, position: true }; }
    if (l.mask) {
      const m = mask ? picture(grey(mask)) : { left: 0, top: 0, right: 0, bottom: 0 };
      out.mask = { ...m, defaultColor: l.mask.rest, disabled: !l.mask.on };
    }
    if (inside) { return { ...out, opened: true, children: children(inside) }; }
    if (l.kind === 'adjust') { return { ...out, adjustment: adjustOut(l.adjust) }; }
    if (l.effects?.length) { out.effects = effectsOut(l.effects); }
    return pixels ? { ...out, ...picture(pixels) } : out;
  });
  return { width: doc.width, height: doc.height, children: children(tree(doc.layers)), imageData: picture(merged).imageData };
}

/** What readPsd gave → { width, height, layers: [{ plain, planes }], lost }. lost: something of it MatPixel does not know (an adjustment, another kind of effect). */
export function fromPsd(psd) {
  const { width, height } = psd, problem = sizeProblem(width, height);
  if (problem) { throw new Error(problem === 'empty' ? 'unreadable' : problem); }
  const layers = [];
  let lost = false;
  const plane = (box, data) => (data && data.width > 0 && data.height > 0 ? { x: box.left ?? 0, y: box.top ?? 0, w: data.width, h: data.height, bytes: eight(data) } : null);
  const go = (list, parent) => {
    let base = null;     // what a clipped layer is cut to
    for (const l of list || []) {
      const id = newId(), group = !!l.children, plain = {
        id, kind: group ? 'group' : 'pixels', name: l.name || '', visible: !l.hidden, locked: !!(l.protected?.composite), opacity: l.opacity ?? 1, blend: BACK[l.blendMode] || 'normal', parent
      };
      const planes = {};
      if (l.mask && !l.mask.fromVectorData) {
        plain.mask = { rest: l.mask.defaultColor ? 255 : 0, on: !l.mask.disabled };
        const m = plane(l.mask, l.mask.imageData);
        if (m) { planes.mask = { ...m, bytes: m.bytes.filter((v, i) => i % 4 === 0) }; }
      }
      if (group) { go(l.children, id); layers.push({ plain, planes }); base = null; continue; }
      if (l.adjustment) {
        const adjust = adjustIn(l.adjustment);
        if (!adjust) { lost = true; continue; }
        Object.assign(plain, { kind: 'adjust', adjust });
      } else {
        planes.pixels = plane(l, l.imageData);
        plain.effects = effectsIn(l.effects);
        if (!l.clipping) { base = planes.pixels; }
      }
      if (l.clipping) {
        lost = true;
        // cut to the layer below it: that layer's opacity becomes the mask, if there is none yet
        if (!plain.mask) {
          plain.mask = { rest: 0, on: true };
          if (base) { planes.mask = { x: base.x, y: base.y, w: base.w, h: base.h, bytes: base.bytes.filter((v, i) => i % 4 === 3) }; }
        }
      }
      layers.push({ plain, planes });
    }
  };
  go(psd.children, null);
  if (!layers.length && psd.imageData) { layers.push({ plain: { id: newId(), kind: 'pixels', name: '' }, planes: { pixels: plane({}, psd.imageData) } }); }
  if (!layers.length) { throw new Error('unreadable'); }
  return { width, height, layers, lost };
}

/** 16 and 32 bit files become 8 bit. */
function eight({ data }) {
  if (data instanceof Uint8Array) { return data; }
  if (data instanceof Uint8ClampedArray) { return new Uint8Array(data.buffer, data.byteOffset, data.byteLength); }
  const out = new Uint8Array(data.length), wide = data instanceof Uint16Array;
  for (let i = 0; i < out.length; i++) { out[i] = wide ? Math.round(data[i] / 257) : Math.max(0, Math.min(255, Math.round(data[i] * 255))); }
  return out;
}
