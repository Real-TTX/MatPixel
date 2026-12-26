/* The fonts of the text tool: sixteen of our own (css/fonts.css; a file comes only when a text needs it) and those of this computer. */
import { askForFonts, drawnTooEarly } from '../core/draw.js';
import { redrawn } from './edit.js';
import { t } from './texts.js';

export const FONTS = ['Inter', 'Nunito', 'Poppins', 'Baloo 2', 'Fredoka', 'Lora', 'Cormorant Garamond', 'Cinzel', 'Abril Fatface', 'Anton', 'Bebas Neue', 'Amatic SC', 'Patrick Hand', 'Great Vibes', 'Permanent Marker', 'IBM Plex Mono'];
// a page may not ask which fonts there are, but it can see whether one of these changes how wide a text is
const COMMON = ['Arial', 'Arial Black', 'Avenir Next', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Futura', 'Georgia', 'Gill Sans', 'Helvetica Neue', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

const loading = new Map(), arrived = [];
/** Loads the files of a family; a font of the computer is there already. */
export function loadFont(family) {
  if (!FONTS.includes(family)) { return Promise.resolve(); }
  if (!loading.has(family)) {
    const wanted = ['400', '700', 'italic 400', 'italic 700'].map(style => document.fonts.load(`${style} 40px "${family}"`));
    loading.set(family, Promise.all(wanted).then(() => { arrived.forEach(f => f(family)); }).catch(e => { loading.delete(family); console.warn('font', family, e); }));
  }
  return loading.get(family);
}

/** The families of this computer: the app knows all of them, a browser only whether it has the common ones. */
export async function ownFonts(host) {
  if (host) { try { return (await host.fonts()).filter(f => !FONTS.includes(f)); } catch (e) { console.warn('fonts', e); } }
  const ctx = new OffscreenCanvas(1, 1).getContext('2d'), wide = font => { ctx.font = `40px ${font}`; return ctx.measureText('mmmwwwllliiWQ@').width; }, plain = ['monospace', 'serif'].map(wide);
  return COMMON.filter(f => ['monospace', 'serif'].some((other, i) => wide(`"${f}", ${other}`) !== plain[i]));
}

/** The groups of the list, with the font of the text even when it is missing here. */
export const fontGroups = (own, chosen) => [
  ...(chosen && !FONTS.includes(chosen) && !own.includes(chosen) ? [[t('Js.Font.Missing'), [chosen]]] : []), ['MatPixel', FONTS], ...(own.length ? [[t('Js.Font.Own'), own]] : [])];

/** Every text of an open picture has its font at hand before somebody moves or changes it. */
export function startFonts(app) {
  const load = () => {
    for (const l of app.doc?.layers || []) { if (l.kind === 'text') { loadFont(l.text.font); } }
    if (app.tool === 'text') { loadFont(app.tools.text.font); }
  };
  app.on('document pictures tool', load);
  load();
  // somebody was faster than the font: what was drawn without it is drawn again, as a part of the same step
  askForFonts(font => document.fonts.check(font));
  arrived.push(family => {
    const { session, history, doc } = app, late = l => l?.kind === 'text' && l.text.font === family && drawnTooEarly.has(l.text);
    if (session) { if (late(session.draft)) { session.change({}); } return; }
    const next = doc && !history.canRedo ? doc.layers.filter(late).reduce((all, l) => redrawn(app, all, { ...l, text: { ...l.text } }), doc) : doc;
    if (next !== doc && history.amend(next)) { app.engine.show(next); app.changed(); }
  });
}
