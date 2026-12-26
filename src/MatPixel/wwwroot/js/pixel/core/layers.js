/* A layer as plain values (for files, for the browser's storage, for the clipboard) and back, with everything checked: what comes from a file may be anything. Pure, no DOM. */
import { KINDS, makeLayer, newId, tree } from './document.js';
import { isMode } from './blend.js';
import { cleanAdjust } from './adjust.js';
import { cleanEffects } from './effects.js';
import { cleanShape, cleanText } from './draw.js';

const hex = (c, other) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : other);
const share = (v, other = 1) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : other);

/** What a fill layer is filled with: { kind: 'colour', a } or a gradient { kind: 'linear' | 'radial', a, b, from, to, line } from colour a to b; from, to = their opacity. */
export function cleanFill(f) {
  if (f?.kind !== 'linear' && f?.kind !== 'radial') { return { kind: 'colour', a: hex(f?.a, '#808080') }; }
  const line = Array.isArray(f.line) && f.line.length === 4 && f.line.every(Number.isFinite) ? f.line.slice() : [0, 0, 100, 100];
  return { kind: f.kind, a: hex(f.a, '#000000'), b: hex(f.b, '#ffffff'), from: share(f.from), to: share(f.to), line };
}

const CONTENT = { text: cleanText, shape: cleanShape, fill: cleanFill, adjust: cleanAdjust };

/** Everything of a layer but its pixels; mask only says { rest, on }. */
export function describe(layer) {
  const { id, kind, name, visible, locked, opacity, blend, parent, mask, effects } = layer;
  const out = { id, kind, name, visible, locked, opacity, blend, parent };
  if (CONTENT[kind]) { out[kind] = layer[kind]; }
  if (effects.length) { out.effects = effects; }
  if (mask) { out.mask = { rest: mask.rest, on: mask.on }; }
  return out;
}

/** The way back. Pixels, the mask's and the effects' come from whoever reads them: tiles, mask, under as Maps (mask may be null). A kind nobody knows becomes plain pixels. */
export function restore(plain, { tiles = new Map(), mask = null, under = new Map() } = {}) {
  let kind = KINDS.includes(plain?.kind) ? plain.kind : 'pixels';
  const content = CONTENT[kind] && plain[kind] ? CONTENT[kind](plain[kind]) : null;
  if (CONTENT[kind] && !content) { kind = 'pixels'; }
  const group = kind === 'group', effects = kind === 'adjust' || group ? [] : cleanEffects(plain?.effects);
  return makeLayer({
    id: typeof plain?.id === 'string' && /^[\w-]{1,40}$/.test(plain.id) ? plain.id : newId(), kind, name: String(plain?.name ?? '').slice(0, 80), visible: plain?.visible !== false, locked: plain?.locked === true,
    opacity: share(plain?.opacity), blend: isMode(plain?.blend) || (group && plain?.blend === 'through') ? plain.blend : group ? 'through' : 'normal',
    parent: typeof plain?.parent === 'string' ? plain.parent : null, tiles: group || kind === 'adjust' ? new Map() : tiles,
    mask: mask && { tiles: mask, rest: plain?.mask?.rest === 0 ? 0 : 255, on: plain?.mask?.on !== false }, effects, under: effects.length ? under : new Map(), ...(content && { [kind]: content })
  });
}

/** A list of layers a document can rely on: every id once, groups that exist and contain no circle, the layers of a group right below it. */
export function mend(layers) {
  const seen = new Set();
  let list = layers.map(l => { if (!seen.has(l.id)) { seen.add(l.id); return l; } return { ...l, id: newId() }; });
  const byId = new Map(list.map(l => [l.id, l]));
  const fits = l => {
    const way = new Set([l.id]);
    for (let p = l.parent; p !== null; p = byId.get(p).parent) { if (way.has(p) || byId.get(p)?.kind !== 'group') { return false; } way.add(p); }
    return true;
  };
  list = list.map(l => { if (fits(l)) { return l; } const free = { ...l, parent: null }; byId.set(l.id, free); return free; });
  const out = [], go = nodes => { for (const { layer, nodes: inside } of nodes) { if (inside) { go(inside); } out.push(layer); } };
  go(tree(list));
  return out;
}
