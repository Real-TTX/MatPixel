/* Moving, scaling and turning: what is chosen of the active layer, the whole layer, a text, a form, a group. Drag to move (Shift: straight, Ctrl: without catching at the edges), the
   handles scale (Shift: with or without the proportions, Alt: around the middle), the round one turns (Shift: steps of 15°), Ctrl and a corner pulls the picture out of shape.
   A click takes the layer under the pointer. Moving is done when the pointer lets go; what was scaled or turned waits for "Apply", so nothing is computed twice. */
import * as d from '../../core/document.js';
import { boxOfShape, layOut, moveShape, moveText } from '../../core/draw.js';
import { apply, around, around4, corners, fromCorners, IDENTITY, inverse, isAffine, isSame, isShift, move, multiply, rotate, scale } from '../../core/matrix.js';
import { intersect, union } from '../../core/tiles.js';
import { redrawIn, redrawn } from '../edit.js';
import { t } from '../texts.js';

const HANDLES = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
const CURSORS = ['nwse', 'ns', 'nesw', 'ew'];
const say = text => window.MatUi.toast(text, { tone: 'warning' });

/** What would be moved: { box, base } – a rectangle in its own coordinates and the matrix into the picture – or null when there is nothing. */
function subject(app) {
  const { doc, layer } = app;
  if (!layer) { return null; }
  const size = [doc.width, doc.height];
  if (layer.kind === 'text') { return { box: layOut(layer.text).box, base: layer.text.matrix }; }
  if (layer.kind === 'shape') { const b = boxOfShape(layer.shape); return { box: { ...b, w: Math.max(b.w, 1), h: Math.max(b.h, 1) }, base: layer.shape.matrix }; }
  if (layer.kind === 'pixels') {
    const all = d.boundsOf(layer.tiles, ...size), box = doc.selection && all ? intersect(all, doc.selection.bounds) : all;
    return box && { box, base: IDENTITY };
  }
  if (layer.kind === 'group') { const box = d.insideOf(doc, layer.id).reduce((sum, l) => (['adjust', 'fill', 'group'].includes(l.kind) ? sum : union(sum, d.boundsOf(l.tiles, ...size))), null); return box && { box, base: IDENTITY }; }
  return null;
}

/** Pixels in the hand: a session of the app. */
export class Transform {
  constructor(app, what) {
    Object.assign(this, { app, ...what, matrix: IDENTITY, doc: app.doc, layer: app.layer });
    this.own = this.layer.kind === 'text' || this.layer.kind === 'shape';
    this.frameOnly = this.layer.kind === 'group';
    if (!this.frameOnly) {
      const held = app.engine.beginWarp({ onlyLook: this.own });
      this.failed = !held;
      // with a soft or odd selection the pixels reach less far than its rectangle
      if (held && !this.own) { this.box = held.bounds; }
    }
  }

  get full() { return multiply(this.matrix, this.base); }
  get corners() { return corners(this.box, this.full); }
  get middle() { const c = this.corners; return isAffine(this.full) ? { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 } : apply(this.full, this.box.x + this.box.w / 2, this.box.y + this.box.h / 2); }

  set(matrix) {
    if (!inverse(matrix) || matrix.some(v => !Number.isFinite(v))) { return; }
    this.matrix = matrix;
    if (!this.frameOnly) { this.app.engine.setWarp(matrix); }
    this.app.emit('view');
  }

  /** Mirrors or turns by 90° around the middle, exactly on whole pixels. */
  mirror(across) { const { x, y } = this.middle; this.set(multiply(around(across ? scale(-1, 1) : scale(1, -1), Math.round(x * 2) / 2, Math.round(y * 2) / 2), this.matrix)); }
  quarter(direction) {
    const r = around4(this.corners), odd = (Math.round(r.w) + Math.round(r.h)) % 2 ? 0.5 : 0, { x, y } = this.middle;
    this.set(multiply(around(rotate(direction * Math.PI / 2), Math.round(x * 2) / 2 + odd, Math.round(y * 2) / 2), this.matrix));
  }

  apply() {
    const { app, matrix, layer, doc } = this, { engine } = app;
    const step = { text: isShift(matrix) ? t('Js.Step.Move') : t('Js.Step.Transform'), icon: 'move' };
    if (isSame(matrix, IDENTITY)) { this.cancel(); return; }
    if (this.frameOnly) {
      const block = [...d.insideOf(doc, layer.id), layer], ids = new Set(block.map(l => l.id));
      const made = engine.remake({ ...doc, selection: null, layers: block }, doc.width, doc.height, matrix, { crisp: isShift(matrix), redraw: redrawIn(engine) });
      const next = new Map(made.layers.map(l => [l.id, l]));
      app.commit({ ...doc, layers: doc.layers.map(l => (ids.has(l.id) ? next.get(l.id) : l)) }, step, null, this.key);
      return;
    }
    const done = engine.endWarp();
    if (!done) { engine.show(app.doc); return; }
    let next = done.doc;
    if (this.own) {
      const moved = d.layerOf(next, layer.id);
      next = redrawn(app, next, layer.kind === 'text' ? { ...moved, text: moveText(layer.text, matrix) } : { ...moved, shape: moveShape(layer.shape, matrix) });
    }
    app.commit(next, step, null, this.key);
  }

  cancel() { if (!this.frameOnly) { this.app.engine.cancelWarp(); } this.app.engine.show(this.app.doc); }
}

/** Takes the active layer into the hand, or says why not. */
export function lift(app) {
  const { doc, layer } = app;
  if (d.isLocked(doc, layer)) { say(t('Js.Paint.Locked', layer.name)); return null; }
  if (layer.kind === 'fill' || layer.kind === 'adjust') { say(t('Js.Move.Whole', layer.name)); return null; }
  if (!d.isShown(doc, layer)) { say(t('Js.Paint.Hidden', layer.name)); return null; }
  app.settle();
  const what = subject(app);
  if (!what) { say(t('Js.Select.Nothing')); return null; }
  const session = new Transform(app, what);
  if (session.failed) { return null; }
  return app.begin(session);
}

/** One movement at once: arrow keys, the buttons for mirroring and turning. */
export function moveNow(app, change, key = null) {
  const open = app.session instanceof Transform ? app.session : null, session = open || lift(app);
  if (!session) { return; }
  session.key = key;
  change(session);
  if (!open) { app.settle(); }
}

export function mover(app, state, { redraw, overlay }) {
  let act = null, guides = [], known = null;

  /** The box to show: of what is in the hand, or of what would be taken. */
  function box() {
    if (app.session instanceof Transform) { return app.session; }
    const { doc, layer } = app;
    if (!doc || !layer || app.session || !d.isShown(doc, layer) || app.engine.stroke) { return null; }
    if (known?.doc !== doc) { known = { doc, what: subject(app) }; }
    return known.what && { ...known.what, full: known.what.base, corners: corners(known.what.box, known.what.base) };
  }

  const handleAt = (b, [hx, hy]) => apply(b.full, b.box.x + b.box.w * hx, b.box.y + b.box.h * hy);
  /** The round handle stands above the middle of the upper edge, away from the box. */
  function turnerAt(b) {
    const top = handleAt(b, [0.5, 0]), low = handleAt(b, [0.5, 1]), long = Math.hypot(top.x - low.x, top.y - low.y) || 1, by = 30 * overlay.ratio / app.engine.view.z;
    return { x: top.x + (top.x - low.x) / long * by, y: top.y + (top.y - low.y) / long * by };
  }

  function hit(p) {
    const b = box();
    if (!b) { return null; }
    const s = overlay.at(p), reach = state.touch ? 20 : 11;
    if (overlay.near(s, turnerAt(b), reach)) { return { kind: 'turn' }; }
    // on a small box the corners win
    for (const i of [0, 2, 4, 6, 1, 3, 5, 7]) { if (overlay.near(s, handleAt(b, HANDLES[i]), reach)) { return { kind: 'scale', at: HANDLES[i], i }; } }
    return { kind: 'move' };
  }

  function cursor(i) {
    const c = box().corners, angle = Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x) + (i * 45 - 135) * Math.PI / 180, step = ((Math.round((angle + Math.PI) / (Math.PI / 4)) % 4) + 4) % 4;
    return `${[CURSORS[3], CURSORS[0], CURSORS[1], CURSORS[2]][step]}-resize`;
  }

  /** The edges and the middle of the picture catch what comes near. */
  function caught(session, dx, dy) {
    const { width, height } = app.doc, r = around4(corners(session.box, multiply(move(dx, dy), act.matrix, session.base))), by = 6 * overlay.ratio / app.engine.view.z;
    guides = [];
    const best = (values, places) => { let found = null; for (const v of values) { for (const p of places) { const off = p - v; if (Math.abs(off) <= by && (!found || Math.abs(off) < Math.abs(found.off))) { found = { off, p }; } } } return found; };
    const x = best([r.x, r.x + r.w / 2, r.x + r.w], [0, width / 2, width]), y = best([r.y, r.y + r.h / 2, r.y + r.h], [0, height / 2, height]);
    if (x) { guides.push([{ x: x.p, y: 0 }, { x: x.p, y: height }]); }
    if (y) { guides.push([{ x: 0, y: y.p }, { x: width, y: y.p }]); }
    return [dx + (x ? x.off : 0), dy + (y ? y.off : 0)];
  }

  function drag(e, p) {
    const s = app.session, m0 = act.matrix, from = act.from;
    if (act.kind === 'move') {
      let dx = p.x - from.x, dy = p.y - from.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) { dy = 0; } else { dx = 0; } }
      if (!e.ctrlKey && !e.metaKey) { [dx, dy] = caught(s, dx, dy); } else { guides = []; }
      s.set(multiply(move(Math.round(dx), Math.round(dy)), m0));
      act.text = `${Math.round(dx)}, ${Math.round(dy)}`;
      return;
    }
    if (act.kind === 'turn') {
      const c = act.middle, was = act.angle || 0, now = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(from.y - c.y, from.x - c.x), step = Math.PI / 12;
      const total = was + now, near = Math.round(total / (Math.PI / 2)) * Math.PI / 2;
      const angle = e.shiftKey ? Math.round(total / step) * step : Math.abs(total - near) < 0.026 ? near : total;
      s.set(multiply(around(rotate(angle - was), c.x, c.y), m0));
      s.angle = angle;
      act.text = `${Math.round(((angle * 180 / Math.PI) % 360 + 540) % 360 - 180)}°`;
      return;
    }
    const [hx, hy] = act.at, { box: b, base } = s, corner = hx !== 0.5 && hy !== 0.5;
    if (corner && (e.ctrlKey || e.metaKey) && s.layer.kind === 'pixels') {
      const all = corners(b, multiply(m0, base)), i = HANDLES.findIndex(h => h === act.at) / 2;
      all[i] = { x: all[i].x + p.x - from.x, y: all[i].y + p.y - from.y };
      const made = fromCorners(b, all);
      if (made) { s.set(multiply(made, inverse(base))); }
      act.text = '';
      return;
    }
    // everything in the coordinates of the box: there its sides are upright however it is turned
    const full = multiply(m0, base), q = apply(inverse(full), p.x, p.y), start = apply(inverse(full), from.x, from.y), h = { x: b.x + b.w * hx, y: b.y + b.h * hy };
    const a = e.altKey ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: b.x + b.w * (1 - hx), y: b.y + b.h * (1 - hy) };
    let sx = hx === 0.5 ? 1 : (h.x + q.x - start.x - a.x) / (h.x - a.x), sy = hy === 0.5 ? 1 : (h.y + q.y - start.y - a.y) / (h.y - a.y);
    if (corner && (s.layer.kind === 'shape') === e.shiftKey) { const both = Math.abs(sx) * b.w > Math.abs(sy) * b.h ? Math.abs(sx) : Math.abs(sy); sx = both * (Math.sign(sx) || 1); sy = both * (Math.sign(sy) || 1); }
    const least = (v, side) => (Math.abs(v * side) < 0.5 ? 0.5 / side * (Math.sign(v) || 1) : v);
    const unit = c => Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y), stands = corners(b, full), across = unit(stands), down = unit([stands[0], stands[3]]);
    sx = least(sx, across); sy = least(sy, down);
    // upright boxes land on whole pixels
    if (full[1] === 0 && full[3] === 0 && isAffine(full)) { if (hx !== 0.5) { sx = Math.max(1, Math.round(Math.abs(sx) * across)) / across * Math.sign(sx); } if (hy !== 0.5) { sy = Math.max(1, Math.round(Math.abs(sy) * down)) / down * Math.sign(sy); } }
    s.set(multiply(full, around(scale(sx, sy), a.x, a.y), inverse(base)));
    act.text = `${Math.round(Math.abs(sx) * across)} × ${Math.round(Math.abs(sy) * down)}`;
  }

  /** The topmost layer with a pixel here. */
  function layerAt(p) {
    const { doc, engine } = app;
    for (const layer of [...doc.layers].reverse()) {
      if (['adjust', 'group', 'fill'].includes(layer.kind) || !d.isShown(doc, layer) || !layer.tiles.size) { continue; }
      const c = engine.pixel(p.x, p.y, [{ ...layer, opacity: 1, blend: 'normal', parent: null }]);
      if (c && c[3] > 20) { return layer; }
    }
    return null;
  }

  return {
    cursor(e, p) { if (act) { return act.cursor; } const h = hit(p); return !h ? 'move' : h.kind === 'turn' ? 'turn' : h.kind === 'scale' ? cursor(h.i) : 'move'; },
    down(e, p) {
      if (e.button !== 0) { return false; }
      const h = hit(p) || { kind: 'move' };
      act = { ...h, from: p, cursor: h.kind === 'move' ? 'move' : h.kind === 'turn' ? 'turn' : cursor(h.i), matrix: IDENTITY, moved: false };
      return true;
    },
    move(e, points) {
      const p = points.at(-1);
      if (!act.moved) {
        if (Math.hypot(p.x - act.from.x, p.y - act.from.y) * app.engine.view.z < 3 * overlay.ratio) { return; }
        const session = app.session instanceof Transform ? app.session : lift(app);
        if (!session) { act = null; return false; }
        Object.assign(act, { moved: true, matrix: session.matrix, middle: session.middle, angle: session.angle || 0 });
      }
      act.point = p;
      drag(e, p);
      redraw();
      return true;
    },
    up() {
      const { moved, kind, from } = act;
      act = null; guides = [];
      if (!moved && kind === 'move') {
        app.settle();
        const layer = layerAt(from);
        if (layer) { app.activate(layer.id); }
      } else if (moved && isShift(app.session.matrix)) { app.settle(); }
      app.emit('session');
    },
    cancel() { act = null; guides = []; app.cancel(); redraw(); },
    // a double click on a text writes into it
    double(e, p) { const layer = layerAt(p); if (layer?.kind === 'text') { app.activate(layer.id); app.emit('write', { layer, p }); } else if (app.session) { app.apply(); } },
    paint(o) {
      const b = box();
      if (!b) { return; }
      for (const g of guides) { o.line(g, { colour: o.accent }); }
      o.line(b.corners, { close: true, colour: o.accent });
      if (act?.moved && act.kind === 'move') { o.label(act.text, act.point); return; }
      const turner = turnerAt(b);
      o.line([handleAt(b, [0.5, 0]), turner], { colour: o.accent });
      o.handle(turner, { round: true, size: 11 });
      const c = b.corners.map(q => o.at(q)), wide = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) / o.ratio, high = Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y) / o.ratio;
      HANDLES.forEach((h, i) => { if (i % 2 === 0 || (i % 4 === 1 ? wide : high) > 48) { o.handle(handleAt(b, h)); } });
      if (act?.text) { o.label(act.text, act.point); }
    }
  };
}
