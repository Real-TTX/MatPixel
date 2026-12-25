/* Every command once: its text, its icon, its keys, when it can run and what it does. The menu, the buttons, the keyboard and the list of shortcuts all read this.
   Keys: 'ctrl+z' (⌘ on a Mac). A browser keeps Ctrl+N and Ctrl+Shift+N for itself, so those have a second one with Alt; the first one that works here is shown. */
import { t } from './texts.js';
import * as dialogs from './dialogs.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const inWindow = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
const RESERVED = ['ctrl+n', 'ctrl+w', 'ctrl+shift+n'];

const hasPicture = app => !!app.doc;
const always = () => true;

export const COMMANDS = {
  new: { text: 'Js.Cmd.New', icon: 'file-new', keys: ['ctrl+n', 'alt+n'], can: always, run: dialogs.newPicture },
  open: { text: 'Js.Cmd.Open', icon: 'folder-open', keys: ['ctrl+o'], can: always, run: app => dialogs.pickFiles(app, false) },
  rename: { text: 'Js.Cmd.Rename', icon: 'pen-tool', keys: ['f2'], can: hasPicture, run: dialogs.renamePicture },
  close: { text: 'Js.Cmd.Close', icon: 'x', keys: ['ctrl+w'], can: hasPicture, run: app => dialogs.closePicture(app, app.picture) },
  export: { text: 'Js.Cmd.Export', icon: 'image-down', keys: ['ctrl+s'], can: hasPicture, run: dialogs.exportPicture },
  undo: { text: 'Js.Cmd.Undo', icon: 'undo', keys: ['ctrl+z'], can: app => hasPicture(app) && app.history.canUndo, run: app => app.undo() },
  redo: { text: 'Js.Cmd.Redo', icon: 'redo', keys: ['ctrl+y', 'ctrl+shift+z'], can: app => hasPicture(app) && app.history.canRedo, run: app => app.redo() },
  brush: { text: 'Js.Tool.Brush', icon: 'brush', keys: ['b'], can: always, run: app => app.setTool('brush') },
  eraser: { text: 'Js.Tool.Eraser', icon: 'eraser', keys: ['e'], can: always, run: app => app.setTool('eraser') },
  pipette: { text: 'Js.Tool.Pipette', icon: 'pipette', keys: ['k'], can: always, run: app => app.setTool('pipette') },
  hand: { text: 'Js.Tool.Hand', icon: 'hand', keys: ['h'], can: always, run: app => app.setTool('hand') },
  smaller: { text: 'Js.Cmd.Smaller', icon: 'minus', keys: ['['], can: app => !!app.settings, run: app => app.stepSize(-1), repeat: true },
  larger: { text: 'Js.Cmd.Larger', icon: 'plus', keys: [']'], can: app => !!app.settings, run: app => app.stepSize(1), repeat: true },
  swap: { text: 'Js.Cmd.Swap', icon: 'swap', keys: ['x'], can: always, run: app => app.swapColours() },
  addLayer: { text: 'Js.Cmd.AddLayer', icon: 'plus', keys: ['ctrl+shift+n', 'alt+shift+n'], can: hasPicture, run: app => app.addLayer() },
  addImage: { text: 'Js.Cmd.AddImage', icon: 'image-plus', keys: [], can: hasPicture, run: app => dialogs.pickFiles(app, true) },
  duplicateLayer: { text: 'Js.Cmd.DuplicateLayer', icon: 'copy-plus', keys: ['ctrl+shift+d'], can: hasPicture, run: app => app.duplicateLayer() },
  mergeLayer: { text: 'Js.Cmd.Merge', icon: 'merge', keys: ['ctrl+m'], can: app => app.canMerge, run: app => app.mergeLayer() },
  removeLayer: { text: 'Js.Cmd.RemoveLayer', icon: 'trash', keys: ['ctrl+shift+delete'], can: app => hasPicture(app) && app.doc.layers.length > 1, run: app => app.removeLayer() },
  zoomIn: { text: 'Js.Cmd.ZoomIn', icon: 'plus', keys: ['ctrl++', 'ctrl+='], can: hasPicture, run: app => app.step(1), repeat: true },
  zoomOut: { text: 'Js.Cmd.ZoomOut', icon: 'minus', keys: ['ctrl+-'], can: hasPicture, run: app => app.step(-1), repeat: true },
  actual: { text: 'Js.Cmd.Actual', icon: 'maximize', keys: ['ctrl+0'], can: hasPicture, run: app => app.zoom(1) },
  fit: { text: 'Js.Cmd.Fit', icon: 'fit', keys: ['ctrl+b'], can: hasPicture, run: app => app.fit() },
  panels: { text: 'Js.Cmd.Panels', icon: 'eye-off', keys: ['tab'], can: hasPicture, run: app => app.setPanels(!app.panels) },
  shortcuts: { text: 'Js.Cmd.Shortcuts', icon: 'keyboard', keys: ['f1'], can: always, run: app => dialogs.shortcuts(app) }
};

export function run(app, id) {
  const command = COMMANDS[id];
  if (!command.can(app)) { return false; }
  command.run(app);
  return true;
}

const NAMES = { ctrl: 'Js.Key.Ctrl', shift: 'Js.Key.Shift', alt: 'Js.Key.Alt', delete: 'Js.Key.Delete', tab: 'Js.Key.Tab' };
const MARKS = { ctrl: '⌘', shift: '⇧', alt: '⌥', delete: '⌦', tab: '⇥' };
let layout = null;
navigator.keyboard?.getLayoutMap?.().then(map => { layout = map; }).catch(() => { /* the names of an English keyboard */ });

/** The key of a command as it is written on this keyboard ("Strg+Z", "⌘Z"), or ''. */
export function keyText(id) {
  const key = COMMANDS[id].keys.find(k => inWindow.matches || !RESERVED.includes(k));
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
