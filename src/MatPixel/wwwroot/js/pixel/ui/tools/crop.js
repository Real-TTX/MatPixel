/* Cropping: a frame over the picture that waits for "Apply" (Enter, a double click). Going on with something else changes nothing. */
import { apply, IDENTITY } from '../../core/matrix.js';
import { cropTo } from '../edit.js';

const HANDLES = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]], CURSORS = ['nwse', 'ns', 'nesw', 'ew'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function crop(app, state, { redraw, overlay }) {
  let act = null;

  const ratioOf = () => { const { ratio } = app.tools.crop; if (ratio === 'free') { return 0; } if (ratio === 'keep') { return app.doc.width / app.doc.height; } const [a, b] = ratio.split(':').map(Number); return a / b; };
  /** The largest frame with the chosen sides in the middle of another one. */
  function shaped(r) {
    const want = ratioOf();
    if (!want) { return r; }
    const w = Math.min(r.w, r.h * want), h = w / want;
    return whole({ x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h });
  }
  function whole(r) {
    const x = clamp(Math.round(r.x), 0, app.doc.width - 1), y = clamp(Math.round(r.y), 0, app.doc.height - 1);
    return { x, y, w: clamp(Math.round(r.w), 1, app.doc.width - x), h: clamp(Math.round(r.h), 1, app.doc.height - y) };
  }

  const session = {
    passive: true,
    get ready() { const { frame } = this; return !!frame && !!app.doc && (frame.w !== app.doc.width || frame.h !== app.doc.height); },
    apply() { if (this.ready) { cropTo(app, this.frame); } },
    cancel() { redraw(); },
    leave() { redraw(); }
  };

  /** The frame is there as long as the tool is. */
  function stand() {
    const { doc } = app;
    if (app.tool !== 'crop' || !doc || app.session === session) {
      if (app.session === session && (session.width !== doc?.width || session.height !== doc?.height)) { reset(); }
      return;
    }
    if (app.session) { return; }
    reset();
    app.begin(session);
  }
  function reset() {
    const { doc } = app;
    if (!doc) { return; }
    Object.assign(session, { width: doc.width, height: doc.height, frame: shaped(doc.selection?.bounds || { x: 0, y: 0, w: doc.width, h: doc.height }) });
    redraw();
  }
  let ratio = app.tools.crop.ratio;
  app.on('tool', () => { if (app.tool === 'crop' && ratio !== app.tools.crop.ratio) { ratio = app.tools.crop.ratio; reset(); app.emit('session'); } });
  // a moment later: whoever ends the frame wants to do something first
  app.on('tool document session', () => queueMicrotask(stand));

  const place = ([hx, hy]) => { const { frame: f } = session; return apply(IDENTITY, f.x + f.w * hx, f.y + f.h * hy); };
  function hit(p) {
    const s = overlay.at(p), { frame: f } = session, reach = state.touch ? 22 : 12;
    if (!f) { return null; }
    for (const i of [0, 2, 4, 6, 1, 3, 5, 7]) { if (overlay.near(s, place(HANDLES[i]), reach)) { return { i, at: HANDLES[i] }; } }
    return p.x > f.x && p.y > f.y && p.x < f.x + f.w && p.y < f.y + f.h ? { move: true } : { draw: true };
  }

  function drag(p) {
    const { doc } = app, f = act.frame, want = ratioOf(), dx = p.x - act.from.x, dy = p.y - act.from.y;
    if (act.move) { session.frame = { ...f, x: Math.round(clamp(f.x + dx, 0, doc.width - f.w)), y: Math.round(clamp(f.y + dy, 0, doc.height - f.h)) }; return; }
    const [hx, hy] = act.draw ? [1, 1] : act.at;
    const x = clamp(p.x, 0, doc.width), y = clamp(p.y, 0, doc.height);
    let a = act.draw ? { x: act.from.x, y: act.from.y } : { x: hx === 0 ? f.x + f.w : f.x, y: hy === 0 ? f.y + f.h : f.y };
    let w = hx === 0.5 ? f.w : x - a.x, h = hy === 0.5 ? f.h : y - a.y;
    if (want) {
      // the side that was moved more leads; an edge takes the other side along around its middle
      if (hx === 0.5) { w = Math.abs(h) * want; a = { ...a, x: f.x + f.w / 2 - w / 2 }; } else if (hy === 0.5) { h = Math.abs(w) / want; a = { ...a, y: f.y + f.h / 2 - h / 2 }; } else if (Math.abs(w) / want > Math.abs(h)) { h = Math.abs(w) / want * (Math.sign(h) || 1); } else { w = Math.abs(h) * want * (Math.sign(w) || 1); }
      const room = Math.min(1, w > 0 ? (doc.width - a.x) / w : a.x / -w, h > 0 ? (doc.height - a.y) / h : a.y / -h);
      if (Number.isFinite(room) && room > 0) { w *= room; h *= room; }
    }
    session.frame = whole({ x: Math.min(a.x, a.x + w), y: Math.min(a.y, a.y + h), w: Math.abs(w), h: Math.abs(h) });
  }

  return {
    cursor(e, p) { const h = act || hit(p); return !h || h.draw ? 'cross' : h.move ? 'move' : `${CURSORS[h.i % 4]}-resize`; },
    down(e, p) { if (e.button !== 0 || app.session !== session) { return false; } act = { ...hit(p), from: { x: clamp(p.x, 0, app.doc.width), y: clamp(p.y, 0, app.doc.height) }, frame: session.frame }; return true; },
    move(e, points) { act.at2 = points.at(-1); drag(act.at2); act.changed = true; redraw(); return true; },
    up() { const { changed, draw, frame } = act; act = null; if (draw && session.frame.w < 3 && session.frame.h < 3) { session.frame = frame; } if (changed) { app.emit('session'); } redraw(); },
    cancel() { if (act) { session.frame = act.frame; } act = null; redraw(); },
    double() { app.apply(); },
    paint(o) {
      const { frame: f } = session, { ctx } = o;
      if (app.session !== session || !f) { return; }
      const a = o.at(f), b = o.at({ x: f.x + f.w, y: f.y + f.h }), dark = new Path2D();
      dark.rect(0, 0, o.node.width, o.node.height); dark.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.fillStyle = 'rgb(0 0 0 / 55%)'; ctx.fill(dark, 'evenodd');
      if (act) {
        ctx.strokeStyle = 'rgb(255 255 255 / 45%)'; ctx.lineWidth = o.ratio;
        ctx.beginPath();
        for (const third of [1 / 3, 2 / 3]) { const x = a.x + (b.x - a.x) * third, y = a.y + (b.y - a.y) * third; ctx.moveTo(x, a.y); ctx.lineTo(x, b.y); ctx.moveTo(a.x, y); ctx.lineTo(b.x, y); }
        ctx.stroke();
      }
      o.line([[0, 0], [1, 0], [1, 1], [0, 1]].map(place), { close: true });
      for (const h of HANDLES) { o.handle(place(h)); }
      if (act?.at2) { o.label(`${f.w} × ${f.h}`, act.at2); }
    }
  };
}
