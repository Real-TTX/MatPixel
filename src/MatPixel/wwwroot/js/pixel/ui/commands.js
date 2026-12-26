/* Every command once: its text, its icon, its keys, when it can run and what it does. The menu, the buttons, the keyboard and the list of shortcuts all read this.
   Keys: 'ctrl+z' (⌘ on a Mac). A browser keeps Ctrl+N and Ctrl+Shift+N for itself, so those have a second one with Alt; the first one that works here is shown.
   open: something that waits for "Apply" may stay open (app.session); every other command ends it first.   repeat: holding the key down goes on.   native: the browser has the key. */
import { t } from './texts.js';
import * as d from '../core/document.js';
import * as dialogs from './dialogs.js';
import * as edit from './edit.js';
import * as save from './save.js';
import { SETTINGS } from './app.js';
import { move, multiply } from '../core/matrix.js';
import { moveNow, Transform } from './tools/move.js';
import { share } from './share.js';
import { openAdjust, openEffects, openFill, openFilter } from './card.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const inWindow = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
let reserved = ['ctrl+n', 'ctrl+w', 'ctrl+shift+n'];
/** In an app no tab and no window of a browser wants these keys. */
export const freeKeys = () => { reserved = []; };

const always = () => true;
const picture = app => !!app.doc;
const chosen = app => !!app.doc?.selection;
const layer = app => app.layer;
const group = app => layer(app)?.kind === 'group';
const pixels = app => layer(app)?.kind === 'pixels' && !app.doc.onMask;
const masked = app => !!layer(app)?.mask;
/** Something lies on the layer that a filter or an effect can work with. */
const solid = app => !!layer(app) && !['group', 'adjust'].includes(app.layer.kind);

const tool = (name, text, icon, key) => ({ text, icon, keys: [key], can: always, open: true, run: app => app.setTool(name) });

/** S again takes the next form. */
function nextForm(app) {
  if (app.tool !== 'select') { app.setTool('select'); return; }
  const { form } = SETTINGS.select;
  app.setSetting('form', form[(form.indexOf(app.tools.select.form) + 1) % form.length]);
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
let shifted = false;
document.addEventListener('keydown', e => { shifted = e.shiftKey; }, true);
/** Arrow keys: the pixels with the move tool, the line of the selection with the selection tool. */
function nudge(app, key) {
  const by = ARROWS[key];
  if (!by) { return; }
  const [x, y] = by.map(n => n * (shifted ? 10 : 1));
  if (app.tool === 'move') { moveNow(app, s => s.set(multiply(move(x, y), s.matrix)), 'nudge'); return; }
  const { doc, engine } = app, moved = engine.warpSelection(doc, doc.selection, move(x, y));
  app.commit(d.select(doc, moved), { text: t('Js.Step.Select'), icon: 'square-dashed' }, null, 'nudge selection');
}

const adjust = type => ({ text: edit.ADJUST[type].text, icon: edit.ADJUST[type].icon, keys: [], can: picture, run: app => { edit.addAdjust(app, type); openAdjust(app); } });
const filter = (type, text, icon) => ({ text, icon, keys: [], can: pixels, run: app => openFilter(app, type) });
const transform = change => app => moveNow(app, change);

export const COMMANDS = {
  // files
  new: { text: 'Js.Cmd.New', icon: 'file-new', keys: ['ctrl+n', 'alt+n'], can: always, run: dialogs.newPicture },
  open: { text: 'Js.Cmd.Open', icon: 'folder-open', keys: ['ctrl+o'], can: always, run: app => save.pick(app, false) },
  save: { text: 'Js.Cmd.Save', icon: 'save', keys: ['ctrl+s'], can: picture, run: app => save.save(app) },
  saveAs: { text: 'Js.Cmd.SaveAs', icon: 'save-as', keys: ['ctrl+shift+s'], can: picture, run: app => save.save(app, { ask: true }) },
  export: { text: 'Js.Cmd.Export', icon: 'image-down', keys: ['ctrl+e'], can: picture, run: dialogs.exportPicture },
  give: { text: 'Js.Cmd.GiveBack', icon: 'check', keys: [], can: app => !!app.picture?.edit, run: app => save.give(app) },
  share: { text: 'Js.Cmd.Share', icon: 'link', keys: [], can: app => picture(app) && !!app.places?.canLink, run: share },
  rename: { text: 'Js.Cmd.Rename', icon: 'edit', keys: ['f2'], can: picture, open: true, run: dialogs.renamePicture },
  close: { text: 'Js.Cmd.Close', icon: 'x', keys: ['ctrl+w'], can: picture, run: app => dialogs.closePicture(app, app.picture) },
  // edit
  undo: { text: 'Js.Cmd.Undo', icon: 'undo', keys: ['ctrl+z'], repeat: true, open: true, can: app => picture(app) && (app.history.canUndo || (!!app.session && !app.session.passive)), run: app => app.undo() },
  redo: { text: 'Js.Cmd.Redo', icon: 'redo', keys: ['ctrl+y', 'ctrl+shift+z'], repeat: true, open: true, can: app => picture(app) && app.history.canRedo && (!app.session || !!app.session.passive), run: app => app.redo() },
  cut: { text: 'Js.Cmd.Cut', icon: 'cut', keys: ['ctrl+x'], can: solid, run: app => app.work(() => edit.cut(app)) },
  copy: { text: 'Js.Cmd.Copy', icon: 'copy', keys: ['ctrl+c'], can: solid, run: app => app.work(() => edit.copy(app)) },
  copyMerged: { text: 'Js.Cmd.CopyMerged', icon: 'layers', keys: ['ctrl+shift+c'], can: picture, run: app => app.work(() => edit.copy(app, { merged: true })) },
  paste: { text: 'Js.Cmd.Paste', icon: 'paste', keys: ['ctrl+v'], native: true, can: always, run: app => save.paste(app) },
  clear: { text: 'Js.Cmd.Clear', icon: 'trash', keys: ['delete'], can: picture, run: edit.clear },
  fillFore: { text: 'Js.Cmd.FillFore', icon: 'fill', keys: ['backspace'], can: picture, run: app => edit.fillWith(app) },
  apply: { text: 'Js.Cmd.Apply', icon: 'check', keys: ['enter'], open: true, can: app => !!app.session && app.session.ready !== false, run: app => app.apply() },
  cancel: { text: 'Js.Cmd.Cancel', icon: 'x', keys: ['escape'], open: true, can: app => !!app.session || chosen(app), run: app => { if (app.session) { app.cancel(); } else { edit.deselect(app); } } },
  // selection
  selectAll: { text: 'Js.Cmd.SelectAll', icon: 'square-dashed', keys: ['ctrl+a'], can: picture, run: edit.selectAll },
  deselect: { text: 'Js.Cmd.Deselect', icon: 'deselect', keys: ['ctrl+d'], can: chosen, run: edit.deselect },
  invertSelection: { text: 'Js.Cmd.Invert', icon: 'contrast', keys: ['ctrl+i'], can: picture, run: edit.invertSelection },
  feather: { text: 'Js.Cmd.Feather', icon: 'feather', keys: [], can: chosen, run: dialogs.feather },
  selectContent: { text: 'Js.Cmd.SelectContent', icon: 'scan', keys: [], can: app => solid(app) || (masked(app) && app.doc.onMask), run: edit.selectContent },
  toLayer: { text: 'Js.Cmd.ToLayer', icon: 'copy-plus', keys: ['ctrl+j'], can: app => chosen(app) && solid(app), run: app => app.work(() => edit.toNewLayer(app)) },
  cropSelection: { text: 'Js.Cmd.CropSelection', icon: 'crop', keys: ['ctrl+shift+x'], can: chosen, run: edit.cropToSelection },
  // picture
  imageSize: { text: 'Js.Cmd.ImageSize', icon: 'scaling', keys: ['ctrl+r'], can: picture, run: dialogs.imageSize },
  canvasSize: { text: 'Js.Cmd.CanvasSize', icon: 'expand', keys: ['ctrl+shift+r'], can: picture, run: dialogs.canvasSize },
  turnRight: { text: 'Js.Cmd.TurnRight', icon: 'rotate-cw', keys: [], can: picture, run: app => edit.turn(app, 1) },
  turnLeft: { text: 'Js.Cmd.TurnLeft', icon: 'rotate-ccw', keys: [], can: picture, run: app => edit.turn(app, -1) },
  turnHalf: { text: 'Js.Cmd.TurnHalf', icon: 'refresh', keys: [], can: picture, run: app => edit.turn(app, 2) },
  flipH: { text: 'Js.Cmd.FlipH', icon: 'flip-h', keys: [], can: picture, run: app => edit.flip(app, true) },
  flipV: { text: 'Js.Cmd.FlipV', icon: 'flip-v', keys: [], can: picture, run: app => edit.flip(app, false) },
  flatten: { text: 'Js.Cmd.Flatten', icon: 'merge', keys: ['ctrl+shift+f'], can: app => picture(app) && (app.doc.layers.length > 1 || layer(app).kind !== 'pixels'), run: edit.flattenAll },
  // tools
  move: tool('move', 'Js.Tool.Move', 'move', 'm'),
  select: { ...tool('select', 'Js.Tool.Select', 'square-dashed', 's'), run: nextForm },
  crop: tool('crop', 'Js.Tool.Crop', 'crop', 'c'),
  brush: tool('brush', 'Js.Tool.Brush', 'brush', 'b'),
  eraser: tool('eraser', 'Js.Tool.Eraser', 'eraser', 'e'),
  clone: tool('clone', 'Js.Tool.Clone', 'stamp', 'l'),
  fill: tool('fill', 'Js.Tool.Fill', 'fill', 'f'),
  gradient: tool('gradient', 'Js.Tool.Gradient', 'gradient', 'g'),
  text: tool('text', 'Js.Tool.Text', 'type', 't'),
  shape: tool('shape', 'Js.Tool.Shape', 'shapes', 'o'),
  pipette: tool('pipette', 'Js.Tool.Pipette', 'pipette', 'k'),
  hand: tool('hand', 'Js.Tool.Hand', 'hand', 'h'),
  smaller: { text: 'Js.Cmd.Smaller', icon: 'minus', keys: ['['], open: true, can: app => !!app.settings, run: app => app.stepSize(-1), repeat: true },
  larger: { text: 'Js.Cmd.Larger', icon: 'plus', keys: [']'], open: true, can: app => !!app.settings, run: app => app.stepSize(1), repeat: true },
  swap: { text: 'Js.Cmd.Swap', icon: 'swap', keys: ['x'], can: always, open: true, run: app => app.swapColours() },
  nudge: { text: 'Js.Cmd.Nudge', icon: 'move', keys: Object.keys(ARROWS).flatMap(k => [k.toLowerCase(), `shift+${k.toLowerCase()}`]), repeat: true, open: true, can: app => picture(app) && (app.tool === 'move' ? !app.session || app.session instanceof Transform : app.tool === 'select' && chosen(app)), run: nudge },
  // layers
  addLayer: { text: 'Js.Cmd.AddLayer', icon: 'plus', keys: ['ctrl+shift+n', 'alt+shift+n'], can: picture, run: edit.addLayer },
  addImage: { text: 'Js.Cmd.AddImage', icon: 'image-plus', keys: [], can: picture, run: app => save.pick(app, true) },
  addFill: { text: 'Js.Cmd.AddFill', icon: 'fill', keys: [], can: picture, run: app => { edit.addFill(app); openFill(app); } },
  duplicateLayer: { text: 'Js.Cmd.DuplicateLayer', icon: 'copy-plus', keys: ['ctrl+shift+d'], can: picture, run: edit.duplicateLayer },
  renameLayer: { text: 'Js.Layer.Rename', icon: 'edit', keys: [], can: picture, run: app => dialogs.renameLayer(app, app.layer) },
  mergeLayer: { text: 'Js.Cmd.Merge', icon: 'merge', keys: ['ctrl+m'], can: edit.canMerge, run: edit.mergeLayer },
  removeLayer: { text: 'Js.Cmd.RemoveLayer', icon: 'trash', keys: ['ctrl+shift+delete'], can: app => picture(app) && app.doc.layers.length > d.insideOf(app.doc, app.doc.active).length + 1 && !d.isLocked(app.doc, app.layer), run: edit.removeLayer },
  groupLayer: { text: 'Js.Cmd.Group', icon: 'folder-plus', keys: ['ctrl+g'], can: picture, run: edit.groupLayer },
  ungroup: { text: 'Js.Cmd.Ungroup', icon: 'ungroup', keys: ['ctrl+shift+g'], can: app => group(app) && d.insideOf(app.doc, app.layer.id).length > 0, run: edit.ungroup },
  toPixels: { text: 'Js.Cmd.ToPixels', icon: 'grid', keys: [], can: app => ['text', 'shape', 'fill'].includes(layer(app)?.kind), run: edit.toPixels },
  lockLayer: { text: 'Js.Cmd.Lock', icon: 'lock', keys: [], can: picture, checked: app => !!layer(app)?.locked, run: app => edit.setLayer(app, app.layer.id, { locked: !app.layer.locked }) },
  layerUp: { text: 'Js.Cmd.LayerUp', icon: 'arrow-up', keys: [], can: app => picture(app) && d.shiftLayer(app.doc, app.doc.active, true) !== app.doc, run: app => edit.shiftLayer(app, app.doc.active, true) },
  layerDown: { text: 'Js.Cmd.LayerDown', icon: 'arrow-down', keys: [], can: app => picture(app) && d.shiftLayer(app.doc, app.doc.active, false) !== app.doc, run: app => edit.shiftLayer(app, app.doc.active, false) },
  effects: { text: 'Js.Cmd.Effects', icon: 'sparkles', keys: [], can: solid, run: openEffects },
  addMask: { text: 'Js.Cmd.AddMask', icon: 'mask', keys: [], can: app => picture(app) && !masked(app), run: edit.addMask },
  removeMask: { text: 'Js.Cmd.RemoveMask', icon: 'trash', keys: [], can: masked, run: edit.removeMask },
  invertMask: { text: 'Js.Cmd.InvertMask', icon: 'contrast', keys: [], can: masked, run: edit.invertMask },
  switchMask: { text: 'Js.Cmd.SwitchMask', icon: 'eye', keys: [], can: masked, checked: app => !!layer(app)?.mask?.on, run: edit.switchMask },
  // adjustments and filters
  adjustLight: adjust('light'), adjustLevels: adjust('levels'), adjustCurves: adjust('curves'), adjustColour: adjust('colour'), adjustMono: adjust('mono'),
  blur: filter('blur', 'Js.Filter.Blur', 'droplet'), sharpen: filter('sharpen', 'Js.Filter.Sharpen', 'triangle'), pixelate: filter('pixels', 'Js.Filter.Pixels', 'grid'), noise: filter('noise', 'Js.Filter.Noise', 'noise'),
  // while something is in the hand
  mirrorH: { text: 'Js.Cmd.MirrorH', icon: 'flip-h', keys: [], open: true, can: solid, run: transform(s => s.mirror(true)) },
  mirrorV: { text: 'Js.Cmd.MirrorV', icon: 'flip-v', keys: [], open: true, can: solid, run: transform(s => s.mirror(false)) },
  quarter: { text: 'Js.Cmd.Quarter', icon: 'rotate-cw', keys: [], open: true, can: solid, run: transform(s => s.quarter(1)) },
  // view
  zoomIn: { text: 'Js.Cmd.ZoomIn', icon: 'plus', keys: ['ctrl++', 'ctrl+='], can: picture, open: true, run: app => app.step(1), repeat: true },
  zoomOut: { text: 'Js.Cmd.ZoomOut', icon: 'minus', keys: ['ctrl+-'], can: picture, open: true, run: app => app.step(-1), repeat: true },
  actual: { text: 'Js.Cmd.Actual', icon: 'maximize', keys: ['ctrl+0'], can: picture, open: true, run: app => app.zoom(1) },
  fit: { text: 'Js.Cmd.Fit', icon: 'fit', keys: ['ctrl+b'], can: picture, open: true, run: app => app.fit() },
  panels: { text: 'Js.Cmd.Panels', icon: 'eye-off', keys: ['tab'], can: picture, open: true, run: app => app.setPanels(!app.panels) },
  shortcuts: { text: 'Js.Cmd.Shortcuts', icon: 'keyboard', keys: ['f1'], can: always, open: true, run: app => dialogs.shortcuts(app, COMMANDS, keyText) }
};

/** key: the key somebody pressed, for a command with several of them. */
export function run(app, id, key = null) {
  const command = COMMANDS[id];
  if (!command.can(app)) { return false; }
  if (!command.open) { app.settle(); if (!command.can(app)) { return false; } }
  command.run(app, key);
  return true;
}

const NAMES = { ctrl: 'Js.Key.Ctrl', shift: 'Js.Key.Shift', alt: 'Js.Key.Alt', delete: 'Js.Key.Delete', backspace: 'Js.Key.Backspace', enter: 'Js.Key.Enter', escape: 'Js.Key.Escape', tab: 'Js.Key.Tab' };
const MARKS = { ctrl: '⌘', shift: '⇧', alt: '⌥', delete: '⌦', backspace: '⌫', enter: '↩', escape: 'esc', tab: '⇥' };
let layout = null;
navigator.keyboard?.getLayoutMap?.().then(map => { layout = map; }).catch(() => { /* the names of an English keyboard */ });

/** The first key of a command that works here ('ctrl+z'), or undefined. */
export const firstKey = id => COMMANDS[id].keys.find(k => inWindow.matches || !reserved.includes(k));

/** It as it is written on this keyboard ("Strg+Z", "⌘Z"), or ''. */
export function keyText(id) {
  if (id === 'nudge') { return t('Js.Key.Arrows'); }
  const key = firstKey(id);
  if (!key) { return ''; }
  const parts = key.endsWith('++') ? [...key.slice(0, -2).split('+'), '+'] : key.split('+');
  const written = parts.map(p => {
    if (MAC && MARKS[p]) { return MARKS[p]; }
    if (NAMES[p]) { return t(NAMES[p]); }
    if (p === '[' || p === ']') { return (layout?.get(p === '[' ? 'BracketLeft' : 'BracketRight') || p).toUpperCase(); }
    return p === '-' ? '−' : p.toUpperCase();
  });
  return written.join(MAC ? '' : '+');
}

/** "Rückgängig (Strg+Z)" for a button without words. */
export const hint = id => { const key = keyText(id); return key ? `${t(COMMANDS[id].text)} (${key})` : t(COMMANDS[id].text); };

/** The command a key press means, or null. */
export function commandOf(e) {
  const pressed = (MAC ? e.metaKey : e.ctrlKey) ? 'ctrl+' : '';
  // AltGr writes characters: it is no Alt
  const alt = e.altKey && !(e.ctrlKey && !MAC) ? 'alt+' : '';
  if (e.ctrlKey && e.altKey) { return null; }
  const names = [e.key.toLowerCase()];
  if (alt && e.code.startsWith('Key')) { names.push(e.code.slice(3).toLowerCase()); }
  if (e.code === 'BracketLeft' && !pressed) { names.push('['); }
  if (e.code === 'BracketRight' && !pressed) { names.push(']'); }
  for (const name of names) {
    for (const shift of e.shiftKey ? ['shift+', ''] : ['']) {
      // Shift is only left out for characters that need it (Ctrl and +)
      if (!shift && e.shiftKey && /^[a-z]$|^.{2,}$/.test(name)) { continue; }
      const key = pressed + alt + shift + name;
      const hit = Object.keys(COMMANDS).find(id => COMMANDS[id].keys.includes(key));
      if (hit) { return hit; }
    }
  }
  return null;
}
