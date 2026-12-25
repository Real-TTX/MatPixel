/* The way through the editor in a real browser: start, new picture, a photo of 24 megapixels, painting, layers, colours, keys, dropping and pasting, export, a reload,
   two windows, no network, floating bars, a phone.   NODE_PATH=<folder with playwright-core> node tests/e2e/flow.js <address> [--gpu] [--out <folder for pictures>] [part …]
   Needs no account and no empty database. */
const fs = require('fs');
const path = require('path');
const { launch, open, checks } = require('./lib');

const args = process.argv.slice(2);
const gpu = args.includes('--gpu');
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const [base, ...only] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const url = `${base}/Editor`;
const c = checks();

const ready = page => page.waitForSelector('#mp-editor[data-ready]');
const idle = page => page.waitForFunction(() => matpixel.doc && !matpixel.busy && !matpixel.engine.stroke);
const saved = page => page.waitForFunction(() => matpixel.saving === 'saved', null, { timeout: 60000 });
const state = page => page.evaluate(() => { const { doc, history, picture } = matpixel; return { w: doc.width, h: doc.height, layers: doc.layers.map(l => l.name), active: doc.layers.findIndex(l => l.id === doc.active), steps: history.entries.length, index: history.index, name: picture.name, open: matpixel.pictures.length }; });
/** The colour the picture has at a point (its own pixels). */
const pixel = (page, x, y) => page.evaluate(([px, py]) => [...matpixel.engine.pixel(px, py)], [x, y]);
/** Where a point of the picture is on the page. */
const at = (page, x, y) => page.evaluate(([px, py]) => { const { x: vx, y: vy, z } = matpixel.engine.view, el = document.querySelector('.mp-canvas'), r = el.getBoundingClientRect(), k = r.width / el.width; return [r.left + (vx + px * z) * k, r.top + (vy + py * z) * k]; }, [x, y]);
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

async function choose(page, click, files) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(click)]); await chooser.setFiles(files); }
async function create(page, { width = 800, height = 600, name = '' } = {}) {
  await page.keyboard.press('Alt+n');
  const dialog = page.locator('dialog[open]'), numbers = dialog.locator('input[type=number]');
  await numbers.nth(0).fill(String(width)); await numbers.nth(1).fill(String(height));
  if (name) { await dialog.locator('input:not([type=number]):not([type=radio])').first().fill(name); }
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' }); await idle(page);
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
    c.ok(await page.evaluate(() => matpixel.brush.size) > 40, '] makes the brush larger');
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
    c.ok((await state(page)).steps >= steps + 1, 'the opacity is a step of the history');
    const half = await page.evaluate(() => matpixel.layer.opacity); c.ok(half > 0.3 && half < 0.7, `the slider sets the opacity (${half})`);
    await page.evaluate(() => matpixel.setLayer(matpixel.doc.active, { opacity: 1 }));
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
    await page.locator('.mp-layer__main').first().dblclick(); await page.locator('dialog[open] input').fill('Rot'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    c.equal((await state(page)).layers[2], 'Rot', 'a double click renames');
    await page.locator('.mp-layer__main').first().click(); await page.selectOption('.mp-layer-settings select', 'normal');
    await page.click('.mp-side [data-command=duplicateLayer]'); c.equal((await state(page)).layers.at(-1), 'Rot Kopie', 'duplicate');
    await page.click('.mp-side [data-command=removeLayer]'); c.equal((await state(page)).layers.length, 3, 'delete');
    await page.evaluate(() => matpixel.activate(matpixel.doc.layers[2].id)); const old = await pixel(page, 200, 100);
    await page.click('.mp-side [data-command=mergeLayer]'); await idle(page);
    c.equal((await state(page)).layers, ['Hintergrund', 'Ebene 2'], 'merge'); c.ok(near(await pixel(page, 200, 100), old, 1), 'merging does not change the picture');
    await page.waitForTimeout(500);
    c.ok(await page.locator('.mp-layer__picture').first().evaluate(n => n.width > 1 && n.getContext('2d').getImageData(0, 0, n.width, n.height).data.some(v => v > 0)), 'the rows have small pictures');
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
      await page.keyboard.press('Control+s'); await page.locator(`dialog[open] .mp-choice__item`, { hasText: format }).click();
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
    if (await page.locator('dialog[open]').count()) { await page.locator('dialog[open] .mat-btn--primary, dialog[open] .mat-btn--danger').first().click(); }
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
    await page.click('.mp-logo'); await page.locator('.mp-menu__item', { hasText: 'Schwebende Leisten' }).click(); await page.waitForTimeout(200);
    const wide = await page.locator('.mp-canvas').boundingBox(); c.equal([wide.x, wide.y, wide.width, wide.height], [0, 0, 1440, 900], 'floating: the picture has the whole window');
    const box = await page.evaluate(() => { const v = matpixel.engine.view, f = matpixel.free(); return v.x >= f.x - 1 && v.x + 800 * v.z <= f.x + f.w + 1; }); c.ok(box, 'and fits between the bars');
    await page.evaluate(() => { matpixel.setTool('brush'); matpixel.setSetting('size', 40); });
    const tools = await page.locator('.mp-bar--tools').boundingBox(); await page.mouse.move(400, 400); await page.mouse.down(); await page.mouse.move(tools.x + tools.width + 10, tools.y + 40, { steps: 4 });
    c.ok(await page.locator('.mp-bar--tools.is-veiled').count(), 'a bar makes way for the brush'); await page.mouse.up(); await idle(page); c.ok(!await page.locator('.is-veiled').count(), 'and comes back');
    await shot(page, 'floating'); await saved(page); await page.reload(); await ready(page); c.ok(await page.locator('.mp-ed.is-floating').count(), 'the choice is kept');
    await page.click('.mp-logo'); await page.locator('.mp-menu__item', { hasText: 'Schwebende Leisten' }).click(); c.ok(!await page.locator('.mp-ed.is-floating').count(), 'and can be taken back');
  },

  async phone(page) {
    await page.tap('.mp-greeting .mat-btn--secondary'); await page.locator('dialog[open] .mp-preset').nth(1).tap(); await page.locator('dialog[open] .mat-btn--primary').tap(); await idle(page);
    const tools = await page.locator('.mp-bar--tools').boundingBox(); c.ok(tools.y + tools.height >= 843 && tools.width === 390, 'the tools are at the bottom');
    c.ok(!await page.isVisible('.mp-side'), 'colour and layers are closed');
    await page.tap('.mp-bar--tools [data-sheet=layers]'); c.ok(await page.isVisible('.mp-panel--layers') && !await page.isVisible('.mp-panel--colour'), 'the layers as a sheet');
    await page.tap('.mp-bar--tools [data-sheet=colour]'); c.ok(await page.isVisible('.mp-panel--colour') && !await page.isVisible('.mp-panel--layers'), 'the colour as a sheet'); await shot(page, 'phone-colour');
    c.ok(await page.evaluate(() => [...document.querySelectorAll('.mp-panel--colour, .mp-head, .mp-bar--options')].every(n => n.getBoundingClientRect().right <= innerWidth && n.scrollWidth <= n.clientWidth + 1)), 'nothing is wider than the phone');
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
    const { context, page, problems } = await open(browser, null, name === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { acceptDownloads: true });
    page.setDefaultTimeout(15000);
    try { await page.goto(url); await ready(page); await run(page); } catch (e) { c.ok(false, `${name} stopped: ${e.message.split('\n').slice(0, 3).join(' ')}`); await shot(page, `error-${name}`); }
    const real = problems.filter(p => !(name === 'files' && /ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(p)));
    c.equal(real, [], `${name}: no problems in the console`);
    console.log(`${name} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await context.close();
  }
  await browser.close();
  c.done('flow');
})().catch(e => { console.error(e); process.exit(1); });
