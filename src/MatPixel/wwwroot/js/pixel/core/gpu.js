/* The graphics card (WebGL2): keeps textures of snapshots, draws layers with their masks, groups, adjustments and blend modes, draws strokes and bakes them into new snapshots.
   Everything off screen has its top row first, like the bytes of a snapshot; only present() turns it over for the canvas. Colours are times alpha. */
import { Snapshot } from './snapshot.js';
import { tree } from './document.js';
import { allTiles, intersect, outward, tileOf, tileRect, tilesIn, TILE, union } from './tiles.js';
import { modeIndex } from './blend.js';
import { boundsOf } from './stroke.js';
import { numbersOf, tableOf } from './adjust.js';
import { IDENTITY } from './matrix.js';
import * as glsl from './shaders.js';

export class Gpu {
  /** @param budget bytes of textures to keep for pictures  @throws when the browser has no WebGL2 */
  constructor(canvas, { budget = 1024 * 1024 * 1024 } = {}) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) { throw new Error('webgl2'); }
    this.gl = gl;
    this.budget = budget;
    this.start();
  }

  /** Programs and empty caches: at the beginning and after the graphics card lost everything. */
  start() {
    const gl = this.gl;
    this.programs = {
      ...Object.fromEntries(Object.entries(glsl.LAYER_FS).map(([name, fs]) => [name, this.program(glsl.TILE_VS, fs)])),
      piece: this.program(glsl.PIECE_VS, glsl.PIECE_FS), screen: this.program(glsl.FULL_VS, glsl.SCREEN_FS),
      ...Object.fromEntries(['HALF', 'BLUR', 'BLOCK', 'NEAR', 'TINT', 'FILTER'].map(name => [name.toLowerCase(), this.program(glsl.FULL_VS, glsl[`${name}_FS`])]))
    };
    // more than 8 bit in between, so that soft edges stay smooth
    this.fine = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? gl.RGBA16F : gl.RGBA8;
    this.vao = gl.createVertexArray();
    this.pieces = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    this.tileFbo = gl.createFramebuffer();
    this.cache = new Map();     // snapshot → { tex, bytes, mips, used }
    this.bytes = 0;
    this.frame = 0;
    this.reads = [];            // pixels under way from the graphics card
    this.missing = new Set();   // snapshots that are packed and wanted
    this.targets = {};
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    const flat = (format, kind, bytes) => {
      const tex = this.texture2d(1, 1, format, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, kind, gl.UNSIGNED_BYTE, new Uint8Array(bytes));
      return tex;
    };
    this.nothing = flat(gl.RGBA8, gl.RGBA, [0, 0, 0, 0]);
    this.black = flat(gl.R8, gl.RED, [0]);
    this.white = flat(gl.R8, gl.RED, [255]);
    // a sheet without anything in it: every sampler of a program needs a texture of its kind
    this.noSheet = this.emptySheet(1, 1, 0, gl.RGBA8);
    this.tables = new WeakMap();   // adjustment → texture
  }

  get lost() { return this.gl.isContextLost(); }

  /** The name of the graphics card, for the About page and the measurements. */
  get name() {
    const info = this.gl.getExtension('WEBGL_debug_renderer_info');
    return String(this.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
  }

  program(vs, fs) {
    const gl = this.gl, program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) { throw new Error(gl.getShaderInfoLog(shader)); }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) { throw new Error(gl.getProgramInfoLog(program)); }
    const at = {};
    gl.useProgram(program);
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name } = gl.getActiveUniform(program, i);
      at[name] = gl.getUniformLocation(program, name);
    }
    // the texture units are the same everywhere
    for (const [name, unit] of Object.entries(glsl.UNITS)) { if (at[name]) { gl.uniform1i(at[name], unit); } }
    return { program, at };
  }

  /** A new texture, bound to unit 0. */
  texture2d(w, h, format, levels) {
    const gl = this.gl, tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  bind(unit, tex, kind = this.gl.TEXTURE_2D) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, tex);
  }

  /** A named picture to draw into; made again when its size changes. */
  target(name, w, h, format = this.gl.RGBA8) {
    const gl = this.gl, old = this.targets[name];
    if (old && old.w === w && old.h === h) { return old; }
    if (old) { gl.deleteTexture(old.tex); gl.deleteFramebuffer(old.fbo); }
    const tex = this.texture2d(w, h, format, 1), fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return (this.targets[name] = { tex, fbo, w, h, name });
  }

  /** Gives back the memory of targets nobody needs for now. */
  release(...names) {
    for (const name of names) {
      const t = this.targets[name];
      if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); delete this.targets[name]; }
    }
  }

  /** A target beside another one, with the same pixels at the same places. */
  beside(target, name) {
    const tile = target.name.startsWith('tile'), t = this.target(`${target.name}-${name}`, tile ? TILE : target.w, tile ? TILE : target.h);
    return { ...t, w: target.w, h: target.h };
  }

  /** A texture of a tile as the thing to draw into. */
  into(tex, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tileFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo: this.tileFbo, w, h, name: 'tile' };
  }

  // ---- textures of snapshots ---------------------------------------------------------------------------------------------

  keep(snapshot, tex, bytes, mips) {
    const entry = { tex, bytes, mips, used: this.frame };
    this.cache.set(snapshot, entry);
    this.bytes += bytes;
    return entry;
  }

  /** The texture of a snapshot, or null while it is still packed (then it is in `missing`). */
  textureOf(snapshot, mips) {
    const gl = this.gl;
    let entry = this.cache.get(snapshot);
    if (!entry) {
      const plain = snapshot.solid !== null, one = snapshot.channels === 1;
      const bytes = plain ? new Uint8Array(new Uint32Array([snapshot.solid]).buffer, 0, snapshot.channels) : snapshot.raw;
      if (!bytes) { this.missing.add(snapshot); return null; }
      const w = plain ? 1 : snapshot.w, h = plain ? 1 : snapshot.h;
      const tex = this.texture2d(w, h, one ? gl.R8 : gl.RGBA8, plain ? 1 : levels(w, h));
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, one ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      entry = this.keep(snapshot, tex, Math.ceil(w * h * snapshot.channels * (plain ? 1 : 4 / 3)), plain);
    }
    entry.used = this.frame;
    if (mips && !entry.mips) {
      this.bind(0, entry.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      entry.mips = true;
    }
    return entry.tex;
  }

  drop(snapshot) {
    const entry = this.cache.get(snapshot);
    if (!entry) { return; }
    this.gl.deleteTexture(entry.tex);
    this.bytes -= entry.bytes;
    this.cache.delete(snapshot);
  }

  /** Forgets the textures of snapshots nobody needs any more. */
  sweep(reachable) { for (const s of [...this.cache.keys()]) { if (!reachable.has(s) && !s.pending) { this.drop(s); } } }

  /** Back under the budget: what was not drawn for the longest time goes first; what this frame drew stays. */
  evict() {
    if (this.bytes <= this.budget) { return; }
    const old = [...this.cache].filter(([s, e]) => e.used < this.frame && !s.pending).sort((a, b) => a[1].used - b[1].used);
    for (const [s] of old) { if (this.bytes <= this.budget * 0.9) { break; } this.drop(s); }
  }

  // ---- sheets: all tiles of a plane at once, so that a pixel can look anywhere (moving, turning, the clone stamp) -------------------------

  emptySheet(width, height, layers, format) {
    const gl = this.gl, tex = gl.createTexture(), index = gl.createTexture(), cols = Math.ceil(width / TILE), rows = Math.ceil(height / TILE);
    const plain = (kind, t) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(kind, t);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) { gl.texParameteri(kind, p, gl.NEAREST); }
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) { gl.texParameteri(kind, p, gl.CLAMP_TO_EDGE); }
    };
    plain(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, layers ? TILE : 1, layers ? TILE : 1, Math.max(1, layers));
    plain(gl.TEXTURE_2D, index);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16I, cols, rows);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RED_INTEGER, gl.SHORT, new Int16Array(cols * rows).fill(-1));
    return { tex, index, width, height, cols, rows };
  }

  /** @returns the sheet, or null when a tile is still packed (then it is in `missing`)  @throws 'sheet' when the graphics card cannot hold so many tiles */
  sheet(tiles, width, height, channels = 4) {
    const gl = this.gl, places = new Map(), solids = new Map(), sources = [];
    let gap = false;
    for (const [key, s] of tiles) {
      if (channels === 4 && s.isEmpty) { continue; }
      if (s.solid !== null && solids.has(s.solid)) { places.set(key, solids.get(s.solid)); continue; }
      const tex = this.textureOf(s, false);
      if (!tex) { gap = true; continue; }
      if (s.solid !== null) { solids.set(s.solid, sources.length); }
      places.set(key, sources.length);
      sources.push([s, tex]);
    }
    if (gap) { return null; }
    if (sources.length > gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)) { throw new Error('sheet'); }
    const sheet = this.emptySheet(width, height, sources.length, channels === 1 ? gl.R8 : gl.RGBA8);
    sources.forEach(([s, tex], layer) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tileFbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, sheet.tex, 0, layer);
      const c = s.solid === null ? [0, 0, 0, 0] : [0, 8, 16, 24].map(n => (s.solid >>> n & 255) / 255);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(...c);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (s.solid !== null) { return; }
      this.into(tex, s.w, s.h);
      this.bind(0, sheet.tex, gl.TEXTURE_2D_ARRAY);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 0, 0, s.w, s.h);
    });
    const index = new Int16Array(sheet.cols * sheet.rows).fill(-1);
    for (const [key, layer] of places) { const { tx, ty } = tileOf(key); index[ty * sheet.cols + tx] = layer; }
    this.bind(0, sheet.index);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheet.cols, sheet.rows, gl.RED_INTEGER, gl.SHORT, index);
    return sheet;
  }

  dropSheet(sheet) { if (sheet) { this.gl.deleteTexture(sheet.tex); this.gl.deleteTexture(sheet.index); } }

  // ---- reading back ------------------------------------------------------------------------------------------------------

  /** Asks for the pixels of what is bound for drawing, without waiting; done(bytes) comes with a later poll(). */
  readLater(w, h, done) {
    const gl = this.gl, pbo = gl.createBuffer(), size = w * h * 4;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const read = { pbo, size, done, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    this.reads.push(read);
    return { finish: () => this.finish(read) };
  }

  finish(read) {
    const i = this.reads.indexOf(read);
    if (i < 0) { return; }
    this.reads.splice(i, 1);
    const gl = this.gl, bytes = new Uint8Array(read.size);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, read.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(read.pbo);
    gl.deleteSync(read.sync);
    read.done(bytes);
  }

  /** Takes what has arrived, a few at a time. Says whether more is under way. */
  poll(most = 6) {
    const gl = this.gl;
    for (const read of this.reads.slice(0, most)) {
      const state = gl.clientWaitSync(read.sync, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) { break; }
      this.finish(read);
    }
    if (this.reads.length) { gl.flush(); }
    return this.reads.length > 0;
  }

  /** The graphics card lost its memory: unread tiles fall back to what they were before, waiting readers get null. */
  forget() {
    const reads = this.reads;
    this.reads = [];
    for (const read of reads) { read.done(null); }
  }

  // ---- drawing -----------------------------------------------------------------------------------------------------------

  /** Draws layers from the bottom up into a target.
      layers: a part of the list of a document; those of a group follow their group. view: { z, x, y }; region: the part of the target to draw (default: all of it);
      clear: start from nothing; stroke: goes onto its layer. */
  compose(target, doc, layers, view, { region = null, clear = true, stroke = null } = {}) {
    const gl = this.gl;
    const full = { x: 0, y: 0, w: target.w, h: target.h };
    const r = region ? intersect(outward(region), full) : full;
    if (!r) { return; }
    if (clear) { this.aim(target, r); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const seen = { x: (r.x - view.x) / view.z, y: (r.y - view.y) / view.z, w: r.w / view.z, h: r.h / view.z };
    this.nodes(target, tree(layers), { doc, view, stroke, region: r, keys: tilesIn(seen, doc.width, doc.height), depth: 0 });
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  /** Draw into this part of a target from now on. */
  aim(target, region) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    // the one for tiles is shared: it holds the tile that was drawn last
    if (target.fbo === this.tileFbo) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0); }
    gl.viewport(0, 0, target.w, target.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(region.x, region.y, region.w, region.h);
  }

  nodes(target, nodes, c) {
    for (const { layer, nodes: inside } of nodes) {
      const stroke = c.stroke?.layerId === layer.id ? c.stroke : null;
      if (!layer.visible || layer.opacity <= 0) { continue; }
      if (layer.kind === 'adjust') { this.adjust(target, layer, c, stroke); continue; }
      if (layer.kind !== 'group') {
        if (layer.under.size) { this.quads(target, { ...layer, mask: null, blend: 'normal' }, c, { tiles: layer.under }); }
        this.quads(target, layer, c, { tiles: layer.tiles, stroke });
        continue;
      }
      if (!inside.length) { continue; }
      if (isOpen(layer) && !stroke) { this.nodes(target, inside, c); continue; }
      const own = this.beside(target, `group${c.depth}`), gl = this.gl, through = layer.blend === 'through';
      if (through) { this.copy(target, own, c.region); } else { this.aim(own, c.region); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      this.nodes(own, inside, { ...c, depth: c.depth + 1 });
      this.quads(target, layer, c, { picture: own.tex, stroke, program: through ? 'through' : null });
    }
  }

  adjust(target, layer, c, stroke) {
    const { kind, values } = numbersOf(layer.adjust);
    this.quads(target, layer, c, { picture: this.nothing, stroke, program: 'adjust', ready: at => {
      this.gl.uniform1i(at.uAdjust, kind);
      this.gl.uniform3f(at.uValues, ...values);
      this.bind(glsl.UNITS.uTable, kind === 1 ? this.tableTexture(layer.adjust) : this.nothing);
    } });
  }

  tableTexture(adjust) {
    let tex = this.tables.get(adjust);
    if (!tex) {
      const gl = this.gl;
      tex = this.texture2d(256, 1, gl.RGBA8, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, tableOf(adjust));
      this.tables.set(adjust, tex);
    }
    return tex;
  }

  /** The texture of a mask at a tile, or null while it is packed. */
  maskAt(mask, key, mips) {
    const s = mask?.tiles.get(key);
    return s ? this.textureOf(s, mips) : !mask || mask.rest ? this.white : this.black;
  }

  /** Draws one layer tile by tile: its tiles, or a finished picture of the size of the target (a group; what an adjustment works on is in the target already). */
  quads(target, layer, c, { tiles = null, picture = null, stroke = null, program: name = null, ready = null }) {
    const gl = this.gl, { doc, view, region } = c, mips = view.z < 1, mask = layer.mask?.on ? layer.mask : null;
    const list = [], paints = stroke && !stroke.onMask && !stroke.erase;
    for (const key of c.keys) {
      const s = tiles?.get(key), cover = stroke ? (stroke.all ? this.white : stroke.masks.get(key)) : null;
      const here = picture || (s && !s.isEmpty);
      if (!here && !(cover && paints)) { continue; }
      const keepsMoving = stroke?.keepSheet, choose = cover && stroke.selection ? this.maskAt(stroke.selection, key, mips) : this.white;
      if (mask && !stroke && mask.tiles.get(key)?.solid === 0) { continue; }
      const tex = picture || (here ? this.textureOf(s, mips) : this.nothing), keep = keepsMoving ? this.white : this.maskAt(mask, key, mips);
      if (!tex || !keep || !choose) { continue; }
      if (cover?.tex && mips && cover.dirty) { this.bind(1, cover.tex); gl.generateMipmap(gl.TEXTURE_2D); cover.dirty = false; }
      list.push([key, tex, keep, cover ? cover.tex || cover : null, choose]);
    }
    if (!list.length) { return; }
    const mixes = !name && layer.blend !== 'normal' && layer.blend !== 'through';
    // what is below, to read from while drawing over it
    const reads = mixes || name === 'adjust' || name === 'through';
    if (reads) {
      const back = this.beside(target, 'back');
      this.aim(target, region);
      this.bind(2, back.tex);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, region.x, region.y, region.x, region.y, region.w, region.h);
      gl.disable(gl.BLEND);
    } else {
      this.aim(target, region);
      if (name === 'kept') { gl.disable(gl.BLEND); } else { gl.enable(gl.BLEND); }
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    const { program, at } = this.programs[(name || (mixes ? 'blend' : 'normal')) + (stroke ? '+' : '')];
    gl.bindVertexArray(this.vao);
    gl.useProgram(program);
    gl.uniform3f(at.uView, view.z, view.x, view.y);
    gl.uniform2f(at.uTarget, target.w, target.h);
    gl.uniform1f(at.uOpacity, layer.opacity);
    gl.uniform1i(at.uSource, picture ? 1 : 0);
    if (mixes) { gl.uniform1i(at.uMode, modeIndex(layer.blend)); }
    if (stroke) { this.dip(at, stroke); }
    ready?.(at);
    for (const [key, tex, keep, cover, choose] of list) {
      const t = tileRect(key, doc.width, doc.height);
      gl.uniform4f(at.uTile, t.x, t.y, t.w, t.h);
      if (stroke) {
        gl.uniform1i(at.uStroke, cover ? (stroke.onMask ? 3 : stroke.erase ? 2 : 1) : 0);
        this.bind(1, cover || this.black);
        this.bind(4, choose);
      }
      this.bind(3, keep);
      this.bind(0, tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
  }

  /** The paint of a stroke for the program in use. */
  dip(at, stroke) {
    const gl = this.gl, { paint } = stroke, kinds = { colour: 0, linear: 1, radial: 2, sheet: 3 };
    gl.uniform1i(at.uPaint, kinds[paint.kind]);
    gl.uniform4f(at.uA, ...(paint.a || NONE));
    gl.uniform4f(at.uB, ...(paint.b || NONE));
    gl.uniform4f(at.uLine, ...(paint.line || NONE));
    gl.uniform1f(at.uAmount, stroke.opacity);
    gl.uniform1f(at.uValue, stroke.value);
    gl.uniform1i(at.uMost, paint.most || 6);
    gl.uniform1i(at.uCrisp, paint.crisp ? 1 : 0);
    // row by row in matrix.js, column by column here
    const [a, b, c, d, e, f, g, h, i] = paint.warp || IDENTITY;
    gl.uniformMatrix3fv(at.uWarp, false, [a, d, g, b, e, h, c, f, i]);
    gl.uniform1i(at.uKeepMoves, stroke.keepSheet ? 1 : 0);
    gl.uniform1f(at.uKeepRest, stroke.keepRest / 255);
    const sheet = paint.sheet || this.noSheet, keep = stroke.keepSheet || this.noSheet, size = paint.sheet || keep;
    gl.uniform2i(at.uSize, size.width, size.height);
    this.bind(5, sheet.tex, gl.TEXTURE_2D_ARRAY);
    this.bind(6, sheet.index);
    this.bind(7, keep.tex, gl.TEXTURE_2D_ARRAY);
    this.bind(8, keep.index);
  }

  /** A mask or a selection as a grey picture. */
  maskPicture(target, doc, mask, view, stroke = null) {
    const gl = this.gl, region = { x: 0, y: 0, w: target.w, h: target.h };
    this.aim(target, region);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const seen = { x: -view.x / view.z, y: -view.y / view.z, w: target.w / view.z, h: target.h / view.z };
    const keys = tilesIn(seen, doc.width, doc.height);
    this.quads(target, { mask: { ...mask, on: true }, opacity: 1, blend: 'normal' }, { doc, view, region, keys }, { picture: this.nothing, stroke, program: 'kept' });
    gl.disable(gl.SCISSOR_TEST);
  }

  /** Copies a part of one target to the same place of another one of the same size. */
  copy(from, to, region) {
    const gl = this.gl, r = intersect(outward(region), { x: 0, y: 0, w: to.w, h: to.h });
    if (!r) { return; }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(r.x, r.y, r.x + r.w, r.y + r.h, r.x, r.y, r.x + r.w, r.y + r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  /** Lays a target over another one of the same size. */
  over(from, to, region) {
    const gl = this.gl, r = intersect(outward(region), { x: 0, y: 0, w: to.w, h: to.h });
    if (!r) { return; }
    const { program, at } = this.programs.normal;
    this.aim(to, r);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.useProgram(program);
    gl.uniform3f(at.uView, 1, 0, 0);
    gl.uniform2f(at.uTarget, to.w, to.h);
    gl.uniform4f(at.uTile, 0, 0, to.w, to.h);
    gl.uniform1f(at.uOpacity, 1);
    gl.uniform1i(at.uSource, 1);
    this.bind(3, this.white);
    this.bind(0, from.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  /** The picture onto the canvas. look: { desk, light, dark } as [r, g, b] from 0 to 1, ratio = screen pixels per CSS pixel.
      ants: { target, time }: the selection (maskPicture) with the line around it, which runs with the time. */
  present(target, doc, view, look, ants = null) {
    const gl = this.gl, { program, at } = this.programs.screen;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, target.w, target.h);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.useProgram(program);
    gl.uniform2f(at.uTarget, target.w, target.h);
    gl.uniform2f(at.uPicture, doc.width, doc.height);
    gl.uniform3f(at.uView, view.z, view.x, view.y);
    gl.uniform3f(at.uDesk, ...look.desk);
    gl.uniform3f(at.uLight, ...look.light);
    gl.uniform3f(at.uDark, ...look.dark);
    gl.uniform1f(at.uRatio, look.ratio);
    gl.uniform1f(at.uTime, ants ? ants.time : -1);
    this.bind(10, ants ? ants.target.tex : this.black);
    this.bind(0, target.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- strokes -----------------------------------------------------------------------------------------------------------

  /** Something that is being drawn onto a layer: how much every pixel is covered is in one mask per tile (the brush), or everything is (all: a gradient, moved pixels).
      paint: { kind: 'colour', a } | { kind: 'linear' | 'radial', a, b, line: [x0, y0, x1, y1] } | { kind: 'sheet', sheet, warp, most, crisp } with colours [r, g, b, alpha] from 0 to 1, warp
      = the matrix from the picture to the sheet (most, crisp: shaders.js).  onMask: it changes the mask to `value` instead.  keepSheet: the mask moves with the pixels. */
  stroke({ layerId, onMask = false, value = 1, erase = false, colour = [0, 0, 0], paint = null, opacity = 1, hardness = 1, selection = null, all = false, keepSheet = null, keepRest = 255 }) {
    return { layerId, onMask, value, erase, paint: paint || { kind: 'colour', a: [...colour, 1] }, opacity, hardness, selection, all, keepSheet, keepRest, masks: new Map(), bounds: null };
  }

  /** Finished tiles of one channel as what the stroke covers (the bucket). */
  coverWith(stroke, doc, tiles) {
    for (const [key, s] of tiles) {
      if (s.isEmpty) { continue; }
      const tex = this.textureOf(s, false), t = tileRect(key, doc.width, doc.height);
      if (tex) { stroke.masks.set(key, { tex, dirty: s.solid === null, shared: true }); stroke.bounds = union(stroke.bounds, t); }
    }
  }

  /** Draws pieces (stroke.js) into the masks and says which part of the picture they touch. */
  drawPieces(stroke, doc, pieces) {
    const gl = this.gl, perTile = new Map();
    let touched = null;
    for (const p of pieces) {
      const b = intersect(boundsOf(p), { x: 0, y: 0, w: doc.width, h: doc.height });
      if (!b) { continue; }
      touched = union(touched, b);
      for (const key of tilesIn(b, doc.width, doc.height)) {
        if (!perTile.has(key)) { perTile.set(key, []); }
        perTile.get(key).push(p.x0, p.y0, p.r0, p.x1, p.y1, p.r1);
      }
    }
    if (!touched) { return null; }
    stroke.bounds = union(stroke.bounds, touched);
    const { program, at } = this.programs.piece;
    gl.bindVertexArray(this.pieces);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...perTile.values()].flat()), gl.STREAM_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    gl.useProgram(program);
    gl.uniform1f(at.uHard, stroke.hardness);
    let offset = 0;
    for (const [key, list] of perTile) {
      const t = tileRect(key, doc.width, doc.height);
      let mask = stroke.masks.get(key);
      if (!mask) {
        mask = { tex: this.texture2d(t.w, t.h, gl.R8, levels(t.w, t.h)), dirty: true };
        stroke.masks.set(key, mask);
        this.into(mask.tex, t.w, t.h);
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else { this.into(mask.tex, t.w, t.h); }
      gl.viewport(0, 0, t.w, t.h);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform4f(at.uTile, t.x, t.y, t.w, t.h);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, offset);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, offset + 12);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.length / 6);
      offset += list.length * 4;
      mask.dirty = true;
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    return touched;
  }

  /** Draws pieces that the next frame takes back: the end of a stroke up to the pointer. */
  drawTail(stroke, doc, pieces) {
    const gl = this.gl, { bounds } = stroke;
    const area = pieces.map(boundsOf).reduce(union, null), box = area && intersect(area, { x: 0, y: 0, w: doc.width, h: doc.height });
    if (!box) { return null; }
    const kept = tilesIn(box, doc.width, doc.height).map((key, i) => {
      const t = tileRect(key, doc.width, doc.height), mask = stroke.masks.get(key);
      if (!mask) { return { key }; }
      const x = Math.max(0, Math.floor(box.x) - t.x), y = Math.max(0, Math.floor(box.y) - t.y), w = Math.min(t.w, Math.ceil(box.x + box.w) - t.x) - x, h = Math.min(t.h, Math.ceil(box.y + box.h) - t.y) - y;
      if (w <= 0 || h <= 0) { return null; }
      const { tex } = this.target(`tail${i}`, TILE, TILE, gl.R8);
      this.into(mask.tex, t.w, t.h);
      this.bind(0, tex);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x, y, w, h);
      return { key, mask, tex, t, x, y, w, h };
    }).filter(Boolean);
    const touched = this.drawPieces(stroke, doc, pieces);
    stroke.bounds = bounds;
    stroke.tail = { kept, touched };
    return touched;
  }

  /** What was there before drawTail(). Gives the part of the picture that changes with it. */
  dropTail(stroke) {
    const gl = this.gl, { tail } = stroke;
    if (!tail) { return null; }
    stroke.tail = null;
    for (const { key, mask, tex, x, y, w, h } of tail.kept) {
      if (!mask) { const made = stroke.masks.get(key); if (made) { gl.deleteTexture(made.tex); stroke.masks.delete(key); } continue; }
      this.into(tex, TILE, TILE);
      this.bind(0, mask.tex);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, y, 0, 0, w, h);
      mask.dirty = true;
    }
    return tail.touched;
  }

  endStroke(stroke) {
    for (const { tex, shared } of stroke.masks.values()) { if (!shared) { this.gl.deleteTexture(tex); } }
    stroke.masks.clear();
    this.dropSheet(stroke.paint.sheet);
    this.dropSheet(stroke.keepSheet);
  }

  /** The stroke becomes part of the layer: a Map of new snapshots, those of its mask when it was drawn there. Their pixels are read later.
      rect: only the tiles it touches (for strokes that cover everything). */
  bake(stroke, doc, layer, rect = null) {
    const all = stroke.all ? tilesIn(rect || stroke.selection?.bounds || { x: 0, y: 0, w: doc.width, h: doc.height }, doc.width, doc.height) : [...stroke.masks.keys()];
    const chosen = all.filter(key => !stroke.selection || (stroke.selection.tiles.get(key) && !stroke.selection.tiles.get(key).isEmpty));
    if (stroke.onMask) {
      const { mask } = layer;
      return this.newTiles(doc, chosen, (target, view) => this.maskPicture(target, doc, mask, view, stroke), { before: key => mask.tiles.get(key) || restOf(mask), channels: 1 });
    }
    const plain = { ...layer, kind: 'pixels', visible: true, opacity: 1, blend: 'normal', mask: null, under: NO_TILES, parent: null };
    const keys = chosen.filter(key => !stroke.erase || layer.tiles.has(key));
    return this.newTiles(doc, keys, (target, view) => this.compose(target, doc, [plain], view, { stroke: { ...stroke, keepSheet: null } }), { before: key => layer.tiles.get(key) });
  }

  /** The mask of a layer after it moved with its pixels. */
  bakeKeep(stroke, doc, layer) {
    return this.newTiles(doc, allTiles(doc.width, doc.height), (target, view) => this.maskPicture(target, doc, layer.mask, view, { ...stroke, onMask: false }), { before: key => layer.mask.tiles.get(key) || restOf(layer.mask), channels: 1 });
  }

  /** Some layers as one, tile by tile. */
  flat(doc, layers, keys, before) {
    return this.newTiles(doc, keys, (target, view) => this.compose(target, doc, layers, view), { before });
  }

  /** New snapshots: draw(target, view, rect) fills them, their bytes follow later. before(key): what to fall back to when the graphics card loses them.
      read: false = only to look at (they never reach a document that stays). */
  newTiles(doc, keys, draw, { before = null, channels = 4, read = true } = {}) {
    const gl = this.gl, out = new Map(), one = channels === 1;
    for (const key of keys) {
      const t = tileRect(key, doc.width, doc.height);
      const tex = this.texture2d(t.w, t.h, one ? gl.R8 : gl.RGBA8, levels(t.w, t.h));
      draw(this.into(tex, t.w, t.h), { z: 1, x: -t.x, y: -t.y }, t);
      const snapshot = new Snapshot(t.w, t.h, channels);
      snapshot.fallback = before?.(key) || null;
      this.into(tex, t.w, t.h);
      const settle = bytes => {
        if (bytes) { snapshot.settle(one ? firstOfFour(bytes) : bytes); return; }
        const old = snapshot.fallback;
        snapshot.pending = null; snapshot.fallback = null;
        if (old) { snapshot.solid = old.solid; snapshot.raw = old.raw; snapshot.packed = old.packed; } else { snapshot.solid = 0; }
      };
      snapshot.pending = read ? this.readLater(t.w, t.h, settle) : { finish() { settle(null); } };
      this.keep(snapshot, tex, Math.ceil(t.w * t.h * channels * 4 / 3), false);
      out.set(key, snapshot);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.flush();
    return out;
  }

  // ---- pixels for others --------------------------------------------------------------------------------------------------

  /** The finished picture tile by tile, full size: each(rect, bytes) in the order of the tiles. box: only the tiles of this part. */
  async tiles(doc, each, layers = doc.layers, box = null) {
    for (const key of box ? tilesIn(box, doc.width, doc.height) : allTiles(doc.width, doc.height)) {
      const t = tileRect(key, doc.width, doc.height);
      const bytes = await new Promise(done => {
        const target = this.target('export', TILE, TILE);
        this.compose(target, doc, layers, { z: 1, x: -t.x, y: -t.y });
        this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.fbo);
        this.readLater(t.w, t.h, done);
      });
      if (!bytes) { throw new Error('lost'); }
      await each(t, bytes);
    }
  }

  /** A small picture of some layers (or of a mask): { width, height, bytes }, or null when the graphics card lost its memory meanwhile. */
  small(doc, layers, most, mask = null) {
    const z = Math.min(1, most / Math.max(doc.width, doc.height));
    const width = Math.max(1, Math.round(doc.width * z)), height = Math.max(1, Math.round(doc.height * z));
    return new Promise(done => {
      const target = this.target('small', width, height);
      if (mask) { this.maskPicture(target, doc, mask, { z, x: 0, y: 0 }); } else { this.compose(target, doc, layers, { z, x: 0, y: 0 }); }
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.fbo);
      this.readLater(width, height, bytes => done(bytes && { width, height, bytes }));
    });
  }

  /** One pixel of the finished picture as [r, g, b, a], colours times alpha. */
  pixel(doc, x, y, layers = doc.layers) {
    const gl = this.gl, target = this.target('pixel', 1, 1), out = new Uint8Array(4);
    this.compose(target, doc, layers, { z: 1, x: -Math.floor(x), y: -Math.floor(y) });
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
}

/** A group that changes nothing about its layers: they are drawn as if there were no group. */
export const isOpen = group => group.blend === 'through' && group.opacity === 1 && !group.mask?.on;

const restOf = mask => Snapshot.solid(1, 1, mask.rest, 1);
const NONE = [0, 0, 0, 0];
const NO_TILES = new Map();
const firstOfFour = bytes => { const out = new Uint8Array(bytes.length >> 2); for (let i = 0; i < out.length; i++) { out[i] = bytes[i * 4]; } return out; };
const levels = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;
