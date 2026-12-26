/* The way through the editor in a real browser: start, new picture, painting, layers, selecting, moving, text, forms, adjustments, filters, masks, sizes, saving and opening again,
   a photo of 24 megapixels, dropping and pasting, a reload, two windows, no network, floating bars, a phone.   NODE_PATH=<folder with playwright-core> node tests/e2e/flow.js <address> [--gpu] [--out <folder for pictures>] [part …]
   Needs no account and no empty database. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { launch, launchKeeping, open, checks } = require('./lib');

const args = process.argv.slice(2);
const gpu = args.includes('--gpu');
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const [base, ...only] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const url = `${base}/Editor`;
const c = checks();

const ready = page => page.waitForSelector('#mp-editor[data-ready]');
/** Nothing is being computed and the picture is on the screen (or something waits for "Apply"). */
const idle = page => page.waitForFunction(() => matpixel.doc && !matpixel.busy && (matpixel.session || (!matpixel.engine.stroke && matpixel.engine.doc === matpixel.doc)), null, { timeout: 20000 });
const saved = page => page.waitForFunction(() => matpixel.saving === 'saved', null, { timeout: 60000 });
const state = page => page.evaluate(() => { const { doc, history, picture } = matpixel; return { w: doc.width, h: doc.height, layers: doc.layers.map(l => l.name), active: doc.layers.findIndex(l => l.id === doc.active), steps: history.entries.length, index: history.index, name: picture.name, open: matpixel.pictures.length }; });
/** The colour the picture has at a point (its own pixels). */
const pixel = (page, x, y) => page.evaluate(([px, py]) => [...matpixel.engine.pixel(px, py)], [x, y]);
/** Where a point of the picture is on the page. */
const at = (page, x, y) => page.evaluate(([px, py]) => { const { x: vx, y: vy, z } = matpixel.engine.view, el = document.querySelector('.mp-canvas'), r = el.getBoundingClientRect(), k = r.width / el.width; return [r.left + (vx + px * z) * k, r.top + (vy + py * z) * k]; }, [x, y]);
/** A command by its name, a function of ui/edit.js, a tool with its settings, an entry of the menu. */
const run = (page, id) => page.evaluate(async i => (await import(new URL('/js/pixel/ui/commands.js', location).href)).run(matpixel, i), id).then(() => idle(page));
const edit = (page, name, ...values) => page.evaluate(async ([n, v]) => { await (await import(new URL('/js/pixel/ui/edit.js', location).href))[n](matpixel, ...v); }, [name, values]).then(() => idle(page));
const use = (page, tool, settings = {}) => page.evaluate(([name, values]) => { matpixel.setTool(name); for (const [key, value] of Object.entries(values)) { matpixel.setSetting(key, value); } }, [tool, settings]);
const colour = (page, r, g, b, which = 'fore') => page.evaluate(([w, c]) => matpixel.setColour(w, c), [which, { r, g, b }]);
const menu = async (page, ...words) => { await page.click('.mp-logo'); for (const word of words) { await page.locator('.mp-menu__item', { hasText: word }).first().click(); } };
const chosen = page => page.evaluate(() => { const s = matpixel.doc.selection; return s && [s.bounds.x, s.bounds.y, s.bounds.w, s.bounds.h]; });
const kinds = page => page.evaluate(() => matpixel.doc.layers.map(l => l.kind));
/** Everything one sees, as one number per colour and a checksum. */
const digest = page => page.evaluate(async () => {
  const { engine, doc } = matpixel; let hash = 0;
  await engine.prepare(doc);
  await engine.tiles(doc, (r, bytes) => { let h = 7; for (const b of bytes) { h = (h * 31 + b) | 0; } hash = (hash + Math.imul(h, r.x + r.y * 7 + 1)) | 0; });
  return `${doc.width}x${doc.height} ${hash}`;
});
const near = (a, b, by = 6) => a && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by);
const shot = async (page, name) => { if (out) { fs.mkdirSync(out, { recursive: true }); await page.screenshot({ path: path.join(out, `${name}.png`), caret: 'initial' }); } };

async function stroke(page, points, { button = 'left', steps = 5 } = {}) {
  const on = []; for (const p of points) { on.push(await at(page, ...p)); }
  await page.mouse.move(...on[0]); await page.mouse.down({ button });
  for (const p of on.slice(1)) { await page.mouse.move(...p, { steps }); }
  await page.mouse.up({ button });
  await idle(page);
}

/** A picture with a gradient, made by the browser itself. */
const makeFile = (page, w, h, type = 'image/jpeg') => page.evaluate(async ([width, height, kind]) => {
  const canvas = new OffscreenCanvas(width, height), g = canvas.getContext('2d'), fill = g.createLinearGradient(0, 0, width, height);
  fill.addColorStop(0, '#204060'); fill.addColorStop(0.5, '#e0a040'); fill.addColorStop(1, '#a02050');
  g.fillStyle = fill; g.fillRect(0, 0, width, height);
  if (kind === 'image/png') { g.clearRect(0, 0, width / 2, height); }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: kind, quality: 0.9 })).arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 32768) { s += String.fromCharCode(...bytes.subarray(i, i + 32768)); }
  return btoa(s);
}, [w, h, type]).then(b => Buffer.from(b, 'base64'));

/** A TIFF of 8 bit RGB as a scanner writes it: red on the left, blue on the right. orientation 6: held upright, a quarter turn is missing. */
function tiff(w, h, orientation = 1) {
  const tags = [[256, 4, 1, w], [257, 4, 1, h], [258, 3, 3, 0], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 0], [274, 3, 1, orientation], [277, 3, 1, 3], [278, 4, 1, h], [279, 4, 1, w * h * 3]];
  const head = 8 + 2 + tags.length * 12 + 4, data = head + 6, out = Buffer.alloc(data + w * h * 3);
  out.write('II'); out.writeUInt16LE(42, 2); out.writeUInt32LE(8, 4); out.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, count, value], i) => { const at = 10 + i * 12; out.writeUInt16LE(tag, at); out.writeUInt16LE(type, at + 2); out.writeUInt32LE(count, at + 4); out.writeUInt32LE(tag === 258 ? head : tag === 273 ? data : value, at + 8); });
  for (let i = 0; i < 3; i++) { out.writeUInt16LE(8, head + i * 2); }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { out.set(x < w / 2 ? [220, 30, 40] : [30, 60, 210], data + (y * w + x) * 3); } }
  return out;
}

async function dialogOk(page) { await page.locator('dialog[open] .mat-btn--primary').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' }); await idle(page); }
async function choose(page, click, files) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(click)]); await chooser.setFiles(files); }
async function create(page, { width = 800, height = 600, name = '' } = {}) {
  await page.keyboard.press('Alt+n');
  const dialog = page.locator('dialog[open]'), numbers = dialog.locator('input[type=number]');
  await numbers.nth(0).fill(String(width)); await numbers.nth(1).fill(String(height));
  if (name) { await dialog.locator('input:not([type=number]):not([type=radio])').first().fill(name); }
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' }); await idle(page);
  // the panels come with the first picture, and the picture finds its place between them
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))));
}

const parts = {
  async start(page) {
    c.ok(await page.isVisible('.mp-greeting h1'), 'the start card is there when nothing is open');
    c.ok(!await page.isVisible('.mp-side') && !await page.isVisible('.mp-bar--tools'), 'no tools without a picture');
    c.ok(await page.isDisabled('.mp-export'), 'nothing to export');
    await page.click('.mp-greeting .mat-btn--secondary');
    const dialog = page.locator('dialog[open]');
    await dialog.locator('input[type=number]').first().fill('0'); await page.keyboard.press('Enter');
    c.ok(await dialog.locator('.mp-dialog__error').isVisible(), 'a width of 0 is refused');
    await dialog.locator('input[type=number]').first().fill('30000'); await page.keyboard.press('Enter');
    c.ok(await dialog.isVisible(), 'a width of 30000 is refused');
    await dialog.locator('.mp-preset').nth(1).click();
    c.equal(await dialog.locator('input[type=number]').evaluateAll(n => n.map(i => i.value)), ['1080', '1080'], 'the square fills the fields');
    await dialog.locator('input:not([type=number]):not([type=radio])').first().fill('Quadrat'); await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached' }); await idle(page);
    c.equal(await state(page), { w: 1080, h: 1080, layers: ['Hintergrund'], active: 0, steps: 1, index: 0, name: 'Quadrat', open: 1 }, 'the new picture');
    c.equal(await page.title(), 'Quadrat – MatPixel', 'the title of the window');
    c.ok(await page.isVisible('.mp-side') && !await page.isVisible('.mp-greeting'), 'the tools come with the picture');
    c.ok(near(await pixel(page, 500, 500), [255, 255, 255, 255], 0), 'it is white');
    await page.evaluate(() => MatUi.theme.set('dark')); await page.waitForTimeout(200);
    c.ok(await page.evaluate(() => document.querySelector('meta[name=theme-color]') && matpixel.engine.look.desk.every(v => v < 0.2)), 'dark: the desk is dark');
    await page.evaluate(() => MatUi.theme.set('light'));
  },

  async paint(page) {
    await create(page, { name: 'Malen' });
    await page.evaluate(() => { matpixel.setColour('fore', { r: 200, g: 30, b: 60 }); matpixel.setColour('back', { r: 20, g: 120, b: 220 }); matpixel.setTool('brush'); matpixel.setSetting('size', 40); matpixel.setSetting('hardness', 1); matpixel.setSetting('opacity', 1); });
    await stroke(page, [[100, 100], [300, 100]]);
    c.ok(near(await pixel(page, 200, 100), [200, 30, 60, 255], 1), 'the brush paints with the fore colour');
    c.ok(near(await pixel(page, 200, 150), [255, 255, 255, 255], 0), 'and only where it was');
    await stroke(page, [[100, 200], [300, 200]], { button: 'right' });
    c.ok(near(await pixel(page, 200, 200), [20, 120, 220, 255], 1), 'the right button paints with the back colour');
    await page.mouse.click(...await at(page, 500, 100)); await idle(page);
    await page.keyboard.down('Shift'); await page.mouse.click(...await at(page, 700, 300)); await page.keyboard.up('Shift'); await idle(page);
    c.ok(near(await pixel(page, 600, 200), [200, 30, 60, 255], 1), 'Shift draws a straight line from the last point');
    await page.keyboard.press('e');
    c.equal(await page.evaluate(() => matpixel.tool), 'eraser', 'E chooses the eraser');
    c.ok(await page.locator('[data-tool=eraser]').getAttribute('aria-pressed') === 'true', 'and its button shows it');
    await stroke(page, [[200, 60], [200, 140]]);
    c.ok(near(await pixel(page, 200, 100), [0, 0, 0, 0], 0), 'the eraser takes the pixels away');
    const before = await state(page);
    await page.keyboard.press('Control+z'); await idle(page);
    c.ok(near(await pixel(page, 200, 100), [200, 30, 60, 255], 1), 'Ctrl+Z brings them back');
    await page.keyboard.press('Control+y'); await idle(page);
    c.ok(near(await pixel(page, 200, 100), [0, 0, 0, 0], 0), 'Ctrl+Y erases again');
    await page.click('#mp-tab-history');
    c.equal(await page.locator('.mp-step').count(), before.steps, 'the history has every step');
    await page.locator('.mp-step').first().click(); await idle(page);
    c.ok(near(await pixel(page, 200, 200), [255, 255, 255, 255], 0), 'a click on the first step goes back to the beginning');
    c.equal(await page.locator('.mp-step.is-ahead').count(), before.steps - 1, 'the later steps stay, dimmed');
    await page.locator('.mp-step').last().click(); await idle(page);
    await page.click('#mp-tab-layers');
    // keys
    await page.keyboard.press('b'); await page.keyboard.press(']');
    c.ok(await page.evaluate(() => matpixel.tools.brush.size) > 40, '] makes the brush larger');
    await page.keyboard.press('x');
    c.equal(await page.evaluate(() => matpixel.fore), { r: 20, g: 120, b: 220 }, 'X swaps the colours');
    await page.keyboard.press('k'); await page.mouse.click(...await at(page, 600, 200));
    c.ok(near(await page.evaluate(() => { const f = matpixel.fore; return [f.r, f.g, f.b]; }), [200, 30, 60], 1), 'the pipette takes the colour');
    const view = () => page.evaluate(() => matpixel.engine.view);
    await page.keyboard.press('Control+0'); c.equal((await view()).z, 1, 'Ctrl+0 shows the actual size');
    await page.keyboard.press('Control+b'); const fit = await view();
    await page.mouse.move(...await at(page, 400, 300)); await page.keyboard.down('Control'); await page.mouse.wheel(0, -240); await page.keyboard.up('Control'); await page.waitForTimeout(80);
    c.ok((await view()).z > fit.z, 'Ctrl and the wheel zoom in');
    const a = await view(), here = await at(page, 400, 300); await page.keyboard.down('Space'); await page.mouse.move(...here); await page.mouse.down(); await page.mouse.move(here[0] + 60, here[1] + 30, { steps: 3 }); await page.mouse.up(); await page.keyboard.up('Space');
    const b = await view(); c.ok(b.x !== a.x && b.z === a.z && (await state(page)).steps === before.steps, 'Space moves the picture and paints nothing');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Tab'); c.ok(!await page.isVisible('.mp-head') && await page.isVisible('.mp-back'), 'Tab hides the bars');
    await page.waitForTimeout(100); await page.keyboard.press('Tab'); c.ok(await page.isVisible('.mp-head'), 'and shows them again');
    await page.keyboard.press('F1'); c.ok(await page.isVisible('dialog[open] .mp-keys'), 'F1 shows the keys'); await page.keyboard.press('Escape');
    // Escape stops a stroke
    await page.keyboard.press('b'); const [sx, sy] = await at(page, 400, 450); await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 40, sy, { steps: 3 }); await page.keyboard.press('Escape'); await page.mouse.up(); await idle(page);
    c.equal((await state(page)).steps, before.steps, 'Escape takes a stroke back before it is done');
  },

  async layers(page) {
    await create(page, { name: 'Ebenen' });
    await page.evaluate(() => { matpixel.setTool('brush'); matpixel.setSetting('size', 80); matpixel.setSetting('hardness', 1); matpixel.setSetting('opacity', 1); matpixel.setColour('fore', { r: 0, g: 200, b: 0 }); });
    await page.click('.mp-side [data-command=addLayer]'); await stroke(page, [[100, 100], [300, 100]]);
    await page.click('.mp-side [data-command=addLayer]'); await page.evaluate(() => matpixel.setColour('fore', { r: 200, g: 0, b: 0 })); await stroke(page, [[200, 50], [200, 200]]);
    c.equal((await state(page)).layers, ['Hintergrund', 'Ebene 2', 'Ebene 3'], 'two layers more');
    c.ok(near(await pixel(page, 200, 100), [200, 0, 0, 255], 1), 'the upper layer covers the lower one');
    const steps = (await state(page)).steps, range = page.locator('.mp-layer-settings .mat-range');
    await range.focus(); await page.keyboard.press('Home'); for (let i = 0; i < 5; i++) { await page.keyboard.press('PageUp'); } await idle(page);
    c.ok((await state(page)).steps === steps + 1, 'the opacity is one step of the history');
    const half = await page.evaluate(() => matpixel.layer.opacity); c.ok(half > 0.3 && half < 0.7, `the slider sets the opacity (${half})`);
    await edit(page, 'setLayer', await page.evaluate(() => matpixel.doc.active), { opacity: 1 });
    await page.selectOption('.mp-layer-settings select', 'multiply');
    c.ok(near(await pixel(page, 200, 100), [0, 0, 0, 255], 1) && near(await pixel(page, 200, 180), [200, 0, 0, 255], 1), 'multiply');
    c.ok((await page.locator('.mp-layer.is-active .mp-layer__info').textContent()).includes('Multiplizieren'), 'the row says so');
    await page.locator('.mp-layer.is-active .mp-layer__eye').click();
    c.ok(near(await pixel(page, 200, 180), [255, 255, 255, 255], 0), 'the eye hides the layer');
    const hidden = (await state(page)).steps; await page.mouse.click(...await at(page, 600, 400));
    c.ok(await page.isVisible('.mat-toast') && (await state(page)).steps === hidden, 'nobody paints on a hidden layer, and the window says why');
    await page.locator('.mp-layer.is-active .mp-layer__eye').click();
    // the order: with the keys, with the mouse
    await page.locator('.mp-layer.is-active .mp-layer__main').focus(); await page.keyboard.press('Alt+ArrowDown');
    c.equal((await state(page)).layers, ['Hintergrund', 'Ebene 3', 'Ebene 2'], 'Alt and an arrow move the layer');
    const from = await page.locator('.mp-layer').nth(1).boundingBox(), to = await page.locator('.mp-layer').first().boundingBox();
    await page.mouse.move(from.x + 80, from.y + 20); await page.mouse.down(); await page.mouse.move(from.x + 80, from.y + 8, { steps: 3 }); await page.mouse.move(to.x + 80, to.y + 4, { steps: 5 }); await page.mouse.up();
    c.equal((await state(page)).layers, ['Hintergrund', 'Ebene 2', 'Ebene 3'], 'the mouse moves it back');
    await page.locator('.mp-layer__main').first().dblclick(); await page.locator('dialog[open] input').fill('Rot'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => matpixel.doc.layers.some(l => l.name === 'Rot'), null, { timeout: 5000 }).catch(() => {});
    c.equal((await state(page)).layers[2], 'Rot', 'a double click renames');
    await page.locator('.mp-layer__main').first().click(); await page.selectOption('.mp-layer-settings select', 'normal');
    await page.keyboard.press('Control+Shift+D'); c.equal((await state(page)).layers.at(-1), 'Rot Kopie', 'duplicate');
    await page.click('.mp-side [data-command=removeLayer]'); c.equal((await state(page)).layers.length, 3, 'delete');
    await page.evaluate(() => matpixel.activate(matpixel.doc.layers[2].id)); const old = await pixel(page, 200, 100);
    await page.keyboard.press('Control+m'); await idle(page);
    c.equal((await state(page)).layers, ['Hintergrund', 'Ebene 2'], 'merge'); c.ok(near(await pixel(page, 200, 100), old, 1), 'merging does not change the picture');
    await page.waitForTimeout(500);
    c.ok(await page.locator('.mp-layer__picture').first().evaluate(n => n.width > 1 && n.getContext('2d').getImageData(0, 0, n.width, n.height).data.some(v => v > 0)), 'the rows have small pictures');
  },

  async selection(page) {
    await create(page, { name: 'Auswahl' });
    await colour(page, 200, 30, 60); await page.keyboard.press('s');
    c.equal(await page.evaluate(() => matpixel.tool), 'select', 'S chooses the selection');
    const context = page.locator('.mp-context');
    await stroke(page, [[100, 100], [300, 200]]);
    c.equal(await chosen(page), [100, 100, 200, 100], 'a rectangle'); await context.waitFor(); await shot(page, 'selection');
    c.equal(await context.locator('.mp-btn').count(), 7, 'the short bar at the selection');
    await page.keyboard.press('Backspace'); await idle(page);
    c.ok(near(await pixel(page, 200, 150), [200, 30, 60, 255], 1) && near(await pixel(page, 350, 150), [255, 255, 255, 255], 0) && near(await pixel(page, 100, 100), [200, 30, 60, 255], 1) && near(await pixel(page, 300, 150), [255, 255, 255, 255], 0), 'Backspace fills exactly the selection');
    await use(page, 'brush', { size: 60, hardness: 1, opacity: 1 }); await colour(page, 0, 0, 255); await stroke(page, [[150, 150], [450, 150]]);
    c.ok(near(await pixel(page, 250, 150), [0, 0, 255, 255], 1) && near(await pixel(page, 400, 150), [255, 255, 255, 255], 0), 'the brush stays inside');
    await page.keyboard.press('Control+z'); await idle(page); await use(page, 'select', { form: 'rect' });
    await page.keyboard.down('Shift'); await stroke(page, [[400, 100], [500, 200]]); await page.keyboard.up('Shift'); c.equal(await chosen(page), [100, 100, 400, 100], 'Shift adds');
    await page.keyboard.down('Alt'); await stroke(page, [[90, 90], [200, 220]]); await page.keyboard.up('Alt'); c.equal(await chosen(page), [200, 100, 300, 100], 'Alt subtracts');
    await page.keyboard.press('Control+i'); await idle(page); c.equal(await chosen(page), [0, 0, 800, 600], 'Ctrl+I turns it round'); await page.keyboard.press('Control+i'); await idle(page);
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown'); await idle(page); c.equal(await chosen(page), [201, 110, 300, 100], 'the arrow keys move its line');
    await stroke(page, [[250, 150], [230, 130]]); c.equal(await chosen(page), [181, 90, 300, 100], 'dragging inside moves it too');
    await page.keyboard.press('Control+d'); await idle(page); c.equal(await chosen(page), null, 'Ctrl+D');
    await use(page, 'select', { form: 'ellipse' }); await stroke(page, [[500, 300], [700, 500]]); await page.keyboard.press('Backspace'); await idle(page);
    c.ok(near(await pixel(page, 600, 400), [0, 0, 255, 255], 1) && near(await pixel(page, 505, 305), [255, 255, 255, 255], 0), 'an ellipse');
    await page.keyboard.press('Control+d'); await use(page, 'select', { form: 'wand', tolerance: 10, connected: true, all: true }); await page.mouse.click(...await at(page, 200, 150)); await idle(page);
    c.equal(await chosen(page), [100, 100, 200, 100], 'the wand takes the red'); await page.keyboard.down('Shift'); await page.mouse.click(...await at(page, 600, 400)); await idle(page); await page.keyboard.up('Shift');
    c.equal(await chosen(page), [100, 100, 600, 400], 'and the blue with it');
    await page.keyboard.press('Control+j'); await idle(page); c.equal((await state(page)).layers.length, 2, 'Ctrl+J makes a layer of it');
    await run(page, 'deselect'); await page.locator('.mp-layer').last().locator('.mp-layer__eye').click();
    c.ok(near(await pixel(page, 200, 150), [200, 30, 60, 255], 1) && near(await pixel(page, 400, 400), [0, 0, 0, 0], 0), 'with only what was chosen');
    // the clipboard of the editor
    await use(page, 'select', { form: 'rect' }); await stroke(page, [[100, 100], [200, 150]]); await page.keyboard.press('Control+x'); await idle(page);
    c.ok(near(await pixel(page, 150, 120), [0, 0, 0, 0], 0) && near(await pixel(page, 250, 120), [200, 30, 60, 255], 1), 'Ctrl+X cuts it out');
    await run(page, 'paste'); c.equal((await state(page)).layers.length, 3, 'pasting makes a layer'); c.ok(near(await pixel(page, 150, 120), [200, 30, 60, 255], 1), 'at the same place');
    // a soft edge
    await run(page, 'deselect'); await stroke(page, [[300, 300], [400, 400]]); await run(page, 'feather'); await page.locator('dialog[open] input').first().fill('10'); await dialogOk(page);
    const soft = await chosen(page); c.ok(soft[0] < 300 && soft[2] > 100, `the soft edge reaches further (${soft})`);
    await use(page, 'select', { form: 'lasso' }); await run(page, 'deselect'); await stroke(page, [[100, 400], [200, 400], [200, 500], [100, 400]]); const lasso = await chosen(page);
    c.ok(lasso && near(lasso, [100, 400, 100, 100], 2), `the lasso (${lasso})`); await page.keyboard.press('Escape'); await idle(page); c.equal(await chosen(page), null, 'Escape takes the selection away');
    await stroke(page, [[100, 100], [101, 100]]).catch(() => {}); await use(page, 'select', { form: 'rect' });
  },

  async move(page) {
    await create(page, { name: 'Bewegen' }); await run(page, 'addLayer'); await colour(page, 200, 30, 60);
    await use(page, 'select', { form: 'rect' }); await stroke(page, [[100, 100], [200, 200]]); await run(page, 'fillFore'); await run(page, 'deselect');
    const red = [200, 30, 60, 255], white = [255, 255, 255, 255];
    await page.keyboard.press('m'); await stroke(page, [[150, 150], [350, 250]]);
    c.ok(near(await pixel(page, 350, 250), red, 1) && near(await pixel(page, 150, 150), white, 0) && near(await pixel(page, 300, 200), red, 1) && near(await pixel(page, 299, 200), white, 0), 'the move tool moves the layer');
    await page.keyboard.press('ArrowLeft'); await idle(page); c.ok(near(await pixel(page, 299, 250), red, 1) && near(await pixel(page, 399, 250), white, 0), 'an arrow key by one pixel'); await page.keyboard.press('ArrowRight'); await idle(page);
    await stroke(page, [[400, 300], [500, 400]], { steps: 8 }); await page.locator('.mp-context').waitFor(); await shot(page, 'transform');
    c.ok(near(await page.evaluate(() => { const c = matpixel.session.corners[2]; return [c.x, c.y]; }), [500, 400], 1), 'a corner scales'); await page.keyboard.press('Enter'); await idle(page);
    c.ok(near(await pixel(page, 497, 397), red, 2) && near(await pixel(page, 503, 403), white, 2), 'Enter keeps it');
    const steps = (await state(page)).steps; await stroke(page, [[500, 400], [600, 500]], { steps: 8 }); await page.keyboard.press('Escape'); await idle(page);
    c.ok((await state(page)).steps === steps && near(await pixel(page, 550, 450), white, 0), 'Escape takes it back');
    // turning by the round handle: 90 degrees with Shift
    const [hx, hy] = await at(page, 400, 200), [ex, ey] = await at(page, 600, 300); await page.mouse.move(hx, hy - 30); await page.keyboard.down('Shift'); await page.mouse.down(); await page.mouse.move(ex, ey, { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Shift'); await page.keyboard.press('Enter'); await idle(page);
    c.ok((await state(page)).steps === steps + 1 && near(await pixel(page, 400, 300), red, 1), 'the round handle turns');
    // only what is chosen; a click takes the layer below the pointer
    await use(page, 'select', { form: 'rect' }); await stroke(page, [[300, 200], [400, 400]]); await page.keyboard.press('m'); await stroke(page, [[350, 300], [150, 300]]);
    c.ok(near(await pixel(page, 150, 300), red, 1) && near(await pixel(page, 350, 300), white, 0) && near(await pixel(page, 450, 300), red, 1), 'only the chosen half moves'); await run(page, 'deselect');
    await page.mouse.click(...await at(page, 700, 50)); c.equal((await state(page)).active, 0, 'a click takes the layer there'); await page.mouse.click(...await at(page, 450, 300)); c.equal((await state(page)).active, 1, 'and the one above it');
    await run(page, 'mirrorH'); await run(page, 'quarter'); c.ok((await state(page)).steps > steps, 'mirroring and turning by a button');
  },

  async text(page) {
    await create(page, { name: 'Text' }); await colour(page, 0, 0, 0); await use(page, 'text', { size: 100, bold: true, font: 'Inter', align: 'left' });
    await page.mouse.click(...await at(page, 100, 200)); await page.keyboard.type('Hallo Bild'); await idle(page); await shot(page, 'text-writing');
    const framed = () => page.evaluate(() => { const o = document.querySelector('.mp-overlay'), { data } = o.getContext('2d').getImageData(0, 0, o.width, o.height); let left = o.width, right = 0; for (let i = 3; i < data.length; i += 4) { if (data[i]) { const x = (i >> 2) % o.width; left = Math.min(left, x); right = Math.max(right, x); } } return Math.round((right - left) / matpixel.engine.view.z); });
    const frame = await framed(); c.ok(frame > 400, `the frame goes along with the words (${frame} px)`);
    c.ok(await page.locator('.mp-write').count(), 'a click opens the field'); await page.keyboard.press('Escape'); await idle(page);
    c.equal([(await state(page)).layers, await kinds(page)], [['Hintergrund', 'Hallo Bild'], ['pixels', 'text']], 'the text is a layer with its words as the name'); c.ok(!await page.locator('.mp-write').count(), 'and the field is gone');
    const ink = () => page.evaluate(() => { const l = matpixel.layer, b = matpixel.engine; let r = null; for (let x = 60; x < 780; x += 2) { const p = b.pixel(x, 200, [{ ...l, parent: null }]); if (p && p[3] > 128) { r = x; } } return r; });
    const wide = await ink(); c.ok(wide > 400, `black letters up to ${wide}`);
    await page.fill('.mp-options__list .mp-number input', '50'); await page.keyboard.press('Enter'); await idle(page); c.equal(await page.evaluate(() => matpixel.layer.text.size), 50, 'the size changes later'); 
    await colour(page, 220, 0, 0); await idle(page); c.equal(await page.evaluate(() => matpixel.layer.text.colour), '#dc0000', 'and so does the colour');
    await page.mouse.click(...await at(page, 130, 190)); await page.keyboard.press('End'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('zweite Zeile'); await page.keyboard.press('Control+Enter'); await idle(page);
    c.equal(await page.evaluate(() => [matpixel.doc.layers.length, matpixel.layer.text.content]), [2, 'Hallo Bild\nzweite Zeile'], 'a click on it goes on writing');
    await page.keyboard.press('m'); const before = await page.evaluate(() => matpixel.layer.text.matrix.slice(0, 6)); await stroke(page, [[150, 190], [250, 290]]); const after = await page.evaluate(() => matpixel.layer.text.matrix.slice(0, 6));
    c.ok(near([after[2] - before[2], after[5] - before[5]], [100, 100], 8) && await page.evaluate(() => matpixel.layer.kind) === 'text', 'moved it is still a text');
    await use(page, 'text'); for (const font of ['Lora', 'Inter']) { await page.selectOption('.mp-font', font).catch(() => c.ok(false, `the font ${font} is in the list`)); await page.waitForTimeout(300); await idle(page); } await shot(page, 'text');
    // somebody is faster than the font: the text gets it when it is there, still as one step
    let send; const go = new Promise(r => { send = r; }); await page.route(/Cinzel/, async route => { await go; await route.continue(); }); const { steps } = await state(page);
    await page.evaluate(() => { matpixel.tools.text.font = 'Cinzel'; matpixel.settle(); matpixel.activate(matpixel.doc.layers[0].id); }); await page.mouse.click(...await at(page, 300, 480)); await page.keyboard.type('Eilig'); await page.keyboard.press('Escape'); await idle(page);
    const width = () => page.evaluate(() => { let from = 800, to = 0; for (let y = 440; y < 520; y += 4) { for (let x = 290; x < 800; x++) { if (matpixel.engine.pixel(x, y)[1] < 200) { from = Math.min(from, x); to = Math.max(to, x); } } } return to - from; });
    c.ok(!await page.evaluate(() => document.fonts.check('400 50px "Cinzel"') || document.fonts.check('700 50px "Cinzel"')), 'the font is still on its way'); const early = await width(); send(); await page.waitForFunction(() => document.fonts.check('700 50px "Cinzel"')); await page.waitForTimeout(150); await idle(page); const there = await width();
    c.ok(early > 20 && there > early + 5, `drawn again with its own font (${early} px, then ${there} px)`); c.equal((await state(page)).steps, steps + 1, 'in the same step'); await run(page, 'removeLayer'); await page.evaluate(() => matpixel.activate(matpixel.doc.layers[1].id));
    await use(page, 'text'); await page.mouse.click(...await at(page, 600, 500)); await page.keyboard.press('Escape'); await idle(page); c.equal((await state(page)).layers.length, 2, 'an empty text leaves nothing');
    await use(page, 'brush'); await page.mouse.click(...await at(page, 400, 400)); c.ok(await page.isVisible('.mat-toast'), 'the brush says why it does not paint on a text');
    await run(page, 'toPixels'); c.equal((await kinds(page))[1], 'pixels', 'and it can become pixels');
  },

  async shapes(page) {
    await create(page, { name: 'Formen' }); await colour(page, 0, 160, 80); await colour(page, 20, 20, 120, 'back'); await use(page, 'shape', { form: 'rect', fill: true, stroke: false, radius: 0 });
    await stroke(page, [[100, 100], [300, 200]]); c.equal([(await state(page)).layers[1], (await kinds(page))[1]], ['Rechteck', 'shape'], 'a rectangle is a layer');
    c.ok(near(await pixel(page, 101, 101), [0, 160, 80, 255], 2) && near(await pixel(page, 299, 199), [0, 160, 80, 255], 2) && near(await pixel(page, 301, 150), [255, 255, 255, 255], 0), 'with its colour and sharp edges');
    await colour(page, 230, 120, 0); await idle(page); c.ok(near(await pixel(page, 200, 150), [230, 120, 0, 255], 2), 'a new colour goes to the form');
    await page.locator('.mp-options__list').getByText('Kontur').click(); await idle(page); c.ok(near(await pixel(page, 100, 150), [20, 20, 120, 255], 40), 'a line around it'); await page.keyboard.press('Control+z'); await idle(page);
    for (const [form, from, to, probe] of [['ellipse', [400, 100], [600, 200], [500, 150]], ['triangle', [100, 300], [300, 500], [200, 450]], ['star', [400, 300], [600, 500], [500, 400]], ['line', [650, 100], [750, 500], [700, 300]], ['arrow', [50, 550], [350, 550], [200, 550]]]) {
      await run(page, 'addLayer'); await use(page, 'shape', { form, stroke: false, fill: true, width: 8 }); await stroke(page, [from, to]); c.ok(near(await pixel(page, ...probe), [230, 120, 0, 255], 3), `${form}: ${await pixel(page, ...probe)}`);
    }
    await shot(page, 'shapes'); await page.keyboard.press('m'); await page.mouse.click(...await at(page, 500, 400)); c.equal((await state(page)).layers[(await state(page)).active], 'Stern', 'a click with the move tool takes a form');
  },

  async adjust(page) {
    await create(page, { name: 'Anpassen' }); await colour(page, 100, 100, 100); await use(page, 'fill'); await page.mouse.click(...await at(page, 400, 300)); await idle(page);
    c.ok(near(await pixel(page, 5, 5), [100, 100, 100, 255], 1), 'the bucket fills the picture');
    const add = async word => { await page.locator('.mp-side .mp-row [aria-haspopup=menu]').first().click(); await page.locator('.mp-menu__item', { hasText: word }).click(); await idle(page); };
    await add('Helligkeit und Kontrast'); c.ok(await page.isVisible('.mp-card'), 'the card with the values opens'); c.equal((await kinds(page))[1], 'adjust', 'the adjustment is a layer');
    const range = page.locator('.mp-card input[type=range]').first(); await range.focus(); for (let i = 0; i < 5; i++) { await page.keyboard.press('PageUp'); } await idle(page);
    const brighter = await pixel(page, 5, 5); c.ok(brighter[0] > 130, `brighter (${brighter})`); await page.waitForTimeout(100); await shot(page, 'adjust');
    c.ok(near(await page.evaluate(() => [...matpixel.engine.pixel(5, 5, [matpixel.doc.layers[0]])]), [100, 100, 100, 255], 1), 'the pixels below are as they were');
    await page.locator('.mp-layer.is-active .mp-layer__eye').click(); c.ok(near(await pixel(page, 5, 5), [100, 100, 100, 255], 1), 'its eye takes it away');
    await run(page, 'removeLayer'); c.ok(!await page.isVisible('.mp-card'), 'the card goes with its layer');
    await add('Kurven'); const box = await page.locator('.mp-curve').boundingBox(), curve = (x, y) => [box.x + box.width * (9 + x / 255 * 238) / 256, box.y + box.height * (9 + (255 - y) / 255 * 238) / 256]; await page.mouse.move(...curve(100, 100)); await page.mouse.down(); await page.mouse.move(...curve(100, 200), { steps: 5 }); await page.mouse.up(); await idle(page);
    c.ok(near(await pixel(page, 5, 5), [200, 200, 200, 255], 2), `the curve lifts the middle (${await pixel(page, 5, 5)})`); await page.waitForTimeout(150); await shot(page, 'curves');
    const line = async theme => { await page.evaluate(t => MatUi.theme.set(t), theme); return page.evaluate(() => { const c = document.querySelector('.mp-curve'), { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height); let light = 0; for (let i = 0; i < data.length; i += 4) { if (data[i + 3] > 200 && data[i] > 200 && data[i + 1] > 200) { light++; } } return light; }); };
    const [day, night] = [await line('light'), await line('dark')]; await line('light'); c.ok(night > day + 300, `an open curve goes along with light and dark (${day}, ${night})`);
    await run(page, 'removeLayer');
    await add('Tonwerte'); await page.waitForTimeout(250); await shot(page, 'levels'); await run(page, 'removeLayer');
    // effects of a layer
    await run(page, 'addLayer'); await colour(page, 250, 250, 250); await use(page, 'select', { form: 'rect' }); await stroke(page, [[200, 200], [400, 400]]); await run(page, 'fillFore'); await run(page, 'deselect');
    await page.click('.mp-side [data-command=effects]'); await page.locator('.mp-effect .mat-switch').first().click(); await idle(page); const shade = await pixel(page, 402, 406); c.ok(shade[0] < 95, `a shadow (${shade})`);
    const strong = page.locator('.mp-effect').first().locator('.mat-range').last(); await strong.evaluate(r => { r.value = r.max; r.dispatchEvent(new Event('input')); }); await page.waitForTimeout(200); c.ok((await pixel(page, 402, 406))[0] < shade[0] - 10, 'and stronger while its slider moves'); await strong.evaluate((r, v) => { r.value = v; r.dispatchEvent(new Event('change')); }, 0.5); await idle(page); c.equal(await pixel(page, 402, 406), shade, 'its end counts');
    await page.waitForTimeout(100); await shot(page, 'effects'); c.ok(await page.locator('.mp-layer.is-active .mp-layer__sign').first().isVisible(), 'the row shows that there are effects'); await page.locator('.mp-card__head .mp-btn').click();
    // filters: a look first, then "Apply"
    const steps = (await state(page)).steps, sharp = await pixel(page, 201, 300); await run(page, 'blur'); await page.waitForTimeout(200); await shot(page, 'filter'); const blurred = await pixel(page, 201, 300);
    c.ok(!near(blurred, sharp, 8) && (await state(page)).steps === steps, 'a filter shows itself first'); await page.keyboard.press('Escape'); await idle(page); c.ok(near(await pixel(page, 201, 300), sharp, 0), 'Escape takes it away');
    for (const id of ['blur', 'sharpen', 'pixelate', 'noise']) { await run(page, id); await page.waitForTimeout(100); await page.locator('.mp-card__foot .mat-btn--primary').click(); await idle(page); }
    c.equal((await state(page)).steps, steps + 4, 'four filters are four steps');
    // a gradient and a fill layer
    await run(page, 'addLayer'); await colour(page, 255, 0, 0); await colour(page, 0, 0, 255, 'back'); await use(page, 'gradient', { form: 'linear', to: 'back' }); await stroke(page, [[100, 300], [700, 300]]); await shot(page, 'gradient'); await page.keyboard.press('Enter'); await idle(page);
    c.ok(near(await pixel(page, 50, 300), [255, 0, 0, 255], 2) && near(await pixel(page, 400, 300), [127, 0, 128, 255], 4) && near(await pixel(page, 750, 300), [0, 0, 255, 255], 2), 'a gradient');
    await run(page, 'addFill'); c.ok(near(await pixel(page, 400, 300), [255, 0, 0, 255], 1) && await page.isVisible('.mp-card'), 'a fill layer'); await page.locator('.mp-card .mat-seg__btn').nth(1).click(); await idle(page); c.equal(await page.evaluate(() => matpixel.layer.fill.kind), 'linear', 'can become a gradient');
  },

  async masks(page) {
    await create(page, { name: 'Masken' }); await run(page, 'addLayer'); await colour(page, 200, 30, 60); await run(page, 'selectAll'); await run(page, 'fillFore'); await run(page, 'deselect');
    await page.click('.mp-side [data-command=addMask]'); await idle(page); c.ok(await page.locator('.mp-layer.is-active .mp-layer__mask').isVisible(), 'the mask is in the row'); c.ok(await page.evaluate(() => matpixel.doc.onMask), 'and one paints on it');
    await colour(page, 0, 0, 0); await use(page, 'brush', { size: 100, hardness: 1, opacity: 1 }); await stroke(page, [[200, 100], [200, 500]]); c.ok(near(await pixel(page, 200, 300), [255, 255, 255, 255], 0) && near(await pixel(page, 400, 300), [200, 30, 60, 255], 1), 'black hides');
    await run(page, 'switchMask'); c.ok(near(await pixel(page, 200, 300), [200, 30, 60, 255], 1), 'the mask can be switched off'); await run(page, 'switchMask'); await run(page, 'invertMask'); c.ok(near(await pixel(page, 400, 300), [255, 255, 255, 255], 0), 'and turned round'); await run(page, 'invertMask'); await page.waitForTimeout(400); await shot(page, 'mask');
    // from a selection
    await run(page, 'removeMask'); await use(page, 'select', { form: 'rect' }); await stroke(page, [[100, 100], [300, 300]]); await run(page, 'addMask'); c.ok(near(await pixel(page, 200, 200), [200, 30, 60, 255], 1) && near(await pixel(page, 400, 400), [255, 255, 255, 255], 0), 'a selection becomes the mask');
    // groups
    await run(page, 'groupLayer'); await idle(page); c.equal((await kinds(page)).sort(), ['group', 'pixels', 'pixels'], 'a group'); await edit(page, 'setLayer', await page.evaluate(() => matpixel.doc.layers.find(l => l.kind === 'group').id), { opacity: 0.5 });
    c.ok(near(await pixel(page, 200, 200), [228, 143, 158, 255], 3), `half of the group (${await pixel(page, 200, 200)})`); await page.locator('.mp-layer__twisty:visible').click(); c.equal(await page.locator('.mp-layer:visible').count(), 2, 'folded'); await page.locator('.mp-layer__twisty:visible').click(); await shot(page, 'group');
    await page.evaluate(() => matpixel.activate(matpixel.doc.layers.find(l => l.kind === 'group').id)); await run(page, 'lockLayer'); await page.evaluate(() => matpixel.activate(matpixel.doc.layers[1].id)); const steps = (await state(page)).steps;
    await use(page, 'brush'); await page.mouse.click(...await at(page, 200, 200)); await idle(page); c.ok((await state(page)).steps === steps && await page.isVisible('.mat-toast'), 'a locked group is left alone'); await page.evaluate(() => matpixel.activate(matpixel.doc.layers.find(l => l.kind === 'group').id)); await run(page, 'lockLayer');
    await run(page, 'ungroup'); c.equal(await kinds(page), ['pixels', 'pixels'], 'and taken apart');
  },

  async sizes(page) {
    await create(page, { name: 'Größe' }); await colour(page, 200, 30, 60); await use(page, 'select', { form: 'rect' }); await stroke(page, [[0, 0], [400, 300]]); await run(page, 'fillFore'); await run(page, 'deselect');
    await page.keyboard.press('c'); await page.waitForTimeout(50); await stroke(page, [[800, 600], [600, 400]]); await page.locator('.mp-context').waitFor(); await shot(page, 'crop'); await page.keyboard.press('Enter'); await idle(page);
    c.equal(await state(page).then(s => [s.w, s.h]), [600, 400], 'cropped with the frame'); c.ok(near(await pixel(page, 399, 299), [200, 30, 60, 255], 0) && near(await pixel(page, 401, 301), [255, 255, 255, 255], 0), 'nothing moved');
    await page.keyboard.press('b'); await page.keyboard.press('Control+r'); await page.locator('dialog[open] input[type=number]').first().fill('300'); c.equal(await page.locator('dialog[open] input[type=number]').nth(1).inputValue(), '200', 'the height goes along'); await dialogOk(page);
    c.equal(await state(page).then(s => [s.w, s.h]), [300, 200], 'smaller'); c.ok(near(await pixel(page, 100, 75), [200, 30, 60, 255], 1), 'with the same picture');
    await run(page, 'turnRight'); c.equal(await state(page).then(s => [s.w, s.h]), [200, 300], 'turned'); c.ok(near(await pixel(page, 198, 2), [200, 30, 60, 255], 1) && near(await pixel(page, 2, 2), [255, 255, 255, 255], 1), 'to the right');
    await run(page, 'flipH'); c.ok(near(await pixel(page, 2, 2), [200, 30, 60, 255], 1), 'mirrored'); await page.keyboard.press('Control+Shift+R'); await shot(page, 'canvas-size'); await page.locator('dialog[open] input[type=number]').first().fill('400'); await dialogOk(page);
    c.equal(await state(page).then(s => [s.w, s.h]), [400, 300], 'a larger canvas'); c.ok(near(await pixel(page, 102, 2), [200, 30, 60, 255], 1) && near(await pixel(page, 2, 2), [0, 0, 0, 0], 0), 'the picture is in its middle');
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Control+z'); await idle(page); } c.equal(await state(page).then(s => [s.w, s.h]), [800, 600], 'and everything back');
  },

  async save(page) {
    await create(page, { width: 700, height: 600, name: 'Alles drin' });
    // one of everything
    await run(page, 'addLayer'); await colour(page, 200, 30, 60); await use(page, 'brush', { size: 90, hardness: 0.4, opacity: 0.8 }); await stroke(page, [[50, 50], [600, 500]]); await run(page, 'addMask'); await colour(page, 0, 0, 0); await stroke(page, [[300, 100], [300, 500]]);
    await colour(page, 20, 90, 200); await use(page, 'text', { size: 80, font: 'Inter', bold: true }); await page.mouse.click(...await at(page, 60, 300)); await page.keyboard.type('Grüße'); await page.keyboard.press('Escape'); await idle(page);
    await use(page, 'shape', { form: 'star', fill: true, stroke: false }); await stroke(page, [[450, 50], [650, 250]]); await edit(page, 'setEffects', [{ type: 'shadow', x: 8, y: 8, blur: 6, opacity: 0.6, colour: '#102030' }]); await run(page, 'groupLayer'); await edit(page, 'setLayer', await page.evaluate(() => matpixel.doc.active), { opacity: 0.7, blend: 'multiply' });
    await edit(page, 'addAdjust', 'colour'); await page.waitForTimeout(100); await shot(page, 'everything');
    const before = await digest(page), plain = () => page.evaluate(async () => { const { describe } = await import(new URL('/js/pixel/core/layers.js', location).href); return JSON.stringify(matpixel.doc.layers.map(describe)); }), layers = await plain(), probes = [[120, 100], [550, 150], [100, 310], [560, 480]], colours = []; for (const p of probes) { colours.push(await pixel(page, ...p)); }
    const get = async act => { const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), act()]); return { name: download.suggestedFilename(), buffer: fs.readFileSync(await download.path()) }; };
    const own = await get(() => page.keyboard.press('Control+s')); c.equal(own.name, 'Alles drin.matpixel', 'saved as a .matpixel'); await page.waitForTimeout(100); c.ok(!await page.evaluate(() => matpixel.isUnsaved(matpixel.picture)), 'nothing is unsaved then');
    if (out) { fs.writeFileSync(path.join(out, own.name), own.buffer); }
    const openAgain = async file => { await page.keyboard.press('Control+w'); await page.locator('dialog[open]').getByRole('button', { name: 'Ohne Speichern schließen' }).click({ timeout: 800 }).catch(() => {}); await page.waitForFunction(() => !matpixel.doc); await choose(page, '.mp-greeting .mat-btn--primary', { name: file.name, mimeType: 'application/octet-stream', buffer: file.buffer }); await idle(page); };
    await openAgain(own); c.equal(await plain(), layers, 'opened again every layer is what it was'); c.equal(await digest(page), before, 'and every pixel');
    for (const [format, ending, by] of [['OpenRaster', 'ora', 4], ['PSD', 'psd', 4]]) {
      const file = await get(async () => { await page.keyboard.press('Control+e'); await page.locator('dialog[open] .mp-choice__item', { hasText: format }).click(); await page.click('dialog[open] .mat-btn--primary'); }); c.equal(file.name, `Alles drin.${ending}`, `${format}: the file`); if (out) { fs.writeFileSync(path.join(out, file.name), file.buffer); }
      const names = (await state(page)).layers.length; await openAgain(file); await page.waitForTimeout(100); await shot(page, `again-${ending}`);
      c.ok((await state(page)).layers.length >= names - 1, `${format}: ${(await state(page)).layers} of ${names} layers`);
      for (const [i, p] of probes.entries()) { const got = await pixel(page, ...p); c.ok(near(got, colours[i], by), `${format} at ${p}: ${got} instead of ${colours[i]}`); }
      await openAgain(own);
    }
  },

  /** The clone stamp, and a pen that is pressed lightly and hard. */
  async stamp(page) {
    await create(page, { name: 'Stempel' }); await colour(page, 200, 30, 60); await use(page, 'brush', { size: 60, hardness: 1, opacity: 1 }); await stroke(page, [[150, 150], [250, 150]]);
    await use(page, 'clone', { size: 40, hardness: 1, opacity: 1, aligned: true, all: false });
    await page.keyboard.down('Alt'); await page.mouse.click(...await at(page, 200, 150)); await page.keyboard.up('Alt');
    await stroke(page, [[500, 400], [530, 400]]); c.ok(near(await pixel(page, 515, 400), [200, 30, 60, 255], 1) && near(await pixel(page, 515, 440), [255, 255, 255, 255], 0), 'the stamp takes what is at its source');
    c.ok(near(await pixel(page, 200, 150), [200, 30, 60, 255], 1), 'and leaves it there'); await stroke(page, [[400, 400], [430, 400]]); c.ok(near(await pixel(page, 410, 400), [255, 255, 255, 255], 0), 'aligned, the source moves along with the brush');
    await use(page, 'clone', { aligned: false }); await stroke(page, [[400, 500], [430, 500]]); c.ok(near(await pixel(page, 415, 500), [200, 30, 60, 255], 1), 'else every stroke begins at the source again');
    // the pressure of a pen
    await colour(page, 0, 0, 0); await use(page, 'brush', { size: 60, hardness: 1, opacity: 1, pressure: true }); const pen = await page.context().newCDPSession(page);
    for (const [y, force] of [[60, 0.2], [250, 1]]) {
      const [x0, y0] = await at(page, 600, y), [x1] = await at(page, 700, y), send = (type, x, more = {}) => pen.send('Input.dispatchMouseEvent', { type, x, y: y0, button: 'left', buttons: 1, pointerType: 'pen', force, ...more });
      await send('mousePressed', x0, { clickCount: 1 }); for (let i = 1; i <= 6; i++) { await send('mouseMoved', x0 + (x1 - x0) * i / 6); } await send('mouseReleased', x1, { buttons: 0, clickCount: 1 }); await idle(page);
    }
    const thick = y => page.evaluate(py => { let n = 0; for (let d = -45; d <= 45; d++) { if (matpixel.engine.pixel(650, py + d)[0] < 128) { n++; } } return n; }, y), light = await thick(60), hard = await thick(250);
    c.ok(light > 4 && light < 30 && hard > 55, `a pen draws ${light} px pressed lightly and ${hard} px pressed hard`);
  },

  /** Formats besides the ones with layers: TIFF in, WebP and JPG out and in again, a broken file of every kind. */
  async formats(page) {
    const pick = async (name, buffer) => { await page.waitForFunction(() => !matpixel.busy); const n = await page.evaluate(() => matpixel.pictures.length), [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]); await chooser.setFiles({ name, mimeType: '', buffer }); await page.waitForFunction(k => matpixel.pictures.length === k + 1 && !matpixel.busy, n, { timeout: 20000 }); await idle(page); };
    await pick('Scan.tif', tiff(300, 200)); c.equal([(await state(page)).w, (await state(page)).h, await pixel(page, 20, 100), await pixel(page, 280, 100)], [300, 200, [220, 30, 40, 255], [30, 60, 210, 255]], 'a TIFF');
    await pick('Hochkant.tiff', tiff(300, 200, 6)); c.equal([(await state(page)).w, (await state(page)).h, await pixel(page, 100, 20), await pixel(page, 100, 280)], [200, 300, [220, 30, 40, 255], [30, 60, 210, 255]], 'a TIFF that has to be turned');
    for (const [format, ending] of [['WebP', 'webp'], ['JPG', 'jpg'], ['PNG', 'png']]) {
      await page.keyboard.press('Control+e'); await page.locator('dialog[open] .mp-choice__item', { hasText: format }).click(); const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('dialog[open] .mat-btn--primary')]); await page.locator('dialog[open]').waitFor({ state: 'detached' });
      const bytes = fs.readFileSync(await download.path()); c.equal(download.suggestedFilename(), `Hochkant.${ending}`, `exported as ${format}`); await pick(`Wieder.${ending}`, bytes);
      c.ok(near(await pixel(page, 100, 20), [220, 30, 40, 255], format === 'PNG' ? 0 : 8) && near(await pixel(page, 100, 280), [30, 60, 210, 255], format === 'PNG' ? 0 : 8), `and the ${format} shows the same (${await pixel(page, 100, 20)})`);
      await page.evaluate(() => matpixel.select(matpixel.pictures.find(p => p.name === 'Hochkant'))); await idle(page);
    }
    const open = (await state(page)).open;
    for (const name of ['kaputt.psd', 'kaputt.ora', 'kaputt.matpixel', 'kaputt.tif']) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]); await chooser.setFiles({ name, mimeType: '', buffer: Buffer.from('8BPS PK II*\0 kein Bild, nur Text') });
      await page.waitForFunction(n => document.body.innerText.includes(n) && !matpixel.busy, name, { timeout: 10000 }).then(() => c.ok(true, name), () => c.ok(false, `${name} says that it cannot be read`)); if (await page.locator('dialog[open]').count()) { await page.keyboard.press('Escape'); }
    }
    c.equal((await state(page)).open, open, 'broken files open nothing');
  },

  /** Saving into a file the browser may write to (a real one of its private folder). */
  async handles(page) {
    if (!await page.evaluate(() => isSecureContext)) { return; }
    await create(page, { width: 700, height: 600, name: 'Alles drin' }); await colour(page, 200, 30, 60); await use(page, 'brush', { size: 90, hardness: 0.4, opacity: 0.8 }); await stroke(page, [[50, 50], [600, 500]]); const before = await digest(page);
    await page.evaluate(() => { window.showSaveFilePicker = async ({ suggestedName }) => (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true }); });
    await page.keyboard.press('Control+Shift+S'); await page.waitForFunction(() => matpixel.picture.file?.kind === 'handle' && !matpixel.busy); await run(page, 'addLayer'); c.ok(await page.locator('.mp-title.is-unsaved').count(), 'the title shows what is not saved');
      await page.keyboard.press('Control+s'); await page.waitForFunction(() => !matpixel.busy && !matpixel.isUnsaved(matpixel.picture)); c.ok(!await page.locator('.mp-title.is-unsaved').count(), 'saved into the same file without a question');
    const size = await page.evaluate(async () => (await matpixel.picture.file.handle.getFile()).size); c.ok(size > 1000, `${size} bytes`);
    await saved(page); await page.reload(); await ready(page); await idle(page); c.equal(await page.evaluate(() => [matpixel.picture.file?.kind, matpixel.isUnsaved(matpixel.picture)]), ['handle', false], 'after a reload it still knows its file'); await run(page, 'removeLayer'); c.equal(await digest(page), before, 'and looks the same');
    // somebody else changed the file: it asks
    await page.evaluate(async () => { const { file } = matpixel.picture, w = await file.handle.createWritable({ keepExistingData: true }); await new Promise(r => setTimeout(r, 30)); await w.seek(0); await w.write('PK'); await w.close(); });
    await page.keyboard.press('Control+s'); await page.locator('dialog[open]').waitFor(); c.ok((await page.locator('dialog[open]').innerText()).includes('geändert'), 'a file somebody else changed is not simply replaced'); await page.keyboard.press('Escape'); await page.waitForFunction(() => !matpixel.busy); c.ok(await page.evaluate(() => matpixel.isUnsaved(matpixel.picture)), 'and saying no keeps it');
  },

  async colours(page) {
    await create(page, { width: 400, height: 300, name: 'Farben' });
    const hex = page.locator('.mp-colour .mat-input'); await hex.fill('#12ab9f'); await page.keyboard.press('Enter');
    c.equal(await page.evaluate(() => matpixel.fore), { r: 18, g: 171, b: 159 }, 'a hex value');
    await hex.fill('quatsch'); await page.keyboard.press('Enter'); await page.locator('.mp-panel__title').first().click();
    c.equal((await hex.inputValue()).toLowerCase(), '#12ab9f', 'nonsense changes nothing');
    const wheel = await page.locator('.mp-wheel').boundingBox(); await page.mouse.click(wheel.x + wheel.width / 2 + 40, wheel.y + wheel.height / 2);
    c.ok(await page.evaluate(() => matpixel.fore.r !== 18), 'the wheel');
    await page.locator('.mp-side .mp-swatch--back').click(); await hex.fill('#0000ff'); await page.keyboard.press('Enter');
    c.equal(await page.evaluate(() => matpixel.back), { r: 0, g: 0, b: 255 }, 'the other colour');
    await page.locator('.mp-side .mp-swatch--fore').click();
  },

  async photo(page) {
    const file = await makeFile(page, 6000, 4000);
    const t0 = Date.now(); await choose(page, '.mp-greeting .mat-btn--primary', { name: 'Urlaub 2026.jpg', mimeType: 'image/jpeg', buffer: file }); await idle(page);
    console.log(`  24 megapixels open after ${Date.now() - t0} ms`);
    c.equal(await state(page), { w: 6000, h: 4000, layers: ['Hintergrund'], active: 0, steps: 1, index: 0, name: 'Urlaub 2026', open: 1 }, 'a photo of 24 megapixels');
    const corner = await pixel(page, 5, 5); c.ok(near(corner, [32, 64, 96, 255], 8), `its colours (${corner})`);
    await page.evaluate(() => { matpixel.setTool('brush'); matpixel.setSetting('size', 400); matpixel.setSetting('hardness', 1); matpixel.setSetting('opacity', 1); });
    for (const [i, colour] of [[1, { r: 255, g: 0, b: 0 }], [2, { r: 0, g: 255, b: 0 }], [3, { r: 0, g: 0, b: 255 }]]) {
      await page.click('.mp-side [data-command=addLayer]'); await page.evaluate(k => matpixel.setColour('fore', k), colour);
      await stroke(page, [[1000 * i, 500], [1000 * i, 3500]]);
    }
    c.ok(near(await pixel(page, 1000, 2000), [255, 0, 0, 255], 1) && near(await pixel(page, 2000, 2000), [0, 255, 0, 255], 1) && near(await pixel(page, 3000, 2000), [0, 0, 255, 255], 1), 'painted on three layers');
    await shot(page, 'photo');
    const save = async (format, ending) => {
      await page.keyboard.press('Control+e'); await page.locator(`dialog[open] .mp-choice__item`, { hasText: format }).click();
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('dialog[open] .mat-btn--primary')]);
      c.equal(download.suggestedFilename(), `Urlaub 2026.${ending}`, 'the file name');
      const bytes = fs.readFileSync(await download.path());
      return page.evaluate(async b => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b), x => x.charCodeAt(0))])), canvas = new OffscreenCanvas(1, 1), g = canvas.getContext('2d');
        const read = (x, y) => { g.drawImage(bitmap, -x, -y); return [...g.getImageData(0, 0, 1, 1).data]; };
        return { w: bitmap.width, h: bitmap.height, red: read(1000, 2000), blue: read(3000, 2000), corner: read(5, 5) };
      }, bytes.toString('base64'));
    };
    for (const [format, ending, by] of [['PNG', 'png', 1], ['JPG', 'jpg', 8]]) {
      const got = await save(format, ending);
      c.ok(got.w === 6000 && got.h === 4000 && near(got.red, [255, 0, 0, 255], by) && near(got.blue, [0, 0, 255, 255], by) && near(got.corner, corner, by), `${format}: ${JSON.stringify(got)}`);
    }
    // everything back to the photo and forward again
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Control+z'); await idle(page); }
    c.ok((await state(page)).index === 0 && near(await pixel(page, 1000, 2000), await pixel(page, 1001, 2000), 3), 'six times undo');
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Control+y'); await idle(page); }
    c.ok(near(await pixel(page, 3000, 2000), [0, 0, 255, 255], 1), 'six times redo');
    // the browser keeps it
    await saved(page); await page.reload(); await ready(page); await idle(page);
    c.equal(await state(page), { w: 6000, h: 4000, layers: ['Hintergrund', 'Ebene 2', 'Ebene 3', 'Ebene 4'], active: 3, steps: 1, index: 0, name: 'Urlaub 2026', open: 1 }, 'after a reload everything is there');
    await page.waitForFunction(() => { const p = matpixel.engine.pixel(3000, 2000); return p && p[2] === 255 && p[0] === 0; }, null, { timeout: 20000 }).catch(() => {});
    c.ok(near(await pixel(page, 3000, 2000), [0, 0, 255, 255], 1) && near(await pixel(page, 5, 5), corner, 1), 'with its pixels');
    await stroke(page, [[4500, 500], [4500, 1500]]); c.ok(near(await pixel(page, 4500, 1000), [0, 0, 255, 255], 1), 'and one can go on painting');
  },

  async files(page) {
    const png = await makeFile(page, 600, 400, 'image/png'), jpg = await makeFile(page, 900, 600);
    const send = (kind, list) => page.evaluate(([k, files]) => {
      const data = new DataTransfer();
      for (const f of files) { data.items.add(new File([Uint8Array.from(atob(f.b), x => x.charCodeAt(0))], f.name, { type: f.type })); }
      if (k === 'paste') { document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); return; }
      const fire = (type, node) => node.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      fire('dragenter', document.body); const zone = document.querySelector(`[data-drop=${k}]`); fire('dragover', zone); fire('drop', zone);
    }, [kind, list]);
    const files = { png: { name: 'Halb.png', type: 'image/png', b: png.toString('base64') }, jpg: { name: 'Foto.jpg', type: 'image/jpeg', b: jpg.toString('base64') }, bad: { name: 'kein-bild.png', type: 'image/png', b: Buffer.from('kein Bild').toString('base64') } };
    await send('open', [files.jpg]); await page.waitForFunction(() => matpixel.doc && !matpixel.busy);
    c.equal((await state(page)).name, 'Foto', 'a dropped file opens'); c.ok(!await page.isVisible('.mp-drop'), 'the zones are gone');
    await send('layer', [files.png]); await page.waitForFunction(() => matpixel.doc.layers.length === 2 && !matpixel.busy);
    c.ok(await page.evaluate(() => { const l = matpixel.doc.layers[1]; return l.name === 'Halb'; }), 'dropped as a layer');
    await send('paste', [files.png]); await page.waitForFunction(() => matpixel.doc.layers.length === 3 && !matpixel.busy);
    c.equal(await state(page).then(s => s.open), 1, 'pasting adds a layer to the open picture');
    await send('open', [files.bad]); await page.waitForSelector('dialog[open], .mat-toast'); c.ok((await page.evaluate(() => document.body.innerText)).includes('kein-bild.png'), 'a broken file says so');
    if (await page.locator('dialog[open]').count()) { await page.keyboard.press('Escape'); }
    c.equal((await state(page)).open, 1, 'and opens nothing');
    await create(page, { width: 300, height: 200, name: 'Zweites' });
    c.equal(await page.locator('.mp-picture').count(), 2, 'two pictures at the top');
    await page.locator('.mp-picture__open').first().click(); await idle(page); c.equal((await state(page)).name, 'Foto', 'a click shows the other one');
    // another window leaves the pictures of this one alone; closing one forgets it
    await saved(page);
    const second = await page.context().newPage(); await second.goto(url); await ready(second);
    c.equal(await second.evaluate(() => matpixel.pictures.length), 0, 'a second window does not take the pictures of the first'); await second.close();
    await page.locator('.mp-picture').nth(1).hover(); await page.locator('.mp-picture__close').nth(1).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Ohne Speichern schließen' }).click({ timeout: 1500 }).catch(() => {});
    await page.waitForFunction(() => matpixel.pictures.length === 1); await page.waitForTimeout(400);
    await page.reload(); await ready(page); await idle(page); c.equal((await state(page)).open, 1, 'a closed picture does not come back');
    // no network: the page, the modules and the pictures come from the browser (which keeps them only with HTTPS or on this computer)
    if (!await page.evaluate(() => isSecureContext)) { return; }
    await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(1200);
    await page.context().setOffline(true); await page.reload(); await ready(page).catch(() => {});
    c.ok(await page.evaluate(() => window.matpixel?.doc?.layers.length === 3), 'without a network the editor opens with the picture');
    await page.context().setOffline(false);
  },

  async floating(page) {
    await create(page, { name: 'Schwebend' });
    c.ok(!await page.locator('.mp-ed.is-floating').count(), 'the bars are at the edges at first');
    const docked = await page.locator('.mp-canvas').boundingBox(); c.ok(docked.x > 0 && docked.x + docked.width < 1440, 'the picture is between them');
    await menu(page, 'Ansicht', 'Schwebende Leisten'); await page.waitForTimeout(200);
    const wide = await page.locator('.mp-canvas').boundingBox(); c.equal([wide.x, wide.y, wide.width, wide.height], [0, 0, 1440, 900], 'floating: the picture has the whole window');
    const box = await page.evaluate(() => { const v = matpixel.engine.view, f = matpixel.free(); return v.x >= f.x - 1 && v.x + 800 * v.z <= f.x + f.w + 1; }); c.ok(box, 'and fits between the bars');
    await page.evaluate(() => { matpixel.setTool('brush'); matpixel.setSetting('size', 40); });
    const tools = await page.locator('.mp-bar--tools').boundingBox(); await page.mouse.move(400, 400); await page.mouse.down(); await page.mouse.move(tools.x + tools.width + 10, tools.y + 40, { steps: 4 });
    c.ok(await page.locator('.mp-bar--tools.is-veiled').count(), 'a bar makes way for the brush'); await page.mouse.up(); await idle(page); c.ok(!await page.locator('.is-veiled').count(), 'and comes back');
    await shot(page, 'floating'); await saved(page); await page.reload(); await ready(page); c.ok(await page.locator('.mp-ed.is-floating').count(), 'the choice is kept');
    await menu(page, 'Ansicht', 'Schwebende Leisten'); c.ok(!await page.locator('.mp-ed.is-floating').count(), 'and can be taken back');
  },

  async phone(page) {
    await page.tap('.mp-greeting .mat-btn--secondary'); await page.locator('dialog[open] .mp-preset').nth(1).tap(); await page.locator('dialog[open] .mat-btn--primary').tap(); await idle(page);
    const tools = await page.locator('.mp-bar--tools').boundingBox(); c.ok(tools.y + tools.height >= 843 && tools.width === 390, 'the tools are at the bottom');
    c.ok(!await page.isVisible('.mp-side'), 'colour and layers are closed');
    await page.tap('.mp-bar--tools [data-sheet=layers]'); c.ok(await page.isVisible('.mp-panel--layers') && !await page.isVisible('.mp-panel--colour'), 'the layers as a sheet');
    await page.tap('.mp-bar--tools [data-sheet=colour]'); c.ok(await page.isVisible('.mp-panel--colour') && !await page.isVisible('.mp-panel--layers'), 'the colour as a sheet'); await shot(page, 'phone-colour');
    c.ok(await page.evaluate(() => [...document.querySelectorAll('.mp-panel--colour, .mp-head, .mp-bar--options')].every(n => n.getBoundingClientRect().right <= innerWidth && n.scrollWidth <= n.clientWidth + 1)), 'nothing is wider than the phone');
    const seen = await page.evaluate(() => ['text', 'move', 'hand'].map(id => { matpixel.setTool(id); const box = document.querySelector('.mp-tools').getBoundingClientRect(), b = document.querySelector(`.mp-tools [data-tool=${id}]`).getBoundingClientRect(); return b.left >= box.left - 1 && b.right <= box.right - 17; })); c.equal(seen, [true, true, true], 'the chosen tool stands clear of the edge');
    await page.evaluate(() => matpixel.setTool('brush'));
    const touch = await page.context().newCDPSession(page), send = (type, points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await page.evaluate(() => { matpixel.setColour('fore', { r: 255, g: 0, b: 0 }); matpixel.setSetting('size', 120); matpixel.setSetting('hardness', 1); matpixel.setSetting('opacity', 1); });
    const p = await at(page, 300, 200), q = await at(page, 800, 200);
    await send('touchStart', [p]); await send('touchMove', [[(p[0] + q[0]) / 2, p[1]]]); await send('touchMove', [q]); await send('touchEnd', []); await idle(page);
    c.ok(near(await pixel(page, 500, 200), [255, 0, 0, 255], 1), 'a finger paints'); c.ok(!await page.isVisible('.mp-side'), 'and the sheet closed');
    const steps = (await state(page)).steps, z = await page.evaluate(() => matpixel.engine.view.z), m = await at(page, 540, 540);
    await send('touchStart', [[m[0] - 30, m[1]], [m[0] + 30, m[1]]]); for (const d of [40, 60, 80]) { await send('touchMove', [[m[0] - d, m[1]], [m[0] + d, m[1]]]); } await send('touchEnd', []); await idle(page);
    c.ok(await page.evaluate(() => matpixel.engine.view.z) > z * 1.5 && (await state(page)).steps === steps, 'two fingers zoom and do not paint'); await shot(page, 'phone');
  }
};

(async () => {
  const browser = await launch({ gpu });
  for (const [name, run] of Object.entries(parts)) {
    if (only.length && !only.includes(name)) { continue; }
    const t0 = Date.now();
    const folder = name === 'handles' ? fs.mkdtempSync(path.join(os.tmpdir(), 'matpixel-')) : null;
    const { context, page, problems } = await open(folder ? await launchKeeping(folder, { gpu }) : browser, null, name === 'text' ? { serviceWorkers: 'block' } : name === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { acceptDownloads: true });
    page.setDefaultTimeout(6000);
    // the dialogs of the system cannot be answered here: the editor takes its other way
    await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
    try { await page.goto(url); await ready(page); await run(page); } catch (e) { c.ok(false, `${name} stopped: ${e.message.split('\n').slice(0, 3).join(' ')} ${(e.stack.match(/flow\.js:\d+:\d+/g) || []).join(' < ')} ${await page.evaluate(() => JSON.stringify([matpixel.busy, !!matpixel.engine.stroke, matpixel.tool, matpixel.session?.constructor.name, document.hasFocus(), document.activeElement?.outerHTML.slice(0, 80), document.querySelectorAll('input[type=file]').length, [...document.querySelectorAll('dialog, .mp-menu')].map(d => d.outerHTML.slice(0, 60))])).catch(() => 'the page is gone')}`); await shot(page, `error-${name}`).catch(() => {}); }
    const real = problems.filter(p => !(name === 'files' && /ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(p)));
    c.equal(real, [], `${name}: no problems in the console`);
    console.log(`${name} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await context.close().catch(() => {});
    if (folder) { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }
  await browser.close();
  c.done('flow');
})().catch(e => { console.error(e); process.exit(1); });
