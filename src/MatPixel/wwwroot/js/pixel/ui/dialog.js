/* The dialogs of the editor: a form (form.js) that waits for an answer. The page shows it as a dialog of the toolkit (window.MatUi), an app around the editor that draws them itself gets the form
   (native-forms.js). What needs more than fields (the places, a link) makes its own with dialog(). */
import { el, icon } from './dom.js';
import { t } from './texts.js';
import { field, fieldsOf, form } from './form.js';

export { field };
const { MatUi } = window;
let count = 0;

/** The dialogs an app around the editor shows, the last one lies on top; waiting: that app shows one of its own. */
const open = [];
let waiting = 0;
export const openDialogs = () => open;
/** Somebody has to answer first. */
export const isAsking = () => open.length > 0 || waiting > 0 || !!document.querySelector('dialog[open]');

/** While the app around the editor asks something itself (its dialog of the files). */
export async function whileAsking(app, work) {
  waiting++; app.emit('dialogs');
  try { return await work(); } finally { waiting--; app.emit('dialogs'); }
}

const drawn = app => !!app.host?.draws('dialogs');

/** Asks with a form. values: { key: value } to begin with. change(values, key): what else changes with a value. hidden(values): the keys that have no use now.
    submit(values): a text that names a problem, or true, and the dialog stays open. ok, cancel: the words of the buttons, without `ok` there is only the cross. other: { text, run } a second way out.
    Gives 'ok', 'other' or null when somebody changed their mind. */
export function ask(app, { title: text, icon: mark, fields, values = {}, change = () => {}, hidden = () => [], submit = () => '', ok = null, cancel = t('Js.Dialog.Cancel'), other = null, danger = false, wide = false }) {
  const title = text.replace(/\s*…$/, '');   // the dots of a menu say that this dialog comes
  return new Promise(resolve => {
    const now = form({
      kind: 'dialog', title, icon: mark, fields, wide, values, problem: '', busy: false,
      buttons: [ok && { id: 'ok', text: ok, look: danger ? 'danger' : 'main' }, { id: 'cancel', text: ok ? cancel : t('Js.Dialog.Close') }, other && { id: 'other', text: other.text, look: 'danger' }].filter(Boolean),
      get hidden() { return hidden(values); },
      set(key, value) { values[key] = value; change(values, key); }
    });
    if (!drawn(app)) {
      const all = fieldsOf(now), { set } = now;
      now.set = (key, value) => { set(key, value); all.show(); };
      dialog({ title, mark, ok, cancel, other, danger, wide, body: el('div.mp-form', {}, all.nodes), submit: () => submit(values), closed: how => resolve(how === 'ok' || how === 'other' ? how : null) });
      all.show();
      return;
    }
    const end = how => { const i = open.indexOf(now); if (i >= 0) { open.splice(i, 1); app.emit('dialogs'); resolve(how); } };
    now.press = async id => {
      if (now.busy) { return; }
      if (id !== 'ok') { end(id === 'other' && other ? 'other' : null); if (id === 'other') { other?.run?.(); } return; }
      if (!ok) { return; }
      now.busy = true; app.emit('dialogs');
      let problem = true;
      try { problem = await submit(values); } finally { now.busy = false; now.problem = typeof problem === 'string' ? problem : ''; app.emit('dialogs'); }
      if (!problem) { end('ok'); }
    };
    open.push(now); app.emit('dialogs');
  });
}

/** A question with yes or no. */
export async function confirm(app, text, { title, ok, danger = false }) {
  if (!drawn(app)) { return MatUi.confirm(text, { title, ok, danger }); }
  return await ask(app, { title, icon: danger ? 'alert' : 'help-circle', fields: [{ kind: 'hint', label: text }], ok, danger }) === 'ok';
}

/** Asks for one line: the text, or null. */
export async function prompt(app, label, { title, value, ok }) {
  if (!drawn(app)) { return MatUi.prompt(label, { title, value, ok }); }
  const values = { text: value };
  return await ask(app, { title, icon: 'edit', fields: [{ kind: 'text', key: 'text', label }], values, ok }) === 'ok' ? values.text : null;
}

/** A dialog of the page. submit() as in ask(). size: 'sm' (a few fields), '' or 'xl'. closed: how it ended, 'ok', 'other' or something else. */
export function dialog({ title: text, mark, body, ok, cancel = t('Js.Dialog.Cancel'), submit, other = null, danger = false, wide = false, size = wide ? '' : 'sm', closed = null }) {
  const id = `mp-dialog-${++count}`, title = text.replace(/\s*…$/, '');
  const error = el('p.mp-dialog__error', { role: 'alert', hidden: true });
  const button = ok && el(`button.mat-btn.mat-btn--${danger ? 'danger' : 'primary'}`, { type: 'submit' }, ok);
  const node = el(`dialog.mat-dialog${size ? `.mat-dialog--${size}` : ''}`, { id, 'aria-labelledby': `${id}-title` },
    el('form.mat-dialog__form', {
      method: 'dialog', novalidate: true,
      onsubmit: async e => {
        e.preventDefault();
        if (!submit || button.classList.contains('is-loading')) { return; }
        button.classList.add('is-loading');
        try {
          const problem = await submit();
          error.hidden = typeof problem !== 'string' || !problem;
          error.textContent = error.hidden ? '' : problem;
          if (!problem) { MatUi.dialog.close(node, 'ok'); }
        } finally { button.classList.remove('is-loading'); }
      }
    },
    el('div.mat-dialog__head', {}, icon(mark), el('h2.mat-dialog__title', { id: `${id}-title` }, title),
      el('button.mat-btn.mat-btn--ghost.mat-btn--icon.mat-dialog__close', { 'data-dialog-close': true, 'aria-label': t('Js.Dialog.Close') }, icon('x'))),
    el('div.mat-dialog__body', {}, body, error),
    ok && el('div.mat-dialog__foot', {}, el('div.mat-btn-row.mat-btn-row--plain', {}, button, el('button.mat-btn.mat-btn--secondary', { 'data-dialog-close': true }, cancel),
      other && [el('span.mat-btn-row__spacer'), el('button.mat-btn.mat-btn--danger', { onclick: () => { MatUi.dialog.close(node, 'other'); other.run?.(); } }, other.text)]))));
  node.addEventListener('close', () => { closed?.(node.returnValue); setTimeout(() => node.remove()); });
  document.body.append(node);
  MatUi.dialog.open(node);
  return node;
}
