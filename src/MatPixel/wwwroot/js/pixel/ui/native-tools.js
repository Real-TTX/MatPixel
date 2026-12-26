/* The tools of a window whose bars the app around the editor draws (docs/HOST.md, "Parts the app draws", part "tools"): the tools with the two colours, the options of the tool, the zoom.
   Every order of the app has a number; the state that answers it carries that number, so the app knows which states are older than what somebody has just done. */
import { t } from './texts.js';
import { COMMANDS, hint } from './commands.js';
import { TOOLS } from './app.js';
import { PANELS, zoomText } from './bars.js';
import { fontGroups, ownFonts } from './fonts.js';
import { toolOptions } from './options.js';
import { toHex } from '../core/color.js';

const COLOURS = [['fore', 'Js.Colour.Fore'], ['back', 'Js.Colour.Back']];

export class Tools {
  /** native: sends what these functions say (native.js). */
  constructor(app, state, sheets, native) {
    Object.assign(this, { app, state, sheets, native, n: 0, fonts: [], options: toolOptions(app, state) });
    app.on('view colour panels sheet', () => native.soon());
    ownFonts(app.host).then(fonts => { this.fonts = fonts; native.soon(); });
  }

  /** Every tool with its options. What is a function belongs to the page and does not get into the JSON. */
  all() {
    const fonts = fontGroups(this.fonts).flatMap(([group, names]) => names.map(name => ({ value: name, text: name, group })));
    return { tools: TOOLS.map(id => ({ id, text: t(COMMANDS[id].text), icon: COMMANDS[id].icon, hint: hint(id), options: this.options[id].map(o => (o.kind === 'font' ? { ...o, options: fonts } : o)) })) };
  }

  now() {
    const { app, state, sheets } = this, options = this.options[app.tool].filter(o => o.key), values = app.shown;
    return {
      n: this.n, id: app.tool, values: Object.fromEntries(options.filter(o => o.kind !== 'button').map(({ key }) => [key, values[key]])),
      hidden: options.filter(o => o.only && !o.only(values)).map(o => o.key), on: options.filter(o => o.pressed?.(app)).map(o => o.key), zoom: zoomText(app),
      colours: COLOURS.map(([id, text]) => ({ id, text: t(text), colour: toHex(app[id]), on: state.colour === id })),
      panels: sheets.areUsed ? PANELS.map(([id, text, icon]) => ({ id, text: t(text), icon, on: sheets.current === id })) : [], bare: !app.panels
    };
  }

  // ---- what somebody chose there -------------------------------------------------------------------------------------------

  /** Carries an order out if it can be, and answers in any case: after the next frame, or without one when nobody sees the page. */
  follow(n, run, isFree = this.native.isFree) {
    if (isFree) { run(); }
    this.n = Math.max(this.n, Number(n) || 0);
    let answered = false;
    const answer = () => { if (!answered) { answered = true; this.native.send(); } };
    requestAnimationFrame(() => setTimeout(answer));
    setTimeout(answer, 60);
  }

  choose({ id, n }) { this.follow(n, () => { if (TOOLS.includes(id)) { this.app.setTool(id); this.sheets.close(); } }); }

  /** An option of the tool that is shown; one of another tool comes too late. */
  set({ tool, key, value, live, n }) {
    this.follow(n, () => {
      const { app } = this, option = tool === app.tool && this.options[tool].find(o => o.key === key);
      if (!option) { return; }
      if (option.run) { option.run(app); } else { app.setSetting(key, value, live === true); }
    });
  }

  colour({ id, n }) { this.follow(n, () => { if (COLOURS.some(([name]) => name === id)) { this.state.colour = id; this.app.emit('colour', id); this.sheets.open('colour'); } }); }
  panel({ id, n }) { this.follow(n, () => { if (PANELS.some(([name]) => name === id)) { this.sheets.toggle(id); } }); }
}
