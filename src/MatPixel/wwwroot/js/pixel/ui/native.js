/* The parts of the window that the app around the editor draws itself (docs/HOST.md, "Parts the app draws"): the head with the menus, the open pictures, saving and export, and the tools
   (native-tools.js), colour, layers and history (native-side.js). The page sends what they show and does what somebody chose in them. */
import { t } from './texts.js';
import { COMMANDS, firstKey, hint, keyText, run } from './commands.js';
import { smallPng } from '../core/io.js';
import { keepSmall, keptText } from './bars.js';
import { closePicture } from './dialogs.js';
import { isAsking } from './dialog.js';
import { isTyping } from './keys.js';
import { layerMenu } from './layers.js';
import { closeMenu } from './menu.js';
import { menuBar } from './menus.js';
import { Forms } from './native-forms.js';
import { Side } from './native-side.js';
import { Tools } from './native-tools.js';


/** An entry of a menu, as the app gets it. */
function told(item) {
  if (item === '-') { return { line: true }; }
  const { command, id = command, text, icon } = item, c = COMMANDS[command];
  return { id, text: text || t(c.text), icon: icon || c.icon, key: (c && firstKey(command)) || null, keys: (c && keyText(command)) || null };
}

const keys = () => Object.fromEntries(Object.entries(COMMANDS).flatMap(([id, { keys: all }]) => all.map(key => [key, id])));

export class Native {
  /** state: what the parts of the window share (editor.js); its `acting` says that a tool is at work. sheets: colour and layers as drawers. */
  constructor(app, state, sheets) {
    Object.assign(this, { app, state, told: new Map(), waiting: false, sending: null });
    this.parts = [['native/menus', () => this.menus()], ['native/head', () => this.head()]];
    this.tools = app.host.draws('tools') ? new Tools(app, state, sheets, this) : null;
    this.side = this.tools && app.host.draws('side') ? new Side(app, this, this.tools) : null;
    if (this.side) { this.parts.push(['native/side', () => this.side.all()], ['native/layers', () => this.side.layers()], ['native/history', () => this.side.history()], ['native/palette', () => this.side.palette()]); }
    const draws = ['values', 'dialogs'].filter(part => app.host.draws(part));
    this.forms = this.tools && draws.length ? new Forms(app, this, this.tools) : null;
    if (this.side && draws.includes('values')) { this.parts.push(['native/card', () => this.forms.card()], ['native/values', () => this.forms.values()], ['native/counts', () => this.forms.counts()]); }
    if (this.tools && draws.includes('dialogs')) { this.parts.push(['native/dialogs', () => this.forms.dialogs()], ['native/answers', () => this.forms.answers()]); }
    // the state of the tool closes what belongs together: it carries the number of the last order
    if (this.tools) { this.parts.push(['native/tools', () => this.tools.all()], ['native/tool', () => this.tools.now()]); }
    app.on('pictures document tool session busy saving files changed places look card-moved card-counts dialogs', () => this.soon());
    for (const name of ['focusin', 'focusout']) { document.addEventListener(name, () => this.soon()); }
    new MutationObserver(() => this.soon()).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: false });
    // whoever goes to the menus of the app is done with a menu of the page
    window.addEventListener('blur', () => closeMenu());
    keepSmall(app, picture => this.small(picture));
    this.soon();
  }

  /** A moment later, also while something changes all the time. */
  soon() {
    if (this.waiting) { return; }
    this.waiting = true;
    setTimeout(() => { this.waiting = false; this.send(); }, 30);
  }

  tell(item) { return told(item); }

  /** What is new, one request after the other: the last one counts. All of it is from the same moment. */
  send() {
    this.sending = (this.sending || Promise.resolve()).then(async () => {
      const now = this.parts.map(([path, make]) => { const value = make(); return { path, value, text: JSON.stringify(value) }; });
      for (const { path, value, text } of now) {
        if (this.told.get(path) === text) { continue; }
        await this.app.service.ask(path, { method: 'POST', json: value });
        this.told.set(path, text);
      }
    }).catch(e => { console.warn('native', e); });
  }

  menus() { return { menus: menuBar(this.app).map(({ id, text, items }) => ({ id, text, items: items.map(told) })), keys: keys() }; }

  head() {
    const { app } = this, { picture } = app, { edit } = picture || {}, give = edit && t('Js.Cmd.Give', edit.app);
    const ids = menuBar(app).flatMap(menu => menu.items).map(item => item.command).filter(Boolean), all = Object.keys(COMMANDS);
    return {
      off: all.filter(id => !COMMANDS[id].can(app)), marks: ids.filter(id => COMMANDS[id].checked), on: ids.filter(id => COMMANDS[id].checked?.(app)),
      pictures: app.pictures.map(p => ({ id: p.id, name: p.name, unsaved: app.isUnsaved(p) })), active: picture?.id ?? null,
      // a photo of another app: the first thing to do is giving it back
      main: edit ? { id: 'give', text: give, hint: [give, edit.place].filter(Boolean).join(': ') } : { id: 'export', text: t('Js.Export.Ok'), hint: hint('export') },
      saving: app.busy ? 'busy' : app.saving, text: keptText(app), typing: isAsking() ? 'dialog' : isTyping(document.activeElement) ? 'field' : null
    };
  }

  async small(picture) {
    try {
      const png = await smallPng(picture.small);
      if (!picture.closed) { await this.app.service.ask(`native/pictures/${picture.id}`, { method: 'PUT', body: png }); }
    } catch (e) { console.warn('native', e); }
  }

  // ---- what somebody chose there -------------------------------------------------------------------------------------------

  /** While a question waits for an answer or a tool is at work nothing else begins. */
  get isFree() { return !this.state.acting && !isAsking(); }

  run(id) {
    if (!this.isFree) { return; }
    closeMenu();
    if (Object.hasOwn(COMMANDS, id)) { run(this.app, id); return; }
    [...menuBar(this.app).flatMap(menu => menu.items), ...(this.app.doc ? layerMenu(this.app) : [])].find(item => item.id === id)?.run();
  }

  picture(id, close) {
    const picture = this.app.pictures.find(p => p.id === id);
    if (!picture || !this.isFree) { return; }
    closeMenu();
    if (close) { closePicture(this.app, picture); } else { this.app.select(picture); }
  }
}
