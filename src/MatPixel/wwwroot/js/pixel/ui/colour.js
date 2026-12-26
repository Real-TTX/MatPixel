/* The colour panel: the wheel (hue around, saturation outwards), brightness, hex, the two colours and those of the picture. */
import { el, icon, later, slider } from './dom.js';
import { t } from './texts.js';
import { fromHex, fromHsv, palette, toHex, toHsv } from '../core/color.js';
import { hint } from './commands.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** The two colours with the button that swaps them: in the panel and in the tool bar. */
export function swatches(app, state, { chosen } = {}) {
  const make = which => el(`button.mp-swatch.mp-swatch--${which}`, { 'aria-label': which === 'fore' ? t('Js.Colour.Fore') : t('Js.Colour.Back'), title: which === 'fore' ? t('Js.Colour.Fore') : t('Js.Colour.Back'), onclick: () => { state.colour = which; app.emit('colour', which); chosen?.(); } });
  const fore = make('fore'), back = make('back');
  const show = () => {
    fore.style.setProperty('--mp-colour', toHex(app.fore)); back.style.setProperty('--mp-colour', toHex(app.back));
    fore.setAttribute('aria-pressed', String(state.colour === 'fore')); back.setAttribute('aria-pressed', String(state.colour === 'back'));
  };
  app.on('colour', show);
  show();
  return el('div.mp-swatches', {}, back, fore);
}

/** The colours of the picture: none without one, null while the graphics card has something else to do. */
export async function foundColours(app) {
  const { doc, engine } = app;
  if (!doc) { return []; }
  if (engine.stroke || engine.gpu.lost) { return null; }
  await engine.prepare(doc);
  const small = await engine.small(doc, doc.layers, 96);
  return small && app.doc === doc ? palette(small.bytes, 8) : null;
}

export function colourPanel(app, state) {
  let hsv = toHsv(app.fore), dragging = false;
  const knob = el('span.mp-wheel__knob');
  const wheel = el('div.mp-wheel', { role: 'slider', tabIndex: 0, 'aria-label': t('Js.Colour.Wheel'), 'aria-valuemin': 0, 'aria-valuemax': 360 }, el('span.mp-wheel__shade'), knob);
  const light = slider({ label: t('Js.Colour.Light'), min: 0, max: 100, format: x => `${Math.round(x)} %`, input: x => set({ ...hsv, v: x / 100 }) });
  const hex = el('input.mat-input.mat-input--sm', { maxLength: 7, spellcheck: false, autocomplete: 'off', 'aria-label': t('Js.Colour.Hex') });
  const found = el('div.mp-found', { role: 'group', 'aria-label': t('Js.Colour.Found') });
  const foundBox = el('div', { hidden: true }, el('span.mp-label', {}, t('Js.Colour.Found')), found);

  function set(next) { hsv = next; app.setColour(state.colour, fromHsv(next)); }

  function show() {
    const colour = app[state.colour];
    // the hue of a grey is not in its numbers: the wheel keeps the one it had
    if (toHex(fromHsv(hsv)) !== toHex(colour)) { hsv = toHsv(colour, hsv.h); }
    const a = hsv.h * Math.PI / 180;
    knob.style.setProperty('left', `${50 + Math.sin(a) * hsv.s * 50}%`);
    knob.style.setProperty('top', `${50 - Math.cos(a) * hsv.s * 50}%`);
    knob.style.setProperty('--mp-colour', toHex(colour));
    wheel.style.setProperty('--mp-shade', 1 - hsv.v);
    wheel.setAttribute('aria-valuenow', Math.round(hsv.h));
    wheel.setAttribute('aria-valuetext', t('Js.Colour.WheelValue', Math.round(hsv.h), Math.round(hsv.s * 100)));
    light.set(hsv.v * 100);
    if (document.activeElement !== hex) { hex.value = toHex(colour).toUpperCase(); }
  }

  const at = e => {
    const r = wheel.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
    // black has no hue one could see: turning the wheel means a colour
    set({ h: (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(x, y)), v: hsv.v || 1 });
  };
  wheel.addEventListener('pointerdown', e => { dragging = true; wheel.setPointerCapture(e.pointerId); at(e); });
  wheel.addEventListener('pointermove', e => { if (dragging) { at(e); } });
  for (const end of ['pointerup', 'pointercancel']) { wheel.addEventListener(end, () => { dragging = false; }); }
  wheel.addEventListener('keydown', e => {
    const step = e.shiftKey ? 10 : 2;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!move) { return; }
    e.preventDefault();
    set({ h: (hsv.h + move[0] + 360) % 360, s: clamp(hsv.s + move[1] / 100, 0, 1), v: hsv.v });
  });
  hex.addEventListener('input', () => { const c = fromHex(hex.value); if (c && hex.value.replace('#', '').length === 6) { app.setColour(state.colour, c); } });
  hex.addEventListener('change', () => { const c = fromHex(hex.value); if (c) { app.setColour(state.colour, c); } hex.blur(); show(); });

  const look = later(700, async () => {
    const colours = await foundColours(app);
    if (!colours) { look(); return; }
    foundBox.hidden = !colours.length;
    found.replaceChildren(...colours.map(c => { const b = el('button.mp-found__colour', { title: c.toUpperCase(), 'aria-label': c.toUpperCase(), onclick: () => app.setColour(state.colour, fromHex(c)) }); b.style.setProperty('--mp-colour', c); return b; }));
  });
  app.on('colour', show);
  app.on('document', look);
  show(); look();

  const swap = el('button.mp-btn', { title: hint('swap'), 'aria-label': hint('swap'), onclick: () => app.swapColours() }, icon('swap'));
  return el('section.mp-panel.mp-panel--colour', { 'aria-label': t('Js.Panel.Colour') }, el('h2.mp-panel__title', {}, t('Js.Panel.Colour')),
    el('div.mp-colour', {}, wheel, el('div.mp-colour__side', {}, el('div.mp-colour__pair', {}, swatches(app, state), swap), hex)), light.node, foundBox);
}
