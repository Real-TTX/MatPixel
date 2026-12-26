/* The card at the right edge of the picture with the values of an adjustment, of the effects of a layer or of a filter. It leaves the picture free to look at, can be moved by its head
   and is a sheet at the bottom on phones. An adjustment and the effects change the layer at once; a filter waits for "Apply". */
import { el, icon, slider } from './dom.js';
import { t } from './texts.js';
import * as d from '../core/document.js';
import { ADJUSTMENTS, cleanCurve, CURVES, curveTable } from '../core/adjust.js';
import { cleanFilter, EFFECT_ORDER, EFFECTS, FILTERS } from '../core/effects.js';
import { ADJUST, fillTiles, paintable, setEffects, setFill, withAdjust, withEffects } from './edit.js';
import { cleanFill } from '../core/layers.js';

const whole = x => String(Math.round(x)), signed = x => (x > 0 ? `+${Math.round(x)}` : x < 0 ? `−${Math.abs(Math.round(x))}` : '0'), degrees = x => `${signed(x)}°`, percent = x => `${Math.round(x)} %`, pixels = x => `${Math.round(x)} px`;
const LOOK = {
  brightness: ['Js.Adjust.Brightness', signed], contrast: ['Js.Adjust.Contrast', signed], black: ['Js.Adjust.Black', whole], gamma: ['Js.Adjust.Gamma', x => x.toFixed(2)], white: ['Js.Adjust.White', whole], from: ['Js.Adjust.From', whole], to: ['Js.Adjust.To', whole],
  hue: ['Js.Adjust.Hue', degrees], saturation: ['Js.Adjust.Saturation', signed], lightness: ['Js.Adjust.Lightness', signed], red: ['Js.Adjust.Red', percent], green: ['Js.Adjust.Green', percent], blue: ['Js.Adjust.Blue', percent],
  x: ['Js.Effect.X', pixels], y: ['Js.Effect.Y', pixels], blur: ['Js.Effect.Blur', pixels], opacity: ['Js.Brush.Opacity', x => percent(x * 100)], size: ['Js.Effect.Size', pixels], width: ['Js.Effect.Width', pixels],
  radius: ['Js.Filter.Radius', pixels], amount: ['Js.Filter.Amount', percent]
};
const FINE = { gamma: 0.01, opacity: 0.01 };
const EFFECT = { shadow: 'Js.Effect.Shadow', glow: 'Js.Effect.Glow', outline: 'Js.Effect.Outline' };
const FILTER = { blur: ['Js.Filter.Blur', 'droplet'], sharpen: ['Js.Filter.Sharpen', 'triangle'], pixels: ['Js.Filter.Pixels', 'grid'], noise: ['Js.Filter.Noise', 'noise'] };

/** A slider for a value with its limits [start, least, most]. */
const valueSlider = (name, [, min, max], input, change) => slider({ label: t(LOOK[name][0]), min, max, step: FINE[name] || 1, format: LOOK[name][1], input, change });

let card = null;      // { app, node, kind, id, show, stop }

export function startCards(app, stage) {
  card = { app, stage, open: null };
  const check = () => {
    const now = card.open;
    if (!now) { return; }
    const layer = app.layer;
    if (now.kind === 'filter') { if (app.session !== now.session) { close(); } return; }
    if (now.kind === 'adjust' && layer?.kind === 'adjust') { if (layer.id !== now.id) { openAdjust(app); } else { now.show(); } return; }
    if ((now.kind === 'effects' || (now.kind === 'fill' && layer?.kind === 'fill')) && layer && layer.id === now.id) { now.show(); return; }
    close();
  };
  app.on('document session pictures look', check);
}

export function close() {
  const now = card.open;
  if (!now) { return; }
  card.open = null;
  now.node.remove();
  card.app.emit('card-moved');
}

/** Puts a card up; it keeps the place somebody gave it. */
let place = null;
function open(kind, title, mark, body, rest = {}, foot = []) {
  close();
  const node = el('section.mp-card', { role: 'group', 'aria-label': title }, el('header.mp-card__head', {}, icon(mark), el('h2', {}, title), el('button.mp-btn', { 'aria-label': t('Js.Dialog.Close'), title: t('Js.Dialog.Close'), onclick: () => { if (kind === 'filter') { card.app.cancel(); } else { close(); } } }, icon('x'))), el('div.mp-card__body', {}, body), foot.length > 0 && el('footer.mp-card__foot', {}, foot));
  const move = (x, y) => {
    const r = card.stage.getBoundingClientRect();
    place = { x: Math.max(8, Math.min(r.width - node.offsetWidth - 8, x)), y: Math.max(8, Math.min(r.height - 60, y)) };
    node.style.setProperty('left', `${place.x}px`); node.style.setProperty('top', `${place.y}px`); node.style.setProperty('right', 'auto');
  };
  const head = node.firstChild;
  let from = null;
  head.addEventListener('pointerdown', e => { if (e.target.closest('button') || matchMedia('(max-width: 759px)').matches) { return; } const r = node.getBoundingClientRect(), s = card.stage.getBoundingClientRect(); from = { x: e.clientX - r.left + s.left, y: e.clientY - r.top + s.top }; head.setPointerCapture(e.pointerId); });
  head.addEventListener('pointermove', e => { if (from) { move(e.clientX - from.x, e.clientY - from.y); } });
  for (const end of ['pointerup', 'pointercancel']) { head.addEventListener(end, () => { from = null; }); }
  card.stage.append(node);
  if (place) { move(place.x, place.y); }
  card.open = { kind, node, show() {}, ...rest };
  card.app.emit('card-moved');
  return card.open;
}

// ---- adjustments -------------------------------------------------------------------------------------------------------------------------------

/** The values of the active adjustment layer. */
export function openAdjust(app) {
  const { layer } = app;
  if (layer?.kind !== 'adjust') { return; }
  const { type } = layer.adjust, { id } = layer, step = { text: t(ADJUST[type].text), icon: ADJUST[type].icon };
  const make = values => withAdjust(app.doc, id, { ...app.layer.adjust, ...values });
  const look = values => app.preview(make(values)), keep = values => { app.settle(); app.commit(make(values), step, null, `adjust ${id}`); };
  const parts = [], shows = [];
  if (type === 'curves') { const c = curves(app, look, keep); parts.push(c.node); shows.push(c.show); }
  if (type === 'levels') { const h = histogram(app); parts.push(h.node); shows.push(h.show); }
  for (const [name, limits] of Object.entries(ADJUSTMENTS[type])) {
    const s = valueSlider(name, limits, v => look({ [name]: v }), v => keep({ [name]: v }));
    parts.push(s.node); shows.push(() => s.set(app.layer.adjust[name]));
  }
  const now = open('adjust', t(ADJUST[type].text), ADJUST[type].icon, parts, { id, show: () => { for (const s of shows) { s(); } } },
    [el('button.mat-btn.mat-btn--ghost.mat-btn--sm', { onclick: () => { app.settle(); app.commit(withAdjust(app.doc, id, { type }), step); } }, t('Js.Card.Reset'))]);
  now.show();
}

/** How often every value of 0 to 255 is there below the active layer: [red, green, blue, brightness]. */
async function counts(app) {
  const { doc, engine } = app, layers = doc.layers.slice(0, doc.layers.findIndex(l => l.id === doc.active)).filter(l => d.isShown(doc, l));
  const out = [0, 1, 2, 3].map(() => new Float64Array(256));
  if (!layers.length || engine.gpu.lost) { return out; }
  await engine.prepare(doc);
  const small = await engine.small(doc, layers, 256);
  if (!small) { return out; }
  const { bytes } = small;
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3];
    if (a < 8) { continue; }
    const [r, g, b] = [0, 1, 2].map(c => Math.min(255, Math.round(bytes[i + c] * 255 / a)));
    out[0][r]++; out[1][g]++; out[2][b]++; out[3][Math.round(r * 0.299 + g * 0.587 + b * 0.114)]++;
  }
  return out;
}

const SIZE = 256, ROOM = 9;      // ROOM: around the curve, for the points at its edges
function sheet(height, room = 0) {
  const ratio = Math.min(3, Math.max(1, devicePixelRatio || 1)), canvas = el('canvas', { width: SIZE * ratio, height: height * ratio }), ctx = canvas.getContext('2d');
  const k = (SIZE - 2 * room) / SIZE * ratio;
  ctx.setTransform(k, 0, 0, k, room * ratio, room * ratio);
  return { canvas, ctx };
}
const colourOf = (node, name) => getComputedStyle(node).getPropertyValue(name).trim();

function drawCounts(ctx, count, height, colour) {
  const most = Math.max(1, ...[...count].sort((a, b) => b - a).slice(2, 6));
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(0, height);
  for (let v = 0; v < 256; v++) { ctx.lineTo(v, height - Math.min(1, Math.sqrt(count[v] / most)) * height); }
  ctx.lineTo(256, height); ctx.fill();
}

function histogram(app) {
  const { canvas, ctx } = sheet(72);
  canvas.className = 'mp-histogram'; canvas.setAttribute('aria-hidden', 'true');
  let count = null;
  const draw = () => {
    const { black, white, gamma } = app.layer.adjust, mid = black + (white - black) * 0.5 ** gamma;
    ctx.clearRect(0, 0, SIZE, 72);
    if (count) { drawCounts(ctx, count[3], 72, colourOf(canvas, '--mat-text-faint')); }
    ctx.fillStyle = colourOf(canvas, '--mat-app-accent');
    for (const x of [black, mid, white]) { ctx.fillRect(Math.min(SIZE - 1.5, x), 0, 1.5, 72); }
  };
  counts(app).then(c => { count = c; if (app.layer?.adjust?.type === 'levels') { draw(); } });
  return { node: canvas, show: draw };
}

function curves(app, look, keep) {
  const CHANNEL = { all: ['Js.Curve.All', '--mat-text'], red: ['Js.Adjust.Red', '--mp-red'], green: ['Js.Adjust.Green', '--mp-green'], blue: ['Js.Adjust.Blue', '--mp-blue'] };
  const { canvas, ctx } = sheet(SIZE, ROOM);
  canvas.className = 'mp-curve'; canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', t('Js.Curve.Label'));
  let channel = 'all', count = null, points = null, held = -1, chosen = -1;
  const tabs = CURVES.map(name => el('button.mat-seg__btn', { 'data-value': name, onclick: () => { channel = name; chosen = -1; show(); } }, t(CHANNEL[name][0])));
  const now = () => points || app.layer.adjust[channel];

  function draw() {
    ctx.clearRect(-20, -20, SIZE + 40, SIZE + 40);
    if (count) { ctx.globalAlpha = 0.35; drawCounts(ctx, count[{ red: 0, green: 1, blue: 2, all: 3 }[channel]], SIZE, colourOf(canvas, '--mat-text-faint')); ctx.globalAlpha = 1; }
    ctx.strokeStyle = colourOf(canvas, '--mat-border'); ctx.lineWidth = 1;
    ctx.beginPath(); for (const v of [64, 128, 192]) { ctx.moveTo(v, 0); ctx.lineTo(v, SIZE); ctx.moveTo(0, v); ctx.lineTo(SIZE, v); } ctx.moveTo(0, SIZE); ctx.lineTo(SIZE, 0); ctx.stroke();
    const table = curveTable(now());
    ctx.strokeStyle = colourOf(canvas, CHANNEL[channel][1]); ctx.lineWidth = 2;
    ctx.beginPath(); table.forEach((y, x) => ctx.lineTo(x + 0.5, 255.5 - y)); ctx.stroke();
    now().forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x + 0.5, 255.5 - y, 5, 0, Math.PI * 2); ctx.fillStyle = i === chosen ? colourOf(canvas, '--mat-app-accent') : '#fff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgb(0 0 0 / 65%)'; ctx.stroke(); });
  }
  const show = () => { points = null; held = -1; tabs.forEach(b => { b.classList.toggle('is-active', b.dataset.value === channel); b.setAttribute('aria-pressed', String(b.dataset.value === channel)); }); draw(); };

  const at = e => { const r = canvas.getBoundingClientRect(); const inner = (v, side) => (v / side * SIZE - ROOM) / (SIZE - 2 * ROOM) * 255; return { x: inner(e.clientX - r.left, r.width), y: 255 - inner(e.clientY - r.top, r.height), out: e.clientX < r.left - 24 || e.clientX > r.right + 24 || e.clientY < r.top - 24 || e.clientY > r.bottom + 24 }; };
  const nearest = p => { const list = now(); let best = -1, far = 14; list.forEach(([x, y], i) => { const l = Math.hypot(x - p.x, y - p.y); if (l < far) { far = l; best = i; } }); return best; };
  const limit = (list, i, x) => Math.max(i ? list[i - 1][0] + 1 : 0, Math.min(i < list.length - 1 ? list[i + 1][0] - 1 : 255, Math.round(x)));
  const byte = v => Math.max(0, Math.min(255, Math.round(v)));
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const p = at(e), list = now().map(q => q.slice());
    let i = nearest(p);
    if (e.button === 2) { if (i >= 0 && list.length > 2) { list.splice(i, 1); chosen = -1; keep({ [channel]: list }); } return; }
    if (i < 0) { if (list.length >= 16) { return; } i = list.findIndex(q => q[0] > p.x); if (i < 0) { i = list.length; } list.splice(i, 0, [byte(p.x), byte(p.y)]); }
    points = list; held = chosen = i;
    look({ [channel]: cleanCurve(points) }); draw();
  });
  canvas.addEventListener('pointermove', e => {
    if (held < 0) { return; }
    const p = at(e), list = points.map(q => q.slice());
    list[held] = [limit(list, held, p.x), byte(p.y)];
    points = list;
    // pulled out of the field the point goes
    const left = p.out && list.length > 2 ? list.filter((q, i) => i !== held) : list;
    canvas.classList.toggle('is-leaving', left !== list);
    look({ [channel]: cleanCurve(left) }); draw();
  });
  const end = keeps => e => {
    if (held < 0) { return; }
    const left = at(e).out && points.length > 2 ? points.filter((q, i) => i !== held) : points;
    if (left !== points) { chosen = -1; }
    held = -1; points = null;
    canvas.classList.remove('is-leaving');
    if (keeps) { keep({ [channel]: cleanCurve(left) }); } else { app.preview(app.doc); }
    draw();
  };
  canvas.addEventListener('pointerup', end(true)); canvas.addEventListener('pointercancel', end(false));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('keydown', e => {
    const list = now().map(q => q.slice()), by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.key === 'Tab' && !e.shiftKey && chosen < list.length - 1) { chosen++; } else if (by && chosen >= 0) { const s = e.shiftKey ? 10 : 1; list[chosen] = [limit(list, chosen, list[chosen][0] + by[0] * s), byte(list[chosen][1] + by[1] * s)]; keep({ [channel]: list }); } else if ((e.key === 'Delete' || e.key === 'Backspace') && chosen >= 0 && list.length > 2) { list.splice(chosen, 1); chosen = -1; keep({ [channel]: list }); } else { return; }
    e.preventDefault(); e.stopPropagation();
    draw();
  });
  counts(app).then(c => { count = c; if (canvas.isConnected) { draw(); } });
  return { node: el('div.mp-curves', {}, el('div.mat-seg.mp-tabs', { role: 'group', 'aria-label': t('Js.Curve.Channel') }, tabs), canvas), show };
}

// ---- the effects of a layer ------------------------------------------------------------------------------------------------------------------------------

export function openEffects(app) {
  const { id } = app.layer;
  const start = type => ({ type, ...Object.fromEntries(Object.entries(EFFECTS[type]).map(([name, [value]]) => [name, value])), colour: { shadow: '#000000', glow: '#ffffff', outline: '#ffffff' }[type] });
  const of = type => app.layer.effects.find(e => e.type === type);
  const others = (type, next) => [...app.layer.effects.filter(e => e.type !== type), ...(next ? [next] : [])];
  let shownLook = null;
  /** While a slider moves: only the part on the screen. */
  const look = (type, values) => { const next = app.engine.look(withEffects(app.doc, id, others(type, { ...of(type), ...values })), id), old = shownLook; shownLook = next; app.preview(next.doc); old?.drop(); };
  const keep = (type, next) => { app.settle(); setEffects(app, others(type, next), `effects ${id} ${type}`); shownLook?.drop(); shownLook = null; };
  const parts = EFFECT_ORDER.map(type => {
    const kept = { value: null }, box = el('input', { type: 'checkbox', role: 'switch', onchange: () => { if (!box.checked) { kept.value = of(type); } keep(type, box.checked ? kept.value || start(type) : null); } });
    const colour = el('input.mp-colour-field', { type: 'color', 'aria-label': t('Js.Effect.Colour'), oninput: () => look(type, { colour: colour.value }), onchange: () => keep(type, { ...of(type), colour: colour.value }) });
    const sliders = Object.entries(EFFECTS[type]).map(([name, limits]) => [name, valueSlider(name, limits, v => look(type, { [name]: v }), v => keep(type, { ...of(type), [name]: v }))]);
    const inside = el('div.mp-effect__values', {}, sliders.map(([, s]) => s.node));
    return {
      node: el('section.mp-effect', {}, el('div.mp-effect__head', {}, el('label.mat-switch', {}, box, el('span.mat-switch__track'), el('span', {}, t(EFFECT[type]))), colour), inside),
      show() { const e = of(type); box.checked = !!e; inside.hidden = colour.hidden = !e; if (e) { for (const [name, s] of sliders) { s.set(e[name]); } colour.value = e.colour; } }
    };
  });
  const now = open('effects', t('Js.Cmd.Effects'), 'sparkles', parts.map(p => p.node), { id, show: () => { for (const p of parts) { p.show(); } } });
  now.show();
}

// ---- the filling of a layer ----------------------------------------------------------------------------------------------------------------------------------

export function openFill(app) {
  const { layer, doc } = app;
  if (layer?.kind !== 'fill') { return; }
  const { id } = layer, fill = () => app.layer.fill, KINDS = [['colour', 'Js.Fill.colour'], ['linear', 'Js.Gradient.linear'], ['radial', 'Js.Gradient.radial']];
  /** A line through the middle of the picture in a direction; of a circle its radius. */
  const lineAt = (kind, degrees) => {
    const a = degrees * Math.PI / 180, x = Math.cos(a), y = Math.sin(a), { width: w, height: h } = doc, half = kind === 'radial' ? Math.hypot(w, h) / 2 : (Math.abs(x) * w + Math.abs(y) * h) / 2;
    return kind === 'radial' ? [w / 2, h / 2, w / 2 + half * x, h / 2 + half * y] : [w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half];
  };
  const angleOf = ({ line }) => Math.round((Math.atan2(line[3] - line[1], line[2] - line[0]) * 180 / Math.PI + 360) % 360);
  const look = values => { const next = cleanFill({ ...fill(), ...values }); app.preview(d.replaceLayer(app.doc, { ...app.layer, fill: next, tiles: fillTiles(app.engine, next, app.doc) })); };
  const keep = values => { app.settle(); setFill(app, values, `fill ${id}`); };
  const tabs = KINDS.map(([value, text]) => el('button.mat-seg__btn', { 'data-value': value, onclick: () => keep(value === 'colour' ? { kind: value } : { ...(fill().kind === 'colour' && { b: '#ffffff', from: 1, to: 1, line: lineAt(value, 90) }), kind: value }) }, t(text)));
  const colour = (name, text) => { const input = el('input.mp-colour-field', { type: 'color', oninput: () => look({ [name]: input.value }), onchange: () => keep({ [name]: input.value }) }), node = el('label.mp-colour-row', {}, el('span', {}, text), input); return { node, input }; };
  const a = colour('a', t('Js.Effect.Colour')), b = colour('b', t('Js.Fill.Second')), angle = slider({ label: t('Js.Fill.Angle'), min: 0, max: 360, format: x => `${Math.round(x)}°`, input: x => look({ line: lineAt(fill().kind, x) }), change: x => keep({ line: lineAt(fill().kind, x) }) });
  const now = open('fill', t('Js.Layer.Fill'), 'fill', [el('div.mat-seg.mp-tabs', { role: 'group', 'aria-label': t('Js.Layer.Fill') }, tabs), a.node, b.node, angle.node], { id, show() {
    const f = fill();
    for (const x of tabs) { x.classList.toggle('is-active', x.dataset.value === f.kind); x.setAttribute('aria-pressed', String(x.dataset.value === f.kind)); }
    a.input.value = f.a; b.node.hidden = f.kind === 'colour'; angle.node.hidden = f.kind !== 'linear';
    if (f.b) { b.input.value = f.b; angle.set(angleOf(f)); }
  } });
  now.show();
}

// ---- filters ---------------------------------------------------------------------------------------------------------------------------------------------------

export function openFilter(app, type) {
  if (!paintable(app, { mask: false })) { return; }
  const { doc, engine } = app, values = cleanFilter({ type }), [text, mark] = FILTER[type];
  let seen = null, raf = 0, over = false;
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
  const end = () => { over = true; cancelAnimationFrame(raf); close(); };
  const session = {
    filter: type,
    apply() { end(); const done = engine.filter(doc, values); app.commit(done.doc, { text: t(text), icon: mark }); seen?.drop(); },
    cancel() { end(); engine.show(app.doc); seen?.drop(); },
    leave() { this.cancel(); }
  };
  app.begin(session);
  const parts = Object.entries(FILTERS[type]).filter(([name]) => name !== 'mono').map(([name, limits]) => { const s = valueSlider(name, limits, v => { values[name] = v; look(); }); s.set(values[name]); return s.node; });
  if (type === 'noise') { const box = el('input', { type: 'checkbox', checked: values.mono === 1, onchange: () => { values.mono = box.checked ? 1 : 0; look(); } }); parts.push(el('label.mp-check', {}, box, el('span', {}, t('Js.Filter.Mono')))); }
  open('filter', t(text), mark, parts, { session }, [el('button.mat-btn.mat-btn--primary.mat-btn--sm', { onclick: () => app.apply() }, t('Js.Cmd.Apply')), el('button.mat-btn.mat-btn--ghost.mat-btn--sm', { onclick: () => app.cancel() }, t('Js.Dialog.Cancel'))]);
  let view = engine.view;
  app.on('view', () => { if (!over && engine.view !== view) { view = engine.view; look(); } });
  look();
}
