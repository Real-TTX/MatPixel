/* The pointer on the canvas: strokes, picking a colour, moving and zooming the picture, the ring that shows the size of the brush.
   Mouse: left paints (right with the back colour), middle or Space moves, Alt picks, Shift draws a straight line from the last point, the wheel moves and zooms with Ctrl.
   Pen: paints, its pressure changes the size. Fingers: one paints (it moves once a pen was used), two move and zoom. */
import { el } from './dom.js';
import { t } from './texts.js';
import { toHex } from '../core/color.js';
import * as v from '../core/view.js';
import { isTyping } from './keys.js';

const RING_LEAST = 5;   // CSS pixels: a smaller brush shows a cross instead of a ring

export function startPointer(app, canvas, state) {
  const { engine } = app;
  const ring = el('div.mp-ring', { hidden: true }), sample = el('div.mp-sample', { hidden: true });
  canvas.after(ring, sample);
  const fingers = new Map();
  let act = null;       // { kind, id, … }
  let space = false, penSeen = false, last = null, over = null;

  const place = e => { const r = canvas.getBoundingClientRect(), z = canvas.width / r.width; return { x: (e.clientX - r.left) * z, y: (e.clientY - r.top) * z }; };
  const point = e => { const p = place(e); const q = v.toPicture(engine.view, p.x, p.y); return e.pointerType === 'pen' ? { ...q, pressure: e.pressure } : q; };
  const painting = () => app.tool === 'brush' || app.tool === 'eraser';

  // ---- what is under the pointer -------------------------------------------------------------------------------------------

  function show(e = over) {
    over = e;
    const paints = e && app.doc && painting() && !space && !e.altKey && act?.kind !== 'pan' && act?.kind !== 'pinch' && e.pointerType !== 'touch';
    const css = paints ? app.settings.size * engine.view.z * canvas.clientWidth / canvas.width : 0;
    ring.hidden = css < RING_LEAST;
    if (!ring.hidden) {
      const r = canvas.getBoundingClientRect();
      ring.style.setProperty('width', `${css}px`); ring.style.setProperty('height', `${css}px`);
      ring.style.setProperty('transform', `translate(${e.clientX - r.left - css / 2}px, ${e.clientY - r.top - css / 2}px)`);
    }
    canvas.dataset.cursor = !app.doc ? 'none' : act?.kind === 'pan' ? 'grabbing' : space || app.tool === 'hand' ? 'grab' : paints && !ring.hidden ? 'ring' : 'cross';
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

  // ---- strokes ----------------------------------------------------------------------------------------------------------------

  function beginStroke(e) {
    const { layer } = app;
    if (!layer.visible) { window.MatUi.toast(t('Js.Paint.Hidden', layer.name), { tone: 'warning' }); return; }
    if (engine.doc !== app.doc) { return; }
    const erase = app.tool === 'eraser', { size, hardness, opacity } = app.settings;
    const { r, g, b } = e.button === 2 ? app.back : app.fore, p = point(e);
    const brush = { erase, colour: [r / 255, g / 255, b / 255], size, hardness, opacity, pressure: e.pointerType === 'pen' };
    act = { kind: 'stroke', id: e.pointerId, erase };
    if (e.shiftKey && last && last.picture === app.picture) { engine.beginStroke(brush, last); engine.moveStroke([p]); } else { engine.beginStroke(brush, p); }
    last = { x: p.x, y: p.y, picture: app.picture };
    state.veil?.(e, size * engine.view.z * canvas.clientWidth / canvas.width / 2);
  }

  function moveStroke(e) {
    const events = e.getCoalescedEvents?.() || [];
    const points = (events.length ? events : [e]).map(point);
    engine.moveStroke(points);
    const p = points.at(-1);
    last = { x: p.x, y: p.y, picture: app.picture };
    state.veil?.(e, app.settings.size * engine.view.z * canvas.clientWidth / canvas.width / 2);
  }

  function endStroke() {
    const { erase } = act, done = engine.endStroke();
    if (done) { app.commit(done.doc, erase ? { text: t('Js.Tool.Eraser'), icon: 'eraser' } : { text: t('Js.Tool.Brush'), icon: 'brush' }, done.rect); }
  }

  // ---- two fingers --------------------------------------------------------------------------------------------------------------

  function pinch() {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function stop(cancelled) {
    if (act?.kind === 'stroke') { if (cancelled) { engine.cancelStroke(); } else { endStroke(); } }
    if (act?.kind === 'pick') { sample.hidden = true; }
    act = null;
    state.veil?.(null);
    show();
  }

  canvas.addEventListener('pointerdown', e => {
    state.pointer = true;
    canvas.focus({ preventScroll: true });
    if (!app.doc) { return; }
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    if (e.pointerType === 'pen') { penSeen = true; }
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, place(e));
      if (fingers.size === 2) { if (act) { stop(true); } act = { kind: 'pinch', ...pinch() }; return; }
      if (fingers.size > 2) { return; }
    }
    if (act) { return; }
    const moves = e.button === 1 || space || app.tool === 'hand' || (e.pointerType === 'touch' && penSeen);
    if (moves) { act = { kind: 'pan', id: e.pointerId, ...place(e) }; } else if (e.button === 0 || e.button === 2) {
      if (app.tool === 'pipette' || e.altKey) { act = { kind: 'pick', id: e.pointerId, back: e.button === 2 }; pick(e); } else { beginStroke(e); }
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
      if (act.kind === 'stroke') { moveStroke(e); }
      if (act.kind === 'pick') { pick(e); }
      if (act.kind === 'pan') { const p = place(e); app.setView(v.panBy(engine.view, p.x - act.x, p.y - act.y)); act.x = p.x; act.y = p.y; }
    }
    show(e);
  });

  const up = cancelled => e => {
    fingers.delete(e.pointerId);
    // the finger that stays after two of them does not start to paint
    if (act?.kind === 'pinch') { if (!fingers.size) { stop(false); } return; }
    if (act && act.id === e.pointerId) { stop(cancelled); }
  };
  canvas.addEventListener('pointerup', up(false));
  canvas.addEventListener('pointercancel', up(true));
  canvas.addEventListener('pointerleave', () => { over = null; ring.hidden = true; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('wheel', e => {
    if (!app.doc || act?.kind === 'stroke') { return; }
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

  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && !isTyping(e.target) && !document.querySelector('dialog[open], .mp-menu') && !e.target.closest('button, a')) { e.preventDefault(); space = true; show(); }
    if (e.key === 'Alt' && over) { show({ ...pickOf(over), altKey: true }); }
    if (e.key === 'Escape' && act?.kind === 'stroke') { stop(true); }
  });
  document.addEventListener('keyup', e => {
    if (e.code === 'Space') { space = false; show(); }
    // Alt alone would move the focus to the menu of the browser
    if (e.key === 'Alt' && over) { e.preventDefault(); show({ ...pickOf(over), altKey: false }); }
  });
  window.addEventListener('blur', () => { space = false; if (act) { fingers.clear(); stop(false); } });
  app.on('tool view document', () => show());
  show();
}

const pickOf = e => ({ clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
