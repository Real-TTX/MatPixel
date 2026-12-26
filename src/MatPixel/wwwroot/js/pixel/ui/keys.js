/* The keyboard: commands (commands.js) unless somebody types into a field or a dialog is open. Space for panning and Escape during a stroke are in pointer.js. */
import { commandOf, COMMANDS, run } from './commands.js';
import { isAsking } from './dialog.js';

/** Does this element want the letters itself? (A dialog that was just closed still has the focus for a moment.) */
export const isTyping = node => !!node?.closest?.('input:not([type=range]):not([type=radio]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable]') && !node.closest('dialog:not([open])');

// what works from inside a field, because no field needs it
const EVERYWHERE = ['new', 'open', 'save', 'saveAs', 'export', 'shortcuts'];
/** What belongs to the field somebody types into. */
const OF_FIELD = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'];

export function startKeys(app, state) {
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || isAsking() || document.querySelector('.mp-menu')) { return; }
    if (e.key === 'Escape' && !app.panels) { app.setPanels(true); return; }
    const id = commandOf(e);
    if (!id) { return; }
    if (isTyping(e.target) && !EVERYWHERE.includes(id)) {
      // a menu of the system would take what the page leaves alone, and turn the picture while somebody writes
      if (app.host?.draws('head') && (e.metaKey || e.ctrlKey) && !OF_FIELD.includes(id)) { e.preventDefault(); }
      return;
    }
    // arrows belong to a slider, Enter to a button that has the focus
    if (id === 'nudge' && e.target.closest('input, [role=slider], [role=tab], [role=group]')) { return; }
    if (id === 'apply' && e.target.closest('button, a, input, summary')) { return; }
    // Tab moves the focus for whoever works with the keyboard; for a hand on the mouse it hides the panels
    if (id === 'panels' && app.panels && !state.pointer) { return; }
    // the browser brings what is on the clipboard with an event of its own (editor.js); an app around the editor is asked for it, and its menu must not paste a second time
    if (COMMANDS[id].native && !app.host) { return; }
    e.preventDefault();
    if ((e.repeat && !COMMANDS[id].repeat) || state.acting) { return; }
    run(app, id, e.key);
  });
}
