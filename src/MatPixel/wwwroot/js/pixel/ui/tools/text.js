/* Writing: a click puts a text there, a click on a text goes into it. The letters on the picture are the real ones, drawn by the layer while somebody types; the field above them is
   invisible and only gives the caret and the selection. It becomes one step of the history when the writing ends. */
import * as d from '../../core/document.js';
import { cleanText, layOut, textTiles } from '../../core/draw.js';
import { apply, inverse, move } from '../../core/matrix.js';
import { toHex } from '../../core/color.js';
import { el } from '../dom.js';
import { loadFont } from '../fonts.js';
import { redrawn } from '../edit.js';
import { t } from '../texts.js';

const nameOf = (text, other) => text.content.trim().split('\n')[0].slice(0, 40) || other;

class Writing {
  /** fresh: a new text at a place; else the layer that is there. */
  constructor(app, layer, stage, redraw) {
    Object.assign(this, { app, redraw, fresh: !d.layerOf(app.doc, layer.id), draft: layer, before: layer });
    this.passive = false;
    this.area = el('textarea.mp-write', { value: layer.text.content, wrap: 'off', spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': t('Js.Tool.Text') });
    this.area.addEventListener('input', () => { this.change({ content: this.area.value }); });
    // Escape ends the writing and keeps it, like everywhere else
    this.area.addEventListener('keydown', e => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); this.app.apply(); } });
    this.area.addEventListener('pointerdown', e => e.stopPropagation());
    this.area.addEventListener('scroll', () => { this.area.scrollTop = this.area.scrollLeft = 0; });
    stage.append(this.area);
    this.show();
  }

  /** The document with the text as it is now. */
  get doc() {
    const { app, draft } = this, name = this.fresh ? nameOf(draft.text, t('Js.Tool.Text')) : draft.name;
    return this.fresh ? d.addLayer(app.doc, { ...draft, name }) : redrawn(app, app.doc, draft);
  }

  change(values) {
    const { app } = this, text = cleanText({ ...this.draft.text, ...values });
    this.draft = { ...this.draft, text, tiles: textTiles(text, app.doc.width, app.doc.height) };
    // a name nobody chose goes along with the words
    if (!this.fresh && this.draft.name === nameOf(this.before.text, null)) { this.draft.name = nameOf(text, this.draft.name); }
    this.show();
  }

  show() { this.app.preview(this.doc); this.place(); this.redraw(); }

  /** Puts the field over the letters. */
  place() {
    const { app, area, draft: { text } } = this, { z, x, y } = app.engine.view, k = app.engine.canvas.clientWidth / app.engine.canvas.width, [a, b, c, e, f, g] = text.matrix, { box } = layOut(text);
    const s = area.style, set = (name, value) => s.setProperty(name, value), room = text.size;
    set('font-family', `"${text.font}", sans-serif`); set('font-size', `${text.size}px`); set('font-weight', text.bold ? 700 : 400); set('font-style', text.italic ? 'italic' : 'normal');
    set('line-height', `${text.size * text.line}px`); set('text-align', text.align); set('caret-color', text.colour);
    // the field is a little wider than the words, so nothing scrolls while somebody types; it grows away from the edge the text stands at
    const left = text.align === 'left' ? 0 : text.align === 'right' ? -room : -room / 2;
    set('width', `${box.w + room}px`); set('height', `${box.h + 1}px`);
    set('transform', `matrix(${a * z * k}, ${e * z * k}, ${b * z * k}, ${f * z * k}, ${(c * z + x) * k}, ${(g * z + y) * k}) translate(${box.x + left}px, 0)`);
  }

  focus(end = true) { this.area.focus({ preventScroll: true }); if (end) { this.area.setSelectionRange(this.area.value.length, this.area.value.length); } }

  /** The caret goes where the pointer was. */
  caretAt(p) {
    const { text } = this.draft, back = inverse(text.matrix), q = apply(back, p.x, p.y), { lines, height } = layOut(text), i = Math.max(0, Math.min(lines.length - 1, Math.floor(q.y / height)));
    const { text: line, x } = lines[i], ctx = new OffscreenCanvas(1, 1).getContext('2d');
    ctx.font = `${text.italic ? 'italic ' : ''}${text.bold ? 700 : 400} ${text.size}px "${text.font}", sans-serif`;
    let n = 0;
    while (n < line.length && x + (ctx.measureText(line.slice(0, n)).width + ctx.measureText(line.slice(0, n + 1)).width) / 2 < q.x) { n++; }
    const at = lines.slice(0, i).reduce((sum, l) => sum + l.text.length + 1, 0) + n;
    this.area.setSelectionRange(at, at);
  }

  end() { this.area.remove(); this.app.engine.canvas.focus({ preventScroll: true }); }

  apply() {
    const { app, draft, before, fresh } = this, empty = !draft.text.content.trim();
    this.end();
    if (empty) {
      // nothing written: a new text never was, an old one goes
      const next = fresh ? app.doc : d.removeLayer(app.doc, draft.id);
      if (next === app.doc) { app.engine.show(app.doc); } else { app.commit(next, { text: t('Js.Step.RemoveLayer'), icon: 'trash' }); }
      return;
    }
    if (!fresh && JSON.stringify(draft.text) === JSON.stringify(before.text)) { app.engine.show(app.doc); return; }
    app.commit(this.doc, { text: t('Js.Tool.Text'), icon: 'type' });
  }

  cancel() { this.end(); this.app.engine.show(this.app.doc); }
}

export function text(app, state, { redraw, stage }) {
  const writing = () => (app.session instanceof Writing ? app.session : null);

  function write(layer, p = null) {
    const session = app.begin(new Writing(app, layer, stage, redraw));
    session.focus();
    if (p) { session.caretAt(p); }
    return session;
  }

  /** The topmost text whose box is under the pointer. */
  function textAt(p) {
    const { doc } = app;
    return [...doc.layers].reverse().find(l => {
      if (l.kind !== 'text' || !d.isShown(doc, l)) { return false; }
      const back = inverse(l.text.matrix), q = back && apply(back, p.x, p.y), { box } = layOut(l.text);
      return !!q && q.x >= box.x && q.x <= box.x + box.w && q.y >= box.y && q.y <= box.y + box.h;
    });
  }

  function begin(p) {
    const there = textAt(p), { doc } = app;
    if (there) {
      if (d.isLocked(doc, there)) { window.MatUi.toast(t('Js.Paint.Locked', there.name), { tone: 'warning' }); return; }
      app.activate(there.id);
      write(app.layer, p);
      return;
    }
    const { font, size, bold, italic, align, line } = app.tools.text, colour = toHex(app.fore);
    const made = cleanText({ content: '', font, size, bold, italic, align, line, colour }), { height } = layOut(made);
    write(d.makeLayer({ kind: 'text', name: t('Js.Tool.Text'), text: { ...made, matrix: move(Math.round(p.x), Math.round(p.y - height / 2)) } }));
  }

  /** A value of the bar or a colour: for the text that is being written, else for the one that is active. */
  async function set(values, live, key) {
    await loadFont(values.font || app.subject?.text?.font);
    if (app.tool !== 'text') { return; }
    const open = writing(), { layer, doc } = app;
    if (open) { open.change(values); return; }
    if (layer?.kind !== 'text' || d.isLocked(doc, layer)) { return; }
    const next = redrawn(app, doc, { ...layer, text: cleanText({ ...layer.text, ...values }) });
    if (live) { app.preview(next); } else { app.commit(next, { text: t('Js.Tool.Text'), icon: 'type' }, null, key); }
  }
  app.on('setting', ({ key, value, live }) => { if (app.tool === 'text') { set({ [key]: value }, live, `text ${key}`); } });
  app.on('colour', which => { if (app.tool === 'text' && which === 'fore' && app.subject && app.subject.text.colour !== toHex(app.fore)) { set({ colour: toHex(app.fore) }, false, 'text colour'); } });
  app.on('write', ({ layer, p }) => { app.setTool('text'); write(d.layerOf(app.doc, layer.id), p); });
  app.on('view', () => writing()?.place());

  return {
    cursor: (e, p) => (textAt(p) ? 'text' : 'cross'),
    down(e, p) {
      if (e.button !== 0) { return false; }
      app.settle();
      // the field gets the focus after the pointer let go of the picture
      state.after = () => begin(p);
      return true;
    },
    up() { const { after } = state; state.after = null; after?.(); redraw(); },
    cancel() { state.after = null; },
    paint(o) {
      const layer = app.session ? app.session.draft : app.layer?.kind === 'text' && d.isShown(app.doc, app.layer) ? app.layer : null;
      if (layer?.kind !== 'text' || !layer.text.content) { return; }
      const { box } = layOut(layer.text), m = layer.text.matrix;
      o.line([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]].map(([x, y]) => apply(m, x, y)), { close: true, colour: o.accent, width: 1 });
    }
  };
}
