/* The colours of the canvas (desk, shadow, chequers) come from the style sheet, so light and dark are decided in one place; the status bar takes the desk's. */
import { fromHex } from '../core/color.js';

const share = ({ r, g, b }) => [r / 255, g / 255, b / 255];

export function startTheme(app, root) {
  const read = () => {
    const style = getComputedStyle(root);
    const at = name => style.getPropertyValue(name).trim();
    app.engine.setLook({ desk: share(fromHex(at('--mp-desk'))), light: share(fromHex(at('--mp-check-1'))), dark: share(fromHex(at('--mp-check-2'))) });
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) { meta.content = at('--mp-desk'); }
    app.emit('look');
  };
  document.documentElement.addEventListener('mat:theme', read);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', read);
  read();
}
