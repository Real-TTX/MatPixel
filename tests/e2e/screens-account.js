/* The pictures of the README that need an account: My pictures, one of them, opening, the page of a link. Against an empty server of its own, never one with pictures of somebody.
   NODE_PATH=<folder with playwright-core> node tests/e2e/screens-account.js <address> [folder, default docs/images]     Look at every picture before committing it. */
const path = require('path');
const { launch, open } = require('./lib');
const { decorate, photo, webp } = require('./demo');

const [base, out = path.join(__dirname, '..', '..', 'docs', 'images')] = process.argv.slice(2);

(async () => {
  const browser = await launch({ gpu: true }), { context, page, problems } = await open(browser, null, { serviceWorkers: 'block' });
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
  await page.goto(`${base}/Account/Register`);
  if (!page.url().includes('/Account/Register')) { throw new Error('This server has accounts already.'); }
  await page.fill('[name=DisplayName]', 'Lena Vogel'); await page.fill('[name=Email]', 'admin@example.com'); await page.fill('[name=Password]', 'Start12345');
  await Promise.all([page.waitForURL(u => !u.pathname.startsWith('/Account/')), page.click('button[type=submit].mat-btn--primary')]);
  await page.goto(`${base}/Editor`); await page.waitForSelector('#mp-editor[data-ready]');

  const idle = () => page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.engine.doc === matpixel.doc);
  const load = async name => { await page.evaluate(async ([file, b]) => { await matpixel.open([new File([Uint8Array.from(atob(b), x => x.charCodeAt(0))], file, { type: 'image/jpeg' })]); }, [`${name}.jpg`, photo(name).buffer.toString('base64')]); await page.waitForFunction(n => matpixel.picture?.name === n && !matpixel.busy, name); await idle(); };
  const words = (content, props) => page.evaluate(async ([text, more]) => {
    const [doc, draws, { loadFont }] = await Promise.all(['core/document.js', 'core/draw.js', 'ui/fonts.js'].map(p => import(`/js/pixel/${p}`))); await loadFont(more.font);
    const { width, height } = matpixel.doc, t = draws.cleanText({ content: text, colour: '#ffffff', bold: true, ...more, matrix: [1, 0, more.x, 0, 1, more.y, 0, 0, 1] });
    matpixel.commit(doc.addLayer(matpixel.doc, doc.makeLayer({ kind: 'text', name: text, text: t, tiles: draws.textTiles(t, width, height) })), { text: 'Text', icon: 'type' });
  }, [content, props]).then(idle);
  const command = id => page.evaluate(async i => (await import('/js/pixel/ui/commands.js')).run(matpixel, i), id);
  const save = async name => {
    await page.evaluate(n => { matpixel.picture.name = n; matpixel.emit('pictures'); }, name); await page.keyboard.press('Control+s'); await page.locator('.mp-dialog--save .mp-place').first().click();
    await page.locator('.mp-dialog--save .mat-btn--primary').click(); await page.waitForFunction(() => !matpixel.busy && !matpixel.isUnsaved(matpixel.picture)); await page.locator('dialog[open]').waitFor({ state: 'detached' });
  };
  const again = async () => { await page.keyboard.press('Control+s'); await page.waitForFunction(() => !matpixel.busy && !matpixel.isUnsaved(matpixel.picture)); };

  await load('Kanu'); await save('Bergsee'); await words('Bergsee 2026', { font: 'Fredoka', size: 120, x: 90, y: 820 }); await again();
  await load('Strand'); await command('adjustMono'); await idle(); await page.keyboard.press('Escape'); await save('Strand schwarzweiß');
  await load('Strand'); await words('Frische Brise', { font: 'Fredoka', size: 96, x: 80, y: 90 }); await save('Postkarte Ostsee');
  await load('Mops'); await save('Mops Original');
  await load('Mops'); await save('Frau Königin'); await page.evaluate(decorate); await idle(); await again();
  await page.evaluate(() => matpixel.create({ name: 'Einladung', width: 1200, height: 1600, background: { r: 255, g: 84, b: 112 } })); await idle();
  await words('Sommerfest', { font: 'Fredoka', size: 190, x: 90, y: 480 }); await words('Samstag ab 16 Uhr\nim Garten', { font: 'Fredoka', size: 92, x: 100, y: 780, bold: false }); await save('Einladung');

  const shot = async (name, p = page) => { await p.evaluate(() => { for (const b of document.querySelectorAll('.mat-toast button')) { b.click(); } }); await p.waitForTimeout(700); await webp(p, path.join(out, `${name}.webp`)); };
  await page.mouse.move(720, 640); await command('open'); await page.waitForFunction(() => [...document.querySelectorAll('.mp-file img')].filter(i => i.naturalWidth > 0).length === 6); await shot('open'); await page.keyboard.press('Escape');
  const id = await page.evaluate(async () => { const { items } = await matpixel.places.items('mine', {}); return items.find(i => i.name.startsWith('Frau Königin')).key; });
  await page.goto(`${base}/Pictures`); await shot('pictures');
  await page.goto(`${base}/Pictures/Edit/${id}`); await page.evaluate(() => document.activeElement?.blur()); await shot('picture');
  await page.goto(`${base}/Editor`); await page.waitForSelector('#mp-editor[data-ready]'); await page.waitForFunction(() => matpixel.places.list.length);
  const link = await page.evaluate(i => matpixel.places.setLink({ kind: 'web', id: i }, { download: true, days: 0 }), id);
  const visitor = await open(browser, base + new URL(link.url).pathname); await visitor.page.waitForFunction(() => document.querySelector('.mp-view img')?.naturalWidth > 0); await shot('link', visitor.page);
  problems.push(...visitor.problems); await context.close(); await browser.close();
  if (problems.length) { console.log(problems); process.exitCode = 1; }
})().catch(e => { console.error(e); process.exit(1); });
