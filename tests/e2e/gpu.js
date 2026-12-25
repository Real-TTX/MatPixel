/* The graphics card against the reference: every blend mode, strokes, merging, zoom, undo and packing, in a real browser.
   NODE_PATH=<folder with playwright-core> node tests/e2e/gpu.js http://127.0.0.1:<port> [--gpu] */
const { launch, open, checks } = require('./lib.js');

(async () => {
  const base = process.argv[2] || 'http://127.0.0.1:7101';
  const browser = await launch({ gpu: process.argv.includes('--gpu') });
  const check = checks();
  try {
    const { page, problems } = await open(browser, `${base}/offline.html`);
    const result = await page.evaluate(async () => {
      const at = n => import(`/js/pixel/core/${n}.js`);
      const [d, { Engine }, { Snapshot }, { composite, MODES }, { coverage }, { History }, io] = await Promise.all(['document', 'engine', 'snapshot', 'blend', 'stroke', 'history', 'io'].map(at));
      io.usePacker();
      const out = { modes: {} };
      const canvas = document.createElement('canvas');
      document.body.append(canvas);
      const engine = new Engine(canvas);
      out.card = engine.gpu.name;
      engine.resize(800, 600);
      const W = 700, H = 540;
      // a tile of many colours and alphas, colours times alpha
      const tile = (seed, w, h) => {
        const b = new Uint8Array(w * h * 4);
        let x = seed;
        for (let i = 0; i < b.length; i += 4) {
          x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
          const a = [255, 255, 0, 128, 200, 30][(x >>> 5) % 6];
          b[i] = ((x >>> 8) & 255) * a / 255; b[i + 1] = ((x >>> 16) & 255) * a / 255; b[i + 2] = ((x >>> 24) & 255) * a / 255; b[i + 3] = a;
        }
        return b;
      };
      const layer = (seed, props) => d.makeLayer({ ...props, tiles: new Map([[0, Snapshot.from(512, 512, tile(seed, 512, 512))], [1, Snapshot.from(188, 512, tile(seed + 9, 188, 512))]]) });
      const read = async doc => {
        const all = new Uint8Array(W * H * 4);
        await engine.tiles(doc, (r, bytes) => { for (let y = 0; y < r.h; y++) { all.set(bytes.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * W + r.x) * 4); } });
        return all;
      };
      const pixel = (l, x, y) => { const s = l.tiles.get(y < 512 ? (x < 512 ? 0 : 1) : 9); return s ? [...s.now().slice((y * s.w + (x < 512 ? x : x - 512)) * 4).slice(0, 4)].map(v => v / 255) : [0, 0, 0, 0]; };
      for (const mode of MODES) {
        const lower = layer(1234), upper = layer(777, { blend: mode, opacity: 0.7 });
        const got = await read(d.makeDocument(W, H, [lower, upper]));
        let worst = 0, sum = 0, n = 0;
        for (let i = 0; i < W * H; i += 97) {
          const x = i % W, y = (i / W) | 0;
          const want = composite(pixel(lower, x, y), pixel(upper, x, y), mode, 0.7);
          for (let c = 0; c < 4; c++) { const e = Math.abs(want[c] * 255 - got[i * 4 + c]); worst = Math.max(worst, e); sum += e; n++; }
        }
        out.modes[mode] = [+worst.toFixed(2), +(sum / n).toFixed(3)];
      }

      // a stroke: the coverage of the shader is the one of the reference, the opacity does not add up where it crosses itself
      let doc = d.makeDocument(W, H, [d.filledLayer(W, H, 0xffffffff), d.makeLayer()]);
      engine.show(doc);
      const history = new History(doc, 'open');
      const paint = (brush, points) => { engine.beginStroke({ colour: [0, 0, 0], size: 40, hardness: 0.5, opacity: 0.5, ...brush }, points[0]); engine.moveStroke(points.slice(1)); engine.frame(); return engine.endStroke(); };
      const line = [{ x: 100.5, y: 100.5 }, { x: 600.5, y: 100.5 }, { x: 100.5, y: 100.5 }];
      const one = paint({}, line);
      history.commit(one.doc, 'stroke');
      engine.show(one.doc, one.rect);
      out.rect = one.rect;
      const after = await read(one.doc);
      const alphaAt = y => 255 - after[(y * W + 300) * 4];
      out.stroke = Math.max(...Array.from({ length: 30 }, (_, i) => Math.abs(alphaAt(100 + i) - 127.5 * coverage(i, 20, 0.5))));
      out.tiles = d.activeLayer(one.doc).tiles.size;

      // the view while painting is the same as a fresh one
      const grab = () => { const gl = engine.gpu.gl; engine.gpu.frame++; gl.bindFramebuffer(gl.FRAMEBUFFER, engine.gpu.targets.view.fbo); const b = new Uint8Array(800 * 600 * 4); gl.readPixels(0, 0, 800, 600, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      const differ = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) { m = Math.max(m, Math.abs(a[i] - b[i])); } return m; };
      out.views = [];
      for (const z of [0.37, 1, 2.5]) {
        for (const upperMode of ['normal', 'multiply']) {
          let many = d.makeDocument(W, H, [d.filledLayer(W, H, 0xff80c0ff), layer(5, { opacity: 0.6 }), d.makeLayer(), layer(6, { opacity: 0.3, blend: upperMode }), layer(8, { opacity: 0.2 })]);
          many = d.activate(many, many.layers[2].id);
          engine.show(many);
          engine.setView({ z, x: 20, y: 10 });
          engine.frame();
          engine.beginStroke({ colour: [1, 0, 0], size: 60, hardness: 0.2, opacity: 0.8 }, { x: 50, y: 50 });
          engine.moveStroke([{ x: 200, y: 180 }]); engine.frame();
          engine.moveStroke([{ x: 400, y: 200 }, { x: 640, y: 420 }]); engine.frame();
          const step = engine.endStroke();
          engine.show(step.doc, step.rect); engine.frame();
          const kept = grab();
          engine.invalidate(); engine.frame();
          out.views.push(differ(kept, grab()));
        }
      }

      // erase, undo, redo
      const erased = (() => { engine.show(one.doc); return paint({ erase: true, opacity: 1, hardness: 1, size: 80 }, line); })();
      history.commit(erased.doc, 'erase');
      engine.show(erased.doc, erased.rect);
      out.erased = (await read(erased.doc))[(100 * W + 300) * 4];
      history.undo(); history.undo();
      out.undone = (await read(history.doc))[(100 * W + 300) * 4];
      history.redo();
      out.redone = differ(after, await read(history.doc));

      // merging looks the same; packing and the loss of the graphics card change nothing
      let two = d.makeDocument(W, H, [layer(3, { opacity: 0.8 }), layer(4, { blend: 'overlay', opacity: 0.9 })]);
      const before = await read(two);
      const merged = engine.merge(two, two.active);
      out.merged = [merged.layers.length, differ(before, await read(merged))];
      engine.settle();
      const h2 = new History(two, 'open');
      for (let i = 0; i < 5; i++) {
        engine.show(h2.doc);
        const s = paint({ size: 10 }, [{ x: 20 + i * 30, y: 20 }, { x: 40 + i * 30, y: 300 }]);
        h2.commit(s.doc, 's');
      }
      engine.settle();
      const full = h2.bytes;
      await h2.shrink(0);
      out.packed = h2.bytes / full;
      h2.goTo(0);
      await engine.prepare(h2.doc);
      engine.gpu.sweep(new Set());
      out.unpacked = differ(before, await read(h2.doc));
      h2.goTo(5);
      engine.show(h2.doc); engine.frame();
      const seen = await read(h2.doc);
      const lose = engine.gpu.gl.getExtension('WEBGL_lose_context');
      const restored = new Promise(r => { engine.on.restored = r; });
      lose.loseContext();
      await new Promise(r => setTimeout(r, 50));
      lose.restoreContext();
      await restored;
      out.restored = differ(seen, await read(h2.doc));

      // files: a PNG keeps every pixel, a JPG lies on white
      const png = await io.savePicture(engine, one.doc, { type: 'image/png' });
      const back = await io.openPicture(png);
      out.png = [png.type, back.width, back.height, differ(after, await read(d.makeDocument(W, H, [d.makeLayer({ tiles: back.tiles })])))];
      const hole = d.makeDocument(W, H, [d.makeLayer()]);
      const jpg = await io.openPicture(await io.savePicture(engine, hole, { type: 'image/jpeg', quality: 0.9 }));
      out.jpg = [...jpg.tiles.get(0).now().slice(0, 4)];
      out.broken = await io.openPicture(new Blob(['no picture'])).catch(e => e.message);
      out.glError = engine.gpu.gl.getError();
      return out;
    });
    console.log(result.card);
    for (const [mode, [worst, mean]] of Object.entries(result.modes)) {
      // burn, dodge and the colour modes divide by small numbers: one step of 8 bits below makes several of them
      const wild = ['colorBurn', 'colorDodge', 'softLight', 'hue', 'saturation', 'color', 'luminosity'].includes(mode);
      check.ok(worst <= (wild ? 6 : 2.1) && mean < 0.6, `${mode}: up to ${worst}, on average ${mean} away from the reference`);
    }
    check.ok(result.stroke <= 2, `the edge of a stroke is up to ${result.stroke} away`);
    check.equal(result.tiles, 2, 'a stroke makes only the tiles it touches');
    check.ok(result.rect.x < 80 && result.rect.w > 540 && result.rect.h < 50, `the changed part ${JSON.stringify(result.rect)}`);
    // kept pictures have 8 bits, so every one of them may round once more
    result.views.forEach((v, i) => check.ok(v <= 4, `view ${i} while painting is ${v} away from a fresh one`));
    check.equal(result.erased, 255, 'the eraser');
    check.equal(result.undone, 255, 'undo');
    check.equal(result.redone, 0, 'redo');
    check.equal(result.merged[0], 1, 'merged into one layer');
    check.ok(result.merged[1] <= 2, `merging changes up to ${result.merged[1]}`);
    check.ok(result.packed < 0.2, `packed to ${result.packed}`);
    check.equal(result.unpacked, 0, 'unpacked');
    check.equal(result.restored, 0, 'after the graphics card lost its memory');
    check.ok(result.png[0] === 'image/png' && result.png[1] === 700 && result.png[2] === 540 && result.png[3] <= 1, `PNG ${result.png}`);
    check.equal(result.jpg, [255, 255, 255, 255], 'JPG on white');
    check.equal(result.broken, 'unreadable', 'a file that is no picture');
    check.equal(result.glError, 0, 'no WebGL error');
    check.equal(problems, [], 'no errors on the page');
    check.done('gpu');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
