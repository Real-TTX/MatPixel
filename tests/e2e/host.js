/* The editor inside an app (docs/HOST.md): a small host in Node stands between the browser and the server. It gives the page the property "host", answers /host/ with files of its own
   and sends events; everything else comes from the server.   NODE_PATH=<folder with playwright-core> node tests/e2e/host.js <address> [--gpu] */
const http = require('http');
const { launch, open, checks } = require('./lib');

const args = process.argv.slice(2), gpu = args.includes('--gpu'), base = args.find(a => !a.startsWith('--'));
const c = checks();

/** What the "computer" of this host holds. */
const files = new Map(), asked = [], states = [], clipboard = { png: null };
let listeners = [], next = null, count = 0, stamps = 0;
const put = (name, bytes) => { const id = `f${++count}`; files.set(id, { id, name, folder: 'Bilder', bytes, stamp: bytes ? `s${++stamps}` : '', preview: null }); return id; };
const told = id => { const { bytes, preview, ...f } = files.get(id); return { ...f, size: bytes?.length ?? 0 }; };
const send = (name, data = {}) => listeners.forEach(r => r.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));

const answers = {
  'POST open': () => [200, next ? [told(next)] : []],
  'POST save-as': body => { const { name, type } = JSON.parse(body); return [200, told(put(`${name}.${type}`, null))]; },
  'GET clipboard': () => (clipboard.png ? [200, clipboard.png] : [204]),
  'PUT clipboard': body => { clipboard.png = body; return [204]; },
  'GET fonts': () => [200, ['Arial', 'Hausschrift']],
  'POST state': body => { states.push(JSON.parse(body)); return [204]; },
  'POST show': body => { asked.push(JSON.parse(body).page); return [204]; },
  'POST closed': () => { asked.push('closed'); return [204]; }
};
function file(method, id, what, body, headers) {
  const f = files.get(id);
  if (!f) { return [404, { error: 'gone' }]; }
  if (what === 'preview') { f.preview = body; return [204]; }
  if (method === 'GET') { return f.bytes ? [200, f.bytes, { 'X-Stamp': f.stamp, 'X-Name': encodeURIComponent(f.name) }] : [404, { error: 'gone' }]; }
  if (headers['x-stamp'] !== '*' && headers['x-stamp'] !== f.stamp) { return [409, { error: 'changed', file: told(id) }]; }
  f.bytes = body; f.stamp = `s${++stamps}`;
  return [200, told(id)];
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', d => chunks.push(d));
  req.on('end', async () => {
    const body = Buffer.concat(chunks), path = req.url.split('?')[0];
    if (path === '/host/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); res.write(':\n\n'); listeners.push(res); res.on('close', () => { listeners = listeners.filter(r => r !== res); }); return; }
    if (path.startsWith('/host/')) {
      const [what, id, more] = path.slice(6).split('/');
      const [status, value, headers = {}] = req.headers['x-matpixel'] !== '1' ? [403, { error: 'denied' }] : what === 'files' ? file(req.method, id, more, body, req.headers) : answers[`${req.method} ${what}`]?.(body) ?? [404, { error: 'failed' }];
      const raw = Buffer.isBuffer(value);
      res.writeHead(status, { ...(value === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }), ...headers });
      res.end(value === undefined ? undefined : raw ? value : JSON.stringify(value));
      return;
    }
    const answer = await fetch(base + req.url, { headers: { 'Accept-Language': 'de' } }), kind = answer.headers.get('content-type') || '';
    let bytes = Buffer.from(await answer.arrayBuffer());
    if (path === '/Editor') { bytes = Buffer.from(bytes.toString('utf8').replace(/(<script[^>]*id="mp-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_, a, json, z) => a + JSON.stringify({ ...JSON.parse(json), host: { name: 'MatPixel', os: 'windows', reads: ['heic'], writes: [] } }).replaceAll('<', '\\u003c') + z)); }
    const csp = answer.headers.get('content-security-policy');
    res.writeHead(answer.status, { 'Content-Type': kind, ...(csp ? { 'Content-Security-Policy': csp } : {}) });
    res.end(bytes);
  });
});

const wait = async (test, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await test()) { return c.ok(true, what); } await new Promise(r => setTimeout(r, 50)); } return c.ok(false, what); };

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await launch({ gpu }), url = `http://127.0.0.1:${server.address().port}/Editor`, { context, page, problems } = await open(browser, url);
  const ready = () => page.waitForSelector('#mp-editor[data-ready]'), idle = () => page.waitForFunction(() => matpixel.doc && !matpixel.busy && matpixel.engine.doc === matpixel.doc), unsaved = () => page.evaluate(() => matpixel.isUnsaved(matpixel.picture));
  const fill = colour => page.evaluate(async hex => { const { edit, colour: col } = { edit: await import(new URL('/js/pixel/ui/edit.js', location).href), colour: await import(new URL('/js/pixel/core/color.js', location).href) }; matpixel.setColour('fore', col.fromHex(hex)); await edit.fillWith(matpixel); }, colour).then(idle);
  const pixel = () => page.evaluate(() => [...matpixel.engine.pixel(5, 5)]);
  try {
    await ready(); await wait(() => listeners.length === 1, 'the page listens');
    send('theme', { theme: 'dark' }); await wait(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme.includes('dark') || document.documentElement.dataset.theme === 'dark'), 'the look comes from the app');

    // a picture of the computer
    const png = Buffer.from(await page.evaluate(async () => { const canvas = new OffscreenCanvas(320, 200), g = canvas.getContext('2d'); g.fillStyle = '#c81e3c'; g.fillRect(0, 0, 320, 200); return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())]; }));
    next = put('Rot.png', png);
    await page.keyboard.press('Control+o'); await page.waitForFunction(() => matpixel.doc?.width === 320); await idle();
    c.equal(await page.evaluate(() => [matpixel.picture.name, matpixel.picture.file]), ['Rot', null], 'a file of the computer is open, and a PNG is not a file to save into');

    // a PNG is not saved into again: a new file
    await fill('#145ac8'); await page.keyboard.press('Control+s');
    await wait(() => [...files.values()].some(f => f.name === 'Rot.matpixel' && f.bytes), 'saved as .matpixel');
    const own = [...files.values()].find(f => f.name === 'Rot.matpixel');
    c.ok(files.get(next).bytes === png, 'the PNG is as it was');
    c.ok(own.bytes.subarray(0, 2).toString() === 'PK', 'an archive'); await wait(() => own.preview, 'the start page gets a small picture');
    await wait(async () => !await unsaved(), 'nothing is unsaved');
    const first = own.stamp; await fill('#0a8c3c'); await page.keyboard.press('Control+s'); await wait(() => own.stamp !== first, 'saved into the same file'); await wait(async () => !await unsaved(), 'and again nothing is unsaved');
    c.equal([...files.values()].filter(f => f.name.endsWith('.matpixel')).length, 1, 'one file');
    await wait(() => states.at(-1)?.files[0]?.id === own.id && states.at(-1).files[0].stamp === own.stamp, 'the app knows which file to watch');

    // somebody else changes it
    const mine = own.bytes; own.stamp = `s${++stamps}`; send('changed', { file: told(own.id) });
    await page.locator('dialog[open]').waitFor(); await page.locator('dialog[open] .mat-btn--primary').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await wait(() => page.evaluate(s => matpixel.picture.file.stamp === s, own.stamp), 'taken in again'); await idle(); c.equal(await pixel(), [10, 140, 60, 255], 'with its colours');

    // the clipboard of the computer, the fonts, the pages of the app
    clipboard.png = png; send('paste'); await page.waitForFunction(() => matpixel.pictures.length === 2); await idle(); c.equal(await pixel(), [200, 30, 60, 255], 'the clipboard becomes a picture');
    send('open', { files: [told(own.id)] }); await page.waitForFunction(id => matpixel.picture.file?.id === id, own.id); c.equal(await page.evaluate(() => matpixel.pictures.length), 2, 'what is open is only shown');
    for (const page_ of ['settings', 'about', 'home']) { await page.evaluate(p => matpixel.host.show(p), page_); }
    c.equal(asked, ['settings', 'about', 'home'], 'the pages of the app');

    // closing, also with a question on the screen, and everything is there again
    await fill('#e67800'); own.stamp = `s${++stamps}`; send('changed', { file: told(own.id) }); await page.locator('dialog[open]').waitFor();
    send('close'); await wait(() => asked.at(-1) === 'closed', 'ready to close, although a question is open', 8000);
    await page.goto('about:blank'); await page.goto(url); await ready(); await page.waitForFunction(() => matpixel.pictures.length === 2);
    await page.evaluate(id => matpixel.select(matpixel.pictures.find(p => p.file?.id === id)), own.id); await idle();
    c.equal(await pixel(), [230, 120, 0, 255], 'the last colour is there after a restart'); c.ok(await unsaved(), 'and still unsaved');
    // a file changed meanwhile is not simply replaced
    await page.keyboard.press('Control+s'); await page.locator('dialog[open]').waitFor(); c.ok(own.bytes === mine || own.bytes.equals(mine), 'the file of somebody else is still there'); await page.keyboard.press('Escape');
  } catch (e) { c.ok(false, `stopped: ${e.message.split('\n')[0]} (${/host\.js:(\d+)/.exec(e.stack)?.[1]})`); }
  c.equal(problems.filter(p => !p.includes('409')), [], 'no errors of the page');
  await context.close().catch(() => {}); await browser.close().catch(() => {}); listeners.forEach(r => r.end()); server.close(); server.closeAllConnections?.();
  c.done('host');
})();
