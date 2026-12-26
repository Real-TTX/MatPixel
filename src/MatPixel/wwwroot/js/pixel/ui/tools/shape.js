/* Forms: drawn from corner to corner (Shift: equal sides or steps of 45 degrees, Alt: from the middle). Every form is a layer of its own; as long as it is active the bar and the
   colours change it. */
import * as d from '../../core/document.js';
import { cleanShape, drawShape, isLine, shapeTiles } from '../../core/draw.js';
import { move } from '../../core/matrix.js';
import { toHex } from '../../core/color.js';
import { redrawn } from '../edit.js';
import { t } from '../texts.js';

export const FORM_TEXT = { rect: 'Js.Form.rect', ellipse: 'Js.Form.ellipse', triangle: 'Js.Form.triangle', star: 'Js.Form.star', line: 'Js.Form.line', arrow: 'Js.Form.arrow' };

export function shape(app, state, { redraw }) {
  let act = null;

  /** The colours of a form: filled with the one in front; the line has the one behind, or the one in front when there is only the line. */
  const colours = (form, { fill, stroke }, back = false) => {
    const [a, b] = back ? [app.back, app.fore] : [app.fore, app.back];
    return isLine(form) || !fill ? { fill: null, stroke: toHex(a) } : { fill: toHex(a), stroke: stroke ? toHex(b) : null };
  };

  function made(e, p) {
    const { form, width, radius, points, fill, stroke } = app.tools.shape;
    let { x, y } = act.from, w = p.x - x, h = p.y - y;
    if (e.shiftKey) {
      if (isLine(form)) { const l = Math.hypot(w, h), a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * Math.PI / 4; w = Math.cos(a) * l; h = Math.sin(a) * l; } else { const side = Math.max(Math.abs(w), Math.abs(h)); w = side * (Math.sign(w) || 1); h = side * (Math.sign(h) || 1); }
    }
    if (e.altKey) { x -= w; y -= h; w *= 2; h *= 2; }
    if (!isLine(form)) { const x1 = Math.round(x + w), y1 = Math.round(y + h); x = Math.round(x); y = Math.round(y); w = Math.abs(x1 - x); h = Math.abs(y1 - y); x = Math.min(x, x1); y = Math.min(y, y1); }
    return { least: isLine(form) ? Math.hypot(w, h) : Math.min(w, h), shape: cleanShape({ form, w, h, width, radius, points, ...colours(form, { fill, stroke }, act.back), matrix: move(x, y) }) };
  }

  function change(values, live, key) {
    const { doc, layer } = app;
    if (layer?.kind !== 'shape' || d.isLocked(doc, layer)) { return; }
    const next = redrawn(app, doc, { ...layer, shape: cleanShape({ ...layer.shape, ...values }) });
    if (live) { app.preview(next); } else { app.commit(next, { text: t(FORM_TEXT[d.layerOf(next, layer.id).shape.form]), icon: 'shapes' }, null, key); }
  }
  app.on('setting', ({ key, value, live }) => {
    if (app.tool !== 'shape' || !app.subject) { return; }
    const { shape: s } = app.subject;
    if (key === 'fill' || key === 'stroke') { change(colours(s.form, { fill: !!s.fill, stroke: !!s.stroke, [key]: value }), live, `shape ${key}`); return; }
    if (key === 'form') {
      // the colours stay with the form; only a line cannot be filled
      const line = isLine(value), was = isLine(s.form);
      change({ form: value, ...(line && !was ? { fill: null, stroke: s.stroke || s.fill } : was && !line ? colours(value, app.tools.shape) : {}), ...(was && !line ? { w: Math.max(1, Math.abs(s.w)), h: Math.max(1, Math.abs(s.h)) } : {}) }, live, 'shape form');
      return;
    }
    change({ [key]: value }, live, `shape ${key}`);
  });
  app.on('colour', () => {
    if (app.tool !== 'shape' || !app.subject) { return; }
    const { shape: s } = app.subject, next = colours(s.form, { fill: !!s.fill, stroke: !!s.stroke });
    if (next.fill !== s.fill || next.stroke !== s.stroke) { change(next, false, 'shape colour'); }
  });

  return {
    cursor: () => 'cross',
    down(e, p) { act = { from: p, back: e.button === 2, last: null }; return true; },
    move(e, points) { act.at = points.at(-1); act.last = made(e, act.at); redraw(); return true; },
    up() {
      const { last } = act, { doc } = app;
      act = null;
      redraw();
      if (!last || last.least < 1 || !doc) { return; }
      const layer = d.makeLayer({ kind: 'shape', name: t(FORM_TEXT[last.shape.form]), shape: last.shape, tiles: shapeTiles(last.shape, doc.width, doc.height) });
      app.commit(d.addLayer(d.select(doc, null), layer), { text: layer.name, icon: 'shapes' });
    },
    cancel() { act = null; redraw(); },
    paint(o) {
      if (!act?.last || act.last.least < 1) { return; }
      const { shape: s } = act.last;
      o.ctx.save();
      o.inPicture(s.matrix);
      drawShape(o.ctx, s);
      o.ctx.restore();
      o.label(isLine(s.form) ? `${Math.round(Math.hypot(s.w, s.h))} px` : `${Math.round(s.w)} × ${Math.round(s.h)}`, act.at);
    }
  };
}
