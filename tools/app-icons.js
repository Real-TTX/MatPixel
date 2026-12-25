#!/usr/bin/env node
// Builds src/MatPixel/wwwroot/img/app-icons.svg: the icons MatPixel needs beyond the toolkit sprite (wwwroot/matui/matui-icons.svg), taken from
// the MatUi icon library (MatDesign src/MatUi/wwwroot/iconlib/matui-iconlib.svg: Lucide, ISC licence) plus MatPixel's own drawings.
//   node tools/app-icons.js [<path to matui-iconlib.svg>]     (default: the sibling checkout ../MatDesign)
// A name the toolkit sprite already has is left out (the toolkit's comes first in the page and would win anyway); the script says which.
// The list of ids is written as a comment at the top of the sprite, grouped like below: that comment is what the code of the editor reads.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const library = process.argv[2] || path.resolve(root, '..', 'MatDesign', 'src', 'MatUi', 'wwwroot', 'iconlib', 'matui-iconlib.svg');
if (!fs.existsSync(library)) { console.error('usage: node tools/app-icons.js <matui-iconlib.svg>'); process.exit(64); }
const source = fs.readFileSync(library, 'utf8');
const toolkit = fs.readFileSync(path.join(root, 'src', 'MatPixel', 'wwwroot', 'matui', 'matui-icons.svg'), 'utf8');
const inToolkit = new Set([...toolkit.matchAll(/<symbol id="mat-i-([a-z0-9-]+)"/g)].map((m) => m[1]));

// Drawn for MatPixel (24 grid, stroke only, like Lucide: the toolkit's .mat-icon sets stroke, width 2, round caps and joins).
const own = {
  // the app: a picture that dissolves into pixels – the motif of branding/icon.svg as a line icon
  matpixel: "<path d='M5 3h15a1 1 0 0 1 1 1v5h-5v5h-5v5H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2Z'/><circle cx='8' cy='8' r='1.2'/><path d='M19 14h2v2h-2zM14 19h2v2h-2zM20 20h1v1h-1z'/>",
};

// The name in MatPixel (mat-i-<name>) → the name in the library (mat-il-<name>), by what the editor uses them for.
const groups = [
  ['Tools', {
    brush: 'brush', eraser: 'eraser', pipette: 'pipette', hand: 'hand',
  }],
  ['Layers and colour', {
    'image-plus': 'image-plus', 'copy-plus': 'copy-plus', merge: 'fold-vertical', swap: 'arrow-left-right', grip: 'grip-vertical', unlock: 'lock-open', history: 'rotate-ccw-clock',
    droplet: 'droplet', blend: 'blend',
  }],
  ['View and files', {
    fit: 'scan', maximize: 'maximize-2', minimize: 'minimize-2', keyboard: 'keyboard', 'image-down': 'image-down', 'pen-tool': 'pen-tool', 'hard-drive': 'hard-drive',
  }],
];
// null in a group = an own drawing (above)

const symbols = [];
const listed = [];
const skipped = [];
const seen = new Set();
function add(name, body) {
  if (seen.has(name)) { console.error(`twice: ${name}`); process.exit(1); }
  seen.add(name);
  if (inToolkit.has(name)) { skipped.push(name); return false; }
  symbols.push(`  <symbol id="mat-i-${name}" viewBox="0 0 24 24">${body}</symbol>`);
  return true;
}

listed.push(['MatPixel', ['matpixel'].filter((n) => add(n, own[n]))]);
for (const [title, map] of groups) {
  const names = [];
  for (const [name, from] of Object.entries(map)) {
    let body;
    if (from === null) {
      body = own[name];
      if (!body) { console.error(`no drawing for ${name}`); process.exit(1); }
    } else {
      const m = new RegExp('<symbol id="mat-il-' + from + '" viewBox="0 0 24 24">([^]*?)</symbol>').exec(source);
      if (!m) { console.error(`missing in the library: ${from}`); process.exit(1); }
      body = m[1];
    }
    if (add(name, body)) names.push(from && from !== name ? `${name} (${from})` : name);
  }
  listed.push([title, names]);
}

// the comment at the top: every id of this sprite (the toolkit sprite has the general ones: plus, trash, copy, eye, lock, undo, redo …)
const wrapAt = 150;
const lines = [];
for (const [title, names] of listed) {
  let line = `    ${title}: `;
  for (const [i, n] of names.entries()) {
    const part = n + (i < names.length - 1 ? ', ' : '');
    if (line.length + part.length > wrapAt) { lines.push(line.trimEnd()); line = '      '; }
    line += part;
  }
  lines.push(line);
}

const out = `<svg xmlns="http://www.w3.org/2000/svg" class="mat-sprite" width="0" height="0" aria-hidden="true" focusable="false">
  <!-- MatPixel's own icons, built by tools/app-icons.js (do not edit by hand): drawings of MatPixel and icons of the MatUi icon library (Lucide, ISC licence,
       https://lucide.dev). Use them like the toolkit's: Ui.Icon("name") in Razor, icon('name') in scripts (<use href="#mat-i-name">).
       The toolkit sprite (matui/matui-icons.svg) has the general ones and is not repeated here – among them: plus, minus, x, check, trash, copy, paste, cut, edit,
       eye, eye-off, lock, undo, redo, zoom-in, zoom-out, download, upload, export, share, link, mail, settings, sliders, more-horizontal, more-vertical, chevron-*,
       arrow-*, search, filter, sort, file, file-new, folder, folder-open, image, type, bold, italic, underline, strikethrough, align-left/center/right/justify (text),
       line-spacing, wrap-text, circle, star, shapes, layers, grid, columns, crop, ruler, fill (paint bucket), palette, play, present, presentation, transition,
       comment, message-square, code, sparkles, restore, refresh, smartphone, monitor, cloud, clock, pin.
       The ids of this sprite (in brackets: the Lucide icon an id is made of):
${lines.join('\n')}
  -->
${symbols.join('\n')}
</svg>
`;
fs.writeFileSync(path.join(root, 'src', 'MatPixel', 'wwwroot', 'img', 'app-icons.svg'), out);
console.log(`${symbols.length} icons written` + (skipped.length ? `; left out (in the toolkit sprite): ${skipped.join(', ')}` : ''));
