/* The pictures of the README and of the start page, made with the real editor (German, the photos of fixtures/, painted by script).
   NODE_PATH=<folder with playwright-core> node tests/e2e/screens.js <address> [folder, default docs/images]     Look at every picture before committing it. */
const fs = require('fs');
const path = require('path');
const { launch, open } = require('./lib');

const [base, out = path.join(__dirname, '..', '..', 'docs', 'images')] = process.argv.slice(2);
const photo = name => ({ name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', `${name.toLowerCase()}.jpg`)) });

/** Runs in the page: paints the layers of the demo picture. */
async function decorate() {
  const app = window.matpixel, { engine } = app;
  const wait = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  async function draw(brush, ...lines) {
    for (const [first, ...rest] of lines) {
      const p = ([x, y]) => ({ x, y });
      engine.beginStroke({ erase: false, colour: hex(brush.colour), size: brush.size, hardness: brush.hardness ?? 1, opacity: brush.opacity ?? 1, pressure: false }, p(first));
      if (rest.length) { engine.moveStroke(rest.map(p)); }
      const done = engine.endStroke();
      if (done) { app.commit(done.doc, { text: 'Pinsel', icon: 'brush' }, done.rect); }
      await wait();
    }
  }
  const from = path => import(new URL(`/js/pixel/${path}`, location).href);
  const [doc, draws, edit, { loadFont }] = await Promise.all(['core/document.js', 'core/draw.js', 'ui/edit.js', 'ui/fonts.js'].map(from));
  const layer = async (name, props = {}) => { edit.addLayer(app); edit.setLayer(app, app.doc.active, { name, ...props }); await wait(); };

  await layer('Abendlicht', { blend: 'screen', opacity: 0.55 });
  await draw({ colour: '#ff9b3d', size: 760, hardness: 0 }, [[1420, 60]], [[1500, 420]]);
  await draw({ colour: '#ff5470', size: 700, hardness: 0 }, [[120, 40]]);
  await layer('Decke', { blend: 'color', opacity: 0.7 });
  await draw({ colour: '#ff5470', size: 150, hardness: 0.7 }, [[745, 330], [760, 430], [740, 540], [660, 650], [560, 700], [430, 800], [480, 860], [640, 850], [760, 900], [880, 930], [980, 860], [900, 760], [1080, 740], [1190, 640], [1060, 600], [960, 560], [900, 440], [870, 330], [820, 400], [830, 620], [700, 740], [600, 780], [800, 800], [1010, 690]]);
  await draw({ colour: '#ff5470', size: 46, hardness: 0.8 }, [[712, 300], [716, 230], [730, 165], [765, 128], [810, 122], [855, 140], [878, 185], [888, 250], [886, 310]]);
  await layer('Krone');
  const gold = '#ffc531', dark = '#d18a00';
  await draw({ colour: gold, size: 26 }, [[708, 128], [745, 116], [790, 112], [835, 116], [872, 128]], [[708, 124], [698, 48], [742, 92], [788, 18], [836, 92], [880, 46], [872, 124]], [[716, 100], [788, 60], [862, 100]], [[730, 108], [788, 84], [850, 108]], [[788, 40], [788, 104]], [[760, 90], [788, 74], [816, 90], [850, 92], [866, 70]], [[712, 70], [730, 96]]);
  await draw({ colour: dark, size: 7 }, [[706, 136], [745, 124], [790, 120], [835, 124], [874, 136]]);
  await draw({ colour: '#ff5470', size: 20 }, [[788, 22]], [[698, 50]], [[880, 48]]);
  await draw({ colour: '#35b6e6', size: 16 }, [[750, 102]], [[790, 96]], [[830, 102]]);
  await layer('Herzen');
  const heart = (x, y, s) => { const line = []; for (let i = 0; i <= 40; i++) { const a = Math.PI * 2 * i / 40; line.push([x + s * 16 * Math.sin(a) ** 3, y - s * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]); } return line; };
  await draw({ colour: '#ffffff', size: 11 }, heart(1130, 250, 4.2), heart(1300, 390, 2.6), heart(500, 210, 3.2), heart(360, 390, 2.2));
  await draw({ colour: '#ff5470', size: 26 }, heart(1130, 250, 2), [[1112, 246], [1130, 262], [1148, 246], [1130, 250]], [[1300, 388]]);
  // a band with words on it, both with an effect, together in a group, and an adjustment above everything
  await loadFont('Fredoka');
  const { width, height } = app.doc, put = (props, text, icon) => { app.commit(doc.addLayer(app.doc, doc.makeLayer(props)), { text, icon }); };
  const shape = draws.cleanShape({ form: 'rect', w: 620, h: 150, radius: 75, fill: '#ff5470', matrix: [1, 0, 60, 0, 1, 870, 0, 0, 1] });
  put({ kind: 'shape', name: 'Schild', shape, tiles: draws.shapeTiles(shape, width, height) }, 'Rechteck', 'shapes');
  edit.setEffects(app, [{ type: 'shadow', x: 0, y: 10, blur: 30, opacity: 0.45 }]); await wait();
  edit.groupLayer(app); edit.setLayer(app, app.doc.active, { name: 'Schild mit Text' }); app.activate(app.doc.layers.find(l => l.name === 'Schild').id);
  const text = draws.cleanText({ content: 'Frau Königin', font: 'Fredoka', size: 88, bold: true, colour: '#ffffff', matrix: [1, 0, 123, 0, 1, 892, 0, 0, 1] });
  put({ kind: 'text', name: 'Frau Königin', text, tiles: draws.textTiles(text, width, height) }, 'Text', 'type'); await wait();
  app.setTool('brush'); app.setSetting('size', 46); app.setSetting('hardness', 0.8); app.setSetting('opacity', 1); app.setColour('fore', { r: 255, g: 84, b: 112 });
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch({ gpu: true });
  const url = `${base}/Editor`, settled = async page => { await page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.saving === 'saved', null, { timeout: 60000 }); await page.waitForTimeout(900); };
  const load = async (page, names) => { for (const n of names) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => { document.querySelector('.mp-greeting .mat-btn--primary').click(); })]); await chooser.setFiles(photo(n)); await page.waitForFunction(k => matpixel.picture?.name === k && !matpixel.busy, n); } };
  const all = [];
  // files come through the plain dialog, the one a test can answer
  const start = async options => { const opened = await open(browser, null, options); await opened.page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; }); await opened.page.goto(url); await opened.page.waitForSelector('#mp-editor[data-ready]'); return opened; };

  const { context, page, problems } = await start();
  /** A picture of the window as webp (the browser makes it: no further package). */
  const shot = async (name, p = page, file = path.join(out, `${name}.webp`)) => {
    const png = (await p.screenshot({ caret: 'initial' })).toString('base64');
    const webp = await p.evaluate(async b => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b), x => x.charCodeAt(0))])), c = new OffscreenCanvas(bitmap.width, bitmap.height);
      c.getContext('2d').drawImage(bitmap, 0, 0);
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.88 })).arrayBuffer()); let s = '';
      for (let i = 0; i < bytes.length; i += 32768) { s += String.fromCharCode(...bytes.subarray(i, i + 32768)); }
      return btoa(s);
    }, png);
    fs.writeFileSync(file, Buffer.from(webp, 'base64'));
  };
  await shot('start');
  await load(page, ['Strand', 'Kanu', 'Mops']);
  await page.evaluate(decorate); await settled(page);
  const at = await page.evaluate(() => { const { x, y, z } = matpixel.engine.view, r = document.querySelector('.mp-canvas').getBoundingClientRect(); return [r.left + x + 1300 * z, r.top + y + 520 * z]; });
  await page.mouse.move(...at); await page.waitForTimeout(200);
  await shot('editor');
  await shot('landing', page, path.join(__dirname, '..', '..', 'src', 'MatPixel', 'wwwroot', 'img', 'landing-editor.webp'));
  // what is chosen has a short bar; an adjustment has a card with its values
  const command = id => page.evaluate(async i => (await import(new URL('/js/pixel/ui/commands.js', location).href)).run(matpixel, i), id);
  await page.evaluate(() => { matpixel.setTool('select'); matpixel.setSetting('form', 'lasso'); matpixel.activate(matpixel.doc.layers[0].id); });
  const on = (x, y) => page.evaluate(([px, py]) => { const { x: vx, y: vy, z } = matpixel.engine.view, r = document.querySelector('.mp-canvas').getBoundingClientRect(); return [r.left + vx + px * z, r.top + vy + py * z]; }, [x, y]);
  const round = []; for (let i = 0; i <= 48; i++) { const a = Math.PI * 2 * i / 48; round.push(await on(800 + Math.cos(a) * (150 + 14 * Math.sin(a * 5)), 430 + Math.sin(a) * (170 + 12 * Math.cos(a * 4)))); }
  await page.mouse.move(...round[0]); await page.mouse.down(); for (const p of round.slice(1)) { await page.mouse.move(...p); } await page.mouse.up(); await page.waitForTimeout(500);
  await shot('select');
  await command('deselect'); await page.evaluate(() => { matpixel.activate(matpixel.doc.layers.at(-1).parent ?? matpixel.doc.layers.at(-1).id); }); await command('adjustCurves'); await page.locator('.mp-curve').waitFor();
  const box = await page.locator('.mp-curve').boundingBox(), point = (x, y) => [box.x + box.width * (9 + x * 238) / 256, box.y + box.height * (9 + (1 - y) * 238) / 256];
  for (const [x, y, to] of [[0.27, 0.27, 0.19], [0.7, 0.7, 0.8]]) { await page.mouse.move(...point(x, y)); await page.mouse.down(); await page.mouse.move(...point(x, to), { steps: 5 }); await page.mouse.up(); }
  await settled(page); await shot('adjust');
  await page.locator('.mp-card__close, .mp-card [aria-label="Schließen"]').first().click(); await page.evaluate(() => matpixel.setTool('brush'));
  await page.evaluate(() => { MatUi.theme.set('dark'); document.getElementById('mp-tab-history').click(); }); await page.waitForTimeout(600); await page.mouse.move(...at); await page.waitForTimeout(100);
  await shot('editor-dark');
  await page.evaluate(() => { document.getElementById('mp-tab-layers').click(); matpixel.setFloating(true); }); await page.waitForTimeout(700); await page.mouse.move(...at); await page.waitForTimeout(100);
  await shot('floating');
  await page.evaluate(() => { MatUi.theme.set('light'); matpixel.setFloating(false); }); await page.click('.mp-export'); await page.locator('dialog[open]').waitFor(); await page.waitForTimeout(700);
  await shot('export');
  all.push(...problems); await context.close();

  const phone = await start({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await load(phone.page, ['Mops']);
  await phone.page.evaluate(decorate); await settled(phone.page);
  await shot('phone', phone.page);
  await phone.page.tap('.mp-bar--tools [data-sheet=layers]'); await phone.page.waitForTimeout(500);
  await shot('phone-layers', phone.page);
  all.push(...phone.problems);
  await browser.close();
  if (all.length) { console.log(all); process.exitCode = 1; }
})().catch(e => { console.error(e); process.exit(1); });
