/* The editor inside an app (docs/HOST.md): a small host in Node stands between the browser and the server. It gives the page the property "host", answers /host/ with files of its own
   and sends events; everything else comes from the server.   NODE_PATH=<folder with playwright-core> node tests/e2e/host.js <address> [--gpu] [--out <folder>] */
const http = require('http');
const { launch, open, checks } = require('./lib');

const args = process.argv.slice(2), gpu = args.includes('--gpu'), base = args.find(a => !a.startsWith('--'));
const c = checks();

/** What the "computer" of this host holds. */
const files = new Map(), asked = [], states = [], clipboard = { png: null };
/** A place of the program (docs/HOST.md, Places): one folder, and what is saved goes into it; and the settings of the editor. */
const cloud = { shown: false, kept: [], seen: [] }, settings = { value: null, stamp: '' };
/** What the page tells of the parts this host draws: "head" with /Editor?native, "tools" as well with /Editor?native=tools, all three with /Editor?native=side. states: every state of the tools; layerPictures: the small ones of
    layers and masks, by their names. */
const drawn = { menus: null, head: null, tools: null, tool: null, side: null, layers: null, history: null, palette: null, states: [], small: new Map(), layerPictures: new Map(), count: 0 };
let listeners = [], next = null, count = 0, stamps = 0, refused = null;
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
  'POST closed': () => { asked.push('closed'); return [204]; },
  'GET places': () => [200, { places: cloud.shown ? [{ id: 'c1', kind: 'cloud', name: 'MatCloud', state: 'ok', saves: true, folders: true, search: true, links: false }, { id: 'ph', kind: 'photo', name: 'MatPhoto', state: 'signin', saves: false, folders: true, search: true, links: false }] : [] }],
  'GET settings': () => [200, settings],
  'PUT settings': body => { settings.value = JSON.parse(body).value; settings.stamp = `v${++stamps}`; return [200, { stamp: settings.stamp }]; }
};
function place(method, id, what, query, body) {
  if (id === 'ph') { return [401, { error: 'signin' }]; }
  if (what === 'items') {
    const folder = query.get('folder'), way = folder ? [{ key: 'urlaub', name: 'Urlaub' }] : [], own = cloud.kept.filter(k => k.folder === (folder || null) && files.get(k.id).bytes);
    const items = [...(folder ? [] : [{ kind: 'folder', key: 'urlaub', name: 'Urlaub', count: 1 }]), ...own.map(k => ({ kind: 'file', key: k.id, name: files.get(k.id).name, changed: '2026-12-26T10:00:00Z', size: 1, picture: null }))];
    return [200, { way, items, total: items.length }];
  }
  const { keys, name, folder } = JSON.parse(body);
  if (what === 'open') { return [200, { files: keys.map(told) }]; }
  const made = put(`${name}.matpixel`, null);
  files.get(made).place = { id: 'c1', kind: 'cloud', name: 'MatCloud', page: null };
  cloud.kept.push({ id: made, folder });
  return [200, told(made)];
}
function file(method, id, what, body, headers) {
  const f = files.get(id);
  if (!f) { return [404, { error: 'gone' }]; }
  if (what === 'preview') { f.preview = body; return [204]; }
  if (method === 'GET') { return f.bytes ? [200, f.bytes, { 'X-Stamp': f.stamp, 'X-Name': encodeURIComponent(f.name) }] : [404, { error: 'gone' }]; }
  if (headers['x-stamp'] !== '*' && headers['x-stamp'] !== f.stamp) { refused?.(); return [409, { error: 'changed', file: told(id) }]; }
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
      const [status, value, headers = {}] = req.headers['x-matpixel'] !== '1' ? [403, { error: 'denied' }] : what === 'files' ? file(req.method, id, more, body, req.headers) : what === 'places' && id ? place(req.method, id, more, new URL(req.url, base).searchParams, body) : what === 'native' ? native(id, more, body) : what === 'edits' ? (cloud.seen.push([id, req.headers['content-type'], body.length]), [200, { name: 'IMG_7 (bearbeitet).jpg', place: 'Sommer', url: null }]) : answers[`${req.method} ${what}`]?.(body) ?? [404, { error: 'failed' }];
      const raw = Buffer.isBuffer(value);
      res.writeHead(status, { ...(value === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }), ...headers });
      res.end(value === undefined ? undefined : raw ? value : JSON.stringify(value));
      return;
    }
    const answer = await fetch(base + req.url, { headers: { 'Accept-Language': 'de' } }), kind = answer.headers.get('content-type') || '';
    let bytes = Buffer.from(await answer.arrayBuffer());
    if (path === '/Editor') { bytes = Buffer.from(bytes.toString('utf8').replace(/(<script[^>]*id="mp-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_, a, json, z) => a + JSON.stringify({ ...JSON.parse(json), host: { name: 'MatPixel', os: 'windows', reads: ['heic'], writes: [], ...(req.url.includes('native') ? { native: req.url.includes('native=side') ? ['head', 'tools', 'side'] : req.url.includes('native=tools') ? ['head', 'tools'] : ['head'] } : {}) } }).replaceAll('<', '\\u003c') + z)); }
    const csp = answer.headers.get('content-security-policy');
    res.writeHead(answer.status, { 'Content-Type': kind, ...(csp ? { 'Content-Security-Policy': csp } : {}) });
    res.end(bytes);
  });
});

function native(what, id, body) {
  drawn.count++;
  if (what === 'pictures') { drawn.small.set(id, body); } else if (what === 'small') { drawn.layerPictures.set(id, body); } else { drawn[what] = JSON.parse(body); if (what === 'tool') { drawn.states.push(drawn.tool); } }
  return [204];
}

const wait = async (test, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await test()) { return c.ok(true, what); } await new Promise(r => setTimeout(r, 50)); } return c.ok(false, what); };

/** The app draws the tools as well: the tools, their options, the colours, the zoom. */
async function tools(browser, url) {
  Object.assign(drawn, { menus: null, head: null });
  const { context, page, problems } = await open(browser, url + '?native=tools', { viewport: { width: 1280, height: 800 } }), shot = name => { const at = args.indexOf('--out'); return at >= 0 && page.screenshot({ path: `${args[at + 1]}/${name}.png` }); };
  let n = 0;
  const order = (name, data) => { send(name, { ...data, n: ++n }); return wait(() => drawn.tool.n >= n, `${name} ${Object.values(data).join(' ')}`); }, set = (tool, key, value, live) => order('set', { tool, key, value, live }), own = () => page.evaluate(() => matpixel.tools);
  page.setDefaultTimeout(12000); await page.waitForSelector('#mp-editor[data-ready]'); await wait(() => drawn.tools && drawn.tool && drawn.head, 'the tools and their state arrive');
  const all = drawn.tools.tools, options = all.flatMap(tool => tool.options), icons = [...all, ...options, ...options.flatMap(o => o.options || [])].map(x => x.icon).filter(Boolean);
  c.equal(all.map(tool => tool.id), await page.evaluate(() => Object.keys(matpixel.tools)), 'every tool, in the order of the bar'); c.equal(all.find(tool => tool.id === 'brush').hint, 'Pinsel (B)', 'with its key');
  c.equal(await page.evaluate(names => names.filter(name => !document.getElementById(`mat-i-${name}`)), icons), [], 'every icon is in the sprites'); c.ok(options.every(o => o.label && !o.label.startsWith('Js.') && (o.key || o.kind === 'hint')), 'every option has words and a key');
  c.equal([...new Set(options.map(o => o.kind))].sort(), ['button', 'choice', 'font', 'hint', 'list', 'number', 'slider', 'toggle'], 'the kinds of the contract'); c.ok(options.filter(o => ['slider', 'number'].includes(o.kind)).every(o => o.max > o.min && o.step > 0), 'and every number its limits');
  await wait(() => drawn.tools.tools.find(tool => tool.id === 'text').options[0].options.some(o => o.group !== 'MatPixel'), 'the fonts of the computer come a moment later');

  await page.evaluate(() => matpixel.create({ name: 'Eins', width: 400, height: 300, background: { r: 200, g: 30, b: 60 } })); await wait(() => drawn.head.pictures.length === 1 && drawn.tool.zoom === '100 %', 'a picture, and its zoom');
  c.equal(await page.evaluate(() => { const r = document.querySelector('.mp-stage').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom, document.querySelectorAll('.mp-bar--tools, .mp-bar--options, .mp-bar--zoom, .mp-head').length]; }), [0, 0, 280, 0, 0], 'the canvas begins at the corner, no bar is left'); await shot('tools');
  await order('tool', { id: 'brush' }); c.equal([drawn.tool.id, drawn.tool.panels.length, drawn.tool.bare], ['brush', 0, false], 'the brush');
  await set('brush', 'size', 640, true); c.equal([drawn.tool.values.size, (await own()).brush.size], [640, 640], 'a size'); await set('brush', 'size', 5000, false); c.equal(drawn.tool.values.size, 1000, 'in its limits');
  await set('eraser', 'size', 7, false); await set('brush', 'constructor', 7, false); await set('brush', 'opacity', 'x', false); await order('tool', { id: 'constructor' }); c.equal([drawn.tool.id, drawn.tool.values.opacity, (await own()).eraser.size], ['brush', 1, 60], 'what makes no sense changes nothing, and is answered');
  await order('tool', { id: 'clone' }); await set('clone', 'source'); c.equal(drawn.tool.on, ['source'], 'a button that stays pressed'); await set('clone', 'source'); c.equal(drawn.tool.on, [], 'and is let go');
  await order('tool', { id: 'select' }); c.equal(drawn.tool.hidden, ['tolerance', 'connected', 'all'], 'options without a use'); await set('select', 'form', 'wand'); c.equal(drawn.tool.hidden, [], 'now they have one');

  // a slider that moves is one step in the history, and only its end
  await order('tool', { id: 'shape' }); await page.mouse.move(400, 300); await page.mouse.down(); await page.mouse.move(520, 380, { steps: 4 }); await page.mouse.up(); await wait(() => page.evaluate(() => matpixel.layer.kind === 'shape'), 'a shape');
  const steps = () => page.evaluate(() => matpixel.history.entries.length), before = await steps();
  for (const radius of [5, 10, 15]) { await set('shape', 'radius', radius, true); } c.equal(await steps(), before, 'while it moves nothing is kept'); await set('shape', 'radius', 20, false); await wait(async () => await steps() === before + 1, 'its end is one step');
  c.equal(await page.evaluate(() => matpixel.layer.shape.radius), 20, 'of the shape'); send('run', { id: 'undo' }); await wait(() => drawn.tool.values.radius === 0, 'undo brings the old value back into the bar');

  // one after the other without waiting: the state never goes back behind an order it has answered
  drawn.states.length = 0; const last = n + 40; while (n < last) { send('set', { tool: 'shape', key: 'width', value: n - last + 60, live: false, n: ++n }); } await wait(() => drawn.tool.n === n && drawn.tool.values.width === 59, 'forty orders at once');
  c.ok(drawn.states.every((s, i, list) => !i || s.n >= list[i - 1].n) && drawn.states.length < 40, `answered in order with ${drawn.states.length} states`);
  await order('colour', { id: 'back' }); c.equal(drawn.tool.colours.map(x => [x.id, x.on]), [['fore', false], ['back', true]], 'the other colour'); await page.evaluate(() => matpixel.setColour('fore', { r: 255, g: 0, b: 128 })); await wait(() => drawn.tool.colours[0].colour === '#ff0080', 'a colour of the page');
  send('run', { id: 'zoomIn' }); await wait(() => drawn.tool.zoom !== '100 %', 'the zoom'); send('run', { id: 'panels' }); await wait(() => drawn.tool.bare, 'without bars'); send('run', { id: 'panels' }); await wait(() => !drawn.tool.bare, 'and with them');
  send('run', { id: 'new' }); await page.locator('dialog[open]').waitFor(); await order('tool', { id: 'hand' }); c.equal(drawn.tool.id, 'shape', 'a question comes first'); await page.keyboard.press('Escape'); await wait(() => !drawn.head.typing, 'and is gone');

  await page.setViewportSize({ width: 900, height: 700 }); await wait(() => drawn.tool.panels.map(p => p.id).join() === 'colour,layers', 'narrow: colour and layers have buttons');
  await order('panel', { id: 'layers' }); c.ok(await page.isVisible('.mp-panel--layers') && drawn.tool.panels[1].on, 'they open'); await shot('tools-narrow'); await page.locator('.mp-canvas').click({ position: { x: 60, y: 500 } }); await wait(() => !drawn.tool.panels[1].on, 'and close');
  await order('colour', { id: 'fore' }); c.ok(await page.isVisible('.mp-panel--colour'), 'a colour opens its panel');
  Object.assign(drawn, { tools: null, tool: null }); await page.reload(); await wait(() => drawn.tools && drawn.tool?.n === 0, 'after a reload everything is sent again, from 0');
  c.equal(problems, [], 'no errors of the page without bars');
  await context.close().catch(() => {});
}

/** The app draws the right column as well: colour, layers, history. */
async function side(browser, url) {
  Object.assign(drawn, { head: null, tool: null });
  const { context, page, problems } = await open(browser, url + '?native=side', { viewport: { width: 1000, height: 700 } });
  let n = 0;
  const order = (name, data) => { send(name, { ...data, n: ++n }); return wait(() => drawn.tool.n >= n, `${name} ${Object.values(data).join(' ')}`); }, act = (id, what) => order('layer', { id, act: what });
  const rows = () => drawn.layers.rows, names = () => rows().map(r => r.name), row = name => rows().find(r => r.name === name), step = () => drawn.history.steps[drawn.history.index].text, card = () => page.locator('.mp-card').count();
  const ask = async list => { drawn.layerPictures.clear(); send('small', { names: list }); await wait(() => list.every(name => drawn.layerPictures.has(name)), `${list.length} small pictures`); return list.map(name => drawn.layerPictures.get(name)); };
  page.setDefaultTimeout(12000); await page.waitForSelector('#mp-editor[data-ready]'); await wait(() => drawn.side && drawn.tool, 'the words of the column arrive');
  c.equal([drawn.layers, drawn.history, drawn.palette], [null, { index: 0, steps: [] }, { colours: [] }], 'nothing without a picture');
  const { text, blends, layers, history, swap } = drawn.side, items = [swap, ...layers, ...layers.flatMap(i => i.items || []), ...history].filter(i => !i.line);
  c.ok(Object.values(text).every(x => x && !x.startsWith('Js.')) && blends.every(b => b.text && b.group && !b.text.startsWith('Js.')), 'all in words'); c.equal([blends.length, layers.at(-1).id, layers[1].items.length], [17, 'more', 8], 'ways to mix and buttons');
  c.equal(await page.evaluate(all => all.filter(i => !document.getElementById(`mat-i-${i.icon}`)).map(i => i.id), items), [], 'every icon is in the sprites'); c.ok(items.every(i => i.id && i.text), 'and every button has a name');

  await page.evaluate(() => matpixel.create({ name: 'Eins', width: 400, height: 300, background: { r: 200, g: 30, b: 60 } })); await wait(() => drawn.layers?.rows.length === 1, 'a picture with a layer');
  c.equal(await page.evaluate(() => { const r = document.querySelector('.mp-stage').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom, document.querySelectorAll('.mp-side, .mp-bar--options').length]; }), [0, 0, 0, 0, 0], 'the canvas is all there is');
  c.equal([drawn.tool.panels, rows()[0].depth, rows()[0].icon, rows()[0].folded, rows()[0].mask, drawn.layers.group], [[], 0, null, null, null, false], 'a plain layer, and no buttons for panels');
  await wait(() => drawn.palette.colours.join() === '#c81e3c', 'the colours of the picture');

  // colours
  await order('paint', { id: 'fore', colour: '#1f6feb' }); c.equal(drawn.tool.colours[0].colour, '#1f6feb', 'a colour of the wheel'); await order('paint', { id: 'fore', colour: 'red' }); await order('paint', { id: 'doc', colour: '#000000' }); c.equal([drawn.tool.colours[0].colour, await page.evaluate(() => matpixel.doc.width)], ['#1f6feb', 400], 'what is no colour changes nothing');
  send('run', { id: 'swap' }); await wait(() => drawn.tool.colours[1].colour === '#1f6feb', 'the two change their places');

  // layers: new ones, active, seen, mixed, moved, in groups
  for (let i = 2; i < 5; i++) { send('run', { id: 'addLayer' }); await wait(() => rows().length === i, `layer ${i}`); }
  const [top, third, second, first] = rows().map(r => r.id); c.equal(drawn.layers.active, top, 'the newest is active'); await act(second, 'activate'); c.equal(drawn.layers.active, second, 'another one'); await act('nobody', 'activate'); await act(second, 'constructor'); c.equal(drawn.layers.active, second, 'one that is not there does nothing');
  await act(second, 'eye'); c.equal([rows()[2].visible, rows()[2].shown, step()], [false, false, 'Ebene ausgeblendet'], 'hidden'); await act(second, 'eye');
  const steps = drawn.history.steps.length; for (const value of [0.9, 0.7, 0.5]) { await order('mix', { id: second, key: 'opacity', value, live: true }); } c.equal([drawn.history.steps.length, drawn.layers.opacity], [steps, 1], 'while the opacity moves nothing is kept');
  await order('mix', { id: second, key: 'opacity', value: 0.4, live: false }); await order('mix', { id: second, key: 'blend', value: 'multiply' }); await order('mix', { id: second, key: 'blend', value: 'through' }); c.equal([drawn.layers.opacity, drawn.layers.blend, rows()[2].info], [0.4, 'multiply', 'Multiplizieren · 40 %'], 'mixed, but not with what is only for groups');
  await order('move', { id: top, to: first, where: 'below' }); c.equal(rows().map(r => r.id), [third, second, first, top], 'moved'); await order('move', { id: top, to: top, where: 'above' }); await order('move', { id: top, to: first, where: 'beside' }); c.equal(rows().at(-1).id, top, 'only where there is a place');
  await act(second, 'activate'); send('run', { id: 'groupLayer' }); await wait(() => rows().length === 5, 'a group'); const group = rows()[1].id; c.equal([rows()[1].folded, rows()[1].icon, rows()[2].depth, drawn.layers.group], [false, 'folder', 1, true], 'with a layer in it');
  await order('move', { id: third, to: group, where: 'into' }); c.equal(rows().map(r => r.depth), [0, 1, 1, 0, 0], 'another one goes in'); await order('mix', { id: group, key: 'blend', value: 'normal' }); await order('mix', { id: group, key: 'blend', value: 'through' }); c.equal(drawn.layers.blend, 'through', 'a group lets through');
  await act(group, 'activate'); await act(group, 'fold'); c.equal([rows().length, rows()[0].folded], [3, true], 'folded'); await act(group, 'eye'); await act(group, 'fold'); c.equal(rows().map(r => r.shown), [false, false, false, true, true], 'hidden with all it has'); await act(group, 'eye');
  await act(group, 'fold'); await page.evaluate(id => matpixel.activate(id), second); await wait(() => rows().length === 5, 'what is active is never folded away');

  // masks, menu, small pictures
  c.ok(drawn.layers.menu.some(i => i.id === 'addMask') && drawn.layers.menu.some(i => i.line), 'the menu of a layer'); send('run', { id: 'addMask' }); await wait(() => rows()[2].mask && drawn.layers.onMask, 'a mask');
  c.ok(drawn.layers.menu.some(i => i.id === 'removeMask'), 'and its menu'); await act(second, 'activate'); c.ok(!drawn.layers.onMask, 'the layer again'); await act(second, 'mask'); c.ok(drawn.layers.onMask, 'and its mask'); send('run', { id: 'switchMask' }); await wait(() => rows()[2].mask.on === false, 'switched off');
  const pictures = await ask([rows()[2].picture, rows()[2].mask.picture, rows()[3].picture]); c.ok(pictures.every(p => p.subarray(1, 4).toString() === 'PNG'), 'as PNG'); c.equal(pictures.map(p => p.readUInt32BE(16)), [96, 72, 96], 'and small');
  const before = rows()[3].picture; await act(first, 'activate'); c.equal(rows()[3].picture, before, 'nothing painted: the same name'); await page.evaluate(() => matpixel.setTool('brush')); await page.mouse.move(400, 300); await page.mouse.down(); await page.mouse.move(520, 380, { steps: 4 }); await page.mouse.up();
  await wait(() => rows()[3].picture !== before, 'a stroke: another name'); send('small', { names: [before, 5, rows()[3].picture] }); await wait(() => drawn.layerPictures.has(rows()[3].picture), 'the one of today comes'); c.ok(!drawn.layerPictures.has(before) || drawn.layerPictures.get(before) === pictures[2], 'the old one does not');
  send('run', { id: 'adjustLight' }); await wait(() => rows().some(r => r.icon === 'sun' || (r.icon && r.id !== group)), 'an adjustment has a sign'); const adjust = drawn.layers.active; await page.locator('.mp-card').waitFor(); c.ok(drawn.layers.menu.some(i => i.id === 'layerValues'), 'its values are in the menu');
  await act(first, 'activate'); c.equal(await card(), 0, 'another layer: no card'); await act(adjust, 'activate'); c.equal(await card(), 1, 'a click brings its values'); await page.locator('.mp-card__head .mp-btn').click(); send('run', { id: 'layerValues' }); await page.locator('.mp-card').waitFor(); await act(first, 'effects'); c.ok(await page.locator('.mp-effect').count() > 0, 'the effects of a layer');
  send('run', { id: 'lockLayer' }); await wait(() => rows().find(r => r.id === first).locked, 'locked'); await act(first, 'unlock'); c.ok(!rows().find(r => r.id === first).locked, 'and free again');
  await act(first, 'open'); await page.locator('dialog[open]').waitFor(); await act(second, 'activate'); c.equal(drawn.layers.active, first, 'a question comes first'); await page.keyboard.press('Escape'); await wait(() => !drawn.head.typing, 'and is gone');

  // the history
  const { index } = drawn.history; await order('step', { index: 1 }); await wait(() => drawn.history.index === 1 && rows().length === 2, 'back to the first step'); await order('step', { index: 999 }); await order('step', { index: 'x' }); c.equal(drawn.history.index, 1, 'only to one that is there'); await order('step', { index }); await wait(() => drawn.history.index === index, 'and forward');

  // hundreds of layers: an order is still answered at once
  await page.evaluate(async () => { const app = matpixel, layers = [...app.doc.layers]; for (let i = 0; i < 300; i++) { layers.push({ ...layers[0], id: `many${i}`, name: `Viele ${i}`, parent: null }); } app.commit({ ...app.doc, layers }, { text: 'Viele', icon: 'layers' }); });
  await wait(() => rows().length > 300, `${rows().length} rows`); const times = []; for (let i = 0; i < 20; i++) { const at = Date.now(); send('layer', { id: `many${i}`, act: 'activate', n: ++n }); while (drawn.tool.n < n) { await new Promise(r => setTimeout(r, 1)); } times.push(Date.now() - at); }
  times.sort((a, b) => a - b); c.ok(times[10] < 150, `an order with 300 layers: ${times[10]} ms, the slowest ${times[19]} ms`); c.equal(drawn.layers.active, 'many19', 'the last one counts');
  Object.assign(drawn, { side: null, layers: null }); await page.reload(); await wait(() => drawn.side && drawn.layers, 'after a reload everything is sent again');
  c.equal(problems, [], 'no errors of the page without a column');
  await context.close().catch(() => {});
}

/** The app draws the head itself: menus, open pictures, saving, export. */
async function head(browser, url) {
  const { context, page, problems } = await open(browser, url + '?native', { viewport: { width: 1280, height: 800 } }), off = id => drawn.head.off.includes(id), run = id => send('run', { id });
  page.setDefaultTimeout(12000);
  // an arrangement of another day does not count here
  await page.evaluate(() => localStorage.setItem('mp-layout', 'floating')); await page.reload();
  await page.waitForSelector('#mp-editor[data-ready]'); await wait(() => drawn.menus && drawn.head, 'menus and state arrive');
  const items = drawn.menus.menus.flatMap(m => m.items).filter(i => !i.line);
  c.equal(drawn.menus.menus.map(m => m.text), ['Datei', 'Bearbeiten', 'Auswahl', 'Bild', 'Ebene', 'Anpassungen', 'Filter', 'Ansicht'], 'the menus'); c.ok(items.every(i => i.id && i.text && !i.text.startsWith('Js.')), 'every item has a name and words');
  c.equal(await page.evaluate(names => names.filter(n => !document.getElementById(`mat-i-${n}`)), items.map(i => i.icon)), [], 'every icon is in the sprites'); c.equal(new Set(items.map(i => i.id)).size, items.length, 'and every one is there once');
  c.equal([items[0].key, items[0].keys, drawn.menus.keys['ctrl+z'], drawn.menus.keys.b], ['ctrl+n', 'Strg+N', 'undo', 'brush'], 'the keys, also those a browser keeps for itself');
  c.ok(off('save') && !off('new') && drawn.head.active === null, 'without a picture there is nothing to save');

  run('new'); await page.locator('dialog[open]').waitFor(); await wait(() => drawn.head.typing === 'dialog', 'the app knows of a question');
  run('new'); send('picture', { id: 'nobody', close: true }); await page.waitForTimeout(300); c.equal(await page.locator('dialog[open]').count(), 1, 'and one question is enough');
  await page.locator('dialog[open] .mat-btn--primary').click(); await wait(() => drawn.head.pictures.length === 1 && !drawn.head.typing && !off('save'), 'a new picture');
  const first = drawn.head.active; await wait(() => drawn.small.get(first)?.subarray(1, 4).toString() === 'PNG', 'with a small picture');
  c.equal([await page.locator('.mp-head').count(), await page.locator('.mp-ed.is-floating').count(), await page.evaluate(() => document.querySelector('.mp-stage').getBoundingClientRect().top)], [0, 0, 44], 'no header, nothing floats, one row above the picture');
  c.equal(await page.locator('.mp-bar--end button:visible').evaluateAll(all => all.map(b => b.dataset.command || b.className)), ['undo', 'redo', 'zoomOut', 'mp-zoom', 'zoomIn', 'fit'], 'undo and the zoom stand beside the settings of the tool');
  c.ok(await page.evaluate(() => { const r = document.querySelector('.mp-bar--end').getBoundingClientRect(); return r.right <= innerWidth && r.left > 700; }), 'at the right end');

  run('addLayer'); await wait(() => !off('undo') && drawn.head.pictures[0].unsaved, 'a layer, and something to undo'); run('lockLayer'); await wait(() => drawn.head.on.includes('lockLayer') && drawn.head.marks.includes('lockLayer'), 'a tick');
  run('undo'); run('undo'); await wait(() => off('undo') && !off('redo') && !drawn.head.on.length, 'undone'); run('nothing'); run('constructor');
  await page.evaluate(() => matpixel.setTool('brush')); await page.locator('.mp-bar--options .mat-range').first().evaluate(range => { range.value = range.max; for (const name of ['input', 'change']) { range.dispatchEvent(new Event(name)); } }); c.equal(await page.evaluate(() => matpixel.tools.brush.size), 1000, 'the slider of the size goes to its end');
  await page.evaluate(() => matpixel.setTool('shape')); const field = page.locator('.mp-bar--options input[type=number]:visible').first(); await field.click(); await wait(() => drawn.head.typing === 'field', 'somebody writes');
  c.equal(await page.evaluate(() => ['d', 'z'].map(key => { const e = new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); return e.defaultPrevented; })), [true, false], 'the menu of a system does not take the keys of the picture then, but undo stays with the field');
  await page.locator('.mp-canvas').click(); await wait(() => !drawn.head.typing, 'and is done');

  await page.evaluate(() => matpixel.create({ name: 'Zwei', width: 300, height: 200, background: { r: 200, g: 30, b: 60 } })); await wait(() => drawn.head.pictures.length === 2 && drawn.head.active !== first, 'two pictures');
  send('picture', { id: first, close: false }); await wait(() => drawn.head.active === first, 'back to the first');
  const two = drawn.head.pictures.find(p => p.name === 'Zwei').id; send('picture', { id: two }); await wait(() => drawn.head.active === two, 'and again'); run('addLayer'); await wait(() => drawn.head.pictures.find(p => p.id === two).unsaved, 'with a change');
  send('picture', { id: two, close: true }); await page.locator('dialog[open] .mat-btn--danger').click(); await wait(() => drawn.head.pictures.length === 1, 'the other one is closed, after a question');
  await page.evaluate(() => { matpixel.picture.edit = { id: 'e1', app: 'MatPhoto', title: 'x', place: 'Sommer', saves: ['jpg'], url: null }; matpixel.emit('pictures'); }); await wait(() => drawn.head.main.id === 'give' && drawn.menus.menus[0].items.some(i => i.id === 'give' && i.text.includes('MatPhoto')), 'the photo of another app goes back there');
  run('settings'); run('about'); await wait(() => asked.slice(-2).join() === 'settings,about', 'the pages of the app');

  Object.assign(drawn, { menus: null, head: null }); drawn.small.clear(); await page.reload(); await wait(() => drawn.menus && drawn.head?.pictures.length === 1 && drawn.small.size === 1, 'after a reload everything is sent again');
  // narrow: colour and layers open by buttons that would be in the header
  await page.setViewportSize({ width: 900, height: 700 }); await page.locator('.mp-bar--end [data-sheet="layers"]').click(); await page.locator('.mp-panel--layers').waitFor();
  const at = args.indexOf('--out'); if (at >= 0) { await page.screenshot({ path: `${args[at + 1]}/head-narrow.png` }); await page.setViewportSize({ width: 1280, height: 800 }); await page.screenshot({ path: `${args[at + 1]}/head.png` }); }
  c.equal(problems, [], 'no errors of the page without a header');
  await context.close().catch(() => {});
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await launch({ gpu }), url = `http://127.0.0.1:${server.address().port}/Editor`, { context, page, problems } = await open(browser, url);
  page.setDefaultTimeout(12000);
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
    let own = [...files.values()].find(f => f.name === 'Rot.matpixel');
    c.ok(files.get(next).bytes === png, 'the PNG is as it was');
    c.ok(own.bytes.subarray(0, 2).toString() === 'PK', 'an archive'); await wait(() => own.preview, 'the start page gets a small picture');
    await wait(async () => !await unsaved(), 'nothing is unsaved');
    const first = own.stamp; await fill('#0a8c3c'); await page.keyboard.press('Control+s'); await wait(() => own.stamp !== first, 'saved into the same file'); await wait(async () => !await unsaved(), 'and again nothing is unsaved');
    c.equal([...files.values()].filter(f => f.name.endsWith('.matpixel')).length, 1, 'one file');
    await wait(() => states.at(-1)?.files[0]?.id === own.id && states.at(-1).files[0].stamp === own.stamp, 'the app knows which file to watch');

    // somebody else changes it
    let mine = own.bytes; own.stamp = `s${++stamps}`; send('changed', { file: told(own.id) });
    await page.locator('dialog[open]').waitFor(); await page.locator('dialog[open] .mat-btn--primary').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await wait(() => page.evaluate(s => matpixel.picture.file.stamp === s, own.stamp), 'taken in again'); await idle(); c.equal(await pixel(), [10, 140, 60, 255], 'with its colours');

    // the clipboard of the computer, the fonts, the pages of the app
    clipboard.png = png; send('paste'); await page.waitForFunction(() => matpixel.pictures.length === 2); await idle(); c.equal(await pixel(), [200, 30, 60, 255], 'the clipboard becomes a picture');
    send('open', { files: [told(own.id)] }); await page.waitForFunction(id => matpixel.picture.file?.id === id, own.id); c.equal(await page.evaluate(() => matpixel.pictures.length), 2, 'what is open is only shown');
    for (const page_ of ['settings', 'about', 'home']) { await page.evaluate(p => matpixel.host.show(p), page_); }
    c.equal(asked, ['settings', 'about', 'home'], 'the pages of the app');

    // the places of the program: a connection was made while the editor is open
    cloud.shown = true; send('places'); await page.waitForFunction(() => matpixel.places.list.length === 2);
    await page.keyboard.press('Control+Shift+s'); await page.locator('.mp-dialog--save').waitFor(); c.equal(await page.locator('.mp-dialog--save .mp-place').allInnerTexts(), ['MatCloud', 'Dieses Gerät'], 'only places one can save to');
    await page.locator('.mp-dialog--save .mp-file', { hasText: 'Urlaub' }).click(); await page.waitForFunction(() => document.querySelector('.mp-dialog--save .mp-shelf__way')?.textContent.includes('Urlaub'));
    await page.locator('.mp-dialog--save .mp-form input').first().fill('Am Meer'); await page.locator('.mp-dialog--save .mat-btn--primary').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await wait(() => cloud.kept.some(k => k.folder === 'urlaub' && files.get(k.id).bytes), 'saved into the folder of the cloud');
    await page.waitForFunction(() => matpixel.picture.name === 'Am Meer' && matpixel.picture.file.place?.name === 'MatCloud' && !matpixel.busy); c.ok(true, 'the picture has its new name and knows its place');
    send('browse', { place: 'c1' }); await page.locator('.mp-dialog--browse .mp-file--folder').click(); await page.locator('.mp-dialog--browse .mp-file:not(.mp-file--folder)').waitFor(); c.equal(await page.locator('.mp-dialog--browse .mp-file').allInnerTexts().then(all => all.map(t => t.split('\n')[0])), ['Am Meer'], 'the folder shows it');
    await page.locator('.mp-place', { hasText: 'MatPhoto' }).click(); await page.locator('.mp-shelf__note button').click(); await wait(() => asked.at(-1) === 'settings', 'a connection that ended leads to the settings'); await page.keyboard.press('Escape'); await page.locator('dialog[open]').waitFor({ state: 'detached' });
    // a photo of MatPhoto: Ctrl+S gives the finished copy back
    const photo = put('IMG_7.CR3', png); Object.assign(files.get(photo), { edit: { id: 'e7', app: 'MatPhoto', title: 'IMG_7 (bearbeitet)', place: 'Sommer', saves: ['jpg', 'png'], url: null } });
    send('open', { files: [told(photo)] }); await page.waitForFunction(() => matpixel.picture.edit?.id === 'e7'); await idle(); await fill('#145ac8'); await page.keyboard.press('Control+s'); await wait(() => cloud.seen.length === 1, 'given back');
    c.equal(cloud.seen[0].slice(0, 2), ['e7', 'image/jpeg'], 'as a JPG'); await wait(async () => !await unsaved(), 'and it is not unsaved any more'); await page.evaluate(() => matpixel.close());
    // the settings: of here to the other computers, of another one to here
    await page.evaluate(() => { matpixel.setTool('brush'); matpixel.setSetting('size', 77); }); await wait(() => settings.value?.tools.brush.size === 77, 'the brush goes to the other computers');
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('mp-sync')).dirty);
    send('settings', { value: { ...settings.value, tools: { brush: { size: 12, hardness: 'x' } } }, stamp: 'other' }); await page.waitForFunction(() => matpixel.tools.brush.size === 12); c.ok(await page.evaluate(() => typeof matpixel.tools.brush.hardness === 'number'), 'and nonsense does not count');
    await page.evaluate(id => matpixel.select(matpixel.pictures.find(p => p.file?.id === id)), cloud.kept[0].id); own = files.get(cloud.kept[0].id); mine = own.bytes;

    // closing, also with a question on the screen, and everything is there again
    await fill('#e67800'); own.stamp = `s${++stamps}`; send('changed', { file: told(own.id) }); await page.locator('dialog[open]').waitFor();
    send('close'); await wait(() => asked.at(-1) === 'closed', 'ready to close, although a question is open', 8000);
    await page.goto('about:blank'); await page.goto(url); await ready(); await page.waitForFunction(() => matpixel.pictures.length === 2);
    await page.evaluate(id => matpixel.select(matpixel.pictures.find(p => p.file?.id === id)), own.id); await idle();
    c.equal(await pixel(), [230, 120, 0, 255], 'the last colour is there after a restart'); c.ok(await unsaved(), 'and still unsaved');
    // a file changed meanwhile is not simply replaced; the app hears of it in the moment it is saved
    refused = () => send('changed', { file: told(own.id) });
    await page.keyboard.press('Control+s'); await page.locator('dialog[open]').waitFor(); await page.locator('dialog[open] .mat-btn--danger').waitFor(); c.ok(own.bytes === mine || own.bytes.equals(mine), 'the file of somebody else is still there');
    send('changed', { file: told(own.id) }); await page.waitForTimeout(500); c.equal(await page.locator('dialog[open]').count(), 1, 'and one question about it, not two'); await page.keyboard.press('Escape');
    // whoever leaves it at that is offered the file of somebody else
    await page.locator('dialog[open] .mat-btn--primary').click(); await page.locator('dialog[open]').waitFor({ state: 'detached' }); await wait(() => page.evaluate(s => matpixel.picture.file.stamp === s, own.stamp), 'and then can take it');
  } catch (e) { c.ok(false, `stopped: ${e.message.split('\n')[0]} (${/host\.js:(\d+)/.exec(e.stack)?.[1]})`); }
  c.equal(problems.filter(p => !/409|401/.test(p)), [], 'no errors of the page'); c.equal(drawn.count, 0, 'an app that draws nothing hears nothing of it');
  await context.close().catch(() => {});
  try { await head(browser, url); } catch (e) { c.ok(false, `the head stopped: ${e.message.split('\n')[0]} (${/host\.js:(\d+)/.exec(e.stack)?.[1]})`); }
  try { await tools(browser, url); } catch (e) { c.ok(false, `the tools stopped: ${e.message.split('\n')[0]} (${/host\.js:(\d+)/.exec(e.stack)?.[1]})`); }
  try { await side(browser, url); } catch (e) { c.ok(false, `the column stopped: ${e.message.split('\n')[0]} (${/host\.js:(\d+)/.exec(e.stack)?.[1]})`); }
  await browser.close().catch(() => {}); listeners.forEach(r => r.end()); server.close(); server.closeAllConnections?.();
  c.done('host');
})();
