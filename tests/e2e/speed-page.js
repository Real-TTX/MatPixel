/* The measurement of the plan (docs/PLAN.md, section 3), inside the editor's own page: a picture of 24 megapixels with eight full layers in a canvas of 1920 x 1080, painted
   with a brush of 200 pixels. Every frame is finished before the clock stops (one pixel is read back), so the numbers are the whole work of a frame.
   Runs wherever /Editor runs: speed.js calls it in Chromium, a test shell calls it in WebView2 and WKWebView. */
async function measure({ width = 6000, height = 4000, layers = 8, modes = ['normal', 'multiply', 'overlay', 'softLight'], canvas: [cw, ch] = [1920, 1080], frames = 60 } = {}) {
  const app = window.matpixel, { engine } = app, { gl } = engine.gpu;
  const at = n => import(`/js/pixel/core/${n}.js`);
  const [d, { Snapshot }, { tileRect, allTiles }, view] = await Promise.all(['document', 'snapshot', 'tiles', 'view'].map(at));
  const list = [];
  for (let l = 0; l < layers; l++) {
    const tiles = new Map();
    for (const key of allTiles(width, height)) {
      const r = tileRect(key, width, height), bytes = new Uint8Array(r.w * r.h * 4), words = new Uint32Array(bytes.buffer);
      let x = (key + 1) * 7919 + l * 104729;
      for (let i = 0; i < words.length; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; words[i] = l ? 0x80000000 | (x & 0x7f7f7f) : 0xff000000 | (x & 0xffffff); }
      const s = new Snapshot(r.w, r.h); s.settle(bytes); tiles.set(key, s);
    }
    list.push(d.makeLayer({ name: `Ebene ${l + 1}`, tiles, blend: modes[l % modes.length] }));
  }
  const doc = { ...d.makeDocument(width, height, list), active: list[layers >> 1].id };
  await app.add(doc, 'Messung', { text: 'Messung', icon: 'file-new' });
  engine.resize(cw, ch);
  const px = new Uint8Array(4), sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const stats = list => { const slowest = list.indexOf(Math.max(...list)) + 1, a = [...list].sort((p, q) => p - q); return { median: +a[a.length >> 1].toFixed(1), p95: +a[Math.min(a.length - 1, Math.floor(a.length * 0.95))].toFixed(1), most: +a[a.length - 1].toFixed(1), slowest }; };
  // a message instead of a timer: a window nobody sees has its timers slowed down to one a second
  const { port1, port2 } = new MessageChannel(), rest = () => new Promise(r => { port1.onmessage = r; port2.postMessage(0); });
  const fit = Math.min(cw / width, ch / height);
  const views = { fit: { z: fit, x: 0, y: 0 }, full: { z: 1, x: -1500, y: -1200 } };
  const out = { card: engine.gpu.name, picture: `${width} x ${height}`, layers, canvas: `${cw} x ${ch}` };
  for (const [name, v] of Object.entries(views)) {
    engine.setView(v); engine.frame(); sync();
    const start = { x: (cw * 0.2 - v.x) / v.z, y: (ch * 0.4 - v.y) / v.z }, dx = 14 / v.z, dy = 6 / v.z, times = [], before = [...engine.pixel(start.x + 20 * dx, start.y + 20 * dy)];
    engine.beginStroke({ erase: false, colour: [1, 0.33, 0.44], size: 200, hardness: 0.6, opacity: 0.8, pressure: false }, start);
    engine.frame(); sync();
    for (let i = 1; i <= frames; i++) {
      const t0 = performance.now();
      engine.moveStroke([1, 2, 3, 4].map(k => ({ x: start.x + (i - 1 + k / 4) * dx, y: start.y + (i - 1 + k / 4) * dy })));
      engine.frame(); sync();
      times.push(performance.now() - t0);
      await rest();
    }
    const t1 = performance.now(), made = engine.endStroke(); app.commit(made.doc, { text: 'Pinsel', icon: 'brush' }, made.rect); engine.frame(); sync();
    // the stroke has to be in the picture, else nothing was measured
    if (String(before) === String([...engine.pixel(start.x + 20 * dx, start.y + 20 * dy)])) { throw new Error('nothing was drawn'); }
    out[`paint ${name}`] = { ...stats(times), under: `${Math.round(times.filter(t => t < 16.7).length / times.length * 100)} %`, end: +(performance.now() - t1).toFixed(1) };
    const moves = [];
    for (let i = 1; i <= frames; i++) { const t0 = performance.now(); engine.setView({ z: v.z, x: v.x - i * 5, y: v.y - i * 3 }); engine.frame(); sync(); moves.push(performance.now() - t0); await rest(); }
    out[`move ${name}`] = stats(moves);
  }
  const u = performance.now(); await app.undo(); engine.frame(); sync(); out.undo = +(performance.now() - u).toFixed(1);
  out.error = gl.getError();
  return out;
}

if (typeof module !== 'undefined') { module.exports = { measure }; }
