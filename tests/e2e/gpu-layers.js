/* The graphics card against plain arithmetic: masks, groups, adjustments, selections, effects, filters, moved pixels, other sizes, merging.
   NODE_PATH=<folder with playwright-core> node tests/e2e/gpu-layers.js http://127.0.0.1:<port> [--gpu] */
const { launch, open, checks } = require('./lib.js');

(async () => {
  const base = process.argv[2] || 'http://127.0.0.1:7101';
  const browser = await launch({ gpu: process.argv.includes('--gpu') });
  const check = checks();
  try {
    const { page, problems } = await open(browser, `${base}/offline.html`);
    const result = await page.evaluate(async () => {
      const at = n => import(`/js/pixel/core/${n}.js`);
      const [d, { Engine }, { Snapshot }, { composite }, a, m, x, e] = await Promise.all(['document', 'engine', 'snapshot', 'blend', 'adjust', 'mask', 'matrix', 'effects'].map(at));
      const out = {};
      const canvas = document.createElement('canvas');
      document.body.append(canvas);
      const engine = new Engine(canvas);
      engine.resize(800, 600);
      const W = 700, H = 540, FULL = { x: 0, y: 0, w: W, h: H };
      const cut = (w, h, one) => { const t = new Map(); for (const [key, x0, y0, tw, th] of [[0, 0, 0, 512, 512], [1, 512, 0, 188, 512], [1024, 0, 512, 512, 28], [1025, 512, 512, 188, 28]]) { t.set(key, one(x0, y0, tw, th)); } return t; };
      // tiles from a function of the place: [r, g, b, a] from 0 to 1, not times alpha; or one number for a mask
      const tiles = f => cut(W, H, (x0, y0, w, h) => {
        const b = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) { for (let q = 0; q < w; q++) { const c = f(x0 + q, y0 + y), i = (y * w + q) * 4; b[i] = c[0] * c[3] * 255 + 0.5; b[i + 1] = c[1] * c[3] * 255 + 0.5; b[i + 2] = c[2] * c[3] * 255 + 0.5; b[i + 3] = c[3] * 255 + 0.5; } }
        return Snapshot.from(w, h, b);
      });
      const grey = f => cut(W, H, (x0, y0, w, h) => { const b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) { b[i] = f(x0 + i % w, y0 + (i / w | 0)) * 255 + 0.5; } return Snapshot.from(w, h, b, 1); });
      const read = async (doc, layers) => {
        const all = new Uint8Array(doc.width * doc.height * 4);
        await engine.tiles(doc, (r, bytes) => { for (let y = 0; y < r.h; y++) { all.set(bytes.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * doc.width + r.x) * 4); } }, layers);
        return all;
      };
      /** How far a picture is away from what it should be: want(x, y) → [r, g, b, a] times alpha, 0 to 1. */
      const away = (got, want, w = W, h = H, step = 7) => { let worst = 0; for (let i = 0; i < w * h; i += step) { const p = want(i % w, i / w | 0); for (let c = 0; c < 4; c++) { worst = Math.max(worst, Math.abs(p[c] * 255 - got[i * 4 + c])); } } return +worst.toFixed(2); };
      const differ = (p, q) => { let n = 0; for (let i = 0; i < p.length; i++) { n = Math.max(n, Math.abs(p[i] - q[i])); } return n; };
      const hills = (q, y) => [0.5 + 0.5 * Math.sin(q / 23), 0.5 + 0.5 * Math.cos(y / 31), (q + y) % 200 / 200, 1];
      const veil = (q, y) => [0.9, 0.3, 0.1, (q % 100) / 100];
      const ramp = (q, y) => Math.min(1, y / 400);
      const times = (c, k = 1) => [c[0] * c[3] * k, c[1] * c[3] * k, c[2] * c[3] * k, c[3] * k];
      const photo = d.makeLayer({ name: 'photo', tiles: tiles(hills) }), cover = d.makeLayer({ name: 'veil', tiles: tiles(veil) }), mask = { tiles: grey(ramp), rest: 0, on: true };

      // ---- masks and groups
      const masked = { ...cover, mask, opacity: 0.8, blend: 'multiply' };
      out.mask = away(await read(d.makeDocument(W, H, [photo, masked])), (q, y) => composite(times(hills(q, y)), times(veil(q, y), ramp(q, y)), 'multiply', 0.8));
      out.maskOff = away(await read(d.makeDocument(W, H, [photo, { ...cover, mask: { ...mask, on: false } }])), (q, y) => composite(times(hills(q, y)), times(veil(q, y)), 'normal', 1));
      const group = d.makeLayer({ kind: 'group', name: 'group' }), inside = [d.makeLayer({ tiles: tiles(veil), blend: 'screen', parent: group.id }), d.makeLayer({ tiles: tiles((q, y) => [0, 0.5, 1, y % 80 / 80]), parent: group.id, opacity: 0.6 })];
      const second = (q, y) => times([0, 0.5, 1, y % 80 / 80]);
      const open_ = (q, y) => composite(composite(times(hills(q, y)), times(veil(q, y)), 'screen', 1), second(q, y), 'normal', 0.6);
      const shut = (q, y) => composite(composite([0, 0, 0, 0], times(veil(q, y)), 'screen', 1), second(q, y), 'normal', 0.6);
      const inGroup = props => d.makeDocument(W, H, [photo, ...inside, { ...group, ...props }]);
      out.groupOpen = away(await read(inGroup({})), open_);
      out.groupHalf = away(await read(inGroup({ opacity: 0.5, mask })), (q, y) => open_(q, y).map((v, i) => { const b = times(hills(q, y))[i]; return b + (v - b) * 0.5 * ramp(q, y); }));
      out.groupShut = away(await read(inGroup({ blend: 'multiply', opacity: 0.5, mask })), (q, y) => composite(times(hills(q, y)), shut(q, y).map(v => v * ramp(q, y)), 'multiply', 0.5));
      out.groupHidden = away(await read(inGroup({ visible: false })), (q, y) => times(hills(q, y)));

      // ---- adjustments: only what is below, only where the mask shows, and only in their group
      out.adjust = {};
      for (const set of [{ type: 'light', brightness: 40, contrast: 30 }, { type: 'levels', black: 20, white: 200, gamma: 1.4, from: 10 }, { type: 'curves', all: [[0, 0], [80, 40], [255, 255]], red: [[0, 30], [255, 220]] },
        { type: 'colour', hue: 70, saturation: 40, lightness: -20 }, { type: 'colour', hue: -170, saturation: -60, lightness: 30 }, { type: 'mono' }]) {
        const adjust = a.cleanAdjust(set), layer = d.makeLayer({ kind: 'adjust', adjust, mask, opacity: 0.9 });
        const table = a.tableOf(adjust);
        const c8 = c => c.map(v => Math.round(v * 255) / 255);
        out.adjust[`${set.type}${set.hue || ''}`] = away(await read(d.makeDocument(W, H, [photo, layer])), (q, y) => {
          const c = c8(hills(q, y)).slice(0, 3), n = a.adjustColour(adjust, c, table), k = ramp(q, y) * 0.9;
          return [...c.map((v, i) => v + (n[i] - v) * k), 1];
        });
      }
      const inverse = d.makeLayer({ kind: 'adjust', adjust: a.cleanAdjust({ type: 'levels', from: 255, to: 0 }), parent: group.id });
      const onlyGroup = d.makeDocument(W, H, [photo, { ...cover, parent: group.id }, inverse, { ...group, blend: 'normal' }]);
      out.adjustInGroup = away(await read(onlyGroup), (q, y) => { const [r, g, b, al] = veil(q, y); return composite(times(hills(q, y)), times([1 - r, 1 - g, 1 - b, al]), 'normal', 1); });

      // ---- while something is drawn the screen shows the same as the finished document, whatever lies around it
      const grab = () => { const { gl } = engine.gpu; gl.bindFramebuffer(gl.FRAMEBUFFER, engine.gpu.targets.view.fbo); const b = new Uint8Array(800 * 600 * 4); gl.readPixels(0, 0, 800, 600, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      const chosen = m.combine(null, m.polygon(m.ellipse({ x: 100, y: 50, w: 450, h: 400 }), W, H), 'replace', W, H);
      const rich = [photo, { ...inside[0], id: 'in1' }, { ...cover, id: 'work', parent: group.id, mask }, { ...group, blend: 'overlay', opacity: 0.8 }, d.makeLayer({ kind: 'adjust', adjust: a.cleanAdjust({ type: 'colour', hue: 50 }) }), d.makeLayer({ tiles: tiles(veil), opacity: 0.3 })];
      out.live = {};
      for (const z of [0.6, 1, 2]) {
        for (const onMask of [false, true]) {
          for (const erase of [false, true]) {
            const doc = { ...d.makeDocument(W, H, rich), active: 'work', onMask, selection: chosen };
            engine.show(doc); engine.setView({ z, x: 10, y: 5 }); engine.frame();
            engine.beginStroke({ colour: [0.2, 0.9, 0.3], size: 90, hardness: 0.3, opacity: 0.7, erase }, { x: 60, y: 60 });
            engine.moveStroke([{ x: 300, y: 260 }]); engine.frame(); engine.moveStroke([{ x: 620, y: 300 }, { x: 640, y: 300 }]); engine.frame();
            const step = (() => { const s = engine.stroke; s && engine.queue.push(...engine.path.end()); engine.dirty = 'all'; engine.frame(); return grab(); })();
            const done = engine.keep(engine.doc, engine.stroke, engine.stroke.bounds);
            engine.stroke = engine.path = null;
            engine.show(done.doc); engine.invalidate(); engine.frame();
            out.live[`${z}${onMask ? ' mask' : ''}${erase ? ' erase' : ''}`] = differ(step, grab());
          }
        }
      }
      // nothing outside of the selection changed
      const inkDoc = { ...d.makeDocument(W, H, [photo, d.makeLayer()]), selection: chosen };
      const ink = engine.fill(inkDoc, { colour: [1, 0, 0], opacity: 1 }).doc;
      out.fill = away(await read(ink), (q, y) => composite(times(hills(q, y)), [m.valueAt(chosen.tiles, q, y) / 255, 0, 0, m.valueAt(chosen.tiles, q, y) / 255], 'normal', 1));
      const gone = engine.fill({ ...inkDoc, active: photo.id }, { erase: true }).doc;
      out.erase = away(await read(gone), (q, y) => times(hills(q, y), 1 - m.valueAt(chosen.tiles, q, y) / 255));

      // ---- gradients
      const line = [100, 50, 500, 300], along = (q, y) => Math.max(0, Math.min(1, ((q + 0.5 - 100) * 400 + (y + 0.5 - 50) * 250) / (400 * 400 + 250 * 250)));
      engine.show(d.makeDocument(W, H, [d.makeLayer()]));
      engine.showPaint({ kind: 'linear', a: [1, 0.5, 0, 1], b: [0, 0.2, 1, 0], line });
      out.gradient = away(await read(engine.keepPaint().doc), (q, y) => { const t = along(q, y); return [1 - t, 0.5 * (1 - t), 0, 1 - t]; });

      // ---- moving pixels
      const small = d.makeLayer({ tiles: tiles((q, y) => (q >= 100 && q < 300 && y >= 80 && y < 200 ? hills(q, y) : [0, 0, 0, 0])) });
      const one = d.makeDocument(W, H, [small]);
      const go = (doc, matrix, props) => { engine.show(doc); engine.beginWarp(props); engine.setWarp(matrix); return engine.endWarp().doc; };
      const shifted = go(one, x.move(250, 330));
      out.move = away(await read(shifted), (q, y) => (q >= 350 && q < 550 && y >= 410 && y < 530 ? times(hills(q - 250, y - 330)) : [0, 0, 0, 0]));
      out.moveBack = differ(await read(one), await read(go(shifted, x.move(-250, -330))));
      const turned = go(one, x.around(x.rotate(Math.PI / 2), 200, 200));
      out.turn = away(await read(turned), (q, y) => { const p = [y, 399 - q]; return p[0] >= 100 && p[0] < 300 && p[1] >= 80 && p[1] < 200 ? times(hills(...p)) : [0, 0, 0, 0]; });
      const flat = d.makeDocument(W, H, [d.makeLayer({ tiles: tiles(() => [0.2, 0.4, 0.8, 1]) })]);
      const part = { ...flat, selection: m.combine(null, m.polygon(m.rectangle({ x: 50, y: 60, w: 100, h: 90 }), W, H), 'replace', W, H) };
      const lifted = go(part, x.move(300, 100));
      out.lift = away(await read(lifted), (q, y) => (q >= 50 && q < 150 && y >= 60 && y < 150 ? [0, 0, 0, 0] : [0.2, 0.4, 0.8, 1]));
      await Promise.all([...lifted.selection.tiles.values()].map(s => s.read()));
      out.liftSelection = [m.valueAt(lifted.selection.tiles, 351, 161), m.valueAt(lifted.selection.tiles, 349, 161), m.valueAt(lifted.selection.tiles, 449, 249), m.valueAt(lifted.selection.tiles, 451, 249)];
      engine.show(one); engine.beginWarp(); engine.setWarp(x.move(5, 5)); engine.cancelWarp();
      out.cancelled = engine.doc === one;
      // smaller: the average of what falls into a pixel; the mask goes along
      const stripes = d.makeDocument(W, H, [d.makeLayer({ tiles: tiles((q, y) => (q % 4 < 2 ? [1, 1, 1, 1] : [0, 0, 0, 1])), mask: { ...mask, tiles: grey(q => (q < 350 ? 1 : 0)) } })]);
      const quarter = await read(go(stripes, x.scale(0.25)));
      out.smaller = [quarter[(40 * W + 40) * 4], quarter[(40 * W + 40) * 4 + 3], quarter[(40 * W + 100) * 4 + 3], quarter[(300 * W + 40) * 4 + 3]];
      const pulled = x.fromCorners({ x: 100, y: 80, w: 200, h: 120 }, [{ x: 100, y: 100 }, { x: 500, y: 50 }, { x: 600, y: 450 }, { x: 150, y: 300 }]);
      const back = x.inverse(pulled), wide = await read(go(one, pulled));
      let far = 0;
      for (let y = 160; y < 250; y += 9) { for (let q = 200; q < 420; q += 11) { const p = x.apply(back, q + 0.5, y + 0.5), c = hills(p.x - 0.5, p.y - 0.5); if ((p.x + p.y) % 200 > 8 && (p.x + p.y) % 200 < 192) { for (let i = 0; i < 3; i++) { far = Math.max(far, Math.abs(c[i] * 255 - wide[(y * W + q) * 4 + i])); } } } }
      out.pulled = far;

      // ---- another size, turned by a quarter, mirrored
      const two = { ...d.makeDocument(W, H, [photo, { ...cover, mask }]), selection: chosen }, before = await read(two);
      const right = engine.remake(two, H, W, x.multiply(x.move(H, 0), x.rotate(Math.PI / 2)));
      const seen = await read(right);
      out.quarter = away(seen, (q, y) => { const i = ((H - 1 - q) * W + y) * 4; return [0, 1, 2, 3].map(c => before[i + c] / 255); }, H, W);
      out.quarterSelection = [right.selection.bounds.x, right.selection.bounds.w];
      const crop = engine.remake(two, 200, 100, x.move(-450, -430));
      out.crop = away(await read(crop), (q, y) => [0, 1, 2, 3].map(c => before[((y + 430) * W + q + 450) * 4 + c] / 255), 200, 100);
      const large = engine.remake(flat, 1500, 1100, x.move(400, 300)), seenLarge = await read(large);
      out.larger = [seenLarge[(299 * 1500 + 500) * 4 + 3], seenLarge[(300 * 1500 + 400) * 4 + 3], seenLarge[(839 * 1500 + 1099) * 4 + 3], seenLarge[(840 * 1500 + 1099) * 4 + 3]];

      // ---- effects
      const block = (q, y) => (q >= 200 && q < 400 && y >= 150 && y < 300 ? [0.2, 0.4, 0.8, 1] : [0, 0, 0, 0]);
      const plain = d.makeDocument(W, H, [d.makeLayer({ tiles: tiles(block) })]);
      const withEffects = async list => { const l = { ...plain.layers[0], effects: e.cleanEffects(list) }; return read(engine.refresh(d.replaceLayer(plain, l), l.id)); };
      const edge = (q, y) => Math.hypot(Math.max(199 - q, 0, q - 400) + (q < 200 || q > 399 ? 1 : 0) * 0, Math.max(149 - y, 0, y - 300));
      const dist = (q, y) => Math.hypot(Math.max(200 - q, 0, q - 399), Math.max(150 - y, 0, y - 299));
      out.outline = away(await withEffects([{ type: 'outline', width: 12, colour: '#ff0000', opacity: 0.5 }]), (q, y) => { const k = Math.max(0, Math.min(1, 13 - dist(q, y))); const b = block(q, y); return b[3] ? times(b) : [0.5 * k, 0, 0, 0.5 * k]; });
      const erf = v => { const s = Math.sign(v), t = 1 / (1 + 0.3275911 * Math.abs(v)); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-v * v)); };
      const soft = (v, from, to, sigma) => 0.5 * (erf((to - v) / (sigma * Math.SQRT2)) - erf((from - v) / (sigma * Math.SQRT2)));
      const shade = blur => (q, y) => soft(q + 0.5 - 20, 200, 400, blur / 2) * soft(y + 0.5 - 30, 150, 300, blur / 2);
      for (const blur of [10, 60]) {
        const k = shade(blur);
        out[`shadow${blur}`] = away(await withEffects([{ type: 'shadow', x: 20, y: 30, blur, opacity: 1, colour: '#000000' }]), (q, y) => { const b = block(q, y); return b[3] ? times(b) : [0, 0, 0, k(q, y)]; });
      }
      // a stroke changes the shadow only where it was, and to the same as if all of it were made again
      const shaded = engine.refresh(d.replaceLayer(plain, { ...plain.layers[0], effects: e.cleanEffects([{ type: 'shadow', blur: 30 }, { type: 'glow', size: 20 }, { type: 'outline', width: 5 }]) }), plain.layers[0].id);
      engine.show(shaded);
      engine.beginStroke({ colour: [1, 0, 0], size: 30, hardness: 1, opacity: 1 }, { x: 480, y: 200 });
      const more = engine.endStroke().doc;
      out.partly = differ(await read(more), await read(engine.refresh(more, more.active)));

      // ---- filters
      const step = d.makeDocument(W, H, [d.makeLayer({ tiles: tiles(q => (q < 350 ? [1, 1, 1, 1] : [0, 0, 0, 1])) })]);
      for (const radius of [6, 80]) { out[`blur${radius}`] = away(await read(engine.filter(step, { type: 'blur', radius }).doc), q => { const v = 0.5 * (1 - erf((q + 0.5 - 350) / (radius / 2 * Math.SQRT2))); return [v, v, v, 1]; }); }
      const blocks = await read(engine.filter(d.makeDocument(W, H, [photo]), { type: 'pixels', size: 16 }).doc);
      let mean = [0, 0, 0];
      for (let y = 512; y < 528; y++) { for (let q = 496; q < 512; q++) { hills(q, y).slice(0, 3).forEach((v, i) => { mean[i] += Math.round(v * 255) / 256; }); } }
      out.pixels = [0, 1, 2].map(i => Math.abs(blocks[(520 * W + 500) * 4 + i] - mean[i])).concat([Math.abs(blocks[(512 * W + 496) * 4] - blocks[(527 * W + 511) * 4])]);
      const crisp = await read(engine.filter(step, { type: 'sharpen', amount: 100, radius: 4 }).doc);
      out.sharpen = [crisp[(100 * W + 100) * 4], crisp[(100 * W + 600) * 4]];
      const noisy = await read(engine.filter(flat, { type: 'noise', amount: 40, mono: 1 }).doc);
      let sum = 0, spread = 0;
      for (let i = 0; i < W * H; i++) { const v = noisy[i * 4 + 1] - 102; sum += v; spread = Math.max(spread, Math.abs(v)); }
      out.noise = [sum / (W * H), spread];
      const partly = await read(engine.filter({ ...step, selection: chosen }, { type: 'blur', radius: 20 }).doc);
      out.filterSelection = [partly[(520 * W + 350) * 4], partly[(250 * W + 350) * 4]];

      // ---- a soft selection
      const box = m.combine(null, m.polygon(m.rectangle({ x: 200, y: 150, w: 200, h: 150 }), W, H), 'replace', W, H), feathered = engine.feather(flat, box, 20);
      let off = 0;
      for (let y = 100; y < 350; y += 7) { for (let q = 150; q < 450; q += 7) { off = Math.max(off, Math.abs(m.valueAt(feathered.tiles, q, y) - 255 * soft(q + 0.5, 200, 400, 10) * soft(y + 0.5, 150, 300, 10))); } }
      out.feather = off;

      // ---- merging: a layer with a mask and an adjustment into the photo, a group into a layer
      const pile = d.makeDocument(W, H, [photo, { ...cover, mask, opacity: 0.8, blend: 'multiply' }]), pileSeen = await read(pile), flatDoc = engine.merge(pile, pile.active);
      out.merge = [flatDoc.layers.length, differ(pileSeen, await read(flatDoc))];
      const down = d.makeDocument(W, H, [photo, d.makeLayer({ kind: 'adjust', adjust: a.cleanAdjust({ type: 'mono' }), mask })]), downSeen = await read(down), downFlat = engine.merge(down, down.active);
      out.mergeAdjust = [downFlat.layers.length, downFlat.layers[0].kind, differ(downSeen, await read(downFlat))];
      const grouped = inGroup({ blend: 'normal' }), groupSeen = await read(grouped), single = engine.flatten(grouped, grouped.layers.slice(1), grouped.layers[3]);
      out.mergeGroup = [single.layers.length, differ(groupSeen, await read(single))];

      out.glError = engine.gpu.gl.getError();
      return out;
    });
    const near = (name, most) => check.ok(result[name] <= most, `${name}: ${result[name]} away`);
    near('mask', 2.1); near('maskOff', 2.1); near('groupOpen', 2.6); near('groupHalf', 2.6); near('groupShut', 3.1); near('groupHidden', 0.6);
    for (const [name, v] of Object.entries(result.adjust)) { check.ok(v <= 1.6, `adjustment ${name}: ${v} away`); }
    near('adjustInGroup', 2.6);
    // painting goes over kept pictures of 8 bits: each may round once more
    for (const [name, v] of Object.entries(result.live)) { check.ok(v <= 4, `while drawing at ${name}: ${v} away from the finished picture`); }
    near('fill', 1.1); near('erase', 1.1); near('gradient', 1.1);
    near('move', 0.6); near('moveBack', 0); near('turn', 0.6); near('lift', 0.6); near('pulled', 3);
    check.equal(result.liftSelection, [255, 0, 255, 0], 'the selection moves with its pixels');
    check.ok(result.cancelled, 'cancelled: the document of before');
    check.ok(Math.abs(result.smaller[0] - 127.5) < 2 && result.smaller[1] === 255 && result.smaller[2] === 0 && result.smaller[3] === 0, `a quarter of the size: ${result.smaller}`);
    near('quarter', 1.1); near('crop', 1.1);
    check.equal(result.quarterSelection, [90, 400], 'the selection after a quarter turn');
    check.equal(result.larger, [0, 255, 255, 0], 'a larger canvas');
    near('outline', 1.6); near('shadow10', 2); near('shadow60', 2.5); near('partly', 1);
    near('blur6', 2); near('blur80', 2.5); near('feather', 2);
    check.ok(result.pixels.every(v => v <= 1.1), `pixels: ${result.pixels}`);
    check.equal(result.sharpen, [255, 0], 'sharpening leaves flat areas alone');
    check.ok(Math.abs(result.noise[0]) < 0.6 && result.noise[1] > 45 && result.noise[1] <= 52, `noise: mean ${result.noise}`);
    check.ok(result.filterSelection[0] === 0 && result.filterSelection[1] > 100 && result.filterSelection[1] < 155, `a filter stays in the selection: ${result.filterSelection}`);
    check.ok(result.merge[0] === 1 && result.merge[1] <= 2, `merge ${result.merge}`);
    check.ok(result.mergeAdjust[0] === 1 && result.mergeAdjust[1] === 'pixels' && result.mergeAdjust[2] <= 1, `merge an adjustment ${result.mergeAdjust}`);
    check.ok(result.mergeGroup[0] === 2 && result.mergeGroup[1] <= 2, `merge a group ${result.mergeGroup}`);
    check.equal(result.glError, 0, 'no WebGL error');
    check.equal(problems, [], 'no errors on the page');
    check.done('gpu-layers');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
