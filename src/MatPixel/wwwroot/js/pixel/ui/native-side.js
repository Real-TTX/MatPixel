/* The right column of a window that the app around the editor draws (docs/HOST.md, "Parts the app draws", part "side"): colour, layers and history. The orders have numbers like those of the
   tools (native-tools.js). A small picture has a name; what a layer shows never changes under it, so the app asks only for pictures it does not have. */
import { t } from './texts.js';
import * as d from '../core/document.js';
import { fromHex } from '../core/color.js';
import { smallPng } from '../core/io.js';
import { COMMANDS } from './commands.js';
import { openAdjust, openEffects } from './card.js';
import { foundColours } from './colour.js';
import { later } from './dom.js';
import { moveLayer, setLayer } from './edit.js';
import { adjustMenu, BLENDS, folded, foldable, infoOf, into, layerMenu, signOf, smallLayer, smallMask, unfoldActive } from './layers.js';

const TEXT = {
  colour: 'Js.Panel.Colour', layers: 'Js.Panel.Layers', history: 'Js.Panel.History', wheel: 'Js.Colour.Wheel', light: 'Js.Colour.Light', hex: 'Js.Colour.Hex', found: 'Js.Colour.Found',
  blend: 'Js.Layer.Blend', opacity: 'Js.Layer.OpacityName', show: 'Js.Layer.Show', hide: 'Js.Layer.Hide', mask: 'Js.Layer.EditMask', effects: 'Js.Cmd.Effects', unlock: 'Js.Step.Unlock', fold: 'Js.Layer.Fold', unfold: 'Js.Layer.Unfold'
};
const MOST = 200;      // pictures the app may ask for at once
const blendModes = BLENDS.flatMap(([group, modes]) => Object.entries(modes).map(([value, text]) => ({ value, text: t(text), group: t(group) })));

export class Side {
  /** native: sends what these functions say, and `tell` makes an entry of a menu (native.js). tools: answers the orders (native-tools.js). */
  constructor(app, native, tools) {
    Object.assign(this, { app, native, tools, names: new WeakMap(), count: 0, wanted: [], drawing: false, colours: [] });
    this.draw = later(120, () => this.drawWanted());
    const look = later(700, async () => {
      const found = await foundColours(app);
      if (found === null) { look(); return; }
      this.colours = found; native.soon();
    });
    app.on('document', look);
    app.on('card', ok => { if (ok) { this.draw(); } });
    look();
  }

  // ---- what the column shows -------------------------------------------------------------------------------------------------

  /** What stays the same: words, ways to mix, buttons. */
  all() {
    const tell = items => items.map(item => this.native.tell(item)), commands = ids => tell(ids.map(command => ({ command })));
    return {
      text: Object.fromEntries(Object.entries(TEXT).map(([key, text]) => [key, t(text)])), blends: blendModes, through: { value: 'through', text: t('Js.Blend.through') }, swap: this.native.tell({ command: 'swap' }),
      layers: [...commands(['addLayer']), { id: 'adjust', text: t('Js.Layer.Adjust'), icon: 'contrast', key: null, keys: null, items: tell(adjustMenu()) }, ...commands(['addMask', 'effects', 'groupLayer', 'removeLayer']),
        { id: 'more', text: t('Js.Layer.More'), icon: 'more-horizontal', key: null, keys: null, items: [] }],
      history: commands(['undo', 'redo'])
    };
  }

  layers() {
    const { app } = this, { doc, layer } = app;
    if (!doc) { return null; }
    unfoldActive(doc);
    const rows = [...doc.layers].reverse().flatMap(l => {
      const parents = d.parentsOf(doc, l);
      return parents.some(p => folded.has(p.id)) ? [] : [{
        id: l.id, name: l.name, depth: parents.length, icon: signOf(l), info: infoOf(doc, l), visible: l.visible, shown: d.isShown(doc, l), locked: l.locked, effects: l.effects.length > 0,
        folded: foldable(l) ? folded.has(l.id) : null, picture: signOf(l) ? null : this.name(l.tiles), mask: l.mask ? { on: l.mask.on, picture: this.name(l.mask.tiles) } : null
      }];
    });
    return { active: doc.active, onMask: doc.onMask, blend: layer.blend, opacity: layer.opacity, group: foldable(layer), rows, menu: layerMenu(app).map(item => this.native.tell(item)) };
  }

  history() { const { history } = this.app; return history ? { index: history.index, steps: history.labels.map(({ text, icon }) => ({ text, icon })) } : { index: 0, steps: [] }; }

  palette() { return { colours: this.app.doc ? this.colours : [] }; }

  // ---- small pictures ----------------------------------------------------------------------------------------------------------

  name(tiles) { if (!this.names.has(tiles)) { this.names.set(tiles, `p${++this.count}`); } return this.names.get(tiles); }

  /** The app is about to show these. */
  small({ names }) { this.wanted = Array.isArray(names) ? names.slice(0, MOST) : []; this.draw(); }

  /** One after the other; what is no longer there has another name by now, and the app asks for that. */
  async drawWanted() {
    if (this.drawing) { return; }
    this.drawing = true;
    try {
      while (this.wanted.length) {
        const { app } = this, { doc, engine } = app;
        // it begins again when the graphics card is back; while somebody paints nothing else does
        if (!doc || engine.gpu.lost) { return; }
        if (engine.stroke) { this.draw(); return; }
        const name = this.wanted[0], layer = doc.layers.find(l => !signOf(l) && this.name(l.tiles) === name), masked = layer ? null : doc.layers.find(l => l.mask && this.name(l.mask.tiles) === name);
        const picture = layer ? await smallLayer(app, doc, layer) : masked ? await smallMask(app, doc, masked) : null;
        if (picture) { await app.service.ask(`native/small/${name}`, { method: 'PUT', body: await smallPng(picture) }); }
        this.wanted = this.wanted.filter(n => n !== name);
      }
    } catch (e) { this.wanted = []; console.warn('native', e); } finally { this.drawing = false; }
  }

  // ---- what somebody did there ---------------------------------------------------------------------------------------------------

  /** An order about a layer that is there. */
  about(id, n, run) { this.tools.follow(n, () => { const { doc } = this.app, layer = doc && d.layerOf(doc, id); if (layer) { run(layer, doc); } }); }

  paint({ id, colour, n }) { this.tools.follow(n, () => { const value = fromHex(typeof colour === 'string' ? colour : ''); if (value && ['fore', 'back'].includes(id)) { this.app.setColour(id, value); } }); }

  layer({ id, act, n }) {
    const { app } = this;
    this.about(id, n, layer => {
      switch (act) {
        case 'activate': app.activate(id); if (layer.kind === 'adjust') { openAdjust(app); } break;
        case 'mask': if (layer.mask) { app.activate(id, true); } break;
        case 'open': into(app, id, false); break;
        case 'name': into(app, id, true); break;
        case 'eye': setLayer(app, id, { visible: !layer.visible }); break;
        case 'unlock': setLayer(app, id, { locked: false }); break;
        case 'effects': app.activate(id); if (COMMANDS.effects.can(app)) { openEffects(app); } break;
        case 'fold': if (foldable(layer) && !folded.delete(id)) { folded.add(id); } break;
      }
    });
  }

  move({ id, to, where, n }) {
    this.about(id, n, () => { if (['above', 'below', 'into'].includes(where)) { moveLayer(this.app, id, to, where); } });
  }

  mix({ id, key, value, live, n }) {
    const { app } = this;
    this.about(id, n, (layer, doc) => {
      if (key === 'blend' && (blendModes.some(b => b.value === value) || (value === 'through' && foldable(layer)))) { setLayer(app, id, { blend: value }); }
      if (key === 'opacity' && Number.isFinite(value)) { const opacity = Math.max(0, Math.min(1, value)); if (live === true) { app.preview(d.setLayer(doc, id, { opacity })); } else { setLayer(app, id, { opacity }); } }
    });
  }

  step({ index, n }) { this.tools.follow(n, () => { const { history } = this.app; if (history && Number.isInteger(index) && index >= 0 && index < history.entries.length) { this.app.go(index); } }); }
}
