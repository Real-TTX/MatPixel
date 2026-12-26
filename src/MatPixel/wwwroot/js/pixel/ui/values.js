/* What an adjustment, the effects of a layer, its filling and a filter let somebody change: each a form (form.js), so the card beside the picture (card.js) and an app around the editor
   (native-forms.js) show the same. A form changes the layer at once, only a filter waits for "Apply". */
import { t } from './texts.js';
import * as d from '../core/document.js';
import { ADJUSTMENTS, cleanCurve, CURVES } from '../core/adjust.js';
import { cleanFilter, EFFECT_ORDER, EFFECTS, FILTERS } from '../core/effects.js';
import { cleanFill } from '../core/layers.js';
import { ADJUST, fillTiles, paintable, setEffects, setFill, withAdjust, withEffects } from './edit.js';
import { form } from './form.js';

const PLAIN = {}, SIGNED = { signed: true }, SHARE = { unit: '%' }, PX = { unit: 'px' };
const LOOK = {
  brightness: ['Js.Adjust.Brightness', SIGNED], contrast: ['Js.Adjust.Contrast', SIGNED], black: ['Js.Adjust.Black', PLAIN], gamma: ['Js.Adjust.Gamma', { step: 0.01, digits: 2 }], white: ['Js.Adjust.White', PLAIN], from: ['Js.Adjust.From', PLAIN], to: ['Js.Adjust.To', PLAIN],
  hue: ['Js.Adjust.Hue', { signed: true, unit: '°' }], saturation: ['Js.Adjust.Saturation', SIGNED], lightness: ['Js.Adjust.Lightness', SIGNED], red: ['Js.Adjust.Red', SHARE], green: ['Js.Adjust.Green', SHARE], blue: ['Js.Adjust.Blue', SHARE],
  x: ['Js.Effect.X', PX], y: ['Js.Effect.Y', PX], blur: ['Js.Effect.Blur', PX], opacity: ['Js.Brush.Opacity', { step: 0.01, unit: '%', times: 100 }], size: ['Js.Effect.Size', PX], width: ['Js.Effect.Width', PX],
  radius: ['Js.Filter.Radius', PX], amount: ['Js.Filter.Amount', SHARE]
};
const EFFECT = { shadow: 'Js.Effect.Shadow', glow: 'Js.Effect.Glow', outline: 'Js.Effect.Outline' };
const EFFECT_COLOUR = { shadow: '#000000', glow: '#ffffff', outline: '#ffffff' };
const FILTER = { blur: ['Js.Filter.Blur', 'droplet'], sharpen: ['Js.Filter.Sharpen', 'triangle'], pixels: ['Js.Filter.Pixels', 'grid'], noise: ['Js.Filter.Noise', 'noise'] };
const CHANNEL = { all: 'Js.Curve.All', red: 'Js.Adjust.Red', green: 'Js.Adjust.Green', blue: 'Js.Adjust.Blue' };

/** A slider for a value with its limits [start, least, most]. */
const valueOf = (name, [, min, max], key = name) => ({ kind: 'slider', key, label: t(LOOK[name][0]), min, max, step: 1, ...LOOK[name][1] });

/** The values of the active adjustment layer, or null. */
export function adjustForm(app) {
  const { layer } = app;
  if (layer?.kind !== 'adjust') { return null; }
  const { type } = layer.adjust, { id } = layer, step = { text: t(ADJUST[type].text), icon: ADJUST[type].icon };
  const curve = { kind: 'curve', key: 'curve', label: t('Js.Curve.Label'), title: t('Js.Curve.Channel'), options: CURVES.map(value => ({ value, text: t(CHANNEL[value]) })) };
  // what a slider that still moves has changed
  let moving = null;
  const now = () => ({ ...app.layer.adjust, ...moving }), make = () => withAdjust(app.doc, id, now());
  return form({
    kind: 'adjust', layer: id, title: t(ADJUST[type].text), icon: ADJUST[type].icon, counted: type === 'levels' || type === 'curves',
    fields: [type === 'curves' && curve, type === 'levels' && { kind: 'histogram', label: t('Js.Card.Histogram') }, ...Object.entries(ADJUSTMENTS[type]).map(([name, limits]) => valueOf(name, limits))].filter(Boolean),
    buttons: [{ id: 'reset', text: t('Js.Card.Reset') }],
    get values() { const all = now(); return type === 'curves' ? { curve: Object.fromEntries(CURVES.map(name => [name, all[name]])) } : Object.fromEntries(Object.keys(ADJUSTMENTS[type]).map(name => [name, all[name]])); },
    set(key, value, live) {
      moving = { ...moving, ...(key === 'curve' ? { [value.channel]: cleanCurve(value.points) } : { [key]: value }) };
      if (live) { app.preview(make()); return; }
      app.settle();
      const doc = make();
      moving = null;
      app.commit(doc, step, null, `adjust ${id}`);
    },
    drop() { moving = null; app.preview(app.doc); },
    press() { moving = null; app.settle(); app.commit(withAdjust(app.doc, id, { type }), step); }
  });
}

export function effectsForm(app) {
  const { layer } = app;
  if (!layer) { return null; }
  const { id } = layer, start = type => ({ type, ...Object.fromEntries(Object.entries(EFFECTS[type]).map(([name, [value]]) => [name, value])), colour: EFFECT_COLOUR[type] });
  const of = type => app.layer.effects.find(e => e.type === type), others = (type, next) => [...app.layer.effects.filter(e => e.type !== type), ...(next ? [next] : [])];
  // what an effect had before somebody switched it off; what a slider that still moves has changed; how that looks
  const kept = {};
  let moving = null, seen = null;
  const end = () => { moving = null; seen?.drop(); seen = null; };
  return form({
    kind: 'effects', layer: id, title: t('Js.Cmd.Effects'), icon: 'sparkles',
    fields: EFFECT_ORDER.flatMap(type => [
      { kind: 'switch', key: type, label: t(EFFECT[type]) }, { kind: 'colour', key: `${type}.colour`, label: t('Js.Effect.Colour') },
      ...Object.entries(EFFECTS[type]).map(([name, limits]) => valueOf(name, limits, `${type}.${name}`))]),
    get values() {
      return Object.fromEntries(EFFECT_ORDER.flatMap(type => { const e = moving?.type === type ? moving : of(type); return [[type, !!e], ...Object.entries(e || start(type)).filter(([name]) => name !== 'type').map(([name, value]) => [`${type}.${name}`, value])]; }));
    },
    get hidden() { return EFFECT_ORDER.filter(type => !of(type)).flatMap(type => ['colour', ...Object.keys(EFFECTS[type])].map(name => `${type}.${name}`)); },
    set(key, value, live) {
      const [type, name] = key.split('.');
      let next;
      if (!name) { if (!value) { kept[type] = of(type); } next = value ? kept[type] || start(type) : null; } else if (of(type)) { next = { ...of(type), [name]: value }; } else { return; }
      if (live && next) {
        // only the part on the screen
        moving = next;
        const old = seen;
        seen = app.engine.withLook(withEffects(app.doc, id, others(type, next)), id);
        app.preview(seen.doc);
        old?.drop();
        return;
      }
      app.settle(); setEffects(app, others(type, next), `effects ${id} ${type}`); end();
    },
    drop() { app.preview(app.doc); end(); }
  });
}

export function fillForm(app) {
  const { layer, doc } = app;
  if (layer?.kind !== 'fill') { return null; }
  const { id } = layer;
  let moving = null;
  const fill = () => ({ ...app.layer.fill, ...moving });
  /** A line through the middle of the picture in a direction; of a circle its radius. */
  const lineAt = (kind, degrees) => {
    const a = degrees * Math.PI / 180, x = Math.cos(a), y = Math.sin(a), { width: w, height: h } = doc, half = kind === 'radial' ? Math.hypot(w, h) / 2 : (Math.abs(x) * w + Math.abs(y) * h) / 2;
    return kind === 'radial' ? [w / 2, h / 2, w / 2 + half * x, h / 2 + half * y] : [w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half];
  };
  const angleOf = ({ line }) => (line ? Math.round((Math.atan2(line[3] - line[1], line[2] - line[0]) * 180 / Math.PI + 360) % 360) : 0);
  const changed = (key, value) => (key === 'angle' ? { line: lineAt(fill().kind, value) } : key !== 'kind' ? { [key]: value } : value === 'colour' ? { kind: value }
    : { ...(fill().kind === 'colour' && { b: '#ffffff', from: 1, to: 1, line: lineAt(value, 90) }), kind: value });
  return form({
    kind: 'fill', layer: id, title: t('Js.Layer.Fill'), icon: 'fill',
    fields: [{ kind: 'choice', key: 'kind', label: t('Js.Layer.Fill'), options: [['colour', 'Js.Fill.colour'], ['linear', 'Js.Gradient.linear'], ['radial', 'Js.Gradient.radial']].map(([value, text]) => ({ value, text: t(text) })) },
      { kind: 'colour', key: 'a', label: t('Js.Effect.Colour') }, { kind: 'colour', key: 'b', label: t('Js.Fill.Second') }, { kind: 'slider', key: 'angle', label: t('Js.Fill.Angle'), min: 0, max: 360, step: 1, unit: '°' }],
    get values() { const f = fill(); return { kind: f.kind, a: f.a, b: f.b || '#ffffff', angle: angleOf(f) }; },
    get hidden() { const { kind } = fill(); return [kind === 'colour' && 'b', kind !== 'linear' && 'angle'].filter(Boolean); },
    set(key, value, live) {
      const next = changed(key, value);
      if (live) {
        moving = next;
        const seen = cleanFill(fill());
        app.preview(d.replaceLayer(app.doc, { ...app.layer, fill: seen, tiles: fillTiles(app.engine, seen, app.doc) }));
        return;
      }
      moving = null; app.settle(); setFill(app, next, `fill ${id}`);
    },
    drop() { moving = null; app.preview(app.doc); }
  });
}

/** Begins a filter: it is a session that waits for "Apply" (or null when nothing can be painted on). closed(): it is over. */
export function filterForm(app, type, closed) {
  if (!paintable(app, { mask: false })) { return null; }
  const { doc, engine } = app, values = cleanFilter({ type }), [text, icon] = FILTER[type];
  let seen = null, raf = 0, over = false, { view } = engine;
  /** Computes what is on the screen; at most once per frame. */
  const look = () => {
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      if (over || engine.gpu.lost) { return; }
      const old = seen;
      seen = engine.filter(doc, values, { look: true });
      app.preview(seen.doc);
      old?.drop();
    });
  };
  const end = () => { over = true; cancelAnimationFrame(raf); closed(); };
  const session = {
    filter: type,
    apply() { end(); const done = engine.filter(doc, values); app.commit(done.doc, { text: t(text), icon }); seen?.drop(); },
    cancel() { end(); engine.show(app.doc); seen?.drop(); },
    leave() { this.cancel(); }
  };
  app.begin(session);
  app.on('view', () => { if (!over && engine.view !== view) { ({ view } = engine); look(); } });
  look();
  return form({
    kind: 'filter', session, title: t(text), icon,
    fields: Object.entries(FILTERS[type]).map(([name, limits]) => (name === 'mono' ? { kind: 'toggle', key: name, label: t('Js.Filter.Mono') } : valueOf(name, limits))),
    buttons: [{ id: 'apply', text: t('Js.Cmd.Apply'), look: 'main' }, { id: 'cancel', text: t('Js.Dialog.Cancel') }],
    get values() { return Object.fromEntries(Object.entries(values).filter(([name]) => name !== 'type').map(([name, value]) => [name, name === 'mono' ? value === 1 : value])); },
    set(key, value) { values[key] = key === 'mono' ? Number(value) : value; look(); },
    drop() {},
    press(id) { if (id === 'apply') { app.apply(); } else { app.cancel(); } }
  });
}

/** How often every value of 0 to 255 is there below the active layer, as heights of 0 to 1: { all, red, green, blue }. Null without a picture there. */
export async function countsBelow(app) {
  const { doc, engine } = app, layers = doc.layers.slice(0, doc.layers.findIndex(l => l.id === doc.active)).filter(l => d.isShown(doc, l));
  if (!layers.length || engine.gpu.lost) { return null; }
  await engine.prepare(doc);
  const small = await engine.small(doc, layers, 256);
  if (!small) { return null; }
  const { bytes } = small, out = Object.fromEntries(CURVES.map(name => [name, new Array(256).fill(0)]));
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3];
    if (a < 8) { continue; }
    const [r, g, b] = [0, 1, 2].map(c => Math.min(255, Math.round(bytes[i + c] * 255 / a)));
    out.red[r]++; out.green[g]++; out.blue[b]++; out.all[Math.round(r * 0.299 + g * 0.587 + b * 0.114)]++;
  }
  // a single colour that is there very often would press all others flat
  for (const name of CURVES) { const most = Math.max(1, ...[...out[name]].sort((x, y) => y - x).slice(2, 6)); out[name] = out[name].map(n => Math.round(Math.min(1, Math.sqrt(n / most)) * 1000) / 1000); }
  return out;
}
