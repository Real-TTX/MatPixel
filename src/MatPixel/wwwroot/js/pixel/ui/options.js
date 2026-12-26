/* The bar with the settings of the tool. A tool is a list of options; each one names the setting it changes (app.js, SETTINGS), when it is there at all (only) and how it looks:
   slider, number, choice (a few icons, one of them chosen), list, font, toggle, button, hint. The list is data, for this bar as for the one an app around the editor draws (native-tools.js, docs/HOST.md). */
import { el, icon, slider } from './dom.js';
import { t } from './texts.js';
import { COMMANDS } from './commands.js';
import { MAX_SIZE, SETTINGS } from './app.js';
import { isLine } from '../core/draw.js';
import { placeOf, valueAt, written } from '../core/scale.js';
import { fontGroups, loadFont, ownFonts } from './fonts.js';
import { FORM_TEXT } from './tools/shape.js';

// the slider itself knows only its place, in thousandths
const PLACES = 1000;

const KINDS = {
  slider(app, spec) {
    const { key, label, min, max, step, power = 1 } = spec;
    const s = slider({
      label, min, max, step: power === 1 ? step / (max - min) * PLACES : 1, format: x => written(spec, x), scale: { to: p => valueAt(spec, p / PLACES), from: x => placeOf(spec, x) * PLACES },
      input: x => app.setSetting(key, x, true), change: x => app.setSetting(key, x)
    });
    return { node: s.node, show: values => s.set(values[key]) };
  },
  number(app, { key, label, unit, min, max, step }) {
    const input = el('input.mat-input.mat-input--sm', { type: 'number', min, max, step, inputMode: 'decimal', 'aria-label': label });
    const send = live => () => { const v = Number(input.value); if (input.value !== '' && Number.isFinite(v)) { app.setSetting(key, v, live); } };
    input.addEventListener('input', send(true)); input.addEventListener('change', send(false));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    return { node: el('label.mp-number', {}, el('span', {}, label), input, unit && el('span', {}, unit)), show: values => { if (document.activeElement !== input) { input.value = Math.round(values[key] * 100) / 100; } } };
  },
  choice(app, { key, label, options }) {
    const buttons = options.map(({ value, text, icon: mark }) => el('button.mp-btn', { title: text, 'aria-label': text, 'data-value': value, onclick: () => app.setSetting(key, value) }, icon(mark)));
    return { node: el('div.mp-choices', { role: 'group', 'aria-label': label }, buttons), show: values => { for (const b of buttons) { b.setAttribute('aria-pressed', String(b.dataset.value === values[key])); } } };
  },
  list(app, { key, label, options }) {
    const select = el('select.mat-select.mat-select--sm', { 'aria-label': label, onchange: () => app.setSetting(key, select.value) }, options.map(({ value, text }) => el('option', { value }, text)));
    return { node: select, show: values => { select.value = values[key]; } };
  },
  toggle(app, { key, label, icon: mark }) {
    if (mark) {
      const button = el('button.mp-btn', { title: label, 'aria-label': label, onclick: () => app.setSetting(key, button.getAttribute('aria-pressed') !== 'true') }, icon(mark));
      return { node: button, show: values => button.setAttribute('aria-pressed', String(!!values[key])) };
    }
    const box = el('input', { type: 'checkbox', onchange: () => app.setSetting(key, box.checked) });
    return { node: el('label.mp-check', {}, box, el('span', {}, label)), show: values => { box.checked = !!values[key]; } };
  },
  font(app, { key, label }) {
    const select = el('select.mat-select.mat-select--sm.mp-font', { 'aria-label': label, onchange: () => app.setSetting(key, select.value) });
    let own = [], shown = null;
    const fill = chosen => {
      select.replaceChildren(...fontGroups(own, chosen).map(([title, names]) => el('optgroup', { label: title }, names.map(name => el('option', { value: name }, name)))));
      select.value = shown = chosen;
    };
    ownFonts(app.host).then(list => { own = list; if (shown) { fill(shown); } });
    return { node: select, show: values => { if (shown !== values[key]) { fill(values[key]); loadFont(values[key]); } } };
  },
  button(app, { label, icon: mark, run, pressed }) {
    const button = el('button.mat-btn.mat-btn--secondary.mat-btn--sm', { onclick: () => run(app) }, icon(mark), label);
    return { node: button, show: () => { if (pressed) { button.setAttribute('aria-pressed', String(pressed(app))); } } };
  },
  hint: (app, { label }) => ({ node: el('p.mp-options__hint', {}, label), show() {} })
};

const brush = () => [
  // a size grows faster than its slider: half of the way is 166 pixels
  { kind: 'slider', key: 'size', label: t('Js.Brush.Size'), min: 1, max: MAX_SIZE, step: 1, unit: 'px', power: 2.6 },
  { kind: 'slider', key: 'hardness', label: t('Js.Brush.Hardness'), min: 0, max: 1, step: 0.01, unit: '%', times: 100 },
  { kind: 'slider', key: 'opacity', label: t('Js.Brush.Opacity'), min: 0.01, max: 1, step: 0.01, unit: '%', times: 100 }];
const choices = (...all) => all.map(([value, text, icon]) => ({ value, text, icon }));
const opacity = () => brush()[2];
const tolerance = only => ({ kind: 'slider', key: 'tolerance', label: t('Js.Select.Tolerance'), min: 0, max: 255, step: 1, unit: '%', times: 100 / 255, only });
const looks = only => [{ kind: 'toggle', key: 'connected', label: t('Js.Select.Connected'), only }, { kind: 'toggle', key: 'all', label: t('Js.Select.All'), only }];
const wand = s => s.form === 'wand';

/** What stands in the bar for every tool. only(values): it has a use now. run(app), pressed(app): of a button. */
export const toolOptions = (app, state) => ({
  move: [{ kind: 'hint', label: t('Js.Hint.Move') }],
  select: [
    { kind: 'choice', key: 'form', label: t('Js.Select.Form'), options: choices(['rect', t('Js.Select.rect'), 'square-dashed'], ['ellipse', t('Js.Select.ellipse'), 'circle-dashed'], ['lasso', t('Js.Select.lasso'), 'lasso'], ['wand', t('Js.Select.wand'), 'wand']) },
    { kind: 'choice', key: 'op', label: t('Js.Select.Op'), options: choices(['replace', t('Js.Select.replace'), 'op-replace'], ['add', t('Js.Select.add'), 'op-add'], ['subtract', t('Js.Select.subtract'), 'op-subtract'], ['intersect', t('Js.Select.intersect'), 'op-intersect']) },
    tolerance(wand), ...looks(wand),
    { kind: 'number', key: 'feather', label: t('Js.Select.Feather'), min: 0, max: 100, step: 1, unit: 'px' }],
  crop: [{ kind: 'list', key: 'ratio', label: t('Js.Crop.Ratio'), options: choices(...SETTINGS.crop.ratio.map(r => [r, r === 'free' ? t('Js.Crop.Free') : r === 'keep' ? t('Js.Crop.Keep') : r.replace(':', ' : ')])) }, { kind: 'hint', label: t('Js.Hint.Crop') }],
  brush: brush(), eraser: brush(),
  clone: [...brush(), { kind: 'button', key: 'source', label: t('Js.Clone.Source'), icon: 'stamp', pressed: () => !!state.sourcing, run: () => { state.sourcing = !state.sourcing; app.emit('tool'); } }, { kind: 'toggle', key: 'aligned', label: t('Js.Clone.Aligned') }, { kind: 'toggle', key: 'all', label: t('Js.Select.All') }],
  fill: [tolerance(), opacity(), ...looks()],
  gradient: [
    { kind: 'choice', key: 'form', label: t('Js.Gradient.Form'), options: choices(['linear', t('Js.Gradient.linear'), 'gradient'], ['radial', t('Js.Gradient.radial'), 'gradient-radial']) },
    { kind: 'list', key: 'to', label: t('Js.Gradient.To'), options: choices(['back', t('Js.Gradient.back')], ['none', t('Js.Gradient.none')]) }, opacity()],
  text: [
    { kind: 'font', key: 'font', label: t('Js.Text.Font') }, { kind: 'number', key: 'size', label: t('Js.Text.Size'), min: 4, max: 2000, step: 1, unit: 'px' },
    { kind: 'toggle', key: 'bold', label: t('Js.Text.Bold'), icon: 'bold' }, { kind: 'toggle', key: 'italic', label: t('Js.Text.Italic'), icon: 'italic' },
    { kind: 'choice', key: 'align', label: t('Js.Text.Align'), options: choices(['left', t('Js.Text.left'), 'align-left'], ['center', t('Js.Text.center'), 'align-center'], ['right', t('Js.Text.right'), 'align-right']) },
    { kind: 'number', key: 'line', label: t('Js.Text.Line'), unit: '', min: 0.7, max: 3, step: 0.05 }],
  shape: [
    { kind: 'choice', key: 'form', label: t('Js.Tool.Shape'), options: choices(...[['rect', 'square'], ['ellipse', 'circle'], ['triangle', 'triangle'], ['star', 'star'], ['line', 'slash'], ['arrow', 'arrow-up-right']].map(([form, mark]) => [form, t(FORM_TEXT[form]), mark])) },
    { kind: 'toggle', key: 'fill', label: t('Js.Shape.Fill'), only: s => !isLine(s.form) }, { kind: 'toggle', key: 'stroke', label: t('Js.Shape.Stroke'), only: s => !isLine(s.form) },
    { kind: 'number', key: 'width', label: t('Js.Shape.Width'), min: 1, max: 300, step: 1, unit: 'px', only: s => isLine(s.form) || s.stroke || !s.fill },
    { kind: 'number', key: 'radius', label: t('Js.Shape.Radius'), min: 0, max: 1000, step: 1, unit: 'px', only: s => s.form === 'rect' }, { kind: 'number', key: 'points', label: t('Js.Shape.Points'), unit: '', min: 3, max: 20, step: 1, only: s => s.form === 'star' }],
  pipette: [{ kind: 'hint', label: t('Js.Hint.Pipette') }],
  hand: [{ kind: 'hint', label: t('Js.Hint.Hand') }]
});

export function optionsBar(app, state) {
  const tool = el('span.mp-options__tool'), box = el('div.mp-options__list'), tools = toolOptions(app, state), built = new Map();
  const node = el('div.mp-bar.mp-bar--options', { role: 'group', 'aria-label': t('Js.Panel.Options') }, tool, box);
  let shown = null;
  function controls(name) {
    if (!built.has(name)) { built.set(name, tools[name].map(spec => ({ ...KINDS[spec.kind](app, spec), only: spec.only }))); }
    return built.get(name);
  }
  const show = () => {
    const list = controls(app.tool), values = app.shown;
    if (shown !== app.tool) {
      shown = app.tool;
      tool.replaceChildren(icon(COMMANDS[app.tool].icon), t(COMMANDS[app.tool].text));
      box.replaceChildren(...list.map(c => c.node));
      box.scrollLeft = 0;
      node.classList.toggle('is-empty', tools[app.tool].every(s => s.kind === 'hint'));
    }
    for (const c of list) { c.node.hidden = !!c.only && !c.only(values); if (!c.node.hidden) { c.show(values); } }
  };
  app.on('tool pictures document session', show);
  show();
  return node;
}
