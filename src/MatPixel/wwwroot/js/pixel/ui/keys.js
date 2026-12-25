/* The keyboard: commands (commands.js) unless somebody types into a field or a dialog is open. Space for panning is in pointer.js. */
import { commandOf, COMMANDS, run } from './commands.js';

/** Does this element want the letters itself? */
export const isTyping = node => !!node?.closest?.('input:not([type=range]):not([type=radio]):not([type=checkbox]), textarea, select, [contenteditable]');

export function startKeys(app, state) {
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open], .mp-menu')) { return; }
    const id = commandOf(e);
    if (e.key === 'Escape' && !app.panels) { app.setPanels(true); return; }
    if (!id) { return; }
    // in a field only what no field needs: saving, a new picture …
    if (isTyping(e.target) && !['new', 'open', 'export', 'shortcuts'].includes(id)) { return; }
    // Tab moves the focus for whoever works with the keyboard; for a hand on the mouse it hides the panels
    if (id === 'panels' && app.panels && !state.pointer) { return; }
    e.preventDefault();
    if (e.repeat && !COMMANDS[id].repeat && !['undo', 'redo'].includes(id)) { return; }
    if (app.engine.stroke) { return; }
    run(app, id);
  });
}
