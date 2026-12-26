/* The bars: the file with undo, the open pictures, saving and export, the tools, the zoom; and the card that greets when nothing is open. The settings of the tool are in options.js. */
import { el, icon, later, paintSmall } from './dom.js';
import { t } from './texts.js';
import { COMMANDS, hint, run } from './commands.js';
import { closePicture } from './dialogs.js';
import { openMenu } from './menu.js';
import { ADJUSTS, commandButton } from './layers.js';
import { swatches } from './colour.js';
import { TOOLS } from './app.js';

const themes = [['light', 'Js.Theme.Light', 'sun'], ['dark', 'Js.Theme.Dark', 'moon'], ['system', 'Js.Theme.System', 'palette']];

/** Phones have one arrangement and no keyboard. */
const phone = () => matchMedia('(max-width: 759px)').matches;

function logout() {
  const form = el('form', { method: 'post', action: '/Account/Logout', hidden: true, 'data-logout': true }, document.querySelector('[data-page-token] input').cloneNode());
  document.body.append(form);
  form.requestSubmit();
}

const commands = (...ids) => ids.map(id => (id === '-' ? id : { command: id }));

/** Everything the editor can do, in the order of the menu. */
function mainMenu(app) {
  const { user, version } = app.config, { host } = app, theme = window.MatUi.theme.get(), can = id => COMMANDS[id].can(app);
  const about = host ? { text: t('Js.Menu.About'), small: version, icon: 'info', run: () => host.show('about') }
    : user ? { text: t('Js.Menu.About'), small: version, icon: 'info', href: '/About' } : { text: t('Js.Menu.Home'), small: version, icon: 'info', href: '/' };
  const { picture } = app, { edit } = picture || {}, { page } = picture?.file?.place || {};
  return [
    ...commands('new', 'open', 'save', 'saveAs'),
    edit && { command: 'give', text: t('Js.Cmd.Give', edit.app) }, edit?.url && { text: t('Js.Menu.Back', edit.app), icon: 'external', run: () => app.places ? app.places.visit(edit.url) : window.open(edit.url, '_blank', 'noopener') },
    { command: 'export' }, can('share') && { command: 'share' }, page && { text: t('Js.Menu.Versions'), icon: 'history', run: () => app.places.visit(page) },
    ...commands('close'),
    app.doc && '-',
    ...(app.doc ? [
      { text: t('Js.Menu.Edit'), icon: 'edit', items: commands('undo', 'redo', '-', 'cut', 'copy', 'copyMerged', 'paste', 'clear', 'fillFore', '-', 'rename') },
      { text: t('Js.Menu.Selection'), icon: 'square-dashed', items: commands('selectAll', 'deselect', 'invertSelection', 'feather', 'selectContent', '-', 'toLayer', 'cropSelection') },
      { text: t('Js.Menu.Picture'), icon: 'image', items: commands('imageSize', 'canvasSize', '-', 'turnRight', 'turnLeft', 'turnHalf', 'flipH', 'flipV', '-', 'flatten') },
      { text: t('Js.Menu.Layer'), icon: 'layers', items: [...commands('addLayer', 'addImage', 'addFill', 'duplicateLayer', 'mergeLayer', 'toPixels', '-', 'effects'),
        ...(app.layer.mask ? commands('switchMask', 'invertMask', 'removeMask') : commands('addMask')), ...commands('lockLayer', '-', 'groupLayer', 'ungroup', 'layerUp', 'layerDown', '-', 'removeLayer')] },
      { text: t('Js.Menu.Adjust'), icon: 'contrast', items: commands(...ADJUSTS) },
      { text: t('Js.Menu.Filter'), icon: 'sparkles', items: commands('blur', 'sharpen', 'pixelate', 'noise') }] : []),
    // on a phone there is no bar with the pictures
    app.pictures.length > 1 && { text: t('Js.Panel.Pictures'), icon: 'image', items: app.pictures.map(p => ({ text: p.name, icon: 'image', checked: p === app.picture, run: () => app.select(p) })) },
    '-',
    user && { text: t('Js.Menu.Pictures'), icon: 'folder', href: '/Pictures' },
    { text: t('Js.Menu.View'), icon: 'eye', items: [
      ...(can('fit') ? commands('fit', 'actual', 'zoomIn', 'zoomOut', 'panels') : []), !phone() && { text: t('Js.Menu.Floating'), icon: 'layers', toggle: true, checked: app.floating, run: () => app.setFloating(!app.floating) },
      // the app around the editor decides about light and dark
      ...(host ? [] : ['-', { heading: t('Js.Theme.Title') }, ...themes.map(([value, text, mark]) => ({ text: t(text), icon: mark, checked: theme === value, run: () => window.MatUi.theme.set(value) }))])] },
    !phone() && { command: 'shortcuts' }, '-',
    host && { text: t('Js.Menu.Start'), icon: 'home', run: () => host.show('home') }, host && { text: t('Js.Menu.Settings'), icon: 'settings', run: () => host.show('settings') },
    !user && !host && { text: t('Js.Menu.SignIn'), icon: 'login', href: '/Account/Login' }, about
  ];
}

export function fileBar(app) {
  const logo = el('button.mp-logo', { 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('Js.Menu.Label'), title: t('Js.Menu.Label') }, icon('matpixel'), icon('chevron-down'));
  logo.addEventListener('click', () => openMenu(app, logo, mainMenu(app)));
  const name = el('span.mp-title__name'), savedText = el('span.mp-state__text'), saved = el('span.mp-state', { role: 'status' }, el('span.mp-state__dot'), savedText);
  const title = el('button.mp-title', { title: t('Js.Cmd.Rename'), onclick: () => run(app, 'rename') }, name);
  const node = el('div.mp-bar.mp-bar--file', {}, logo, el('span.mp-bar__line.mp-title-line'), title, saved, el('span.mp-bar__line'), commandButton(app, 'undo'), commandButton(app, 'redo'));
  const show = () => {
    title.hidden = !app.picture;
    node.querySelector('.mp-title-line').hidden = !app.picture;
    name.textContent = app.picture?.name || '';
    title.classList.toggle('is-unsaved', !!app.picture && app.isUnsaved(app.picture));
    const text = app.busy ? t('Js.State.Busy') : { saving: t('Js.State.Saving'), saved: app.host ? t('Js.State.Kept') : t('Js.State.Saved'), failed: t('Js.State.Failed'), off: t('Js.State.Off') }[app.saving] || '';
    savedText.textContent = text;
    saved.title = text;
    saved.dataset.state = app.busy ? 'busy' : app.saving;
    saved.hidden = !text;
    document.title = app.picture ? `${app.picture.name} – MatPixel` : 'MatPixel';
  };
  app.on('pictures busy saving files changed', show);
  show();
  return node;
}

export function picturesBar(app) {
  const add = el('button.mp-btn', { 'aria-label': t('Js.Pictures.Add'), title: t('Js.Pictures.Add'), 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(app, add, [{ command: 'new' }, { command: 'open' }]) }, icon('plus'));
  const strip = el('div.mp-pictures', { role: 'group', 'aria-label': t('Js.Panel.Pictures') });
  const node = el('div.mp-bar.mp-bar--pictures', {}, strip, add);
  const tiles = new Map();

  function make(picture) {
    const canvas = el('canvas', { width: 1, height: 1, 'aria-hidden': 'true' });
    const button = el('button.mp-picture__open', { onclick: () => app.select(picture), onauxclick: e => { if (e.button === 1) { closePicture(app, picture); } } }, canvas);
    const close = el('button.mp-picture__close', { onclick: () => closePicture(app, picture) }, icon('x'));
    return { node: el('div.mp-picture', {}, button, close), button, close, canvas, drawn: null };
  }

  function show() {
    for (const [picture, tile] of tiles) { if (!app.pictures.includes(picture)) { tile.node.remove(); tiles.delete(picture); } }
    for (const picture of app.pictures) {
      if (!tiles.has(picture)) { const tile = make(picture); tiles.set(picture, tile); strip.append(tile.node); }
      const tile = tiles.get(picture), chosen = picture === app.picture;
      tile.button.setAttribute('aria-current', String(chosen));
      tile.button.setAttribute('aria-label', picture.name);
      tile.button.title = picture.name;
      tile.close.setAttribute('aria-label', t('Js.Pictures.Close', picture.name));
      tile.close.title = t('Js.Cmd.Close');
      tile.node.classList.toggle('is-active', chosen);
      if (chosen) { tile.node.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
    node.hidden = !app.pictures.length;
  }

  // The small picture of what is shown follows a moment later; the others need one only when they have none yet (drafts.js brings theirs along).
  const draw = later(500, async () => {
    const { engine } = app;
    for (const picture of [...app.pictures]) {
      const { doc } = picture.history, tile = tiles.get(picture);
      if (!tile || tile.drawn === doc || (picture !== app.picture && picture.small)) { if (tile && !tile.drawn) { paintSmall(tile.canvas, picture.small); tile.drawn = doc; } continue; }
      if (engine.gpu.lost) { return; }
      if (engine.stroke) { draw(); return; }
      await engine.prepare(doc);
      const small = await engine.small(doc, doc.layers, 144);
      if (!small || picture.history.doc !== doc) { continue; }
      picture.small = small;
      paintSmall(tile.canvas, small);
      tile.drawn = doc;
    }
  });
  app.on('pictures', () => { show(); draw(); });
  app.on('document', draw);
  show();
  return node;
}

const initials = name => name.trim().split(/\s+/).filter((w, i, all) => i === 0 || i === all.length - 1).map(w => [...w][0].toUpperCase()).join('');

/** Saving and export, and on narrow windows the buttons that open the panels on the right. */
export function outBar(app, sheets) {
  // a photo of another app: the first thing to do is giving it back
  const button = el('button.mat-btn.mat-btn--primary.mp-export', { onclick: () => run(app, app.picture?.edit ? 'give' : 'export') }), show = () => {
    const { edit } = app.picture || {}, words = edit ? t('Js.Cmd.Give', edit.app) : t('Js.Export.Ok');
    button.replaceChildren(icon(edit ? 'check' : 'image-down'), el('span', {}, words));
    button.title = edit ? [words, edit.place].filter(Boolean).join(': ') : hint('export');
    button.classList.toggle('is-give', !!edit);
    button.disabled = !app.doc;
  };
  app.on('pictures', show);
  show();
  const panel = (name, text, mark) => el('button.mp-btn.mp-only-narrow', { title: text, 'aria-label': text, 'aria-expanded': 'false', 'data-sheet': name, onclick: () => sheets.toggle(name) }, icon(mark));
  const { user } = app.config;
  const person = user && el('button.mp-avatar', { title: user.name, 'aria-label': t('Js.Menu.Account'), 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(app, person, [
    { text: user.name, small: user.email, icon: 'user', href: '/Account' }, { text: t('Js.Menu.Pictures'), icon: 'folder', href: '/Pictures' }, '-', { text: t('Js.Menu.SignOut'), icon: 'logout', run: logout }], { end: true }) }, initials(user.name));
  return el('div.mp-bar.mp-bar--out', {}, panel('colour', t('Js.Panel.Colour'), 'palette'), panel('layers', t('Js.Panel.Layers'), 'layers'), commandButton(app, 'save'), button, person);
}

export function toolBar(app, state, sheets) {
  const tools = TOOLS.map(id => el('button.mp-tool', { title: hint(id), 'aria-label': hint(id), 'data-tool': id, onclick: () => { app.setTool(id); sheets.close(); } }, icon(COMMANDS[id].icon), el('span', {}, t(COMMANDS[id].text))));
  const show = () => tools.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === app.tool)));
  app.on('tool', show);
  show();
  const sheet = (name, text, mark) => el('button.mp-tool.mp-only-phone', { 'aria-label': text, 'aria-expanded': 'false', 'data-sheet': name, onclick: () => sheets.toggle(name) }, icon(mark), el('span', {}, text));
  // on a phone the tools can be pushed sideways, colour and layers stay
  app.on('tool', () => tools.find(b => b.dataset.tool === app.tool)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  return el('div.mp-bar.mp-bar--tools', { role: 'toolbar', 'aria-label': t('Js.Panel.Tools'), 'aria-orientation': 'vertical' }, el('div.mp-tools', {}, tools),
    el('span.mp-bar__line.mp-not-phone'), el('div.mp-not-phone', {}, swatches(app, state, { chosen: () => sheets.open('colour') })),
    sheet('colour', t('Js.Panel.Colour'), 'palette'), sheet('layers', t('Js.Panel.Layers'), 'layers'));
}

export function zoomBar(app) {
  const value = el('button.mp-zoom', { title: hint('actual'), onclick: () => run(app, 'actual') });
  const show = () => { const z = app.engine.view.z * 100; value.textContent = `${z < 10 ? Math.round(z * 10) / 10 : Math.round(z)} %`; value.setAttribute('aria-label', t('Js.Zoom.Value', value.textContent)); };
  const node = el('div.mp-bar.mp-bar--zoom', { role: 'group', 'aria-label': t('Js.Panel.Zoom') }, commandButton(app, 'zoomOut'), value, commandButton(app, 'zoomIn'), commandButton(app, 'fit'));
  app.on('view', show);
  app.on('pictures', () => { node.hidden = !app.picture; });
  node.hidden = !app.picture;
  show();
  return node;
}

export function greeting(app) {
  const node = el('div.mp-greeting', {}, el('span.mp-greeting__mark', {}, icon('matpixel')), el('h1', {}, t('Js.Start.Title')), el('p', {}, t('Js.Start.Text')),
    el('div.mp-greeting__buttons', {}, el('button.mat-btn.mat-btn--primary', { onclick: () => run(app, 'open') }, icon('folder-open'), t('Js.Start.Open')), el('button.mat-btn.mat-btn--secondary', { onclick: () => run(app, 'new') }, icon('file-new'), t('Js.Start.New'))));
  const show = () => { node.hidden = !!app.picture || app.waiting; };
  app.on('pictures', show);
  show();
  return node;
}
