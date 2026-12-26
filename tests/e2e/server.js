/* The editor with an account (docs/SERVER.md, docs/EDIT.md): My pictures, links, the same settings on two computers, and the photo of another app that goes back as a copy.
   The other app is a small server here; the key for it comes through the platform API (MAT_API_KEY of the server, given here as KEY).
   NODE_PATH=<folder with playwright-core> KEY=<MAT_API_KEY> node tests/e2e/server.js <address> [--gpu] [--out <folder>] */
const http = require('http');
const path = require('path');
const { launch, open, checks } = require('./lib');

const args = process.argv.slice(2), gpu = args.includes('--gpu'), out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null, base = args.find(a => /^http/.test(a)), key = process.env.KEY;
const c = checks(), mark = Date.now().toString(36);
const PERSON = { email: 'admin@example.com', password: 'Start12345' };

(async () => {
  // ---- the other app: one photo, and what comes back ----------------------------------------------------------------------------
  const photo = { png: null, asked: [], copies: [], status: 200 };
  const other = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', d => chunks.push(d));
    req.on('end', () => {
      photo.asked.push([req.method, req.url, req.headers.authorization]);
      if (photo.status !== 200) { res.writeHead(photo.status, { 'Content-Type': 'application/json' }); res.end('{"error":"Das Album gibt es nicht mehr."}'); return; }
      if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(photo.png); return; }
      photo.copies.push({ type: req.headers['content-type'], bytes: Buffer.concat(chunks) });
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: 'IMG_1 (bearbeitet).jpg', place: 'Sommer', url: 'https://photo.example.com/p/2' }));
    });
  });
  await new Promise(done => other.listen(0, '127.0.0.1', done));
  const there = `http://127.0.0.1:${other.address().port}`;

  const browser = await launch({ gpu });
  const shot = async (page, name) => { if (out) { await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, `${name}.png`) }); } };
  /** A computer of its own. */
  const computer = async (options = {}) => {
    const it = await open(browser, null, { serviceWorkers: 'block', ...options }), { page } = it;
    page.setDefaultTimeout(12000);
    it.ready = () => page.waitForSelector('#mp-editor[data-ready]');
    it.idle = () => page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.engine.doc === matpixel.doc);
    it.signIn = async () => { await page.goto(`${base}/Account/Login?local=1`); if (page.url().includes('/Account/Register')) { await page.fill('[name=DisplayName]', 'Admin'); } await page.fill('[name=Email]', PERSON.email); await page.fill('[name=Password]', PERSON.password); await Promise.all([page.waitForURL(u => !u.pathname.startsWith('/Account/')), page.click('button[type=submit].mat-btn--primary')]); await page.goto(`${base}/Editor`); await it.ready(); };
    it.fill = colour => page.evaluate(async hex => { const { fillWith } = await import('/js/pixel/ui/edit.js'), { fromHex } = await import('/js/pixel/core/color.js'); matpixel.setColour('fore', fromHex(hex)); await fillWith(matpixel); }, colour).then(it.idle);
    it.create = (name, colour = '#145ac8', background = { r: 255, g: 255, b: 255 }) => page.evaluate(([n, b]) => matpixel.create({ name: n, width: 640, height: 400, background: b }), [name, background]).then(it.idle).then(() => (colour ? it.fill(colour) : null));
    it.saved = () => page.waitForFunction(() => !matpixel.busy && !matpixel.isUnsaved(matpixel.picture));
    it.gone = () => page.locator('dialog[open]').waitFor({ state: 'detached' });
    it.pixel = () => page.evaluate(() => [...matpixel.engine.pixel(5, 5)]);
    return it;
  };
  const all = [];
  try {
    const a = await computer(); all.push(a);
    await a.signIn();
    await a.page.waitForFunction(() => matpixel.places.list.length === 1);

    // ---- saving -------------------------------------------------------------------------------------------------------------------
    const name = `Sommer ${mark}`;
    await a.create(name);
    await a.page.keyboard.press('Control+s');
    await a.page.locator('.mp-dialog--save').waitFor();
    c.equal(await a.page.locator('.mp-dialog--save .mp-place').allInnerTexts(), ['Meine Bilder', 'Dieses Gerät'], 'where a new picture can go'); await shot(a.page, 'save');
    await a.page.locator('.mp-dialog--save .mp-place').first().click(); await a.page.locator('.mp-dialog--save .mat-btn--primary').click();
    await a.gone(); await a.saved();
    c.equal(await a.page.evaluate(() => [matpixel.picture.file.kind, matpixel.picture.file.name, matpixel.picture.file.stamp]), ['web', `${name}.matpixel`, '1'], 'the first version is on the server');
    await a.fill('#0a8c3c'); await a.page.keyboard.press('Control+s'); await a.saved();
    c.equal(await a.page.evaluate(() => matpixel.picture.file.stamp), '2', 'saving again goes to the same picture, without a question');

    // ---- opening on another computer -------------------------------------------------------------------------------------------------
    const b = await computer(); all.push(b);
    await b.signIn();
    await b.page.keyboard.press('Control+o'); await b.page.locator('.mp-dialog--browse').waitFor();
    await b.page.locator('.mp-dialog--browse input[type=search]').fill(name.toLowerCase());
    await b.page.waitForFunction(() => document.querySelectorAll('.mp-file').length === 1 && !document.querySelector('.mp-shelf__list[aria-busy]'));
    await b.page.waitForFunction(() => document.querySelector('.mp-file img')?.naturalWidth > 0); c.ok(true, 'with its small picture'); await shot(b.page, 'open');
    await b.page.locator('.mp-file').click(); await b.gone(); await b.idle();
    c.equal(await b.pixel(), [10, 140, 60, 255], 'the same picture on another computer'); c.ok(await b.page.evaluate(() => matpixel.picture.file.stamp === '2' && !matpixel.isUnsaved(matpixel.picture)), 'nothing to save');
    await b.fill('#e67800'); await b.page.keyboard.press('Control+s'); await b.saved();

    // both changed it: a question, never a silent loss
    await a.fill('#c81e3c'); await a.page.keyboard.press('Control+s'); await a.page.locator('dialog[open]').waitFor();
    await a.page.keyboard.press('Escape'); await a.gone(); await a.page.waitForFunction(() => !matpixel.busy);
    c.ok(await a.page.evaluate(() => matpixel.isUnsaved(matpixel.picture)), 'what somebody else saved is not simply replaced');
    await a.page.keyboard.press('Control+s'); await a.page.locator('dialog[open] .mat-btn--danger, dialog[open] .mat-btn--primary').first().click(); await a.saved();
    c.equal(await a.page.evaluate(() => matpixel.picture.file.stamp), '4', 'and is replaced when somebody says so');

    // ---- the link ----------------------------------------------------------------------------------------------------------------------
    await a.page.evaluate(async () => { const { run } = await import('/js/pixel/ui/commands.js'); run(matpixel, 'share'); });
    await a.page.locator('dialog[open]').waitFor(); c.equal(await a.page.locator('#mp-link').isVisible(), false, 'no link before somebody makes one');
    await a.page.getByRole('button', { name: 'Link erstellen' }).click(); await a.page.locator('#mp-link').waitFor(); await shot(a.page, 'share');
    const link = await a.page.locator('#mp-link').inputValue(), visitor = await computer({ locale: 'en-GB' });
    await visitor.page.goto(base + new URL(link).pathname); await visitor.page.waitForFunction(() => document.querySelector('.mp-view img')?.naturalWidth > 0);
    c.ok((await visitor.page.textContent('h1')).includes(name), 'whoever has the link sees the picture'); await shot(visitor.page, 'link');
    c.equal(visitor.problems, [], 'no errors on the page of the link');
    await a.page.getByRole('button', { name: 'Link beenden' }).click(); await a.page.locator('#mp-link').waitFor({ state: 'hidden' });
    c.equal((await visitor.page.goto(base + new URL(link).pathname)).status(), 410, 'until it ends'); await visitor.context.close();
    await a.page.keyboard.press('Escape'); await a.gone();

    // ---- the same settings everywhere -----------------------------------------------------------------------------------------------------
    // the colour of the other computer is on the server first
    await b.page.waitForFunction(() => !JSON.parse(localStorage.getItem('mp-sync') || '{}').dirty);
    const size = 30 + Date.now() % 60;
    await a.page.evaluate(s => { matpixel.setTool('brush'); matpixel.setSetting('size', s); }, size);
    // asked from here: waitForFunction takes the promise of an async function for a yes
    const kept = () => a.page.evaluate(async () => (await matpixel.service.json('settings')).value?.tools.brush.size);
    for (let i = 0; i < 40 && await kept() !== size; i++) { await a.page.waitForTimeout(300); }
    c.equal(await kept(), size, 'the server has the brush');
    await b.page.reload(); await b.ready(); await b.page.waitForFunction(s => matpixel.tools.brush.size === s, size); c.ok(true, 'the brush is the same on the other computer');
    const told = []; b.page.on('request', r => { if (r.method() === 'PUT' && r.url().endsWith('/settings')) { told.push(r.url()); } });
    await b.page.waitForTimeout(3300); c.equal(told, [], 'which says nothing itself: reading is not a change');

    // ---- the photo of another app -----------------------------------------------------------------------------------------------------------
    photo.png = Buffer.from(await a.page.evaluate(async () => { const canvas = new OffscreenCanvas(900, 600), g = canvas.getContext('2d'); g.fillStyle = '#c81e3c'; g.fillRect(0, 0, 900, 600); return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())]; }));
    const bound = await (await fetch(`${base}/api/bindings/image.edit/e2e`, { method: 'PUT', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ managedBy: 'e2e', consumer: { id: 'e2e', name: 'MatPhoto' }, renew: true }) })).json();
    const session = await (await fetch(`${base}/api/provides/image.edit/sessions`, { method: 'POST', headers: { Authorization: `Bearer ${bound.variables.MAT_IMAGE_EDIT_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'MatPhoto', fileName: 'IMG_1.CR3', title: 'IMG_1 (bearbeitet)', place: 'Sommer', contentUrl: `${there}/content`, saveUrl: `${there}/copy`, accessToken: 'secret', saves: ['jpg', 'png'], returnUrl: 'https://photo.example.com/p/1' }) })).json();
    // without an account: MatPhoto is what let this person in
    const d = await computer(); all.push(d);
    await d.page.goto(base + session.path); await d.ready(); await d.page.waitForFunction(() => matpixel.doc?.width === 900); await d.idle();
    c.equal(await d.page.evaluate(() => [matpixel.picture.name, matpixel.picture.edit.app, location.hash]), ['IMG_1', 'MatPhoto', ''], 'the photo is open, and its address is not in the bar any more');
    c.equal(await d.page.locator('.mp-export').innerText(), 'In MatPhoto speichern', 'the first button gives it back');
    await d.fill('#145ac8'); await shot(d.page, 'edit'); await d.page.locator('.mp-export').click(); await d.saved();
    c.equal([photo.copies.length, photo.copies[0]?.type, photo.copies[0]?.bytes.subarray(0, 3).toString('hex')], [1, 'image/jpeg', 'ffd8ff'], 'the copy came back as a JPG');
    c.ok(photo.asked.every(q => q[2] === 'Bearer secret'), 'every request had the token of the photo');
    // after a reload it still knows where the photo belongs; something transparent goes back as a PNG
    await d.page.waitForFunction(() => matpixel.saving === 'saved'); await d.page.reload(); await d.ready(); await d.idle();
    await d.page.evaluate(async () => { const edit = await import('/js/pixel/ui/edit.js'); edit.selectAll(matpixel); edit.clear(matpixel); }); await d.page.keyboard.press('Control+s'); await d.saved();
    c.equal(photo.copies.at(-1)?.type, 'image/png', 'saved once more after a reload, with what is transparent');
    // the album is gone: the sentence of the other app
    photo.status = 404; await d.page.evaluate(async () => { const edit = await import('/js/pixel/ui/edit.js'); await edit.fillWith(matpixel); }); await d.page.keyboard.press('Control+s');
    await d.page.locator('.mat-toast--danger').waitFor(); c.ok((await d.page.locator('.mat-toast--danger').innerText()).includes('Das Album gibt es nicht mehr.'), 'what went wrong there is said here');
    c.ok(await d.page.evaluate(() => matpixel.isUnsaved(matpixel.picture)), 'and the picture still counts as unsaved');

    // ---- the pages, on a phone too ----------------------------------------------------------------------------------------------------------
    const id = await a.page.evaluate(() => matpixel.picture.file.id);
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await b.page.setViewportSize({ width, height });
      for (const [what, address] of [['pictures', '/Pictures'], ['picture', `/Pictures/Edit/${id}`], ['devices', '/Account/Devices'], ['mail', '/Admin/Mail'], ['system', '/Admin/System']]) {
        await b.page.goto(base + address); c.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} fits into ${width} px`); await shot(b.page, `${what}-${width}`);
      }
      await b.page.goto(`${base}/Editor#picture=${id}`); await b.ready(); await b.idle(); await b.page.waitForFunction(i => matpixel.picture.file?.id === i, id);
      await b.page.evaluate(async () => { const { run } = await import('/js/pixel/ui/commands.js'); run(matpixel, 'open'); }); await b.page.waitForFunction(() => document.querySelector('.mp-file')); await shot(b.page, `open-${width}`); await b.page.keyboard.press('Escape'); await b.gone();
    }
    c.ok(true, 'a picture opens by its address');
  } catch (e) { c.ok(false, `stopped: ${e.message.split('\n')[0]} (${/server\.js:(\d+)/.exec(e.stack)?.[1]})`); if (out) { for (const [i, x] of all.entries()) { await x.page.screenshot({ path: path.join(out, `stopped-${i}.png`) }).catch(() => {}); } } }
  for (const x of all) { c.equal(x.problems.filter(p => !/409|404/.test(p)), [], 'no errors of the page'); }
  await browser.close().catch(() => {}); other.close(); other.closeAllConnections?.();
  c.done('server');
})();
