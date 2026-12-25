/* The graphics card (WebGL2): keeps textures of snapshots, draws layers with their blend modes, draws strokes and bakes them into new snapshots.
   Everything off screen has its top row first, like the bytes of a snapshot; only present() turns it over for the canvas. Colours are times alpha. */
import { Snapshot } from './snapshot.js';
import { allTiles, intersect, outward, tileRect, tilesIn, TILE, union } from './tiles.js';
import { BLEND_GLSL, modeIndex } from './blend.js';
import { boundsOf } from './stroke.js';

const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n';

// a rectangle of the picture (uTile) in a target, through a view
const TILE_VS = `${HEAD}uniform vec4 uTile;uniform vec3 uView;uniform vec2 uTarget;out vec2 vUv;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);vUv=c;vec2 p=(uTile.xy+c*uTile.zw)*uView.x+uView.yz;gl_Position=vec4(p/uTarget*2.-1.,0.,1.);}`;

// below 100 % the mip levels, above it crisp pixels with a soft edge of one screen pixel
const SAMPLE = `uniform vec4 uTile;uniform vec3 uView;in vec2 vUv;out vec4 o;
vec4 at(sampler2D s){if(uView.x<1.)return texture(s,vUv,-.35);
vec2 p=vUv*uTile.zw,i=floor(p-.5)+.5,f=clamp((p-i-.5)*uView.x+.5,0.,1.);return textureLod(s,(i+f)/uTile.zw,0.);}
uniform sampler2D uTex,uMask;uniform int uStroke;uniform vec4 uColour;uniform float uOpacity;
vec4 layer(){vec4 c=at(uTex);
if(uStroke>0){float m=at(uMask).r*uColour.a;c=uStroke==1?vec4(uColour.rgb*m,m)+c*(1.-m):c*(1.-m);}return c*uOpacity;}`;

const NORMAL_FS = `${HEAD}${SAMPLE}void main(){o=layer();}`;

const BLEND_FS = `${HEAD}${SAMPLE}uniform sampler2D uBack;uniform int uMode;${BLEND_GLSL}
void main(){vec4 s=layer(),b=texelFetch(uBack,ivec2(gl_FragCoord.xy),0);
vec3 cs=s.a>0.?s.rgb/s.a:vec3(0),cb=b.a>0.?b.rgb/b.a:vec3(0);
o=vec4((1.-b.a)*s.rgb+b.a*s.a*blend(uMode,cb,cs)+(1.-s.a)*b.rgb,s.a+b.a-s.a*b.a);}`;

// one piece of a stroke: the distance to its middle line (stroke.js, coverage())
const PIECE_VS = `${HEAD}uniform vec4 uTile;layout(location=0)in vec3 aA;layout(location=1)in vec3 aB;out vec2 vP;flat out vec3 vA,vB;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);float r=max(aA.z,aB.z)+1.5;vP=mix(min(aA.xy,aB.xy)-r,max(aA.xy,aB.xy)+r,c);vA=aA;vB=aB;
gl_Position=vec4((vP-uTile.xy)/uTile.zw*2.-1.,0.,1.);}`;
const PIECE_FS = `${HEAD}uniform float uHard;in vec2 vP;flat in vec3 vA,vB;out vec4 o;
void main(){vec2 d=vB.xy-vA.xy;float q=dot(d,d),t=q>0.?clamp(dot(vP-vA.xy,d)/q,0.,1.):0.,r=mix(vA.z,vB.z,t);
float w=max(1.,r*(1.-uHard)),k=clamp((r+.5-length(vP-vA.xy-d*t))/w,0.,1.);o=vec4(w>1.?k*k*(3.-2.*k):k);}`;

const SCREEN_VS = `${HEAD}void main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}`;
// the desk, the shadow of the picture on it, the chequers behind transparent pixels, the picture
const SCREEN_FS = `${HEAD}uniform sampler2D uTex;uniform vec2 uTarget,uPicture;uniform vec3 uView,uDesk,uLight,uDark;uniform float uRatio;out vec4 o;
void main(){vec2 p=vec2(gl_FragCoord.x,uTarget.y-gl_FragCoord.y),lo=uView.yz,hi=lo+uPicture*uView.x;
if(all(greaterThan(p,lo))&&all(lessThan(p,hi))){vec4 c=texelFetch(uTex,ivec2(p),0);vec2 q=floor((p-lo)/(8.*uRatio));
o=vec4(c.rgb+(1.-c.a)*mix(uLight,uDark,mod(q.x+q.y,2.)),1.);return;}
vec2 far=max(max(lo-p,p-hi),0.);float d=length(far-vec2(0.,min(4.*uRatio,far.y)))/uRatio;o=vec4(uDesk*(1.-.22*exp(-d*d/200.)),1.);}`;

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
      normal: this.program(TILE_VS, NORMAL_FS), blend: this.program(TILE_VS, BLEND_FS),
      piece: this.program(PIECE_VS, PIECE_FS), screen: this.program(SCREEN_VS, SCREEN_FS)
    };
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
    this.nothing = this.texture2d(1, 1, gl.RGBA8, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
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
    if (at.uTex) { gl.uniform1i(at.uTex, 0); }
    if (at.uMask) { gl.uniform1i(at.uMask, 1); }
    if (at.uBack) { gl.uniform1i(at.uBack, 2); }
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

  bind(unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  /** A named picture to draw into; made again when its size changes. */
  target(name, w, h) {
    const gl = this.gl, old = this.targets[name];
    if (old && old.w === w && old.h === h) { return old; }
    if (old) { gl.deleteTexture(old.tex); gl.deleteFramebuffer(old.fbo); }
    const tex = this.texture2d(w, h, gl.RGBA8, 1), fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return (this.targets[name] = { tex, fbo, w, h, name });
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
      const plain = snapshot.solid !== null;
      const bytes = plain ? new Uint8Array(new Uint32Array([snapshot.solid]).buffer) : snapshot.raw;
      if (!bytes) { this.missing.add(snapshot); return null; }
      const w = plain ? 1 : snapshot.w, h = plain ? 1 : snapshot.h;
      const tex = this.texture2d(w, h, gl.RGBA8, plain ? 1 : levels(w, h));
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      entry = this.keep(snapshot, tex, Math.ceil(w * h * 4 * (plain ? 1 : 4 / 3)), plain);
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
      view: { z, x, y }; region: the part of the target to draw (default: all of it); clear: start from nothing; stroke: goes onto its layer. */
  compose(target, doc, layers, view, { region = null, clear = true, stroke = null } = {}) {
    const gl = this.gl;
    const full = { x: 0, y: 0, w: target.w, h: target.h };
    const r = region ? intersect(outward(region), full) : full;
    if (!r) { return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(r.x, r.y, r.w, r.h);
    if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const seen = { x: (r.x - view.x) / view.z, y: (r.y - view.y) / view.z, w: r.w / view.z, h: r.h / view.z };
    const keys = tilesIn(seen, doc.width, doc.height);
    for (const layer of layers) {
      if (layer.visible && layer.opacity > 0) { this.layer(target, doc, layer, view, keys, r, stroke && stroke.layerId === layer.id ? stroke : null); }
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  layer(target, doc, layer, view, keys, region, stroke) {
    const gl = this.gl;
    const mips = view.z < 1;
    const tiles = [];
    for (const key of keys) {
      const snapshot = layer.tiles.get(key), mask = stroke ? stroke.masks.get(key) : null;
      if (!mask && (!snapshot || snapshot.isEmpty)) { continue; }
      const tex = snapshot && !snapshot.isEmpty ? this.textureOf(snapshot, mips) : this.nothing;
      if (mask && mips && mask.dirty) { this.bind(1, mask.tex); gl.generateMipmap(gl.TEXTURE_2D); mask.dirty = false; }
      if (tex) { tiles.push([key, tex, mask]); }
    }
    if (!tiles.length) { return; }
    const mixes = layer.blend !== 'normal';
    const { program, at } = mixes ? this.programs.blend : this.programs.normal;
    if (mixes) {
      // what is below, to read from while drawing over it
      const back = this.target(`${target.name}-back`, target.name === 'tile' ? TILE : target.w, target.name === 'tile' ? TILE : target.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      this.bind(2, back.tex);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, region.x, region.y, region.x, region.y, region.w, region.h);
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindVertexArray(this.vao);
    gl.useProgram(program);
    gl.uniform3f(at.uView, view.z, view.x, view.y);
    gl.uniform2f(at.uTarget, target.w, target.h);
    gl.uniform1f(at.uOpacity, layer.opacity);
    if (mixes) { gl.uniform1i(at.uMode, modeIndex(layer.blend)); }
    if (stroke) { gl.uniform4f(at.uColour, ...stroke.colour, stroke.opacity); }
    for (const [key, tex, mask] of tiles) {
      const t = tileRect(key, doc.width, doc.height);
      gl.uniform4f(at.uTile, t.x, t.y, t.w, t.h);
      gl.uniform1i(at.uStroke, mask ? (stroke.erase ? 2 : 1) : 0);
      this.bind(1, mask ? mask.tex : this.nothing);
      this.bind(0, tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, to.w, to.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(r.x, r.y, r.w, r.h);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.useProgram(program);
    gl.uniform3f(at.uView, 1, 0, 0);
    gl.uniform2f(at.uTarget, to.w, to.h);
    gl.uniform4f(at.uTile, 0, 0, to.w, to.h);
    gl.uniform1f(at.uOpacity, 1);
    gl.uniform1i(at.uStroke, 0);
    this.bind(1, this.nothing);
    this.bind(0, from.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  /** The picture onto the canvas. look: { desk, light, dark } as [r, g, b] from 0 to 1, ratio = screen pixels per CSS pixel. */
  present(target, doc, view, look) {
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
    this.bind(0, target.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- strokes -----------------------------------------------------------------------------------------------------------

  /** A stroke that is being drawn: how much every pixel is covered, one mask per tile it touches. colour: [r, g, b] from 0 to 1. */
  stroke({ layerId, erase = false, colour = [0, 0, 0], opacity = 1, hardness = 1 }) {
    return { layerId, erase, colour, opacity, hardness, masks: new Map(), bounds: null };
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

  endStroke(stroke) {
    for (const { tex } of stroke.masks.values()) { this.gl.deleteTexture(tex); }
    stroke.masks.clear();
  }

  /** The stroke becomes part of the layer: a Map of new snapshots. Their pixels are read later. */
  bake(stroke, doc, layer) {
    const plain = { ...layer, visible: true, opacity: 1, blend: 'normal' };
    const keys = [...stroke.masks.keys()].filter(key => !stroke.erase || layer.tiles.has(key));
    return this.newTiles(doc, keys, target => (r => this.compose(target, doc, [plain], r, { stroke })), key => layer.tiles.get(key));
  }

  /** Two layers as one, tile by tile (the lower one keeps its place, its opacity is worked in). */
  merge(doc, lower, upper) {
    const keys = [...new Set([...lower.tiles.keys(), ...upper.tiles.keys()])];
    const layers = [{ ...lower, visible: true, blend: 'normal' }, upper];
    return this.newTiles(doc, keys, target => (r => this.compose(target, doc, layers, r)), key => lower.tiles.get(key));
  }

  newTiles(doc, keys, drawer, before) {
    const gl = this.gl, out = new Map();
    for (const key of keys) {
      const t = tileRect(key, doc.width, doc.height);
      const tex = this.texture2d(t.w, t.h, gl.RGBA8, levels(t.w, t.h));
      const target = this.into(tex, t.w, t.h);
      drawer(target)({ z: 1, x: -t.x, y: -t.y });
      const snapshot = new Snapshot(t.w, t.h);
      snapshot.fallback = before(key) || null;
      this.into(tex, t.w, t.h);
      snapshot.pending = this.readLater(t.w, t.h, bytes => {
        if (bytes) { snapshot.settle(bytes); return; }
        const old = snapshot.fallback;
        snapshot.pending = null; snapshot.fallback = null;
        if (old) { snapshot.solid = old.solid; snapshot.raw = old.raw; snapshot.packed = old.packed; } else { snapshot.solid = 0; }
      });
      this.keep(snapshot, tex, Math.ceil(t.w * t.h * 4 * 4 / 3), false);
      out.set(key, snapshot);
    }
    gl.flush();
    return out;
  }

  // ---- pixels for others --------------------------------------------------------------------------------------------------

  /** The finished picture tile by tile, full size: each(rect, bytes) in the order of the tiles. */
  async tiles(doc, each) {
    for (const key of allTiles(doc.width, doc.height)) {
      const t = tileRect(key, doc.width, doc.height);
      const bytes = await new Promise(done => {
        const target = this.target('export', TILE, TILE);
        this.compose(target, doc, doc.layers, { z: 1, x: -t.x, y: -t.y });
        this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.fbo);
        this.readLater(t.w, t.h, done);
      });
      if (!bytes) { throw new Error('lost'); }
      await each(t, bytes);
    }
  }

  /** A small picture of some layers: { width, height, bytes }, or null when the graphics card lost its memory meanwhile. */
  small(doc, layers, most) {
    const z = Math.min(1, most / Math.max(doc.width, doc.height));
    const width = Math.max(1, Math.round(doc.width * z)), height = Math.max(1, Math.round(doc.height * z));
    return new Promise(done => {
      const target = this.target('small', width, height);
      this.compose(target, doc, layers, { z, x: 0, y: 0 });
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.fbo);
      this.readLater(width, height, bytes => done(bytes && { width, height, bytes }));
    });
  }

  /** One pixel of the finished picture as [r, g, b, a], colours times alpha. */
  pixel(doc, x, y) {
    const gl = this.gl, target = this.target('pixel', 1, 1), out = new Uint8Array(4);
    this.compose(target, doc, doc.layers, { z: 1, x: -Math.floor(x), y: -Math.floor(y) });
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
}

const levels = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;
