/* The panel with the layers and the history. */
import { el, icon, later, paintSmall, slider } from './dom.js';
import { t } from './texts.js';
import { setLayer } from '../core/document.js';
import { COMMANDS, hint, run } from './commands.js';
import { renameLayer } from './dialogs.js';

const BLENDS = [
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
  app.on('document pictures tool', show);
  show();
  return button;
}

function layerList(app) {
  const rows = new Map();       // id → { node, layer, … }
  const list = el('ul.mp-layers', { 'aria-label': t('Js.Panel.Layers') });

  function make(id) {
    const picture = el('canvas.mp-layer__picture', { width: 1, height: 1, 'aria-hidden': 'true' });
    const name = el('span.mp-layer__name'), info = el('small.mp-layer__info');
    const main = el('button.mp-layer__main', { onclick: () => app.activate(id), ondblclick: () => { const l = app.doc.layers.find(x => x.id === id); if (l) { renameLayer(app, l); } } }, picture, el('span.mp-layer__text', {}, name, info));
    const eye = el('button.mp-btn.mp-layer__eye', { onclick: () => app.setLayer(id, { visible: !rows.get(id).layer.visible }) }, icon('eye'));
    const node = el('li.mp-layer', {}, main, eye);
    main.addEventListener('keydown', e => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); e.stopPropagation();
        const i = app.doc.layers.findIndex(l => l.id === id);
        app.moveLayer(id, i + (e.key === 'ArrowUp' ? 1 : -1));
        rows.get(id)?.node.querySelector('button').focus();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = e.key === 'ArrowUp' ? node.previousElementSibling : node.nextElementSibling;
        next?.querySelector('button').click(); next?.querySelector('button').focus();
      }
    });
    drag(node, main, picture, id);
    return { node, main, picture, name, info, eye, layer: null, drawn: null };
  }

  // dragging: a mouse takes the whole row, a finger the small picture (the rest of the row scrolls the list)
  function drag(node, main, picture, id) {
    let start = null, moved = false, to = 0;
    main.addEventListener('pointerdown', e => { if (e.button === 0 && (e.pointerType !== 'touch' || e.target === picture)) { start = { y: e.clientY, id: e.pointerId }; moved = false; } });
    main.addEventListener('pointermove', e => {
      if (!start || start.id !== e.pointerId) { return; }
      if (!moved && Math.abs(e.clientY - start.y) < 5) { return; }
      if (!moved) { moved = true; main.setPointerCapture(e.pointerId); node.classList.add('is-dragged'); }
      const others = [...list.children].filter(n => n !== node);
      const above = others.filter(n => { const r = n.getBoundingClientRect(); return r.top + r.height / 2 < e.clientY; }).length;
      to = others.length - above;
      others.forEach((n, i) => { n.classList.toggle('is-before', i === above); n.classList.toggle('is-after', i === others.length - 1 && above === others.length); });
    });
    const end = drop => () => {
      if (!start) { return; }
      start = null;
      node.classList.remove('is-dragged');
      for (const n of list.children) { n.classList.remove('is-before', 'is-after'); }
      if (moved && drop) { app.moveLayer(id, to); }
    };
    main.addEventListener('pointerup', end(true));
    main.addEventListener('pointercancel', end(false));
    main.addEventListener('click', e => { if (moved) { e.stopImmediatePropagation(); moved = false; } }, true);
  }

  function show() {
    const layers = app.doc ? [...app.doc.layers].reverse() : [];
    for (const [id, row] of rows) { if (!layers.some(l => l.id === id)) { row.node.remove(); rows.delete(id); } }
    layers.forEach((layer, i) => {
      if (!rows.has(layer.id)) { rows.set(layer.id, make(layer.id)); }
      const row = rows.get(layer.id);
      if (list.children[i] !== row.node) { list.insertBefore(row.node, list.children[i] || null); }
      const active = layer.id === app.doc.active;
      if (active && !row.node.classList.contains('is-active')) { row.node.scrollIntoView({ block: 'nearest' }); }
      row.node.classList.toggle('is-active', active);
      row.main.setAttribute('aria-current', String(active));
      if (row.layer === layer) { return; }
      row.layer = layer;
      row.name.textContent = layer.name;
      row.main.title = layer.name;
      row.info.textContent = [layer.blend !== 'normal' && blendText(layer.blend), layer.opacity < 1 && t('Js.Layer.Opacity', Math.round(layer.opacity * 100))].filter(Boolean).join(' · ');
      row.info.hidden = !row.info.textContent;
      row.node.classList.toggle('is-hidden', !layer.visible);
      row.eye.setAttribute('aria-label', layer.visible ? t('Js.Layer.Hide') : t('Js.Layer.Show'));
      row.eye.title = layer.visible ? t('Js.Layer.Hide') : t('Js.Layer.Show');
      row.eye.replaceChildren(icon(layer.visible ? 'eye' : 'eye-off'));
    });
    draw();
  }

  const draw = later(200, async () => {
    const { doc, engine } = app;
    if (!doc || engine.gpu.lost) { return; }
    for (const layer of doc.layers) {
      const row = rows.get(layer.id);
      if (!row || row.drawn === layer.tiles) { continue; }
      if (engine.stroke) { draw(); return; }
      await engine.prepare({ layers: [layer] });
      const small = await engine.small(doc, [{ ...layer, visible: true, opacity: 1, blend: 'normal' }], 96);
      if (!small || app.doc !== doc) { return; }
      paintSmall(row.picture, small);
      row.drawn = layer.tiles;
    }
  });

  app.on('document', show);
  app.on('card', ok => { if (ok) { draw(); } });
  show();
  return list;
}

function layerSettings(app) {
  const blend = el('select.mat-select.mat-select--sm', { 'aria-label': t('Js.Layer.Blend'), onchange: () => app.setLayer(app.doc.active, { blend: blend.value }) },
    BLENDS.map(([group, modes]) => el('optgroup', { label: t(group) }, Object.entries(modes).map(([value, text]) => el('option', { value }, t(text))))));
  const opacity = slider({
    label: t('Js.Layer.OpacityName'), min: 0, max: 100, format: x => `${Math.round(x)} %`,
    input: x => app.preview(setLayer(app.doc, app.doc.active, { opacity: x / 100 })),
    change: x => app.setLayer(app.doc.active, { opacity: x / 100 })
  });
  const node = el('div.mp-layer-settings', {}, blend, opacity.node);
  const show = () => { if (app.layer) { blend.value = app.layer.blend; opacity.set(Math.round(app.layer.opacity * 100)); } };
  app.on('document', show);
  show();
  return node;
}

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
    el('div.mp-row', {}, ['addLayer', 'addImage', 'duplicateLayer', 'mergeLayer', 'removeLayer'].map(id => commandButton(app, id))));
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
