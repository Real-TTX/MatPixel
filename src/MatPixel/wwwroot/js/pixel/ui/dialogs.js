/* The dialogs: a new picture, a name, export, the list of shortcuts; and choosing files. They are dialogs of the toolkit (window.MatUi). */
import { el, icon } from './dom.js';
import { t, number } from './texts.js';
import { sizeProblem } from '../core/tiles.js';
import { COMMANDS, keyText } from './commands.js';

const { MatUi } = window;
let count = 0;

/** A dialog with a form. submit() may give a text that names a problem; then it stays open. */
function dialog({ title, mark, body, ok, submit, wide = false }) {
  const id = `mp-dialog-${++count}`;
  const error = el('p.mp-dialog__error', { role: 'alert', hidden: true });
  const button = ok && el('button.mat-btn.mat-btn--primary', { type: 'submit' }, ok);
  const node = el(`dialog.mat-dialog${wide ? '' : '.mat-dialog--sm'}`, { id, 'aria-labelledby': `${id}-title` },
    el('form.mat-dialog__form', {
      method: 'dialog', novalidate: true,
      onsubmit: async e => {
        e.preventDefault();
        if (!submit || button.classList.contains('is-loading')) { return; }
        button.classList.add('is-loading');
        try {
          const problem = await submit();
          error.hidden = !problem;
          error.textContent = problem || '';
          if (!problem) { MatUi.dialog.close(node, 'ok'); }
        } finally { button.classList.remove('is-loading'); }
      }
    },
    el('div.mat-dialog__head', {}, icon(mark), el('h2.mat-dialog__title', { id: `${id}-title` }, title),
      el('button.mat-btn.mat-btn--ghost.mat-btn--icon.mat-dialog__close', { 'data-dialog-close': true, 'aria-label': t('Js.Dialog.Close') }, icon('x'))),
    el('div.mat-dialog__body', {}, body, error),
    ok && el('div.mat-dialog__foot', {}, el('div.mat-btn-row.mat-btn-row--plain', {}, button, el('button.mat-btn.mat-btn--secondary', { 'data-dialog-close': true }, t('Js.Dialog.Cancel'))))));
  node.addEventListener('close', () => setTimeout(() => node.remove()));
  document.body.append(node);
  MatUi.dialog.open(node);
  return node;
}

function field(label, input, unit) {
  input.id ||= `mp-field-${++count}`;
  input.classList.add('mat-input');
  return el('div.mat-field', {}, el('label.mat-label', { htmlFor: input.id }, label), unit ? el('div.mat-input-group', {}, input, el('span.mat-input-addon', {}, unit)) : input);
}

/** Several choices, one of them chosen: [{ value, text }]. */
function choice(label, name, options, value, change) {
  return el('fieldset.mp-choice', {}, el('legend.mat-label', {}, label), el('div.mp-choice__row', {}, options.map(o =>
    el('label.mp-choice__item', {}, el('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange: () => change(o.value) }), o.swatch && el(`span.mp-choice__swatch.mp-choice__swatch--${o.swatch}`), el('span', {}, o.text)))));
}

const PRESETS = [
  { text: 'Js.Size.Screen', width: 1920, height: 1080 }, { text: 'Js.Size.Square', width: 1080, height: 1080 }, { text: 'Js.Size.Story', width: 1080, height: 1920 },
  { text: 'Js.Size.A4', width: 2480, height: 3508 }, { text: 'Js.Size.Photo', width: 6000, height: 4000 }
];

export const sizeText = (width, height) => {
  const problem = sizeProblem(width, height);
  return problem === 'side' ? t('Js.Problem.Side') : problem === 'pixels' ? t('Js.Problem.Pixels') : problem ? t('Js.Problem.Size') : '';
};

export function newPicture(app) {
  let background = 'white';
  const name = el('input', { value: '', maxLength: 120, placeholder: t('Js.Picture.Untitled'), autocomplete: 'off' });
  const side = value => el('input', { type: 'number', min: 1, max: 20000, step: 1, value, inputMode: 'numeric', required: true, oninput: () => mark() });
  const width = side(1920), height = side(1080);
  const presets = PRESETS.map(p => el('button.mp-preset', { onclick: () => { width.value = p.width; height.value = p.height; mark(); } },
    el('span.mp-preset__shape', { 'data-shape': p.width === p.height ? 'square' : p.width > p.height ? 'wide' : 'tall' }), el('span', {}, t(p.text)), el('small', {}, `${p.width} × ${p.height}`)));
  function mark() { presets.forEach((b, i) => b.setAttribute('aria-pressed', String(PRESETS[i].width === +width.value && PRESETS[i].height === +height.value))); }
  mark();
  dialog({
    title: t('Js.Cmd.New'), mark: 'file-new', ok: t('Js.New.Create'), wide: true,
    body: el('div.mp-form', {}, el('div.mp-presets', { role: 'group', 'aria-label': t('Js.New.Presets') }, presets),
      el('div.mp-form__pair', {}, field(t('Js.New.Width'), width, 'px'), field(t('Js.New.Height'), height, 'px')),
      choice(t('Js.New.Background'), 'mp-background', [{ value: 'white', text: t('Js.New.White'), swatch: 'white' }, { value: 'back', text: t('Js.New.Back'), swatch: 'back' }, { value: 'none', text: t('Js.New.Transparent'), swatch: 'none' }], background, v => { background = v; }),
      field(t('Js.Picture.Name'), name)),
    submit: async () => {
      const w = Number(width.value), h = Number(height.value), problem = sizeText(w, h);
      if (problem) { return problem; }
      await app.create({ name: name.value.trim() || t('Js.Picture.Untitled'), width: w, height: h, background: background === 'white' ? { r: 255, g: 255, b: 255 } : background === 'back' ? app.back : null });
      return '';
    }
  });
}

/** Says what could not be opened. */
export function tell(problems) {
  for (const { name, reason } of problems) {
    MatUi.toast(reason === 'side' ? t('Js.Problem.FileSide', name) : reason === 'pixels' ? t('Js.Problem.FilePixels', name) : t('Js.Problem.File', name), { tone: 'danger' });
  }
}

export function pickFiles(app, asLayer) {
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  input.addEventListener('change', async () => { const files = [...input.files]; input.remove(); tell(await app.open(files, { asLayer })); });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input);
  input.click();
}

export async function renamePicture(app) {
  const name = await MatUi.prompt(t('Js.Picture.Name'), { title: t('Js.Cmd.Rename'), value: app.picture.name, ok: t('Js.Dialog.Rename') });
  if (name !== null) { app.rename(name); }
}

export async function renameLayer(app, layer) {
  const name = await MatUi.prompt(t('Js.Layer.Name'), { title: t('Js.Layer.Rename'), value: layer.name, ok: t('Js.Dialog.Rename') });
  if (name !== null && app.doc) { app.setLayer(layer.id, { name }); }
}

/** Asks only when something would be lost: a step since the last export. */
export async function closePicture(app, picture) {
  const { history } = picture;
  if (history.revision !== picture.exported && !(await MatUi.confirm(t('Js.Close.Text', picture.name), { title: t('Js.Cmd.Close'), ok: t('Js.Close.Ok'), danger: true }))) { return; }
  app.close(picture);
}

const fileName = name => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/[. ]+$/, '') || 'MatPixel';

export function download(blob, name) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export function exportPicture(app) {
  const { doc, picture } = app;
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem('mp-export') || '{}'); } catch { /* the defaults */ }
  let type = kept.type === 'jpg' ? 'jpg' : 'png';
  const name = el('input', { value: picture.name, maxLength: 120, autocomplete: 'off' });
  const quality = el('input.mat-range', { type: 'range', min: 40, max: 100, value: Number.isFinite(kept.quality) ? kept.quality : 90, 'aria-label': t('Js.Export.Quality'), oninput: () => show() });
  const value = el('output');
  const row = el('div.mp-form__range', {}, el('div', {}, el('span.mat-label', {}, t('Js.Export.Quality')), value), quality);
  function show() { row.hidden = type !== 'jpg'; value.textContent = `${quality.value} %`; quality.style.setProperty('--mat-range', `${(quality.value - 40) / 0.6}%`); }
  show();
  dialog({
    title: t('Js.Cmd.Export'), mark: 'image-down', ok: t('Js.Export.Ok'),
    body: el('div.mp-form', {},
      choice(t('Js.Export.Format'), 'mp-format', [{ value: 'png', text: 'PNG' }, { value: 'jpg', text: 'JPG' }], type, v => { type = v; show(); }),
      row, field(t('Js.Export.Name'), name),
      el('p.mp-muted', {}, t('Js.Export.Size', number(doc.width), number(doc.height)))),
    submit: async () => {
      try {
        const blob = await app.export({ type: type === 'jpg' ? 'image/jpeg' : 'image/png', quality: quality.value / 100 });
        download(blob, `${fileName(name.value.trim() || picture.name)}.${type}`);
        try { localStorage.setItem('mp-export', JSON.stringify({ type, quality: Number(quality.value) })); } catch { /* private window */ }
        return '';
      } catch (e) { console.warn('export', e); return t('Js.Problem.Export'); }
    }
  });
}

const GROUPS = [
  ['Js.Shortcuts.Tools', ['brush', 'eraser', 'pipette', 'hand', 'smaller', 'larger', 'swap']],
  ['Js.Shortcuts.Layers', ['addLayer', 'duplicateLayer', 'mergeLayer', 'removeLayer']],
  ['Js.Shortcuts.Picture', ['new', 'open', 'export', 'undo', 'redo']],
  ['Js.Shortcuts.View', ['zoomIn', 'zoomOut', 'actual', 'fit', 'panels']]
];

export function shortcuts() {
  const row = (text, keys) => el('div.mp-keys__row', {}, el('span', {}, text), el('kbd', {}, keys));
  dialog({
    title: t('Js.Cmd.Shortcuts'), mark: 'keyboard', wide: true,
    body: el('div.mp-keys', {}, GROUPS.map(([title, ids]) => el('section', {}, el('h3', {}, t(title)), ids.map(id => row(t(COMMANDS[id].text), keyText(id))),
      title === 'Js.Shortcuts.Tools' && [row(t('Js.Shortcuts.Line'), t('Js.Shortcuts.LineKeys')), row(t('Js.Shortcuts.Back'), t('Js.Shortcuts.BackKeys')), row(t('Js.Shortcuts.Pick'), t('Js.Shortcuts.PickKeys'))],
      title === 'Js.Shortcuts.View' && [row(t('Js.Shortcuts.Wheel'), t('Js.Shortcuts.WheelKeys')), row(t('Js.Shortcuts.Pan'), t('Js.Shortcuts.PanKeys'))])))
  });
}
