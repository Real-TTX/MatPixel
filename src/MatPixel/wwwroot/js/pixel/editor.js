/* The page /Editor: puts the canvas, the bars and the panels together. docs/EDITOR.md describes the parts. */
import { App } from './ui/app.js';
import { barEnd, fileBar, greeting, outBar, picturesBar, toolBar, zoomBar } from './ui/bars.js';
import { startCards } from './ui/card.js';
import { colourPanel } from './ui/colour.js';
import { freeKeys } from './ui/commands.js';
import { contextBar } from './ui/context.js';
import { layersPanel } from './ui/layers.js';
import { newPicture } from './ui/dialogs.js';
import { isAsking } from './ui/dialog.js';
import { Drafts } from './ui/drafts.js';
import { startFonts } from './ui/fonts.js';
import { Host } from './ui/host.js';
import { isTyping, startKeys } from './ui/keys.js';
import { Native } from './ui/native.js';
import { optionsBar } from './ui/options.js';
import { Overlay } from './ui/overlay.js';
import { startPointer } from './ui/pointer.js';
import { Places } from './ui/places.js';
import { fromHandle, openAddress, paste, pick, reload, startClipboard, tell } from './ui/save.js';
import { Service } from './ui/service.js';
import { Sync } from './ui/sync.js';
import { makeTools } from './ui/tools/index.js';
import { startTheme } from './ui/theme.js';
import { el, icon } from './ui/dom.js';
import { t } from './ui/texts.js';
import { panBy } from './core/view.js';

const root = document.getElementById('mp-editor');
const config = JSON.parse(document.getElementById('mp-config').textContent);
const canvas = el('canvas.mp-canvas', { tabIndex: 0, role: 'img', 'aria-label': t('Js.Canvas.Label') });
/** What several parts of the window share. colour: which of the two is being changed   pointer: the last hand was on a pointer, touch: it was a finger   acting: something is being drawn
    veil: the panels make way for the brush   after: what a tool does when the pointer lets go   sourcing: the next press says where the clone stamp takes from */
const state = { colour: 'fore', pointer: false, touch: false, acting: false, veil: null, after: null, sourcing: false };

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
  // the app around the editor or the server; without an account a browser only asks it for the photo of another app
  app.service = new Service(config.host ? '/host/' : '/api/apps/v1/');
  app.host = config.host ? new Host(app, app.service, config.host) : null;
  app.places = config.host || config.user ? new Places(app, app.service, config.host ? 'host' : 'web') : null;
  if (app.host) { freeKeys(); }
  startClipboard(app);

  const wide = matchMedia('(min-width: 1100px)'), phone = matchMedia('(max-width: 759px)');

  // ---- the parts --------------------------------------------------------------------------------------------------------------

  /** Colour and layers on a narrow window, one at a time. */
  const sheets = {
    current: null,
    get areUsed() { return !!side && !wide.matches; },
    open(name) { if (side) { this.current = name; this.show(); } },
    /** stay: the picture keeps its place, because a finger is about to paint on it. */
    close(stay = false) { if (this.current) { this.current = null; this.show(stay); } },
    toggle(name) { if (this.current === name) { this.close(); } else { this.open(name); } },
    show(stay = false) {
      side.dataset.sheet = this.current || '';
      for (const b of root.querySelectorAll('[data-sheet]:not(.mp-side)')) { b.setAttribute('aria-expanded', String(b.dataset.sheet === this.current)); }
      // on a phone a sheet covers half of the picture: it moves into the part above
      if (!stay && phone.matches && app.picture?.fitted) { app.fit(); }
      app.emit('sheet');
    }
  };
  // the app around the editor may draw the column itself, as it does the header and the tools
  const side = ['head', 'tools', 'side'].every(part => app.host?.draws(part)) ? null : el('div.mp-side', {}, colourPanel(app, state), layersPanel(app));
  let tool = null;
  const overlay = new Overlay(app, canvas, o => tool[app.tool].paint?.(o));
  tool = makeTools(app, state, { redraw: () => overlay.draw(), overlay, stage });
  // without a header only the row of the options is left for undo and the zoom
  const native = app.host?.draws('head') ? new Native(app, state, sheets) : null, head = native ? [] : [fileBar(app), picturesBar(app), zoomBar(app), outBar(app, sheets)];
  const [tools, options] = native?.tools ? [] : [toolBar(app, state, sheets), optionsBar(app, state)];
  if (native) { root.classList.add('is-headless'); options?.append(barEnd(app, sheets)); }
  root.classList.toggle('is-toolless', !tools);
  root.classList.toggle('is-sideless', !side);
  wide.addEventListener('change', () => app.emit('sheet'));
  const back = el('button.mat-btn.mat-btn--secondary.mp-back', { hidden: true, onclick: () => app.setPanels(true) }, icon('eye'), t('Js.Panels.Show'));
  const drop = el('div.mp-drop', { hidden: true, 'aria-hidden': 'true' }, el('div.mp-drop__zone', { 'data-drop': 'open' }, icon('folder-open'), el('span', {}, t('Js.Drop.Open'))), el('div.mp-drop__zone', { 'data-drop': 'layer' }, icon('image-plus'), el('span', {}, t('Js.Drop.Layer'))));
  root.append(greeting(app), native ? '' : el('header.mp-head', {}, head), ...[options, tools, side].filter(Boolean), back, drop);
  stage.append(contextBar(app, state));
  startCards(app, stage);
  startPointer(app, canvas, state, tool);
  startFonts(app);
  startKeys(app, state);
  startTheme(app, root);

  const openPicture = () => { root.classList.toggle('has-picture', !!app.picture); if (!app.picture) { sheets.close(); } };
  app.on('pictures', openPicture);
  app.on('panels', () => { root.classList.toggle('is-bare', !app.panels); back.hidden = app.panels; });
  const arrange = () => { root.classList.toggle('is-floating', app.floating && !native); };
  // the canvas changes its size with the arrangement; when it does not, the free part still did
  app.on('layout', () => { arrange(); if (app.picture?.fitted) { app.fit(); } });
  arrange();
  app.on('card-moved', () => { if (phone.matches && app.picture?.fitted) { app.fit(); } });
  app.on('busy', () => { root.setAttribute('aria-busy', String(app.busy > 0)); });
  app.on('card', ok => { if (!ok) { window.MatUi.toast(t('Js.Card.Lost'), { tone: 'warning' }); } });

  // ---- the place for the picture ----------------------------------------------------------------------------------------------

  const shown = node => node.offsetWidth > 0 && node.offsetHeight > 0;
  const floats = () => app.floating && !native && !phone.matches;
  /** What of the canvas is free. The bars at the edges leave it alone; the floating ones cover its rim. */
  app.free = () => {
    const r = canvas.getBoundingClientRect(), gap = phone.matches ? 10 : 24;
    let [left, top, right, bottom] = [gap, gap, r.width - gap, r.height - gap];
    if (app.panels && floats()) {
      const at = node => node.getBoundingClientRect();
      top = Math.max(at(head[0]).bottom, shown(options) ? at(options).bottom : 0) - r.top + 16;
      if (shown(tools)) { left = at(tools).right - r.left + 16; }
      if (wide.matches && shown(side)) { right = at(side).left - r.left - 16; }
    }
    if (app.panels && phone.matches) {
      // a sheet or a card at the bottom covers a part of the picture
      for (const node of [side, stage.querySelector('.mp-card')]) { if (node && shown(node)) { bottom = Math.min(bottom, node.getBoundingClientRect().top - r.top - gap); } }
    }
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
    near ??= [...head, tools, options, ...side.children].filter(shown).map(node => ({ node, r: node.getBoundingClientRect() }));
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
  window.addEventListener('dragenter', e => { if (hasFiles(e) && !isAsking()) { inside++; drop.hidden = false; drop.lastChild.hidden = !app.doc; } });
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
    const asLayer = e.target.closest?.('.mp-drop__zone')?.dataset.drop === 'layer', files = [...e.dataTransfer.files], items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
    hide();
    // a .matpixel that was dropped can be saved into again, where the browser lets it (asked for at once: later the items are empty)
    const handles = !app.host && items[0]?.getAsFileSystemHandle ? await Promise.all(items.map(i => i.getAsFileSystemHandle().catch(() => null))) : [];
    tell(await app.open(await Promise.all(files.map((f, i) => (handles[i]?.kind === 'file' && /\.matpixel$/i.test(f.name) ? fromHandle(handles[i]) : f))), { asLayer }));
  });
  document.addEventListener('paste', e => {
    if (isAsking() || isTyping(e.target)) { return; }
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    e.preventDefault();
    // the app around the editor knows better what is on the clipboard
    paste(app, app.host ? null : files);
  });

  // ---- the pictures of the last time ---------------------------------------------------------------------------------------------------

  const drafts = new Drafts(app);
  app.drafts = drafts;
  const sync = app.places ? new Sync(app, app.service) : null;
  /** /Editor#picture=… and #edit=…: what is open afterwards is in the storage of the browser, the address goes. */
  const address = async () => {
    const { picture, edit } = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
    if (!picture && !edit) { return; }
    history.replaceState(null, '', location.pathname);
    if (/^[\w-]{16,64}$/.test(picture || edit)) { if (edit || app.places) { await openAddress(app, { picture, edit }); } else { location.href = '/Account/Login?returnUrl=' + encodeURIComponent(`/Editor#picture=${picture}`); } }
  };
  app.ready = drafts.start().catch(e => console.warn('drafts', e)).then(() => {
    app.waiting = false;
    app.emit('pictures');
    window.launchQueue?.setConsumer(async ({ files }) => { if (files?.length) { tell(await app.open(await Promise.all(files.map(fromHandle)))); } });
    app.host?.listen({
      async open({ files }) {
        const there = f => app.pictures.find(p => (p.file?.kind === 'host' && p.file.id === f.id) || (f.edit && p.edit?.id === f.edit.id)), open = files.filter(there), more = files.filter(f => !there(f));
        if (more.length) { try { tell(await app.open(await app.host.load(more))); } catch (e) { tell([{ name: more[0].name, reason: e.message }]); } }
        if (open.length) { await app.select(there(open.at(-1))); }
      },
      new() { if (!isAsking()) { app.settle(); newPicture(app); } },
      async paste() { const blob = await app.host.clipboard(); if (blob) { tell(await app.open([new File([blob], '', { type: 'image/png' })])); } },
      changed: ({ file }) => reload(app, file),
      theme: ({ theme }) => window.MatUi.theme.set(theme),
      places: () => app.places.refresh(),
      async browse({ place }) { await app.places.refresh(); if (!isAsking()) { await pick(app, false, place); } },
      settings: ({ value, stamp }) => sync.take(value, stamp),
      run: ({ id }) => native?.run(id),
      picture: ({ id, close }) => native?.picture(id, close),
      tool: order => native?.tools?.choose(order),
      set: order => native?.tools?.set(order),
      colour: order => native?.tools?.colour(order),
      panel: order => native?.tools?.panel(order),
      paint: order => native?.side?.paint(order),
      layer: order => native?.side?.layer(order),
      move: order => native?.side?.move(order),
      mix: order => native?.side?.mix(order),
      step: order => native?.side?.step(order),
      small: order => native?.side?.small(order),
      value: order => native?.forms?.value(order),
      press: order => native?.forms?.press(order),
      async close() { app.settle(); await drafts.finish(); await app.host.closed(); }
    });
    app.host?.state();
    app.places?.refresh(); sync?.start();
    if (!app.host) { window.addEventListener('hashchange', address); address(); }
    if (new URLSearchParams(location.search).has('new')) { history.replaceState(null, '', location.pathname); newPicture(app); }
    root.dataset.ready = 'true';
  });
}
