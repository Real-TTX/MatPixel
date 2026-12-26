/* Brush, eraser and clone stamp. Shift draws a straight line from the last point. */
import { maskValue, paintable, share } from '../edit.js';
import { t } from '../texts.js';
import { COMMANDS } from '../commands.js';

let last = null;       // where the last stroke ended

function start(app, state, e, p, brush) {
  const doc = paintable(app);
  if (!doc) { return false; }
  // a mask the layer got just now belongs to the stroke
  if (doc !== app.doc) { app.engine.show(doc); }
  const { size, hardness, opacity } = app.settings, all = { size, hardness, opacity, pressure: p.pressure !== undefined, ...brush };
  if (e.shiftKey && last?.picture === app.picture) { app.engine.beginStroke(all, last); app.engine.moveStroke([p]); } else { app.engine.beginStroke(all, p); }
  if (!app.engine.stroke) { return false; }
  last = { x: p.x, y: p.y, picture: app.picture };
  return true;
}

function move(app, points) {
  app.engine.moveStroke(points);
  const p = points.at(-1);
  last = { x: p.x, y: p.y, picture: app.picture };
}

function end(app, tool) {
  const done = app.engine.endStroke();
  if (done) { app.commit(done.doc, { text: done.doc.onMask ? t('Js.Step.Mask') : t(COMMANDS[tool].text), icon: COMMANDS[tool].icon }, done.rect); } else { app.engine.show(app.doc); }
}

const painting = (app, state, tool, brushOf) => ({
  ring: true, picks: true,
  down: (e, p) => start(app, state, e, p, brushOf(e)),
  move: (e, points) => move(app, points),
  up: () => end(app, tool),
  cancel: () => { app.engine.cancelStroke(); app.engine.show(app.doc); }
});

export const brush = (app, state) => painting(app, state, 'brush', e => { const colour = e.button === 2 ? app.back : app.fore; return { erase: false, colour: share(colour), value: maskValue(colour) }; });
export const eraser = (app, state) => painting(app, state, 'eraser', () => ({ erase: true, colour: [0, 0, 0] }));

/** Paints with what is somewhere else in the picture. Alt and a click (or "Set source" and a tap) say where. */
export function clone(app, state, { redraw }) {
  let source = null, offset = null, at = null;      // offset: how far the brush is from what it takes
  const base = painting(app, state, 'clone', () => ({ erase: false, colour: [0, 0, 0], value: maskValue(app.fore), from: app.doc.onMask ? null : { ...offset, all: app.tools.clone.all } }));
  const tool = {
    ...base, picks: false,
    get sourcing() { return !!state.sourcing || !source || source.picture !== app.picture; },
    down(e, p) {
      if (e.altKey || state.sourcing) {
        source = { x: Math.round(p.x), y: Math.round(p.y), picture: app.picture };
        offset = null; state.sourcing = false; app.emit('tool'); redraw();
        return false;
      }
      if (!app.doc.onMask && (!source || source.picture !== app.picture)) { window.MatUi.toast(t('Js.Clone.First'), { tone: 'info' }); state.sourcing = true; app.emit('tool'); return false; }
      if (source && (!offset || !app.tools.clone.aligned)) { offset = { x: Math.round(p.x) - source.x, y: Math.round(p.y) - source.y }; }
      at = p;
      return base.down(e, p);
    },
    move(e, points) { at = points.at(-1); base.move(e, points); redraw(); },
    up() { at = null; base.up(); redraw(); },
    cancel() { at = null; base.cancel(); redraw(); },
    hover(e, p) { if (offset && app.tools.clone.aligned) { tool.above = p; redraw(); } },
    leave() { tool.above = null; redraw(); },
    paint(o) {
      if (!source || source.picture !== app.picture) { return; }
      const on = at || (offset && app.tools.clone.aligned && tool.above), p = on && offset ? { x: on.x - offset.x, y: on.y - offset.y } : source, by = 7 * o.ratio / app.engine.view.z;
      o.line([{ x: p.x - by, y: p.y }, { x: p.x + by, y: p.y }]);
      o.line([{ x: p.x, y: p.y - by }, { x: p.x, y: p.y + by }]);
    }
  };
  return tool;
}

