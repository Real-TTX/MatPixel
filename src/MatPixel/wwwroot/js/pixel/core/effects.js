/* Two kinds of effects. Those that stay with a layer (shadow, glow, outline) lie below its pixels and are made again when these change; `under` of the layer holds how they look.
   Filters (blur, sharpen, pixels, noise) change the pixels of a layer once. Both are { type, … } with numbers; the graphics card computes them (filters.js). Pure, no DOM. */
const clamp = (v, [start, least, most]) => (Number.isFinite(v) ? Math.min(most, Math.max(least, v)) : start);

/** The values of every effect that stays: [start, least, most]. */
export const EFFECTS = {
  shadow: { x: [6, -300, 300], y: [6, -300, 300], blur: [16, 0, 200], opacity: [0.5, 0, 1] },
  glow: { size: [24, 1, 200], opacity: [0.8, 0, 1] },
  outline: { width: [6, 1, 100], opacity: [1, 0, 1] }
};
const COLOURS = { shadow: '#000000', glow: '#ffffff', outline: '#ffffff' };

/** From the one that lies lowest to the topmost one. */
export const EFFECT_ORDER = ['shadow', 'glow', 'outline'];

export const FILTERS = {
  blur: { radius: [8, 1, 200] },
  sharpen: { amount: [80, 1, 400], radius: [2, 1, 50] },
  pixels: { size: [12, 2, 200] },
  noise: { amount: [20, 1, 100], mono: [1, 0, 1] }
};

const clean = (table, item) => {
  if (!Object.hasOwn(table, item?.type)) { return null; }
  const out = { type: item.type };
  for (const [name, limits] of Object.entries(table[item.type])) { out[name] = clamp(item[name], limits); }
  return out;
};

/** The effects of a layer, each kind once, in their order and with every value in its limits. */
export const cleanEffects = list => EFFECT_ORDER.map(type => (Array.isArray(list) ? list : []).find(e => e?.type === type)).filter(Boolean)
  .map(e => ({ ...clean(EFFECTS, e), colour: /^#[0-9a-f]{6}$/i.test(e.colour) ? e.colour.toLowerCase() : COLOURS[e.type] }));

export const cleanFilter = filter => clean(FILTERS, filter);

/** The width of the soft part: what people call the radius is two of the bell curve's. */
export const sigmaOf = radius => radius / 2;
export const reachOf = radius => Math.ceil(sigmaOf(radius) * 3) + 1;

/** How far the effects of a layer go beyond its pixels. */
export function reachOfEffects(effects) {
  return effects.reduce((most, e) => Math.max(most, e.type === 'shadow' ? Math.max(Math.abs(e.x), Math.abs(e.y)) + reachOf(e.blur)
    : e.type === 'glow' ? reachOf(e.size) : Math.ceil(e.width) + 1), 0);
}

/** How far around a pixel a filter looks. */
export const reachOfFilter = f => (f.type === 'blur' ? reachOf(f.radius) : f.type === 'sharpen' ? reachOf(f.radius) : f.type === 'pixels' ? Math.ceil(f.size) : 0);
