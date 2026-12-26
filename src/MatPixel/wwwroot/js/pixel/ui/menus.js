/* What is in the menus. One list for both: the menu of the editor's own header (mainMenu) and the menus an app around the editor draws (menuBar, native.js). Entries as in menu.js; the ones
   without a command have an `id`, by which the app names them. */
import { t } from './texts.js';
import { COMMANDS } from './commands.js';
import { ADJUSTS } from './layers.js';

const themes = [['light', 'Js.Theme.Light', 'sun'], ['dark', 'Js.Theme.Dark', 'moon'], ['system', 'Js.Theme.System', 'palette']];

/** Phones have one arrangement and no keyboard. */
const phone = () => matchMedia('(max-width: 759px)').matches;

const commands = (...ids) => ids.map(id => (id === '-' ? id : { command: id }));
const can = (app, id) => COMMANDS[id].can(app);

/** Opening, saving, giving back, sharing, closing: in groups. */
function files(app) {
  const { edit, file } = app.picture || {}, { page } = file?.place || {};
  return [
    commands('new', 'open'),
    [...commands('save', 'saveAs'), edit && { command: 'give', text: t('Js.Cmd.Give', edit.app) },
      edit?.url && { id: 'back', text: t('Js.Menu.Back', edit.app), icon: 'external', run: () => app.places ? app.places.visit(edit.url) : window.open(edit.url, '_blank', 'noopener') }],
    [{ command: 'export' }, can(app, 'share') && { command: 'share' }, page && { id: 'versions', text: t('Js.Menu.Versions'), icon: 'history', run: () => app.places.visit(page) }],
    commands('close')
  ].map(group => group.filter(Boolean));
}

const EDIT = commands('undo', 'redo', '-', 'cut', 'copy', 'copyMerged', 'paste', 'clear', 'fillFore', '-', 'rename');
const SELECTION = commands('selectAll', 'deselect', 'invertSelection', 'feather', 'selectContent', '-', 'toLayer', 'cropSelection');
const PICTURE = commands('imageSize', 'canvasSize', '-', 'turnRight', 'turnLeft', 'turnHalf', 'flipH', 'flipV', '-', 'flatten');
const layer = (...masks) => commands('addLayer', 'addImage', 'addFill', 'duplicateLayer', 'mergeLayer', 'toPixels', '-', 'effects', ...masks, 'lockLayer', '-', 'groupLayer', 'ungroup', 'layerUp', 'layerDown', '-', 'removeLayer');
const FILTER = commands('blur', 'sharpen', 'pixelate', 'noise');

const start = app => ({ id: 'home', text: t('Js.Menu.Start'), icon: 'home', run: () => app.host.show('home') });
const settings = app => ({ id: 'settings', text: t('Js.Menu.Settings'), icon: 'settings', run: () => app.host.show('settings') });
const about = app => ({ id: 'about', text: t('Js.Menu.About'), small: app.config.version, icon: 'info', run: () => app.host.show('about') });

/** Everything the editor can do, in one menu. */
export function mainMenu(app) {
  const { user, version } = app.config, { host } = app, theme = window.MatUi.theme.get();
  const last = host ? about(app) : user ? { text: t('Js.Menu.About'), small: version, icon: 'info', href: '/About' } : { text: t('Js.Menu.Home'), small: version, icon: 'info', href: '/' };
  return [
    ...files(app).flat(), app.doc && '-',
    ...(app.doc ? [
      { text: t('Js.Menu.Edit'), icon: 'edit', items: EDIT }, { text: t('Js.Menu.Selection'), icon: 'square-dashed', items: SELECTION }, { text: t('Js.Menu.Picture'), icon: 'image', items: PICTURE },
      { text: t('Js.Menu.Layer'), icon: 'layers', items: layer(...(app.layer.mask ? ['switchMask', 'invertMask', 'removeMask'] : ['addMask'])) },
      { text: t('Js.Menu.Adjust'), icon: 'contrast', items: commands(...ADJUSTS) }, { text: t('Js.Menu.Filter'), icon: 'sparkles', items: FILTER }] : []),
    // on a phone there is no bar with the pictures
    app.pictures.length > 1 && { text: t('Js.Panel.Pictures'), icon: 'image', items: app.pictures.map(p => ({ text: p.name, icon: 'image', checked: p === app.picture, run: () => app.select(p) })) },
    '-',
    user && { text: t('Js.Menu.Pictures'), icon: 'folder', href: '/Pictures' },
    { text: t('Js.Menu.View'), icon: 'eye', items: [
      ...(can(app, 'fit') ? commands('fit', 'actual', 'zoomIn', 'zoomOut', 'panels') : []), !phone() && { text: t('Js.Menu.Floating'), icon: 'layers', toggle: true, checked: app.floating, run: () => app.setFloating(!app.floating) },
      // the app around the editor decides about light and dark
      ...(host ? [] : ['-', { heading: t('Js.Theme.Title') }, ...themes.map(([value, text, mark]) => ({ text: t(text), icon: mark, checked: theme === value, run: () => window.MatUi.theme.set(value) }))])] },
    !phone() && { command: 'shortcuts' }, '-',
    host && start(app), host && settings(app),
    !user && !host && { text: t('Js.Menu.SignIn'), icon: 'login', href: '/Account/Login' }, last
  ];
}

/** The same as the menus of a program. They stay as they are whatever is chosen: what does not fit at the moment is only off. */
export const menuBar = app => [
  { id: 'file', text: t('Js.Menu.File'), items: [...files(app).flatMap(group => [...group, '-']), start(app), settings(app)] },
  { id: 'edit', text: t('Js.Menu.Edit'), items: EDIT },
  { id: 'selection', text: t('Js.Menu.Selection'), items: SELECTION },
  { id: 'picture', text: t('Js.Menu.Picture'), items: PICTURE },
  { id: 'layer', text: t('Js.Menu.Layer'), items: layer('-', 'addMask', 'switchMask', 'invertMask', 'removeMask', '-') },
  { id: 'adjust', text: t('Js.Menu.Adjust'), items: commands(...ADJUSTS) },
  { id: 'filter', text: t('Js.Menu.Filter'), items: FILTER },
  { id: 'view', text: t('Js.Menu.View'), items: [...commands('fit', 'actual', 'zoomIn', 'zoomOut', '-', 'panels', 'shortcuts', '-'), about(app)] }
];
