/* The short bar at what is chosen: what one does next with a selection, with pixels in the hand, with the frame of the crop, with a gradient or a text. It stands below it, on a
   phone at the bottom of the picture, and is away while something is being drawn. */
import { el, icon } from './dom.js';
import { t } from './texts.js';
import { COMMANDS, hint, run } from './commands.js';
import { around4 } from '../core/matrix.js';
import { Transform } from './tools/move.js';

const button = (app, id) => el('button.mp-btn', { title: hint(id), 'aria-label': hint(id), 'data-command': id, onclick: () => run(app, id) }, icon(COMMANDS[id].icon));
const words = (app, id, text, main = true) => el(`button.mat-btn.mat-btn--sm.mat-btn--${main ? 'primary' : 'ghost'}`, { 'data-command': id, onclick: () => run(app, id) }, text);

export function contextBar(app, state) {
  const node = el('div.mp-context', { role: 'toolbar', 'aria-label': t('Js.Context.Label'), hidden: true }), phone = matchMedia('(max-width: 759px)');
  // the canvas would get the focus, and with it the keys, anyway
  node.addEventListener('pointerdown', e => e.stopPropagation());
  let kind = null;

  /** What there is to do at the moment: [name, buttons, the part of the picture it is about]. */
  function now() {
    const { session, doc } = app;
    if (!doc || state.acting || !app.panels) { return null; }
    if (session instanceof Transform) { return ['transform', () => [button(app, 'mirrorH'), button(app, 'mirrorV'), button(app, 'quarter'), words(app, 'cancel', t('Js.Dialog.Cancel'), false), words(app, 'apply', t('Js.Cmd.Apply'))], around4(session.corners)]; }
    if (session?.frame) { return session.ready ? ['crop', () => [words(app, 'cancel', t('Js.Crop.Reset'), false), words(app, 'apply', t('Js.Tool.Crop'))], session.frame] : null; }
    if (session?.line) { const [x0, y0, x1, y1] = session.line; return ['gradient', () => [words(app, 'cancel', t('Js.Dialog.Cancel'), false), words(app, 'apply', t('Js.Cmd.Apply'))], around4([{ x: x0, y: y0 }, { x: x1, y: y1 }])]; }
    if (session?.area) { return phone.matches ? ['text', () => [words(app, 'cancel', t('Js.Dialog.Cancel'), false), words(app, 'apply', t('Js.Text.Done'))], null] : null; }
    if (!session && doc.selection && app.tool === 'select') { return ['selection', () => ['cropSelection', 'fillFore', 'clear', 'toLayer', 'feather', 'invertSelection', 'deselect'].map(id => button(app, id)), doc.selection.bounds]; }
    return null;
  }

  function place(at) {
    if (phone.matches || !at) { node.style.removeProperty('transform'); return; }
    const { view, canvas } = app.engine, k = canvas.clientWidth / canvas.width, f = app.free(), w = node.offsetWidth, h = node.offsetHeight, gap = 14;
    const x = ((at.x + at.w / 2) * view.z + view.x) * k - w / 2, top = (at.y * view.z + view.y) * k, bottom = ((at.y + at.h) * view.z + view.y) * k, [left, up, right, down] = [f.x * k, f.y * k, (f.x + f.w) * k, (f.y + f.h) * k];
    // below it, else above it (there the handle for turning needs its place), else inside at the lower edge
    const y = bottom + gap + h <= down ? bottom + gap : top - gap - h >= up ? top - gap - h - (kind === 'transform' ? 34 : 0) : Math.min(down, bottom) - gap - h;
    node.style.setProperty('transform', `translate(${Math.round(Math.max(left, Math.min(right - w, x)))}px, ${Math.round(Math.max(up, Math.min(down - h, y)))}px)`);
  }

  let raf = 0;
  const show = () => {
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      const what = now();
      node.hidden = !what;
      if (!what) { kind = null; return; }
      if (kind !== what[0]) { kind = what[0]; node.replaceChildren(...what[1]()); }
      for (const b of node.children) { b.disabled = !COMMANDS[b.dataset.command].can(app); }
      place(what[2]);
    });
  };
  app.on('view document tool session acting panels layout', show);
  return node;
}
