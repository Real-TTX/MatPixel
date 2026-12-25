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
  const layer = async (name, props = {}) => { app.addLayer(); app.setLayer(app.doc.active, { name, ...props }); await wait(); };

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
  app.setTool('brush'); app.setSetting('size', 46); app.setSetting('hardness', 0.8); app.setSetting('opacity', 1); app.setColour('fore', { r: 255, g: 84, b: 112 });
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch({ gpu: true });
  const url = `${base}/Editor`, settled = async page => { await page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.saving === 'saved', null, { timeout: 60000 }); await page.waitForTimeout(900); };
  const load = async (page, names) => { for (const n of names) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => { document.querySelector('.mp-greeting .mat-btn--primary').click(); })]); await chooser.setFiles(photo(n)); await page.waitForFunction(k => matpixel.picture?.name === k && !matpixel.busy, n); } };
  const all = [];

  const { context, page, problems } = await open(browser, url);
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
  await page.waitForSelector('#mp-editor[data-ready]');
  await shot('start');
  await load(page, ['Strand', 'Kanu', 'Mops']);
  await page.evaluate(decorate); await settled(page);
  const at = await page.evaluate(() => { const { x, y, z } = matpixel.engine.view, r = document.querySelector('.mp-canvas').getBoundingClientRect(); return [r.left + x + 1300 * z, r.top + y + 520 * z]; });
  await page.mouse.move(...at); await page.waitForTimeout(200);
  await shot('editor');
  await shot('landing', page, path.join(__dirname, '..', '..', 'src', 'MatPixel', 'wwwroot', 'img', 'landing-editor.webp'));
  await page.evaluate(() => { MatUi.theme.set('dark'); document.getElementById('mp-tab-history').click(); }); await page.waitForTimeout(600); await page.mouse.move(...at); await page.waitForTimeout(100);
  await shot('editor-dark');
  await page.evaluate(() => { document.getElementById('mp-tab-layers').click(); matpixel.setFloating(true); }); await page.waitForTimeout(700); await page.mouse.move(...at); await page.waitForTimeout(100);
  await shot('floating');
  await page.evaluate(() => { MatUi.theme.set('light'); matpixel.setFloating(false); }); await page.keyboard.press('Control+s'); await page.waitForTimeout(500);
  await shot('export');
  all.push(...problems); await context.close();

  const phone = await open(browser, url, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await phone.page.waitForSelector('#mp-editor[data-ready]'); await load(phone.page, ['Mops']);
  await phone.page.evaluate(decorate); await settled(phone.page);
  await shot('phone', phone.page);
  await phone.page.tap('.mp-bar--tools [data-sheet=layers]'); await phone.page.waitForTimeout(500);
  await shot('phone-layers', phone.page);
  all.push(...phone.problems);
  await browser.close();
  if (all.length) { console.log(all); process.exitCode = 1; }
})().catch(e => { console.error(e); process.exit(1); });
