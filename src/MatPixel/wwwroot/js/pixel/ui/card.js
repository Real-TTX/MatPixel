/* The card at the right edge of the picture with the values of an adjustment, of the effects of a layer, of its filling or of a filter (values.js). It leaves the picture free to look at, can be moved by
   its head and is a sheet at the bottom on phones. An app around the editor that draws the values itself has no card here: it gets the form (native-forms.js). */
import { el, icon } from './dom.js';
import { t } from './texts.js';
import { adjustForm, countsBelow, effectsForm, fillForm, filterForm } from './values.js';
import { fieldsOf } from './form.js';

let card = null;      // { app, stage, open: { form, node, show(), counts } }

/** The form that is open now, or null, and the counts below it. */
export const openForm = () => card?.open?.form ?? null;
export const openCounts = () => card?.open?.counts ?? null;

export function startCards(app, stage) {
  card = { app, stage, open: null };
  const check = () => {
    const now = card.open;
    if (!now) { return; }
    const { layer } = app, { kind, layer: id, session } = now.form;
    if (kind === 'filter') { if (app.session !== session) { close(); } return; }
    if (kind === 'adjust' && layer?.kind === 'adjust') { if (layer.id !== id) { openAdjust(app); } else { now.show(); } return; }
    if ((kind === 'effects' || (kind === 'fill' && layer?.kind === 'fill')) && layer && layer.id === id) { now.show(); return; }
    close();
  };
  app.on('document session pictures look', check);
}

export function close() {
  const now = card.open;
  if (!now) { return; }
  card.open = null;
  now.node?.remove();
  card.app.emit('card-moved');
}

/** The cross of the card. */
export function dismiss() { if (card.open?.form.kind === 'filter') { card.app.cancel(); } else { close(); } }

/** Puts a card up; it keeps the place somebody gave it. */
let place = null;
function open(form) {
  if (!form) { return; }
  close();
  const { app } = card, now = card.open = { form, node: null, counts: null, show() {} }, isDrawnThere = !!app.host?.draws('values');
  if (!isDrawnThere) { draw(now); }
  if (form.counted) { countsBelow(app).then(counts => { if (card.open === now && counts) { now.counts = counts; now.count?.(counts); app.emit('card-counts'); } }); }
  app.emit('card-moved');
}

function draw(now) {
  const { form } = now, { title, buttons } = form, fields = fieldsOf(form, { isCard: true });
  const node = el('section.mp-card', { role: 'group', 'aria-label': title }, el('header.mp-card__head', {}, icon(form.icon), el('h2', {}, title), el('button.mp-btn', { 'aria-label': t('Js.Dialog.Close'), title: t('Js.Dialog.Close'), onclick: dismiss }, icon('x'))),
    el('div.mp-card__body', {}, fields.nodes), buttons.length > 0 && el('footer.mp-card__foot', {}, buttons.map(b => el(`button.mat-btn.mat-btn--${b.look === 'main' ? 'primary' : 'ghost'}.mat-btn--sm`, { onclick: () => form.press(b.id) }, b.text))));
  const move = (x, y) => {
    const r = card.stage.getBoundingClientRect();
    place = { x: Math.max(8, Math.min(r.width - node.offsetWidth - 8, x)), y: Math.max(8, Math.min(r.height - 60, y)) };
    node.style.setProperty('left', `${place.x}px`); node.style.setProperty('top', `${place.y}px`); node.style.setProperty('right', 'auto');
  };
  const head = node.firstChild;
  let from = null;
  head.addEventListener('pointerdown', e => { if (e.target.closest('button') || matchMedia('(max-width: 759px)').matches) { return; } const r = node.getBoundingClientRect(), s = card.stage.getBoundingClientRect(); from = { x: e.clientX - r.left + s.left, y: e.clientY - r.top + s.top }; head.setPointerCapture(e.pointerId); });
  head.addEventListener('pointermove', e => { if (from) { move(e.clientX - from.x, e.clientY - from.y); } });
  for (const end of ['pointerup', 'pointercancel']) { head.addEventListener(end, () => { from = null; }); }
  card.stage.append(node);
  if (place) { move(place.x, place.y); }
  Object.assign(now, { node, show: fields.show, count: fields.count });
  fields.show();
}

export const openAdjust = app => open(adjustForm(app));
export const openEffects = app => open(effectsForm(app));
export const openFill = app => open(fillForm(app));
export const openFilter = (app, type) => open(filterForm(app, type, close));
