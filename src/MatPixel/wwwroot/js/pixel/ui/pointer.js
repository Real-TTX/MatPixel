/* The pointer on the canvas: moving and zooming the picture, picking a colour, the ring that shows the size of the brush. What else happens is up to the tool (tools/index.js).
   Mouse: left and right belong to the tool, middle or Space moves, Alt picks (with the brushes), the wheel moves and zooms with Ctrl.
   Pen: like the mouse, with its pressure, and the other end of it wipes out. A browser that takes it for a mouse (WebKit on a Mac) gets the pressure from the app around the editor (app.pen,
   docs/HOST.md, "A pen on a Mac"). Fingers: one is for the tool (it moves once a pen was used), two move and zoom. */
import { el } from './dom.js';
import { toHex } from '../core/color.js';
import * as v from '../core/view.js';
import { isTyping } from './keys.js';
import { isAsking } from './dialog.js';

const RING_LEAST = 5;   // CSS pixels: a smaller brush shows a cross instead of a ring

export function startPointer(app, canvas, state, tools) {
  const { engine } = app;
  const ring = el('div.mp-ring', { hidden: true }), sample = el('div.mp-sample', { hidden: true });
  canvas.after(ring, sample);
  const fingers = new Map();
  let act = null;       // { kind: 'tool' | 'pan' | 'pick' | 'pinch', id, … }
  let space = false, penSeen = false, over = null;

  const tool = () => tools[app.tool];
  const place = e => { const r = canvas.getBoundingClientRect(), z = canvas.width / r.width; return { x: (e.clientX - r.left) * z, y: (e.clientY - r.top) * z }; };
  const isPen = e => e.pointerType === 'pen' || !!(app.pen && e.pointerType === 'mouse');
  const point = e => { const p = place(e); const q = v.toPicture(engine.view, p.x, p.y); return isPen(e) ? { ...q, pressure: e.pointerType === 'pen' ? e.pressure : app.pen.pressure } : q; };
  /** The points of one event. The app says the pressure once for all of them: it grows from the last one to this. */
  let pressed = 0;
  const points = e => {
    const events = e.getCoalescedEvents?.() || [], all = (events.length ? events : [e]).map(point);
    if (app.pen && e.pointerType === 'mouse') { const from = pressed; pressed = app.pen.pressure; all.forEach((p, i) => { p.pressure = from + (pressed - from) * (i + 1) / all.length; }); }
    return all;
  };
  /** How wide the brush is on the screen, in CSS pixels. */
  const width = () => app.settings.size * engine.view.z * canvas.clientWidth / canvas.width;
  function acting(now) { act = now; if (state.acting !== !!now) { state.acting = !!now; app.emit('acting'); } }

  // ---- what is under the pointer -------------------------------------------------------------------------------------------

  function show(e = over) {
    over = e;
    const own = app.doc && !space && act?.kind !== 'pan' && act?.kind !== 'pinch' && act?.kind !== 'pick', now = tool();
    const paints = e && own && now.ring && !now.sourcing && !(e.altKey && !act) && e.pointerType !== 'touch', css = paints ? width() : 0;
    ring.hidden = css < RING_LEAST;
    if (!ring.hidden) {
      const r = canvas.getBoundingClientRect();
      ring.style.setProperty('width', `${css}px`); ring.style.setProperty('height', `${css}px`);
      ring.style.setProperty('transform', `translate(${e.clientX - r.left - css / 2}px, ${e.clientY - r.top - css / 2}px)`);
    }
    canvas.dataset.cursor = !app.doc ? 'none' : act?.kind === 'pan' ? 'grabbing' : space || app.tool === 'hand' ? 'grab' : paints && !ring.hidden ? 'ring'
      : e && own && now.cursor && Number.isFinite(e.clientX) ? now.cursor(e, point(e)) : 'cross';
  }

  function pick(e) {
    const p = point(e), c = engine.pixel(p.x, p.y);
    sample.hidden = !c || !c[3];
    if (sample.hidden) { return; }
    const colour = { r: Math.round(c[0] * 255 / c[3]), g: Math.round(c[1] * 255 / c[3]), b: Math.round(c[2] * 255 / c[3]) };
    const r = canvas.getBoundingClientRect();
    sample.style.setProperty('--mp-colour', toHex(colour));
    sample.style.setProperty('transform', `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px)`);
    app.setColour(act.back ? 'back' : 'fore', colour);
  }

  // ---- two fingers --------------------------------------------------------------------------------------------------------------

  function pinch() {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function stop(cancelled, e = null) {
    const was = act;
    acting(null);
    if (was?.kind === 'tool') { if (cancelled) { was.tool.cancel?.(); } else { was.tool.up?.(e); } }
    if (was?.kind === 'pick') { sample.hidden = true; }
    state.veil?.(null);
    show();
  }

  const veil = e => state.veil?.(e, act?.tool?.ring ? width() / 2 : 12);

  canvas.addEventListener('pointerdown', e => {
    state.pointer = true;
    state.touch = e.pointerType === 'touch';
    delete canvas.dataset.keys;
    canvas.focus({ preventScroll: true });
    if (!app.doc || isAsking()) { return; }
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    if (e.pointerType === 'pen') { penSeen = true; }
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, place(e));
      if (fingers.size === 2) { if (act) { stop(true); } acting({ kind: 'pinch', ...pinch() }); return; }
      if (fingers.size > 2) { return; }
    }
    if (act) { return; }
    pressed = app.pen?.pressure ?? 0;
    // the other end of a pen
    const wipes = (e.button === 5 || (e.button === 0 && isPen(e) && app.pen?.wipes)) && !!app.settings;
    const moves = e.button === 1 || space || app.tool === 'hand' || (e.pointerType === 'touch' && penSeen), now = wipes ? tools.eraser : tool();
    if (wipes && !space && !app.session) { if (now.down(e, point(e)) !== false) { acting({ kind: 'tool', tool: now, id: e.pointerId }); } } else if (moves) { acting({ kind: 'pan', id: e.pointerId, ...place(e) }); } else if (e.button === 0 || e.button === 2) {
      if (app.tool === 'pipette' || (e.altKey && now.picks)) { acting({ kind: 'pick', id: e.pointerId, back: e.button === 2 }); pick(e); } else if (app.session || engine.doc === app.doc) {
        // the tool says no: there is nothing to follow
        if (now.down && now.down(e, point(e)) !== false) { acting({ kind: 'tool', tool: now, id: e.pointerId }); veil(e); }
      }
    }
    show(e);
  });

  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch') { state.pointer = true; }
    if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, place(e)); }
    if (act?.kind === 'pinch') {
      if (fingers.size < 2) { return; }
      const now = pinch(), z = engine.view.z * now.d / act.d;
      app.setView(v.zoomAt(v.panBy(engine.view, now.x - act.x, now.y - act.y), z, now.x, now.y));
      Object.assign(act, now);
    } else if (act && act.id === e.pointerId) {
      if (act.kind === 'tool') {
        if (act.tool.move?.(e, points(e)) === false) { acting(null); } else { veil(e); }
      }
      if (act?.kind === 'pick') { pick(e); }
      if (act?.kind === 'pan') { const p = place(e); app.setView(v.panBy(engine.view, p.x - act.x, p.y - act.y)); act.x = p.x; act.y = p.y; }
    } else if (!act && app.doc) { tool().hover?.(e, point(e)); }
    show(e);
  });

  const up = cancelled => e => {
    fingers.delete(e.pointerId);
    // the finger that stays after two of them does not start to paint
    if (act?.kind === 'pinch') { if (!fingers.size) { stop(false); } return; }
    if (act && act.id === e.pointerId) { stop(cancelled, e); }
  };
  canvas.addEventListener('pointerup', up(false));
  canvas.addEventListener('pointercancel', up(true));
  canvas.addEventListener('pointerleave', () => { over = null; ring.hidden = true; tool().leave?.(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('dblclick', e => { if (app.doc && !act && e.button === 0) { tool().double?.(e, point(e)); } });

  canvas.addEventListener('wheel', e => {
    if (!app.doc || act?.kind === 'tool') { return; }
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? canvas.clientHeight : 1, ratio = canvas.width / canvas.clientWidth;
    if (e.ctrlKey || e.metaKey) {
      // a wheel moves in large steps, two fingers on a touchpad in small ones
      const d = Math.max(-300, Math.min(300, e.deltaY * unit)), p = place(e);
      app.zoom(engine.view.z * Math.exp(-d * (Math.abs(d) < 40 ? 0.01 : 0.002)), p);
    } else {
      const sideways = e.shiftKey && !e.deltaX;
      app.setView(v.panBy(engine.view, -(sideways ? e.deltaY : e.deltaX) * unit * ratio, sideways ? 0 : -e.deltaY * unit * ratio));
    }
    show(e);
  }, { passive: false });

  document.addEventListener('keyup', e => { if (e.key === 'Tab' && document.activeElement === canvas) { canvas.dataset.keys = ''; } });
  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && !isTyping(e.target) && !isAsking() && !document.querySelector('.mp-menu') && !e.target.closest('button, a')) { e.preventDefault(); space = true; show(); }
    if ((e.key === 'Alt' || e.key === 'Shift') && over) { show({ ...pickOf(over), altKey: e.altKey, shiftKey: e.shiftKey }); }
    if (e.key === 'Escape' && act?.kind === 'tool') { e.preventDefault(); stop(true); }
  });
  document.addEventListener('keyup', e => {
    if (e.code === 'Space') { space = false; show(); }
    // Alt alone would move the focus to the menu of the browser
    if (e.key === 'Alt' && over) { e.preventDefault(); }
    if ((e.key === 'Alt' || e.key === 'Shift') && over) { show({ ...pickOf(over), altKey: e.altKey, shiftKey: e.shiftKey }); }
  });
  window.addEventListener('blur', () => { space = false; if (act) { fingers.clear(); stop(false); } });
  app.on('tool view document session', () => show());
  show();
}

const pickOf = e => ({ clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
