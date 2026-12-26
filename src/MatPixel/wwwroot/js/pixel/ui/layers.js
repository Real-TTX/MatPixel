/* The panel with the layers and the history. The list shows the topmost layer first; what is in a group stands below it, a little to the right. */
import { el, icon, later, paintSmall, slider } from './dom.js';
import { t } from './texts.js';
import * as d from '../core/document.js';
import { COMMANDS, hint, run } from './commands.js';
import { openMenu } from './menu.js';
import { moveLayer, setLayer, shiftLayer } from './edit.js';
import { openAdjust, openEffects, openFill } from './card.js';

export const BLENDS = [
  ['Js.Blend.Group.Plain', { normal: 'Js.Blend.normal' }],
  ['Js.Blend.Group.Darker', { multiply: 'Js.Blend.multiply', darken: 'Js.Blend.darken', colorBurn: 'Js.Blend.colorBurn' }],
  ['Js.Blend.Group.Lighter', { lighten: 'Js.Blend.lighten', screen: 'Js.Blend.screen', colorDodge: 'Js.Blend.colorDodge', add: 'Js.Blend.add' }],
  ['Js.Blend.Group.Contrast', { overlay: 'Js.Blend.overlay', softLight: 'Js.Blend.softLight', hardLight: 'Js.Blend.hardLight' }],
  ['Js.Blend.Group.Compare', { difference: 'Js.Blend.difference', exclusion: 'Js.Blend.exclusion' }],
  ['Js.Blend.Group.Colour', { hue: 'Js.Blend.hue', saturation: 'Js.Blend.saturation', color: 'Js.Blend.color', luminosity: 'Js.Blend.luminosity' }]
];
export const blendText = mode => t(BLENDS.map(([, modes]) => modes[mode]).find(Boolean));

/** A button for a command: only its icon, its name and keys as the hint. */
export function commandButton(app, id, className = 'mp-btn') {
  const button = el(`button.${className}`, { title: hint(id), 'aria-label': hint(id), 'data-command': id, onclick: () => run(app, id) }, icon(COMMANDS[id].icon));
  const show = () => { button.disabled = !COMMANDS[id].can(app); };
  app.on('document pictures tool session', show);
  show();
  return button;
}

/** What one can do with a layer: the menu of a row and of "More". */
export const layerMenu = app => [
  { command: 'renameLayer' }, { command: 'duplicateLayer' }, { command: 'mergeLayer' }, app.layer.kind !== 'pixels' && COMMANDS.toPixels.can(app) && { command: 'toPixels' }, '-',
  app.layer.kind === 'adjust' && { id: 'layerValues', text: t('Js.Layer.Values'), icon: 'sliders', run: () => openAdjust(app) },
  app.layer.kind === 'fill' && { id: 'layerFilling', text: t('Js.Layer.Filling'), icon: 'fill', run: () => openFill(app) },
  COMMANDS.effects.can(app) && { command: 'effects' }, ...(app.layer.mask ? [{ command: 'switchMask' }, { command: 'invertMask' }, { command: 'removeMask' }] : [{ command: 'addMask' }]), { command: 'lockLayer' }, '-',
  { command: 'groupLayer' }, app.layer.kind === 'group' && { command: 'ungroup' }, { command: 'layerUp' }, { command: 'layerDown' }, '-', { command: 'removeLayer' }].filter(Boolean);

// ---- what the list says, here and in the column an app around the editor draws (native-side.js) -----------------------------------------------------------

/** The groups that are closed in the list. */
export const folded = new Set();
export const foldable = layer => layer.kind === 'group';
/** What is active is never folded away. */
export function unfoldActive(doc) { for (const p of d.parentsOf(doc, d.activeLayer(doc))) { folded.delete(p.id); } }

/** The sign of a layer that has no picture of its own, or null. */
export const signOf = layer => (layer.kind === 'adjust' ? COMMANDS[`adjust${layer.adjust.type[0].toUpperCase()}${layer.adjust.type.slice(1)}`].icon : layer.kind === 'group' ? 'folder' : null);

const counted = n => (n === 1 ? t('Js.Layer.CountOne') : t('Js.Layer.Count', n));
export const infoOf = (doc, layer) => [layer.kind === 'text' && t('Js.Tool.Text'), foldable(layer) && counted(d.insideOf(doc, layer.id).length), layer.blend !== 'normal' && layer.blend !== 'through' && blendText(layer.blend),
  layer.opacity < 1 && t('Js.Layer.Opacity', Math.round(layer.opacity * 100))].filter(Boolean).join(' · ');

/** A double click goes into what a layer is made of; for plain pixels, and on the name, that is the name. */
export function into(app, id, onName) {
  const layer = d.layerOf(app.doc, id);
  if (!layer) { return; }
  if (layer.kind === 'text' && !onName) { app.emit('write', { layer, p: null }); } else if (layer.kind === 'fill' && !onName) { openFill(app); } else if (layer.kind !== 'adjust' || onName) { run(app, 'renameLayer'); }
}

/** The small picture of a layer alone, and that of its mask; null when the graphics card has none. */
export async function smallLayer(app, doc, layer) {
  const alone = { ...layer, visible: true, opacity: 1, blend: 'normal', parent: null, mask: null, effects: [], under: new Map() };
  await app.engine.prepare({ layers: [alone] });
  return app.engine.small(doc, [alone], 96);
}
export async function smallMask(app, doc, layer) {
  await app.engine.prepare({ layers: [{ ...layer, tiles: new Map(), under: new Map() }] });
  return app.engine.small(doc, [], 72, layer.mask);
}

function layerList(app) {
  const rows = new Map();       // id → { node, layer, … }
  const list = el('ul.mp-layers', { 'aria-label': t('Js.Panel.Layers') });
  const layerOf = id => d.layerOf(app.doc, id);


  function make(id) {
    const picture = el('canvas.mp-layer__picture', { width: 1, height: 1, 'aria-hidden': 'true' }), mark = el('span.mp-layer__picture.mp-layer__mark', { hidden: true });
    const name = el('span.mp-layer__name'), info = el('small.mp-layer__info');
    const main = el('button.mp-layer__main', { ondblclick: e => into(app, id, name.contains(e.target)) }, picture, mark, el('span.mp-layer__text', {}, name, info));
    main.addEventListener('click', () => { app.activate(id); if (app.layer?.id === id && app.layer.kind === 'adjust') { openAdjust(app); } });
    const twisty = el('button.mp-layer__twisty', { hidden: true, onclick: () => { if (folded.has(id)) { folded.delete(id); } else { folded.add(id); } show(); } }, icon('chevron-down'));
    const maskPicture = el('canvas', { width: 1, height: 1, 'aria-hidden': 'true' });
    const mask = el('button.mp-layer__mask', { hidden: true, title: t('Js.Layer.EditMask'), 'aria-label': t('Js.Layer.EditMask'), onclick: () => app.activate(id, true) }, maskPicture);
    const effects = el('button.mp-layer__sign', { hidden: true, title: t('Js.Cmd.Effects'), 'aria-label': t('Js.Cmd.Effects'), onclick: () => { app.activate(id); openEffects(app); } }, icon('sparkles'));
    const lock = el('button.mp-layer__sign', { hidden: true, title: t('Js.Step.Unlock'), 'aria-label': t('Js.Step.Unlock'), onclick: () => setLayer(app, id, { locked: false }) }, icon('lock'));
    const eye = el('button.mp-btn.mp-layer__eye', { onclick: () => setLayer(app, id, { visible: !layerOf(id).visible }) }, icon('eye'));
    const node = el('li.mp-layer', {}, twisty, main, mask, effects, lock, eye);
    node.addEventListener('contextmenu', e => { e.preventDefault(); if (!node.classList.contains('is-dragged')) { app.activate(id, app.doc.active === id && app.doc.onMask); openMenu(app, main, layerMenu(app), { label: layerOf(id).name, at: { x: e.clientX, y: e.clientY } }); } });
    main.addEventListener('keydown', e => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); e.stopPropagation();
        shiftLayer(app, id, e.key === 'ArrowUp');
        rows.get(id)?.main.focus();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const all = [...list.children].filter(n => !n.hidden), next = all[all.indexOf(node) + (e.key === 'ArrowUp' ? -1 : 1)]?.querySelector('.mp-layer__main');
        next?.click(); next?.focus();
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && layerOf(id)?.kind === 'group' && folded.has(id) === (e.key === 'ArrowRight')) { e.preventDefault(); twisty.click(); }
    });
    drag(node, main, [picture, mark], id);
    return { id, node, main, picture, mark, name, info, eye, twisty, mask, maskPicture, effects, lock, layer: null, drawn: null, drawnMask: null };
  }

  // dragging: a mouse takes the whole row, a finger the small picture (the rest of the row scrolls the list)
  function drag(node, main, grips, id) {
    let start = null, moved = false, to = null;
    main.addEventListener('pointerdown', e => { if (e.button === 0 && (e.pointerType !== 'touch' || grips.some(g => g.contains(e.target)))) { start = { y: e.clientY, id: e.pointerId }; moved = false; to = null; } });
    main.addEventListener('pointermove', e => {
      if (!start || start.id !== e.pointerId) { return; }
      if (!moved && Math.abs(e.clientY - start.y) < 5) { return; }
      if (!moved) { moved = true; main.setPointerCapture(e.pointerId); node.classList.add('is-dragged'); }
      const box = list.getBoundingClientRect();
      if (e.clientY < box.top + 24) { list.scrollTop -= 8; } else if (e.clientY > box.bottom - 24) { list.scrollTop += 8; }
      const inside = new Set(d.insideOf(app.doc, id).map(l => l.id)), others = [...rows.values()].filter(r => r.node !== node && !r.node.hidden && !inside.has(r.id)).sort((a, b) => a.node.offsetTop - b.node.offsetTop);
      const row = others.find(r => e.clientY < r.node.getBoundingClientRect().bottom) || others.at(-1);
      to = null;
      if (row) {
        const r = row.node.getBoundingClientRect(), y = (e.clientY - r.top) / r.height, isGroup = row.layer.kind === 'group';
        // the middle of a group is its inside; so is the lower edge of one that is open
        const where = isGroup && y > 0.28 && (y < 0.72 || !folded.has(row.id)) ? 'into' : y < 0.5 ? 'above' : 'below';
        to = { id: row.id, where };
      }
      for (const r of rows.values()) { for (const where of ['above', 'below', 'into']) { r.node.classList.toggle(`is-${where}`, to?.id === r.id && to.where === where); } }
    });
    const end = drop => () => {
      if (!start) { return; }
      start = null;
      node.classList.remove('is-dragged');
      for (const r of rows.values()) { r.node.classList.remove('is-above', 'is-below', 'is-into'); }
      if (moved && drop && to) { moveLayer(app, id, to.id, to.where); }
    };
    main.addEventListener('pointerup', end(true));
    main.addEventListener('pointercancel', end(false));
    main.addEventListener('click', e => { if (moved) { e.stopImmediatePropagation(); moved = false; } }, true);
  }


  function show() {
    const { doc } = app, layers = doc ? [...doc.layers].reverse() : [];
    for (const [id, row] of rows) { if (!layers.some(l => l.id === id)) { row.node.remove(); rows.delete(id); } }
    if (doc) { unfoldActive(doc); }
    layers.forEach((layer, i) => {
      if (!rows.has(layer.id)) { rows.set(layer.id, make(layer.id)); }
      const row = rows.get(layer.id), parents = d.parentsOf(doc, layer), active = layer.id === doc.active, { classList } = row.node;
      if (list.children[i] !== row.node) { list.insertBefore(row.node, list.children[i] || null); }

      row.node.style.setProperty('--mp-depth', parents.length);
      if (active && !classList.contains('is-active')) { requestAnimationFrame(() => row.node.scrollIntoView({ block: 'nearest' })); }
      classList.toggle('is-active', active);
      classList.toggle('is-on-mask', active && doc.onMask);
      classList.toggle('is-hidden', !d.isShown(doc, layer));
      row.main.setAttribute('aria-current', String(active));
      row.info.textContent = infoOf(doc, layer);
      row.info.hidden = !row.info.textContent;
      if (row.layer === layer) { return; }
      row.layer = layer;
      row.name.textContent = layer.name;
      row.main.title = layer.name;
      const sign = signOf(layer);
      row.picture.hidden = !!sign; row.mark.hidden = !sign;
      if (sign) { row.mark.replaceChildren(icon(sign)); }
      row.twisty.hidden = layer.kind !== 'group';
      row.mask.hidden = !layer.mask;
      row.mask.classList.toggle('is-off', !!layer.mask && !layer.mask.on);
      row.effects.hidden = !layer.effects.length;
      row.lock.hidden = !layer.locked;
      const text = layer.visible ? t('Js.Layer.Hide') : t('Js.Layer.Show');
      row.eye.setAttribute('aria-label', text); row.eye.title = text;
      row.eye.replaceChildren(icon(layer.visible ? 'eye' : 'eye-off'));
    });
    for (const row of rows.values()) {
      row.node.hidden = d.parentsOf(doc, row.layer).some(p => folded.has(p.id));
      const closed = folded.has(row.id);
      row.twisty.setAttribute('aria-expanded', String(!closed));
      row.twisty.setAttribute('aria-label', closed ? t('Js.Layer.Unfold') : t('Js.Layer.Fold'));
    }
    draw();
  }

  const draw = later(200, async () => {
    const { doc, engine } = app;
    if (!doc || engine.gpu.lost) { return; }
    for (const layer of doc.layers) {
      const row = rows.get(layer.id);
      if (!row) { continue; }
      if (engine.stroke) { draw(); return; }
      if (row.drawn !== layer.tiles && !signOf(layer)) {
        const small = await smallLayer(app, doc, layer);
        if (!small || app.doc !== doc) { return; }
        paintSmall(row.picture, small);
        row.drawn = layer.tiles;
      }
      if (layer.mask && row.drawnMask !== layer.mask.tiles) {
        const small = await smallMask(app, doc, layer);
        if (!small || app.doc !== doc) { return; }
        paintSmall(row.maskPicture, small);
        row.drawnMask = layer.mask.tiles;
      }
    }
  });

  app.on('document', show);
  app.on('card', ok => { if (ok) { draw(); } });
  show();
  return list;
}

function layerSettings(app) {
  const through = el('option', { value: 'through' }, t('Js.Blend.through'));
  const blend = el('select.mat-select.mat-select--sm', { 'aria-label': t('Js.Layer.Blend'), onchange: () => setLayer(app, app.doc.active, { blend: blend.value }) }, through,
    BLENDS.map(([group, modes]) => el('optgroup', { label: t(group) }, Object.entries(modes).map(([value, text]) => el('option', { value }, t(text))))));
  const opacity = slider({
    label: t('Js.Layer.OpacityName'), min: 0, max: 100, format: x => `${Math.round(x)} %`,
    input: x => app.preview(d.setLayer(app.doc, app.doc.active, { opacity: x / 100 })),
    change: x => setLayer(app, app.doc.active, { opacity: x / 100 })
  });
  const node = el('div.mp-layer-settings', {}, blend, opacity.node);
  const show = () => {
    const { layer } = app;
    if (!layer) { return; }
    through.hidden = through.disabled = layer.kind !== 'group';
    blend.value = layer.blend; opacity.set(Math.round(layer.opacity * 100));
  };
  app.on('document', show);
  show();
  return node;
}

/** The row below the list: what one does most often, the rest behind "More". */
function layerButtons(app) {
  const menu = (text, mark, items) => { const b = el('button.mp-btn', { title: text, 'aria-label': text, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(app, b, items(), { end: true }) }, icon(mark)); return b; };
  return [commandButton(app, 'addLayer'), menu(t('Js.Layer.Adjust'), 'contrast', () => [{ heading: t('Js.Layer.Adjust') }, ...adjustMenu()]),
    commandButton(app, 'addMask'), commandButton(app, 'effects'), commandButton(app, 'groupLayer'), commandButton(app, 'removeLayer'), menu(t('Js.Layer.More'), 'more-horizontal', () => layerMenu(app))];
}
export const ADJUSTS = ['adjustLight', 'adjustLevels', 'adjustCurves', 'adjustColour', 'adjustMono'];
export const adjustMenu = () => [...ADJUSTS.map(command => ({ command })), '-', { command: 'addFill' }, { command: 'addImage' }];

function historyList(app, visible) {
  const list = el('ol.mp-steps', { 'aria-label': t('Js.Panel.History') });
  let shown = null;
  function show() {
    if (!visible()) { shown = null; return; }
    const { history } = app;
    if (!history) { list.replaceChildren(); return; }
    // the same steps with another place in them: only the marks change
    if (shown !== history || list.children.length !== history.entries.length || list._last !== history.entries.at(-1).label) {
      list.replaceChildren(...history.labels.map((step, i) => el('li', {}, el('button.mp-step', { onclick: () => app.go(i) }, icon(step.icon), el('span', {}, step.text)))));
      shown = history; list._last = history.labels.at(-1);
    }
    [...list.children].forEach((li, i) => {
      li.firstChild.classList.toggle('is-ahead', i > history.index);
      li.firstChild.setAttribute('aria-current', i === history.index ? 'step' : 'false');
    });
    list.children[history.index]?.scrollIntoView({ block: 'nearest' });
  }
  app.on('document', show);
  return { list, show };
}

export function layersPanel(app) {
  let tab = 'layers';
  const steps = historyList(app, () => tab === 'history');
  const layers = el('div.mp-panel__page', { id: 'mp-page-layers', role: 'tabpanel', 'aria-labelledby': 'mp-tab-layers' }, layerSettings(app), layerList(app),
    el('div.mp-row', {}, layerButtons(app)));
  const history = el('div.mp-panel__page', { id: 'mp-page-history', role: 'tabpanel', 'aria-labelledby': 'mp-tab-history', hidden: true }, steps.list,
    el('div.mp-row', {}, ['undo', 'redo'].map(id => commandButton(app, id))));
  const head = { layers: el('button.mat-seg__btn', { id: 'mp-tab-layers', role: 'tab', 'aria-controls': 'mp-page-layers' }, t('Js.Panel.Layers')), history: el('button.mat-seg__btn', { id: 'mp-tab-history', role: 'tab', 'aria-controls': 'mp-page-history' }, t('Js.Panel.History')) };
  const choose = (name, focus) => {
    tab = name;
    for (const key of Object.keys(head)) { head[key].setAttribute('aria-selected', String(key === name)); head[key].classList.toggle('is-active', key === name); head[key].tabIndex = key === name ? 0 : -1; }
    layers.hidden = name !== 'layers'; history.hidden = name !== 'history';
    if (focus) { head[name].focus(); }
    steps.show();
  };
  for (const key of Object.keys(head)) {
    head[key].addEventListener('click', () => choose(key));
    head[key].addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); choose(key === 'layers' ? 'history' : 'layers', true); } });
  }
  choose('layers');
  return el('section.mp-panel.mp-panel--layers', { 'aria-label': t('Js.Panel.Layers') }, el('div.mat-seg.mp-tabs', { role: 'tablist' }, head.layers, head.history), layers, history);
}
