/* The real pair (docs/EDIT.md): "Open in MatPixel" in MatPhoto opens the photo here, "Save in MatPhoto" puts the copy into the same album. By hand, with both servers running and connected:
   MatPhoto with MAT_IMAGE_EDIT_URL and MAT_IMAGE_EDIT_KEY of `PUT /api/bindings/image.edit/matphoto`, and a folder it can read with the photos in FOLDER/Sommer.
   NODE_PATH=<folder with playwright-core> node tests/e2e/photo.js <address of MatPhoto> <folder of the library on this computer> [--gpu] [--out <folder>] */
const fs = require('fs');
const path = require('path');
const { launch, open, checks } = require('./lib');

const args = process.argv.slice(2), gpu = args.includes('--gpu'), out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null, [photo, folder] = args;
const c = checks(), album = path.join(folder, 'Sommer'), NAME = 'MatPixel-Test';

(async () => {
  const browser = await launch({ gpu }), { context, page, problems } = await open(browser, null, { serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const shot = async (p, name) => { if (out) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(out, `pair-${name}.png`) }); } };
  const send = selector => Promise.all([page.waitForNavigation(), page.locator(selector).first().click()]);
  let editor = null;
  try {
    // ---- the first account of MatPhoto, or signing in; a library of one folder ---------------------------------------------------------
    await page.goto(`${photo}/Account/Register`);
    if (await page.locator('[name=DisplayName]').count()) { await page.fill('[name=DisplayName]', 'Admin'); } else { await page.goto(`${photo}/Account/Login`); }
    await page.fill('[name=Email]', 'admin@example.com'); await page.fill('[name=Password]', 'Start12345'); await send('form:has([name=Password]) button[type=submit]');
    await page.goto(`${photo}/Admin/Storages`);
    if (!(await page.content()).includes(NAME)) {
      await page.goto(`${photo}/Admin/Storages/Edit`); await page.fill('[name=Name]', NAME); await page.locator('[name=Kind][value=Local]').check({ force: true }); await page.fill('input#RootPath', folder); await send('.md-btn-row button[type=submit]');
      await page.locator('[name=Everyone][value=Editor]').check({ force: true }); await send('form[action*=Everyone] button[type=submit]');
    }
    for (let i = 0; i < 60; i++) { const { scans } = await (await page.request.get(`${photo}/live/scans`)).json(); if (scans.find(s => s.name === NAME)?.phase === 'done') { break; } await page.waitForTimeout(500); }
    const before = fs.readdirSync(album), original = before.find(f => /^IMG_\d+\.jpg$/.test(f)), bytes = fs.readFileSync(path.join(album, original));

    // ---- there --------------------------------------------------------------------------------------------------------------------------
    await page.goto(`${photo}/Albums`); await page.locator('.md-card', { hasText: 'Sommer' }).first().click(); await page.locator('.md-tile img').first().waitFor();
    await page.locator('.md-tile').first().click(); await page.locator('.md-viewer:not([hidden]) .md-viewer__img').waitFor(); await page.locator('[data-v=pixel]').first().waitFor(); await shot(page, 'viewer');
    [editor] = await Promise.all([context.waitForEvent('page'), page.locator('[data-v=pixel]').first().click()]);
    editor.on('pageerror', e => problems.push(e.message)); editor.on('console', m => { if (m.type() === 'error') { problems.push(m.text()); } });
    await editor.waitForSelector('#mp-editor[data-ready]'); await editor.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.engine.doc === matpixel.doc);
    c.equal(await editor.evaluate(() => [matpixel.picture.edit?.app, matpixel.picture.edit?.place]), ['MatPhoto', 'Sommer'], 'the photo is open in MatPixel');
    c.ok(await editor.evaluate(() => matpixel.doc.width * matpixel.doc.height >= 960000), 'in full size');

    // ---- something one sees, and back -----------------------------------------------------------------------------------------------------
    const save = async colour => {
      await editor.evaluate(async hex => { const { fromHex } = await import('/js/pixel/core/color.js'), { fillWith } = await import('/js/pixel/ui/edit.js'), edit = await import('/js/pixel/core/mask.js'); void edit; matpixel.setColour('fore', fromHex(hex)); await fillWith(matpixel); }, colour);
      await editor.waitForFunction(() => !matpixel.busy && matpixel.engine.doc === matpixel.doc); await editor.locator('.mp-export').click(); await editor.waitForFunction(() => !matpixel.busy && !matpixel.isUnsaved(matpixel.picture), null, { timeout: 40000 });
    };
    await save('#ff5470'); await shot(editor, 'editor');
    const made = fs.readdirSync(album).filter(f => !before.includes(f) && /\.jpg$/.test(f));
    c.equal(made.length, 1, 'one copy lies in the album'); c.ok(/\(bearbeitet\)|\(edited\)/.test(made[0]), `it is called ${made[0]}`);
    c.ok(bytes.equals(fs.readFileSync(path.join(album, original))), 'the original is what it was');
    const first = fs.readFileSync(path.join(album, made[0])); await save('#145ac8');
    c.equal(fs.readdirSync(album).filter(f => !before.includes(f) && /\.jpg$/.test(f)), made, 'saving again makes no second copy'); c.ok(!first.equals(fs.readFileSync(path.join(album, made[0]))), 'but replaces the first');
    await page.goto(`${photo}/Albums`); await page.locator('.md-card', { hasText: 'Sommer' }).first().click(); await page.locator('.md-tile img').first().waitFor();
    c.equal(await page.locator('.md-tile').count(), before.filter(f => /\.jpg$/.test(f)).length + 1, 'and MatPhoto shows it in the album'); await shot(page, 'album');
  } catch (e) { c.ok(false, `stopped: ${e.message.split('\n')[0]} (${/photo\.js:(\d+)/.exec(e.stack)?.[1]})`); await shot(page, 'stopped').catch(() => {}); if (editor) { await shot(editor, 'stopped-editor').catch(() => {}); } }
  c.equal(problems, [], 'no errors in either page');
  await browser.close(); c.done('photo');
})();
