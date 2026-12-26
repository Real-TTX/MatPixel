/* The bucket and the gradient. A gradient stays open after it was drawn: its two ends can still be moved, until somebody goes on with something else. On a fill layer both change
   what it is filled with, on a mask counts how light they are: black hides, white shows. */
import { toHex } from '../../core/color.js';
import { flood } from '../../core/io.js';
import { fillWith, maskValue, paintable, setFill, share } from '../edit.js';
import { t } from '../texts.js';

/** May the active layer get another filling? */
const refill = app => (app.layer?.kind === 'fill' && !app.doc.onMask && !app.layer.locked ? app.layer : null);

export const fill = app => ({
  down(e, p) {
    const which = e.button === 2 ? 'back' : 'fore', set = app.tools.fill;
    if (refill(app)) { setFill(app, { kind: 'colour', a: toHex(app[which]) }); return false; }
    const doc = paintable(app), x = Math.floor(p.x), y = Math.floor(p.y);
    if (!doc || x < 0 || y < 0 || x >= doc.width || y >= doc.height) { return false; }
    // on a mask everything chosen is filled: there are no colours to look for
    if (doc.onMask) { fillWith(app, which); return false; }
    const was = app.doc;
    app.work(async () => {
      const tiles = await flood(app.engine, doc, { x, y, tolerance: Math.round(set.tolerance), connected: set.connected, all: set.all });
      if (app.doc !== was) { return; }
      const done = app.engine.fill(doc, { colour: share(app[which]), opacity: set.opacity, tiles });
      if (done) { app.commit(done.doc, { text: t('Js.Step.Fill'), icon: 'fill' }, done.rect); }
    });
    return false;
  }
});

class Gradient {
  constructor(app, line, swapped) {
    Object.assign(this, { app, line, swapped, layer: refill(app) });
    this.off = false;
  }

  get values() {
    const { app, line, swapped } = this, { form, to, opacity } = app.tools.gradient, [a, b] = swapped ? [app.back, app.fore] : [app.fore, app.back], end = to === 'none' ? 0 : 1;
    if (this.layer) { return { kind: form, a: toHex(a), b: toHex(to === 'none' ? a : b), from: 1, to: end, line }; }
    const grey = v => [v, v, v, 1];
    return { kind: form, a: app.doc.onMask ? grey(maskValue(a)) : [...share(a), 1], b: app.doc.onMask ? grey(maskValue(b)) : [...share(to === 'none' ? a : b), end], line, opacity };
  }

  show() {
    const { app } = this, { opacity, ...paint } = this.values;
    if (this.layer) { this.app.emit('view'); return; }
    app.engine.showPaint(paint, opacity);
    app.emit('view');
  }

  get far() { const [x0, y0, x1, y1] = this.line; return Math.hypot(x1 - x0, y1 - y0) >= 1; }

  apply() {
    const { app } = this;
    if (this.layer) { if (this.far) { setFill(app, this.values); } return; }
    const done = this.far ? app.engine.keepPaint() : null;
    if (done) { app.commit(done.doc, { text: t('Js.Step.Gradient'), icon: 'gradient' }, done.rect); } else { this.cancel(); }
  }

  cancel() { const { app } = this; if (!this.layer) { app.engine.cancelStroke(); } app.engine.show(app.doc); }
}

export function gradient(app, state, { redraw, overlay }) {
  let act = null;
  const open = () => (app.session instanceof Gradient ? app.session : null);
  app.on('tool colour', () => { open()?.show(); });

  function hit(p) {
    const s = open(), at = overlay.at(p), by = state.touch ? 22 : 12;
    if (!s) { return -1; }
    const [x0, y0, x1, y1] = s.line;
    return overlay.near(at, { x: x1, y: y1 }, by) ? 2 : overlay.near(at, { x: x0, y: y0 }, by) ? 0 : -1;
  }

  return {
    cursor(e, p) { return act || hit(p) < 0 ? 'cross' : 'move'; },
    down(e, p) {
      const at = hit(p);
      if (at >= 0) { act = { at, line: open().line }; return true; }
      app.settle();
      const doc = refill(app) ? app.doc : paintable(app);
      if (!doc) { return false; }
      if (doc !== app.doc) { app.engine.show(doc); }
      act = { at: 2, line: [p.x, p.y, p.x, p.y], back: e.button === 2, fresh: true };
      return true;
    },
    move(e, points) {
      const p = points.at(-1), line = act.line.slice(), o = act.at === 2 ? 0 : 2;
      let x = p.x - line[o], y = p.y - line[o + 1];
      // Shift: steps of 45 degrees
      if (e.shiftKey) { const l = Math.hypot(x, y), a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * Math.PI / 4; x = Math.cos(a) * l; y = Math.sin(a) * l; }
      line[act.at] = line[o] + x; line[act.at + 1] = line[o + 1] + y;
      act.line = line;
      if (act.fresh) { if (Math.hypot(x, y) < 1) { return true; } act.fresh = false; app.begin(new Gradient(app, line, act.back)); }
      const session = open();
      session.line = line;
      session.show();
      return true;
    },
    up() {
      const { fresh } = act;
      act = null;
      if (fresh) { app.engine.show(app.doc); } else if (open()?.layer) { app.settle(); }
      redraw();
    },
    cancel() { act = null; app.cancel(); redraw(); },
    double() { app.apply(); },
    paint(o) {
      const s = open();
      if (!s) { return; }
      const [x0, y0, x1, y1] = s.line, a = { x: x0, y: y0 }, b = { x: x1, y: y1 }, { a: from, b: to } = s.values, css = c => (typeof c === 'string' ? c : `rgb(${c.slice(0, 3).map(v => Math.round(v * 255)).join(' ')})`);
      o.line([a, b]);
      o.handle(a, { round: true, size: 14, fill: css(from) });
      o.handle(b, { round: true, size: 14, fill: css(to) });
    }
  };
}
