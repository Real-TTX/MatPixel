/* What every dialog of the editor is made of. They are dialogs of the toolkit (window.MatUi). */
import { el, icon } from './dom.js';
import { t } from './texts.js';

const { MatUi } = window;
let count = 0;

/** A dialog with a form. submit() may give a text that names a problem, or true; then it stays open. other: { text, run } a second way out. size: 'sm' (a few fields), '' or 'xl'.
    closed: how it ended, 'ok', 'other' or something else. Without `ok` there is only the cross. */
export function dialog({ title: text, mark, body, ok, submit, other = null, wide = false, size = wide ? '' : 'sm', closed = null }) {
  const id = `mp-dialog-${++count}`, title = text.replace(/\s*…$/, '');   // the dots of a menu say that this dialog comes
  const error = el('p.mp-dialog__error', { role: 'alert', hidden: true });
  const button = ok && el('button.mat-btn.mat-btn--primary', { type: 'submit' }, ok);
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
    ok && el('div.mat-dialog__foot', {}, el('div.mat-btn-row.mat-btn-row--plain', {}, button, el('button.mat-btn.mat-btn--secondary', { 'data-dialog-close': true }, t('Js.Dialog.Cancel')),
      other && [el('span.mat-btn-row__spacer'), el('button.mat-btn.mat-btn--danger', { onclick: () => { MatUi.dialog.close(node, 'other'); other.run(); } }, other.text)]))));
  node.addEventListener('close', () => { closed?.(node.returnValue); setTimeout(() => node.remove()); });
  document.body.append(node);
  MatUi.dialog.open(node);
  return node;
}

export function field(label, input, unit) {
  input.id ||= `mp-field-${++count}`;
  input.classList.add('mat-input');
  return el('div.mat-field', {}, el('label.mat-label', { htmlFor: input.id }, label), unit ? el('div.mat-input-group', {}, input, el('span.mat-input-addon', {}, unit)) : input);
}

/** Several choices, one of them chosen: [{ value, text, swatch, icon }]. */
export function choice(label, name, options, value, change) {
  return el('fieldset.mp-choice', {}, el('legend.mat-label', {}, label), el('div.mp-choice__row', {}, options.map(o =>
    el('label.mp-choice__item', {}, el('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange: () => change(o.value) }), o.swatch && el(`span.mp-choice__swatch.mp-choice__swatch--${o.swatch}`), o.icon && icon(o.icon), el('span', {}, o.text)))));
}
