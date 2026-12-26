/* A form: what a card (values.js) or a dialog (dialogs.js) asks for, as data. The page draws it itself (card.js, dialog.js) or an app around the editor does (native-forms.js, docs/HOST.md, "A form").
   { id, kind, title, icon, fields: [{ kind, key, label, … }], buttons: [{ id, text, look: 'main' | 'danger' | undefined }],
     values: { key: value }, hidden: [keys that have no use now], set(key, value, live), drop(): the hand let go without a value, press(id) of a button }
   Fields: slider, number, choice, toggle as options of a tool (options.js), and switch (a toggle that begins a part), colour, text, note (words that change), hint (words that stay), steps (buttons that set
   something), sizes (the same with a picture of the size), anchor (nine places), keys (a list of shortcuts), histogram, curve. */
import { el, icon, slider } from './dom.js';
import { t } from './texts.js';
import { curveTable } from '../core/adjust.js';
import { written } from '../core/scale.js';

let count = 0;
export function form(spec) {
  spec.id = `f${++count}`;
  spec.buttons ||= [];
  if (!('hidden' in spec)) { spec.hidden = []; }
  spec.drop ||= () => {};
  return spec;
}

/** A name with its field; unit stands behind it. */
export function field(label, input, unit) {
  input.id ||= `mp-field-${++count}`;
  input.classList.add('mat-input');
  return el('div.mat-field', {}, el('label.mat-label', { htmlFor: input.id }, label), unit ? el('div.mat-input-group', {}, input, el('span.mat-input-addon', {}, unit)) : input);
}

const pressed = (buttons, value) => { for (const b of buttons) { b.setAttribute('aria-pressed', String(b.dataset.value === value)); } };
const input = (form, key, props, read, onlyAtTheEnd = false) => el('input', { ...props, ...(!onlyAtTheEnd && { oninput: e => form.set(key, read(e.target), true) }), onchange: e => form.set(key, read(e.target), false) });

/** Every kind of field: (form, field, isCard, counts) → { node, show(value) }. */
const KINDS = {
  slider(form, spec, isCard) {
    const { key, label, min, max, step } = spec;
    if (isCard) {
      const s = slider({ label, min, max, step, format: x => written(spec, x), input: x => form.set(key, x, true), change: x => form.set(key, x, false) });
      return { node: s.node, show: s.set };
    }
    const range = input(form, key, { className: 'mat-range', type: 'range', min, max, step, 'aria-label': label }, i => Number(i.value)), value = el('output');
    return {
      node: el('div.mp-form__range', {}, el('div', {}, el('span.mat-label', {}, label), value), range),
      show(x) { range.value = x; value.textContent = written(spec, x); range.style.setProperty('--mat-range', `${(x - min) / (max - min) * 100}%`); }
    };
  },
  number(form, { key, label, unit, min, max, step }) {
    const box = input(form, key, { type: 'number', min, max, step, inputMode: 'numeric', required: true }, i => Number(i.value));
    return { node: field(label, box, unit), show(x) { if (document.activeElement !== box || Number(box.value) !== x) { box.value = x; } } };
  },
  text(form, { key, label, most = 120, placeholder = '' }) {
    const box = input(form, key, { type: 'text', maxLength: most, placeholder, autocomplete: 'off' }, i => i.value);
    return { node: field(label, box), show(x) { if (box.value !== x) { box.value = x; } } };
  },
  choice(form, { key, label, options }, isCard) {
    if (isCard) {
      const tabs = options.map(({ value, text }) => el('button.mat-seg__btn', { 'data-value': value, onclick: () => form.set(key, value, false) }, text));
      return { node: el('div.mat-seg.mp-tabs', { role: 'group', 'aria-label': label }, tabs), show(x) { pressed(tabs, x); for (const b of tabs) { b.classList.toggle('is-active', b.dataset.value === x); } } };
    }
    const name = `mp-choice-${++count}`, boxes = options.map(o => el('input', { type: 'radio', name, value: o.value, onchange: () => form.set(key, o.value, false) }));
    return {
      node: el('fieldset.mp-choice', {}, el('legend.mat-label', {}, label), el('div.mp-choice__row', {}, options.map((o, i) =>
        el('label.mp-choice__item', {}, boxes[i], o.swatch && el(`span.mp-choice__swatch.mp-choice__swatch--${o.swatch}`), o.icon && icon(o.icon), el('span', {}, o.text))))),
      show(x) { for (const b of boxes) { b.checked = b.value === x; } }
    };
  },
  toggle(form, { key, label }, isCard) {
    const box = input(form, key, { type: 'checkbox' }, i => i.checked, true);
    return { node: el(isCard ? 'label.mp-check' : 'label.mat-check', {}, box, el('span', {}, label)), show(x) { box.checked = !!x; } };
  },
  switch(form, { key, label }) {
    const box = input(form, key, { type: 'checkbox', role: 'switch' }, i => i.checked, true);
    return { node: el('label.mat-switch', {}, box, el('span.mat-switch__track'), el('span', {}, label)), show(x) { box.checked = !!x; } };
  },
  colour(form, { key, label }) {
    const box = input(form, key, { type: 'color', className: 'mp-colour-field', 'aria-label': label }, i => i.value);
    return { node: el('label.mp-colour-row', {}, el('span', {}, label), box), bare: box, show(x) { if (box.value !== x) { box.value = x; } } };
  },
  note() { const node = el('p.mp-muted'); return { node, show(x) { node.textContent = x; } }; },
  hint: (form, { label }) => ({ node: el('p', {}, label), show() {} }),
  steps(form, { key, label, options }) {
    return { node: el('div.mp-form__steps', { role: 'group', 'aria-label': label }, options.map(({ value, text }) => el('button.mat-btn.mat-btn--secondary.mat-btn--sm', { onclick: () => form.set(key, value, false) }, text))), show() {} };
  },
  sizes(form, { key, label, options }) {
    const all = options.map(({ value, text, detail, shape }) => el('button.mp-preset', { 'data-value': value, onclick: () => form.set(key, value, false) }, el('span.mp-preset__shape', { 'data-shape': shape }), el('span', {}, text), el('small', {}, detail)));
    return { node: el('div.mp-presets', { role: 'group', 'aria-label': label }, all), show(x) { pressed(all, x); } };
  },
  anchor(form, { key, label, options }) {
    const cells = options.map(({ value, text }) => el('button.mp-anchor__cell', { 'data-value': value, title: text, 'aria-label': text, onclick: () => form.set(key, value, false) }));
    return { node: el('div', {}, el('span.mat-label', {}, label), el('div.mp-anchor', { role: 'group', 'aria-label': label }, cells)), show(x) { pressed(cells, x); } };
  },
  keys: (form, { groups }) => ({ node: el('div.mp-keys', {}, groups.map(({ text, rows }) => el('section', {}, el('h3', {}, text), rows.map(r => el('div.mp-keys__row', {}, el('span', {}, r.text), el('kbd', {}, r.keys)))))), show() {} }),
  histogram, curve
};

/** The fields of a form one below the other: { nodes, show() }. counts: of the picture below, when they are there. */
export function fieldsOf(form, { isCard = false } = {}) {
  const parts = form.fields.map(spec => ({ spec, ...KINDS[spec.kind](form, spec, isCard) })), nodes = [];
  let group = null, pair = null;
  for (const part of parts) {
    const { kind, pair: isPair } = part.spec;
    if (kind === 'switch') {
      // what comes after a switch belongs to it, a colour beside its name
      group = { head: el('div.mp-effect__head', {}, part.node), inside: el('div.mp-effect__values'), parts: [] };
      nodes.push(el('section.mp-effect', {}, group.head, group.inside));
    } else if (group) {
      if (kind === 'colour') { part.node = part.bare; group.head.append(part.node); } else { group.inside.append(part.node); group.parts.push(part); }
    } else if (isPair) {
      if (!pair) { pair = el('div.mp-form__pair'); nodes.push(pair); }
      pair.append(part.node);
    } else { pair = null; nodes.push(part.node); }
    part.group = kind === 'switch' ? null : group;
  }
  return {
    nodes,
    show() {
      const { values, hidden } = form;
      for (const part of parts) {
        const { key } = part.spec;
        part.node.hidden = !!key && hidden.includes(key);
        if (!part.node.hidden) { part.show(kindless(part) ? values : values[key]); }
      }
      for (const part of parts) { if (part.group) { part.group.inside.hidden = part.group.parts.every(p => p.node.hidden); } }
    },
    /** How often every value is there in the picture below (values.js). */
    count(counts) { for (const part of parts) { part.count?.(counts); } }
  };
}
const kindless = part => !part.spec.key;

// ---- the picture of the values ------------------------------------------------------------------------------------------------------------------

const SIZE = 256, ROOM = 9;      // ROOM: around the curve, for the points at its edges
function sheet(height, room = 0) {
  const ratio = Math.min(3, Math.max(1, devicePixelRatio || 1)), canvas = el('canvas', { width: SIZE * ratio, height: height * ratio }), ctx = canvas.getContext('2d');
  const k = (SIZE - 2 * room) / SIZE * ratio;
  ctx.setTransform(k, 0, 0, k, room * ratio, room * ratio);
  return { canvas, ctx };
}
const colourOf = (node, name) => getComputedStyle(node).getPropertyValue(name).trim();

function drawCounts(ctx, heights, height, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(0, height);
  heights.forEach((h, v) => ctx.lineTo(v, height - h * height));
  ctx.lineTo(256, height); ctx.fill();
}

/** The counts with the black, the middle and the white of the levels. */
function histogram() {
  const { canvas, ctx } = sheet(72);
  canvas.className = 'mp-histogram'; canvas.setAttribute('aria-hidden', 'true');
  let counts = null, values = null;
  const draw = () => {
    const { black, white, gamma } = values, mid = black + (white - black) * 0.5 ** gamma;
    ctx.clearRect(0, 0, SIZE, 72);
    if (counts) { drawCounts(ctx, counts.all, 72, colourOf(canvas, '--mat-text-faint')); }
    ctx.fillStyle = colourOf(canvas, '--mat-app-accent');
    for (const x of [black, mid, white]) { ctx.fillRect(Math.min(SIZE - 1.5, x), 0, 1.5, 72); }
  };
  return { node: canvas, show(v) { values = v; draw(); }, count(c) { counts = c; if (values) { draw(); } } };
}

/** The curves of an adjustment: a click adds a point, pulling it moves it, pulled out of the field it goes. */
function curve(form, { key, label, title, options }) {
  const LINE = { all: '--mat-text', red: '--mp-red', green: '--mp-green', blue: '--mp-blue' };
  const { canvas, ctx } = sheet(SIZE, ROOM);
  canvas.className = 'mp-curve'; canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', label);
  let channel = options[0].value, counts = null, kept = null, points = null, held = -1, chosen = -1;
  const tabs = options.map(({ value, text }) => el('button.mat-seg__btn', { 'data-value': value, onclick: () => { channel = value; chosen = -1; show(); } }, text));
  const now = () => points || kept[channel], look = list => form.set(key, { channel, points: list }, true), keep = list => form.set(key, { channel, points: list }, false);

  function draw() {
    ctx.clearRect(-20, -20, SIZE + 40, SIZE + 40);
    if (counts) { ctx.globalAlpha = 0.35; drawCounts(ctx, counts[channel], SIZE, colourOf(canvas, '--mat-text-faint')); ctx.globalAlpha = 1; }
    ctx.strokeStyle = colourOf(canvas, '--mat-border'); ctx.lineWidth = 1;
    ctx.beginPath(); for (const v of [64, 128, 192]) { ctx.moveTo(v, 0); ctx.lineTo(v, SIZE); ctx.moveTo(0, v); ctx.lineTo(SIZE, v); } ctx.moveTo(0, SIZE); ctx.lineTo(SIZE, 0); ctx.stroke();
    const table = curveTable(now());
    ctx.strokeStyle = colourOf(canvas, LINE[channel]); ctx.lineWidth = 2;
    ctx.beginPath(); table.forEach((y, x) => ctx.lineTo(x + 0.5, 255.5 - y)); ctx.stroke();
    now().forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x + 0.5, 255.5 - y, 5, 0, Math.PI * 2); ctx.fillStyle = i === chosen ? colourOf(canvas, '--mat-app-accent') : '#fff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgb(0 0 0 / 65%)'; ctx.stroke(); });
  }
  const show = () => { points = null; held = -1; pressed(tabs, channel); for (const b of tabs) { b.classList.toggle('is-active', b.dataset.value === channel); } draw(); };

  const at = e => { const r = canvas.getBoundingClientRect(); const inner = (v, side) => (v / side * SIZE - ROOM) / (SIZE - 2 * ROOM) * 255; return { x: inner(e.clientX - r.left, r.width), y: 255 - inner(e.clientY - r.top, r.height), out: e.clientX < r.left - 24 || e.clientX > r.right + 24 || e.clientY < r.top - 24 || e.clientY > r.bottom + 24 }; };
  const nearest = p => { const list = now(); let best = -1, far = 14; list.forEach(([x, y], i) => { const l = Math.hypot(x - p.x, y - p.y); if (l < far) { far = l; best = i; } }); return best; };
  const limit = (list, i, x) => Math.max(i ? list[i - 1][0] + 1 : 0, Math.min(i < list.length - 1 ? list[i + 1][0] - 1 : 255, Math.round(x)));
  const byte = v => Math.max(0, Math.min(255, Math.round(v)));
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const p = at(e), list = now().map(q => q.slice());
    let i = nearest(p);
    if (e.button === 2) { if (i >= 0 && list.length > 2) { list.splice(i, 1); chosen = -1; keep(list); } return; }
    if (i < 0) { if (list.length >= 16) { return; } i = list.findIndex(q => q[0] > p.x); if (i < 0) { i = list.length; } list.splice(i, 0, [byte(p.x), byte(p.y)]); }
    points = list; held = chosen = i;
    look(points); draw();
  });
  canvas.addEventListener('pointermove', e => {
    if (held < 0) { return; }
    const p = at(e), list = points.map(q => q.slice());
    list[held] = [limit(list, held, p.x), byte(p.y)];
    points = list;
    const left = p.out && list.length > 2 ? list.filter((q, i) => i !== held) : list;
    canvas.classList.toggle('is-leaving', left !== list);
    look(left); draw();
  });
  const end = keeps => e => {
    if (held < 0) { return; }
    const left = at(e).out && points.length > 2 ? points.filter((q, i) => i !== held) : points;
    if (left !== points) { chosen = -1; }
    held = -1; points = null;
    canvas.classList.remove('is-leaving');
    if (keeps) { keep(left); } else { form.drop(); }
    draw();
  };
  canvas.addEventListener('pointerup', end(true)); canvas.addEventListener('pointercancel', end(false));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('keydown', e => {
    const list = now().map(q => q.slice()), by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.key === 'Tab' && !e.shiftKey && chosen < list.length - 1) { chosen++; } else if (by && chosen >= 0) { const s = e.shiftKey ? 10 : 1; list[chosen] = [limit(list, chosen, list[chosen][0] + by[0] * s), byte(list[chosen][1] + by[1] * s)]; keep(list); } else if ((e.key === 'Delete' || e.key === 'Backspace') && chosen >= 0 && list.length > 2) { list.splice(chosen, 1); chosen = -1; keep(list); } else { return; }
    e.preventDefault(); e.stopPropagation();
    draw();
  });
  return {
    node: el('div.mp-curves', {}, el('div.mat-seg.mp-tabs', { role: 'group', 'aria-label': title }, tabs), canvas),
    // the state of the page may come while somebody pulls a point: then the hand counts
    show(value) { kept = value; if (held < 0) { show(); } }, count(c) { counts = c; if (kept) { draw(); } }
  };
}
