/* The page /Editor: puts the canvas, the bars and the panels together. docs/EDITOR.md describes the parts. */
import { App } from './ui/app.js';
import { fileBar, greeting, optionsBar, outBar, picturesBar, toolBar, zoomBar } from './ui/bars.js';
import { colourPanel } from './ui/colour.js';
import { layersPanel } from './ui/layers.js';
import { newPicture, tell } from './ui/dialogs.js';
import { Drafts } from './ui/drafts.js';
import { startKeys } from './ui/keys.js';
import { startPointer } from './ui/pointer.js';
import { startTheme } from './ui/theme.js';
import { el, icon } from './ui/dom.js';
import { t } from './ui/texts.js';
import { panBy } from './core/view.js';

const root = document.getElementById('mp-editor');
const config = JSON.parse(document.getElementById('mp-config').textContent);
const canvas = el('canvas.mp-canvas', { tabIndex: 0, role: 'img', 'aria-label': t('Js.Canvas.Label') });
/** What several parts of the window share: which of the two colours is being changed, whether the last hand was on a pointer, the panels that make way for the brush. */
const state = { colour: 'fore', pointer: false, veil: null };

const stage = el('div.mp-stage', {}, canvas);
root.append(stage);

function plain(text) { root.replaceChildren(el('div.mp-greeting', {}, el('span.mp-greeting__mark', {}, icon('alert')), el('h1', {}, t('Js.Card.Title')), el('p', {}, text))); }

try { start(); } catch (e) {
  if (e.message !== 'webgl2') { throw e; }
  plain(t('Js.Card.None'));
}

function start() {
  const app = new App(canvas, config);
  window.matpixel = app;     // for the checks (tests/e2e) and the desktop app
  app.waiting = true;

  const wide = matchMedia('(min-width: 1100px)'), phone = matchMedia('(max-width: 759px)');

  // ---- the parts --------------------------------------------------------------------------------------------------------------

  const sheets = {
    current: null,
    open(name) { this.current = name; this.show(); },
    /** stay: the picture keeps its place, because a finger is about to paint on it. */
    close(stay = false) { if (this.current) { this.current = null; this.show(stay); } },
    toggle(name) { this.current = this.current === name ? null : name; this.show(); },
    show(stay = false) {
      side.dataset.sheet = this.current || '';
      for (const b of root.querySelectorAll('[data-sheet]:not(.mp-side)')) { b.setAttribute('aria-expanded', String(b.dataset.sheet === this.current)); }
      // on a phone a sheet covers half of the picture: it moves into the part above
      if (!stay && phone.matches && app.picture?.fitted) { app.fit(); }
    }
  };
  const side = el('div.mp-side', {}, colourPanel(app, state), layersPanel(app));
  const file = fileBar(app), pictures = picturesBar(app), out = outBar(app, sheets), tools = toolBar(app, state, sheets), options = optionsBar(app), zoom = zoomBar(app);
  const back = el('button.mat-btn.mat-btn--secondary.mp-back', { hidden: true, onclick: () => app.setPanels(true) }, icon('eye'), t('Js.Panels.Show'));
  const drop = el('div.mp-drop', { hidden: true, 'aria-hidden': 'true' }, el('div.mp-drop__zone', { 'data-drop': 'open' }, icon('folder-open'), el('span', {}, t('Js.Drop.Open'))), el('div.mp-drop__zone', { 'data-drop': 'layer' }, icon('image-plus'), el('span', {}, t('Js.Drop.Layer'))));
  root.append(greeting(app), el('header.mp-head', {}, file, pictures, zoom, out), options, tools, side, back, drop);
  startPointer(app, canvas, state);
  startKeys(app, state);
  startTheme(app, root);

  const openPicture = () => { root.classList.toggle('has-picture', !!app.picture); if (!app.picture) { sheets.close(); } };
  app.on('pictures', openPicture);
  app.on('panels', () => { root.classList.toggle('is-bare', !app.panels); back.hidden = app.panels; });
  const arrange = () => { root.classList.toggle('is-floating', app.floating); };
  // the canvas changes its size with the arrangement; when it does not, the free part still did
  app.on('layout', () => { arrange(); if (app.picture?.fitted) { app.fit(); } });
  arrange();
  app.on('busy', () => { root.setAttribute('aria-busy', String(app.busy > 0)); });
  app.on('card', ok => { if (!ok) { window.MatUi.toast(t('Js.Card.Lost'), { tone: 'warning' }); } });

  // ---- the place for the picture ----------------------------------------------------------------------------------------------

  const shown = node => node.offsetWidth > 0 && node.offsetHeight > 0;
  const floats = () => app.floating && !phone.matches;
  /** What of the canvas is free. The bars at the edges leave it alone; the floating ones cover its rim. */
  app.free = () => {
    const r = canvas.getBoundingClientRect(), gap = phone.matches ? 10 : 24;
    let [left, top, right, bottom] = [gap, gap, r.width - gap, r.height - gap];
    if (app.panels && floats()) {
      const at = node => node.getBoundingClientRect();
      top = Math.max(at(file).bottom, shown(options) ? at(options).bottom : 0) - r.top + 16;
      if (shown(tools)) { left = at(tools).right - r.left + 16; }
      if (wide.matches && shown(side)) { right = at(side).left - r.left - 16; }
    }
    if (app.panels && phone.matches && shown(side)) { bottom = side.getBoundingClientRect().top - r.top - gap; }
    const z = canvas.width / r.width;
    return { x: left * z, y: top * z, w: Math.max(40, right - left) * z, h: Math.max(40, bottom - top) * z };
  };

  let size = null;
  new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize?.[0], ratio = devicePixelRatio || 1;
    const w = box ? box.inlineSize : Math.round(entry.contentRect.width * ratio), h = box ? box.blockSize : Math.round(entry.contentRect.height * ratio);
    if (!w || !h) { return; }
    const { engine, picture } = app, old = size;
    size = { w, h };
    engine.setLook({ ratio });
    engine.resize(w, h);
    if (!picture || !old) { if (picture) { app.fit(); } return; }
    // a picture that filled the window keeps filling it; else its middle stays in the middle
    if (picture.fitted) { app.fit(); } else { app.setView(panBy(engine.view, (w - old.w) / 2, (h - old.h) / 2)); }
  }).observe(canvas);

  // ---- panels make way for the brush ------------------------------------------------------------------------------------------------

  let near = null;
  state.veil = (e, radius) => {
    if (!e || !floats()) { for (const n of near || []) { n.node.classList.remove('is-veiled'); } near = null; return; }
    near ??= [file, pictures, out, tools, options, zoom, ...side.children].filter(shown).map(node => ({ node, r: node.getBoundingClientRect() }));
    for (const { node, r } of near) {
      const dx = Math.max(r.left - e.clientX, e.clientX - r.right, 0), dy = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0);
      node.classList.toggle('is-veiled', Math.hypot(dx, dy) < radius + 16);
    }
  };

  // a click with the mouse leaves the focus on the canvas, so that Space and the letters mean the picture
  root.addEventListener('click', e => { if (e.detail > 0 && e.target.closest('.mp-bar button, .mp-side button') && !document.querySelector('.mp-menu, dialog[open]')) { canvas.focus({ preventScroll: true }); } });
  canvas.addEventListener('pointerdown', () => { if (!wide.matches) { sheets.close(true); } });

  // ---- files from outside: dropped, pasted, opened with the app ------------------------------------------------------------------------

  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  let inside = 0;
  const hide = () => { inside = 0; drop.hidden = true; };
  window.addEventListener('dragenter', e => { if (hasFiles(e) && !document.querySelector('dialog[open]')) { inside++; drop.hidden = false; drop.lastChild.hidden = !app.doc; } });
  window.addEventListener('dragleave', e => { if (hasFiles(e) && --inside <= 0) { hide(); } });
  window.addEventListener('dragover', e => {
    if (!hasFiles(e)) { return; }
    e.preventDefault();
    const zone = e.target.closest?.('.mp-drop__zone');
    for (const n of drop.children) { n.classList.toggle('is-over', n === zone); }
  });
  window.addEventListener('drop', async e => {
    if (!hasFiles(e)) { return; }
    e.preventDefault();
    const asLayer = e.target.closest?.('.mp-drop__zone')?.dataset.drop === 'layer', files = [...e.dataTransfer.files];
    hide();
    tell(await app.open(files, { asLayer }));
  });
  document.addEventListener('paste', async e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!files.length || document.querySelector('dialog[open]')) { return; }
    e.preventDefault();
    // a picture from the clipboard is called "image.png" by every browser: no name at all
    tell(await app.open(files.map(f => new File([f], '', { type: f.type })), { asLayer: !!app.doc }));
  });

  // ---- the pictures of the last time ---------------------------------------------------------------------------------------------------

  const drafts = new Drafts(app);
  app.drafts = drafts;
  app.ready = drafts.start().catch(e => console.warn('drafts', e)).then(() => {
    app.waiting = false;
    app.emit('pictures');
    window.launchQueue?.setConsumer(async ({ files }) => { if (files?.length) { tell(await app.open(await Promise.all(files.map(f => f.getFile())))); } });
    if (new URLSearchParams(location.search).has('new')) { history.replaceState(null, '', location.pathname); newPicture(app); }
    root.dataset.ready = 'true';
  });
}
