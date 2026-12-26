/* The selection: rectangle, ellipse, lasso and the wand that takes a colour. Shift adds, Alt subtracts, both keep what lies in both; Shift pressed while drawing makes the sides equal.
   A click without drawing takes the selection away, and inside a selection the pointer moves its line (not the pixels). */
import { flood } from '../../core/io.js';
import { combine, ellipse, polygon, rectangle, valueAt } from '../../core/mask.js';
import { move } from '../../core/matrix.js';
import { intersect } from '../../core/tiles.js';
import { choose } from '../edit.js';
import { t } from '../texts.js';

export const opOf = (e, chosen) => (e.shiftKey && e.altKey ? 'intersect' : e.shiftKey ? 'add' : e.altKey ? 'subtract' : chosen);

export function select(app, state, { redraw }) {
  let act = null;
  const set = app.tools.select, { engine } = app;

  /** The rectangle from where somebody started to the pointer, on whole pixels. */
  function box(e, p) {
    let x = p.x - act.from.x, y = p.y - act.from.y;
    if (e.shiftKey && !act.shift) { const side = Math.max(Math.abs(x), Math.abs(y)); x = Math.sign(x || 1) * side; y = Math.sign(y || 1) * side; }
    const a = { x: Math.round(act.from.x), y: Math.round(act.from.y) }, b = { x: Math.round(act.from.x + x), y: Math.round(act.from.y + y) };
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  }

  function take(tiles, op) {
    const { doc } = app;
    let made = combine(doc.selection && doc.selection.tiles ? doc.selection : null, tiles, op, doc.width, doc.height);
    if (set.feather > 0 && made && op === 'replace') { made = engine.feather(doc, made, set.feather); }
    choose(app, made);
  }

  async function wand(p, op) {
    const { doc } = app, x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) { return; }
    await app.work(async () => {
      const tiles = await flood(engine, doc, { x, y, tolerance: Math.round(set.tolerance), connected: set.connected, all: set.all });
      if (app.doc === doc) { take(tiles, op); }
    });
  }

  return {
    cursor(e, p) { return !act && set.op === 'replace' && !e.altKey && !e.shiftKey && inside(p) ? 'move' : 'cross'; },
    down(e, p) {
      if (e.button !== 0) { return false; }
      const op = opOf(e, set.op);
      if (set.form === 'wand') { wand(p, op); return false; }
      act = { from: p, op, shift: e.shiftKey, points: [p], moves: op === 'replace' && inside(p), rect: null };
      return true;
    },
    move(e, points) {
      const p = points.at(-1);
      act.at = p;
      if (act.moves) { act.shiftBy = { x: Math.round(p.x - act.from.x), y: Math.round(p.y - act.from.y) }; engine.shiftSelection(act.shiftBy.x, act.shiftBy.y); return; }
      if (set.form === 'lasso') { act.points.push(...points); } else { act.rect = box(e, p); }
      redraw();
    },
    up() {
      const { doc } = app, { op, rect, points, moves, shiftBy } = act;
      act = null;
      redraw();
      if (moves && shiftBy && (shiftBy.x || shiftBy.y)) {
        engine.shiftSelection(0, 0);
        choose(app, engine.warpSelection(doc, doc.selection, move(shiftBy.x, shiftBy.y)));
        return;
      }
      engine.shiftSelection(0, 0);
      const line = set.form === 'lasso' ? (points.length > 2 && long(points) ? points : null) : rect?.w && rect?.h ? (set.form === 'ellipse' ? ellipse(rect) : rectangle(rect)) : null;
      if (line) { take(polygon(line, doc.width, doc.height), op); } else if (op === 'replace') { choose(app, null, { text: t('Js.Step.Deselect'), icon: 'square-dashed' }); }
    },
    cancel() { act = null; engine.shiftSelection(0, 0); redraw(); },
    paint(o) {
      if (!act || act.moves) { return; }
      if (set.form === 'lasso') { if (act.points.length > 1) { o.line(act.points, { dash: true }); } return; }
      if (!act.rect) { return; }
      o.line(set.form === 'ellipse' ? ellipse(act.rect) : rectangle(act.rect), { close: true, dash: true });
      o.label(`${act.rect.w} × ${act.rect.h}`, act.at);
    }
  };

  function inside(p) {
    const s = app.doc?.selection;
    return !!s && !!intersect(s.bounds, { x: p.x, y: p.y, w: 1e-6, h: 1e-6 }) && valueAt(s.tiles, p.x, p.y) > 127;
  }
  /** More than a click. */
  function long(points) { const z = engine.view.z; return points.some(p => Math.hypot(p.x - points[0].x, p.y - points[0].y) * z > 4); }
}
