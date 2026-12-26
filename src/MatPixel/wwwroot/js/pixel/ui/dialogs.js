/* The dialogs: a new picture, a name, the sizes, a soft edge, export, the list of shortcuts. They are dialogs of the toolkit (window.MatUi). */
import { el, icon } from './dom.js';
import { t, number } from './texts.js';
import { sizeProblem } from '../core/tiles.js';
import { featherSelection, resize, setCanvas, setLayer } from './edit.js';
import { exportAs, exportTypes, save } from './save.js';

const { MatUi } = window;
let count = 0;

/** A dialog with a form. submit() may give a text that names a problem, or true; then it stays open. other: { text, run } a second way out. */
function dialog({ title: text, mark, body, ok, submit, other = null, wide = false }) {
  const id = `mp-dialog-${++count}`, title = text.replace(/\s*…$/, '');   // the dots of a menu say that this dialog comes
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
  const width = side(1920, () => mark()), height = side(1080, () => mark());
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

export async function renamePicture(app) {
  const name = await MatUi.prompt(t('Js.Picture.Name'), { title: t('Js.Cmd.Rename'), value: app.picture.name, ok: t('Js.Dialog.Rename') });
  if (name !== null) { app.rename(name); }
}

export async function renameLayer(app, layer) {
  const name = await MatUi.prompt(t('Js.Layer.Name'), { title: t('Js.Layer.Rename'), value: layer.name, ok: t('Js.Dialog.Rename') });
  if (name !== null && app.doc) { setLayer(app, layer.id, { name }); }
}

/** Asks only when something would be lost. */
export async function closePicture(app, picture) {
  if (picture === app.picture) { app.settle(); }
  if (!app.isUnsaved(picture)) { app.close(picture); return; }
  await app.select(picture);
  dialog({
    title: t('Js.Cmd.Close'), mark: 'x', ok: t('Js.Cmd.Save'), body: el('p', {}, t('Js.Close.Text', picture.name)), other: { text: t('Js.Close.Ok'), run: () => app.close(picture) },
    submit: async () => { if (!await save(app, { picture })) { return true; } app.close(picture); return ''; }
  });
}

const side = (value, input) => el('input', { type: 'number', min: 1, max: 20000, step: 1, value, inputMode: 'numeric', required: true, oninput: input });

export function imageSize(app) {
  const { doc } = app, ratio = doc.width / doc.height;
  const width = side(doc.width, () => { if (keep.checked && width.value) { height.value = Math.max(1, Math.round(width.value / ratio)); } show(); });
  const height = side(doc.height, () => { if (keep.checked && height.value) { width.value = Math.max(1, Math.round(height.value * ratio)); } show(); });
  const keep = el('input', { type: 'checkbox', checked: true, onchange: () => { if (keep.checked) { width.dispatchEvent(new Event('input')); } } }), crisp = el('input', { type: 'checkbox' });
  const steps = [25, 50, 75, 150, 200].map(p => el('button.mat-btn.mat-btn--secondary.mat-btn--sm', { onclick: () => { width.value = Math.max(1, Math.round(doc.width * p / 100)); height.value = Math.max(1, Math.round(doc.height * p / 100)); show(); } }, `${p} %`));
  const share = el('p.mp-muted');
  const show = () => { share.textContent = t('Js.Size.Share', number(doc.width), number(doc.height), number(width.value / doc.width * 100, 1)); };
  show();
  dialog({
    title: t('Js.Cmd.ImageSize'), mark: 'scaling', ok: t('Js.Cmd.Apply'),
    body: el('div.mp-form', {}, el('div.mp-form__pair', {}, field(t('Js.New.Width'), width, 'px'), field(t('Js.New.Height'), height, 'px')), el('div.mp-form__steps', {}, steps), share,
      el('label.mat-check', {}, keep, el('span', {}, t('Js.Size.Keep'))), el('label.mat-check', {}, crisp, el('span', {}, t('Js.Size.Crisp')))),
    submit: () => {
      const w = Number(width.value), h = Number(height.value), problem = sizeText(w, h);
      if (!problem && (w !== doc.width || h !== doc.height)) { resize(app, w, h, crisp.checked); }
      return problem;
    }
  });
}

export function canvasSize(app) {
  const { doc } = app, width = side(doc.width), height = side(doc.height), PLACES = [0, 0.5, 1];
  let at = [0.5, 0.5];
  const names = [['Js.Anchor.TopLeft', 'Js.Anchor.Top', 'Js.Anchor.TopRight'], ['Js.Anchor.Left', 'Js.Anchor.Middle', 'Js.Anchor.Right'], ['Js.Anchor.BottomLeft', 'Js.Anchor.Bottom', 'Js.Anchor.BottomRight']];
  const cells = PLACES.flatMap((y, row) => PLACES.map((x, column) => el('button.mp-anchor__cell', { title: t(names[row][column]), 'aria-label': t(names[row][column]), onclick: () => { at = [x, y]; show(); } })));
  const show = () => cells.forEach((c, i) => c.setAttribute('aria-pressed', String(at[0] === PLACES[i % 3] && at[1] === PLACES[Math.floor(i / 3)])));
  show();
  dialog({
    title: t('Js.Cmd.CanvasSize'), mark: 'expand', ok: t('Js.Cmd.Apply'),
    body: el('div.mp-form', {}, el('div.mp-form__pair', {}, field(t('Js.New.Width'), width, 'px'), field(t('Js.New.Height'), height, 'px')),
      el('div', {}, el('span.mat-label', {}, t('Js.Size.Anchor')), el('div.mp-anchor', { role: 'group', 'aria-label': t('Js.Size.Anchor') }, cells))),
    submit: () => {
      const w = Number(width.value), h = Number(height.value), problem = sizeText(w, h);
      if (!problem && (w !== doc.width || h !== doc.height)) { setCanvas(app, w, h, ...at); }
      return problem;
    }
  });
}

export function feather(app) {
  const radius = el('input', { type: 'number', min: 1, max: 250, step: 1, value: 10, inputMode: 'numeric' });
  dialog({
    title: t('Js.Cmd.Feather'), mark: 'feather', ok: t('Js.Cmd.Apply'), body: el('div.mp-form', {}, field(t('Js.Select.Feather'), radius, 'px')),
    submit: () => { const r = Number(radius.value); if (!(r >= 1 && r <= 250)) { return t('Js.Problem.Feather'); } featherSelection(app, r); return ''; }
  });
}

const FORMATS = { png: 'PNG', jpg: 'JPG', webp: 'WebP', psd: 'PSD', ora: 'OpenRaster' };
export async function exportPicture(app) {
  const { doc, picture } = app, types = await exportTypes(app);
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem('mp-export') || '{}'); } catch { /* the defaults */ }
  let type = types.includes(kept.type) ? kept.type : 'png';
  const name = el('input', { value: picture.name, maxLength: 120, autocomplete: 'off' });
  const quality = el('input.mat-range', { type: 'range', min: 40, max: 100, value: Number.isFinite(kept.quality) ? kept.quality : 90, 'aria-label': t('Js.Export.Quality'), oninput: () => show() });
  const value = el('output'), about = el('p.mp-muted');
  const row = el('div.mp-form__range', {}, el('div', {}, el('span.mat-label', {}, t('Js.Export.Quality')), value), quality);
  function show() {
    row.hidden = !['jpg', 'webp'].includes(type); value.textContent = `${quality.value} %`; quality.style.setProperty('--mat-range', `${(quality.value - 40) / 0.6}%`);
    about.textContent = `${t('Js.Export.Size', number(doc.width), number(doc.height))} ${type === 'psd' || type === 'ora' ? t('Js.Export.Layers') : type === 'jpg' ? t('Js.Export.White') : ''}`.trim();
  }
  show();
  dialog({
    title: t('Js.Cmd.Export'), mark: 'image-down', ok: t('Js.Export.Ok'),
    body: el('div.mp-form', {}, choice(t('Js.Export.Format'), 'mp-format', types.map(v => ({ value: v, text: FORMATS[v] })), type, v => { type = v; show(); }), row, field(t('Js.Export.Name'), name), about),
    submit: async () => {
      const problem = await exportAs(app, { type, quality: quality.value / 100, name: name.value.trim() || picture.name });
      if (problem === '') { try { localStorage.setItem('mp-export', JSON.stringify({ type, quality: Number(quality.value) })); } catch { /* private window */ } }
      return problem ?? true;
    }
  });
}

const GROUPS = [
  ['Js.Shortcuts.Tools', ['move', 'select', 'crop', 'brush', 'eraser', 'clone', 'fill', 'gradient', 'text', 'shape', 'pipette', 'hand', 'smaller', 'larger', 'swap']],
  ['Js.Menu.Selection', ['selectAll', 'deselect', 'invertSelection', 'toLayer', 'cropSelection', 'clear', 'fillFore']],
  ['Js.Menu.Edit', ['undo', 'redo', 'cut', 'copy', 'copyMerged', 'paste', 'apply', 'cancel', 'nudge']],
  ['Js.Shortcuts.Layers', ['addLayer', 'duplicateLayer', 'mergeLayer', 'groupLayer', 'ungroup', 'removeLayer']],
  ['Js.Shortcuts.Picture', ['new', 'open', 'save', 'saveAs', 'export', 'imageSize', 'canvasSize', 'flatten']],
  ['Js.Shortcuts.View', ['zoomIn', 'zoomOut', 'actual', 'fit', 'panels']]
];

/** commands, keyText: from commands.js, which needs the dialogs itself. */
export function shortcuts(commands, keyText) {
  const row = (text, keys) => el('div.mp-keys__row', {}, el('span', {}, text), el('kbd', {}, keys));
  const more = {
    'Js.Shortcuts.Tools': [[t('Js.Shortcuts.Line'), t('Js.Shortcuts.LineKeys')], [t('Js.Shortcuts.Back'), t('Js.Shortcuts.BackKeys')], [t('Js.Shortcuts.Pick'), t('Js.Shortcuts.PickKeys')], [t('Js.Shortcuts.Source'), t('Js.Shortcuts.SourceKeys')]],
    'Js.Menu.Selection': [[t('Js.Shortcuts.AddTo'), t('Js.Shortcuts.AddToKeys')], [t('Js.Shortcuts.TakeFrom'), t('Js.Shortcuts.TakeFromKeys')]],
    'Js.Shortcuts.View': [[t('Js.Shortcuts.Wheel'), t('Js.Shortcuts.WheelKeys')], [t('Js.Shortcuts.Pan'), t('Js.Shortcuts.PanKeys')]]
  };
  dialog({
    title: t('Js.Cmd.Shortcuts'), mark: 'keyboard', wide: true,
    body: el('div.mp-keys', {}, GROUPS.map(([title, ids]) => el('section', {}, el('h3', {}, t(title)), ids.map(id => row(t(commands[id].text), keyText(id))), (more[title] || []).map(([text, keys]) => row(text, keys)))))
  });
}
