/* The pictures of the README and of the start page, made with the real editor (German, the photos of fixtures/, painted by script).
   NODE_PATH=<folder with playwright-core> node tests/e2e/screens.js <address> [folder, default docs/images]     Look at every picture before committing it. */
const fs = require('fs');
const path = require('path');
const { launch, open } = require('./lib');
const { decorate, photo, webp } = require('./demo');

const [base, out = path.join(__dirname, '..', '..', 'docs', 'images')] = process.argv.slice(2);

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch({ gpu: true });
  const url = `${base}/Editor`, settled = async page => { await page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.saving === 'saved', null, { timeout: 60000 }); await page.waitForTimeout(900); };
  const load = async (page, names) => { for (const n of names) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => { document.querySelector('.mp-greeting .mat-btn--primary').click(); })]); await chooser.setFiles(photo(n)); await page.waitForFunction(k => matpixel.picture?.name === k && !matpixel.busy, n); } };
  const all = [];
  // files come through the plain dialog, the one a test can answer
  const start = async options => { const opened = await open(browser, null, options); await opened.page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; }); await opened.page.goto(url); await opened.page.waitForSelector('#mp-editor[data-ready]'); return opened; };

  const { context, page, problems } = await start();
  const shot = (name, p = page, file = path.join(out, `${name}.webp`)) => webp(p, file);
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
