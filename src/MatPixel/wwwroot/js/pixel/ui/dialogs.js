/* What the editor asks for: a new picture, a name, the sizes, a soft edge, export; and the list of shortcuts. Every one is a form (dialog.js). */
import { ask, prompt } from './dialog.js';
import { t, number } from './texts.js';
import { sizeProblem } from '../core/tiles.js';
import { featherSelection, resize, setCanvas, setLayer } from './edit.js';
import { exportAs, exportTypes, save } from './save.js';

const PRESETS = [['Js.Size.Screen', 1920, 1080], ['Js.Size.Square', 1080, 1080], ['Js.Size.Story', 1080, 1920], ['Js.Size.A4', 2480, 3508], ['Js.Size.Photo', 6000, 4000]];
const MOST = 20000;

export const sizeText = (width, height) => {
  const problem = sizeProblem(width, height);
  return problem === 'side' ? t('Js.Problem.Side') : problem === 'pixels' ? t('Js.Problem.Pixels') : problem ? t('Js.Problem.Size') : '';
};

/** Width and height beside each other. */
const sides = () => [['width', 'Js.New.Width'], ['height', 'Js.New.Height']].map(([key, text]) => ({ kind: 'number', key, label: t(text), min: 1, max: MOST, step: 1, unit: 'px', pair: true }));

export function newPicture(app) {
  const values = { width: 1920, height: 1080, size: '1920x1080', background: 'white', name: '' };
  return ask(app, {
    title: t('Js.Cmd.New'), icon: 'file-new', ok: t('Js.New.Create'), wide: true, values,
    fields: [
      { kind: 'sizes', key: 'size', label: t('Js.New.Presets'), options: PRESETS.map(([text, w, h]) => ({ value: `${w}x${h}`, text: t(text), detail: `${w} × ${h}`, shape: w === h ? 'square' : w > h ? 'wide' : 'tall' })) },
      ...sides(),
      { kind: 'choice', key: 'background', label: t('Js.New.Background'), options: [['white', 'Js.New.White'], ['back', 'Js.New.Back'], ['none', 'Js.New.Transparent']].map(([value, text]) => ({ value, text: t(text), swatch: value })) },
      { kind: 'text', key: 'name', label: t('Js.Picture.Name'), placeholder: t('Js.Picture.Untitled') }],
    change(v, key) { if (key === 'size') { [v.width, v.height] = v.size.split('x').map(Number); } else { v.size = `${v.width}x${v.height}`; } },
    submit: async ({ width, height, background, name }) => {
      const problem = sizeText(width, height);
      if (problem) { return problem; }
      await app.create({ name: name.trim() || t('Js.Picture.Untitled'), width, height, background: background === 'white' ? { r: 255, g: 255, b: 255 } : background === 'back' ? app.back : null });
      return '';
    }
  });
}

export async function renamePicture(app) {
  const name = await prompt(app, t('Js.Picture.Name'), { title: t('Js.Cmd.Rename').replace(/\s*…$/, ''), value: app.picture.name, ok: t('Js.Dialog.Rename') });
  if (name !== null) { app.rename(name); }
}

export async function renameLayer(app, layer) {
  const name = await prompt(app, t('Js.Layer.Name'), { title: t('Js.Layer.Rename'), value: layer.name, ok: t('Js.Dialog.Rename') });
  if (name !== null && app.doc) { setLayer(app, layer.id, { name }); }
}

/** Asks only when something would be lost. */
export async function closePicture(app, picture) {
  if (picture === app.picture) { app.settle(); }
  if (!app.isUnsaved(picture)) { app.close(picture); return; }
  await app.select(picture);
  const end = await ask(app, {
    title: t('Js.Cmd.Close'), icon: 'x', ok: picture.edit && !picture.file ? t('Js.Cmd.Give', picture.edit.app) : t('Js.Cmd.Save'), other: { text: t('Js.Close.Ok') },
    fields: [{ kind: 'hint', label: t('Js.Close.Text', picture.name) }], submit: async () => !await save(app, { picture })
  });
  if (end) { app.close(picture); }
}

export function imageSize(app) {
  const { doc } = app, ratio = doc.width / doc.height, other = (key, value) => Math.max(1, Math.round(key === 'width' ? value / ratio : value * ratio));
  const share = v => t('Js.Size.Share', number(doc.width), number(doc.height), number(v.width / doc.width * 100, 1));
  const values = { width: doc.width, height: doc.height, keep: true, crisp: false };
  values.share = share(values);
  return ask(app, {
    title: t('Js.Cmd.ImageSize'), icon: 'scaling', ok: t('Js.Cmd.Apply'), values,
    fields: [...sides(), { kind: 'steps', key: 'percent', label: t('Js.Cmd.ImageSize').replace(/\s*…$/, ''), options: [25, 50, 75, 150, 200].map(p => ({ value: String(p), text: `${p} %` })) }, { kind: 'note', key: 'share' },
      { kind: 'toggle', key: 'keep', label: t('Js.Size.Keep') }, { kind: 'toggle', key: 'crisp', label: t('Js.Size.Crisp') }],
    change(v, key) {
      if (key === 'percent') { [v.width, v.height] = [doc.width, doc.height].map(x => Math.max(1, Math.round(x * v.percent / 100))); }
      if (key === 'height' && v.keep && v.height > 0) { v.width = other('height', v.height); }
      if ((key === 'width' || key === 'keep') && v.keep && v.width > 0) { v.height = other('width', v.width); }
      v.share = share(v);
    },
    submit({ width, height, crisp }) {
      const problem = sizeText(width, height);
      if (!problem && (width !== doc.width || height !== doc.height)) { resize(app, width, height, crisp); }
      return problem;
    }
  });
}

export function canvasSize(app) {
  const { doc } = app, names = ['TopLeft', 'Top', 'TopRight', 'Left', 'Middle', 'Right', 'BottomLeft', 'Bottom', 'BottomRight'];
  return ask(app, {
    title: t('Js.Cmd.CanvasSize'), icon: 'expand', ok: t('Js.Cmd.Apply'), values: { width: doc.width, height: doc.height, at: '4' },
    fields: [...sides(), { kind: 'anchor', key: 'at', label: t('Js.Size.Anchor'), options: names.map((name, i) => ({ value: String(i), text: t(PLACES[name]) })) }],
    submit({ width, height, at }) {
      const problem = sizeText(width, height);
      if (!problem && (width !== doc.width || height !== doc.height)) { setCanvas(app, width, height, at % 3 / 2, Math.floor(at / 3) / 2); }
      return problem;
    }
  });
}
const PLACES = {
  TopLeft: 'Js.Anchor.TopLeft', Top: 'Js.Anchor.Top', TopRight: 'Js.Anchor.TopRight', Left: 'Js.Anchor.Left', Middle: 'Js.Anchor.Middle', Right: 'Js.Anchor.Right',
  BottomLeft: 'Js.Anchor.BottomLeft', Bottom: 'Js.Anchor.Bottom', BottomRight: 'Js.Anchor.BottomRight'
};

export function feather(app) {
  return ask(app, {
    title: t('Js.Cmd.Feather'), icon: 'feather', ok: t('Js.Cmd.Apply'), values: { radius: 10 }, fields: [{ kind: 'number', key: 'radius', label: t('Js.Select.Feather'), min: 1, max: 250, step: 1, unit: 'px' }],
    submit({ radius }) { if (!(radius >= 1 && radius <= 250)) { return t('Js.Problem.Feather'); } featherSelection(app, radius); return ''; }
  });
}

const FORMATS = { png: 'PNG', jpg: 'JPG', webp: 'WebP', psd: 'PSD', ora: 'OpenRaster' };
export async function exportPicture(app) {
  const { doc, picture } = app, types = await exportTypes(app), kept = app.lastExport;
  const about = type => `${t('Js.Export.Size', number(doc.width), number(doc.height))} ${type === 'psd' || type === 'ora' ? t('Js.Export.Layers') : type === 'jpg' ? t('Js.Export.White') : ''}`.trim();
  const values = { type: types.includes(kept.type) ? kept.type : 'png', quality: kept.quality, name: picture.name };
  values.about = about(values.type);
  await ask(app, {
    title: t('Js.Cmd.Export'), icon: 'image-down', ok: t('Js.Export.Ok'), values,
    fields: [{ kind: 'choice', key: 'type', label: t('Js.Export.Format'), options: types.map(value => ({ value, text: FORMATS[value] })) }, { kind: 'slider', key: 'quality', label: t('Js.Export.Quality'), min: 40, max: 100, step: 1, unit: '%' },
      { kind: 'text', key: 'name', label: t('Js.Export.Name') }, { kind: 'note', key: 'about' }],
    hidden: ({ type }) => (['jpg', 'webp'].includes(type) ? [] : ['quality']),
    change(v) { v.about = about(v.type); },
    submit: async ({ type, quality, name }) => {
      const problem = await exportAs(app, { type, quality: quality / 100, name: name.trim() || picture.name });
      if (problem === '') { app.setExport({ type, quality }); }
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
export function shortcuts(app, commands, keyText) {
  const more = {
    'Js.Shortcuts.Tools': [[t('Js.Shortcuts.Line'), t('Js.Shortcuts.LineKeys')], [t('Js.Shortcuts.Back'), t('Js.Shortcuts.BackKeys')], [t('Js.Shortcuts.Pick'), t('Js.Shortcuts.PickKeys')], [t('Js.Shortcuts.Source'), t('Js.Shortcuts.SourceKeys')]],
    'Js.Menu.Selection': [[t('Js.Shortcuts.AddTo'), t('Js.Shortcuts.AddToKeys')], [t('Js.Shortcuts.TakeFrom'), t('Js.Shortcuts.TakeFromKeys')]],
    'Js.Shortcuts.View': [[t('Js.Shortcuts.Wheel'), t('Js.Shortcuts.WheelKeys')], [t('Js.Shortcuts.Pan'), t('Js.Shortcuts.PanKeys')]]
  };
  return ask(app, {
    title: t('Js.Cmd.Shortcuts'), icon: 'keyboard', wide: true,
    fields: [{ kind: 'keys', groups: GROUPS.map(([title, ids]) => ({ text: t(title), rows: [...ids.map(id => [t(commands[id].text), keyText(id)]), ...(more[title] || [])].map(([text, keys]) => ({ text, keys })) })) }]
  });
}
