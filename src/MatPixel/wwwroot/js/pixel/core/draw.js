/* Text and shapes → tiles. Both are described by numbers and a matrix (matrix.js) that says where their own coordinates lie in the picture, so they stay sharp however often they
   are moved, turned or made larger. The canvas of the browser draws them; the only thing here that is not plain arithmetic.
   text   { content, font, size, bold, italic, align, line, colour, matrix }: lines end where somebody pressed Enter. (0, 0) is the top of the first line; there the text starts,
          has its middle or ends, by `align`.
   shape  { form, w, h, radius, points, fill, stroke, width, matrix }: a form in the rectangle from (0, 0) to (w, h); a line and an arrow go from (0, 0) to (w, h).
          fill and stroke are colours or null; the line lies on the edge, half of it on each side. */
import { Snapshot } from './snapshot.js';
import { premultiply } from './codec.js';
import { IDENTITY, around4, corners, isAffine, multiply } from './matrix.js';
import { inflate, intersect, outward, tileRect, tilesIn, TILE } from './tiles.js';

export const FORMS = ['rect', 'ellipse', 'triangle', 'star', 'line', 'arrow'];
export const ALIGNS = ['left', 'center', 'right'];
export const isLine = form => form === 'line' || form === 'arrow';

const within = (v, start, least, most) => (Number.isFinite(v) ? Math.min(most, Math.max(least, v)) : start);
const colour = (c, other) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : other);
const matrixOf = m => (Array.isArray(m) && m.length === 9 && m.every(Number.isFinite) && isAffine(m) && Math.abs(m[0] * m[4] - m[1] * m[3]) > 1e-9 ? m.slice() : IDENTITY.slice());

/** A text with every value in its limits. */
export const cleanText = t => ({
  content: String(t?.content ?? '').replace(/\r\n?/g, '\n').slice(0, 5000),
  font: String(t?.font ?? 'Inter').replace(/["\\\n;{}]/g, '').slice(0, 80) || 'Inter',
  size: within(t?.size, 48, 1, 4000), bold: !!t?.bold, italic: !!t?.italic, align: ALIGNS.includes(t?.align) ? t.align : 'left',
  line: within(t?.line, 1.2, 0.5, 4), colour: colour(t?.colour, '#000000'), matrix: matrixOf(t?.matrix)
});

export function cleanShape(s) {
  const form = FORMS.includes(s?.form) ? s.form : 'rect', most = isLine(form) ? -40000 : 0.01;
  const out = {
    form, w: within(s?.w, 100, most, 40000), h: within(s?.h, 100, most, 40000), radius: within(s?.radius, 0, 0, 20000), points: Math.round(within(s?.points, 5, 3, 40)),
    fill: colour(s?.fill, null), stroke: colour(s?.stroke, null), width: within(s?.width, 6, 0.1, 2000), matrix: matrixOf(s?.matrix)
  };
  if (!out.fill && !out.stroke) { out.fill = '#000000'; }
  return out;
}

// ---- where it is ---------------------------------------------------------------------------------------------------------------------

/** A matrix as its scale along the two axes and the rest (turned, mirrored, moved); null when the axes are no longer at right angles. */
function split(m) {
  const x = Math.hypot(m[0], m[3]), y = Math.hypot(m[1], m[4]);
  if (!isAffine(m) || Math.abs(m[0] * m[1] + m[3] * m[4]) > 1e-6 * x * y) { return null; }
  return { x, y, rest: [m[0] / x, m[1] / y, m[2], m[3] / x, m[4] / y, m[5], 0, 0, 1] };
}

/** A text after a matrix. Made larger or smaller evenly it only gets another size. */
export function moveText(text, matrix) {
  const all = multiply(matrix, text.matrix), s = split(all);
  if (s && Math.abs(s.x / s.y - 1) < 1e-3 && text.size * s.x >= 1 && text.size * s.x <= 4000) { return { ...text, size: text.size * s.x, matrix: s.rest }; }
  return { ...text, matrix: all };
}

/** A shape after a matrix. Its line keeps its width: only the rectangle gets another size. */
export function moveShape(shape, matrix) {
  const all = multiply(matrix, shape.matrix), s = split(all);
  return s ? { ...shape, w: shape.w * s.x, h: shape.h * s.y, matrix: s.rest } : { ...shape, matrix: all };
}

// ---- text -------------------------------------------------------------------------------------------------------------------------------

let sheet = null;
const context = () => (sheet ??= new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true }));

export const fontOf = text => `${text.italic ? 'italic ' : ''}${text.bold ? 700 : 400} ${text.size}px "${text.font}", sans-serif`;

/** The lines of a text and the rectangle around them, in its own coordinates. */
export function layOut(text) {
  const ctx = context();
  ctx.font = fontOf(text);
  ctx.textAlign = 'left';
  const lines = text.content.split('\n').map(line => ({ line, w: ctx.measureText(line).width })), m = ctx.measureText('Hg'), height = text.size * text.line;
  const up = m.fontBoundingBoxAscent ?? text.size * 0.8, down = m.fontBoundingBoxDescent ?? text.size * 0.2, w = Math.max(1, ...lines.map(l => l.w));
  const x = text.align === 'center' ? -w / 2 : text.align === 'right' ? -w : 0;
  return {
    box: { x, y: 0, w, h: height * lines.length }, height, base: (height - up - down) / 2 + up,
    lines: lines.map(l => ({ text: l.line, x: text.align === 'center' ? -l.w / 2 : text.align === 'right' ? -l.w : 0 }))
  };
}

// ---- shapes -----------------------------------------------------------------------------------------------------------------------------

function pathOf(s) {
  const p = new Path2D(), { w, h } = s;
  if (s.form === 'rect') { const r = Math.min(s.radius, w / 2, h / 2); if (r > 0) { p.roundRect(0, 0, w, h, r); } else { p.rect(0, 0, w, h); } }
  if (s.form === 'ellipse') { p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); }
  if (s.form === 'triangle') { p.moveTo(w / 2, 0); p.lineTo(w, h); p.lineTo(0, h); p.closePath(); }
  if (s.form === 'star') {
    // the tips touch the rectangle on all four sides
    const n = s.points * 2, at = Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, r = i % 2 ? 0.45 : 1; return [Math.sin(a) * r, -Math.cos(a) * r]; });
    const xs = at.map(q => q[0]), ys = at.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), kx = w / (Math.max(...xs) - x0), ky = h / (Math.max(...ys) - y0);
    at.forEach(([x, y], i) => { if (i) { p.lineTo((x - x0) * kx, (y - y0) * ky); } else { p.moveTo((x - x0) * kx, (y - y0) * ky); } });
    p.closePath();
  }
  return p;
}

/** How long the head of an arrow is. */
const headOf = s => Math.min(s.width * 4, Math.hypot(s.w, s.h));

/** Draws a shape in its own coordinates: into a tile, or onto the canvas above the picture while somebody draws it. */
export function drawShape(ctx, s) {
  ctx.lineWidth = s.width;
  if (isLine(s.form)) {
    ctx.strokeStyle = ctx.fillStyle = s.stroke || s.fill;
    const length = Math.hypot(s.w, s.h) || 1, x = s.w / length, y = s.h / length, head = s.form === 'arrow' ? headOf(s) : 0;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s.w - x * head * 0.7, s.h - y * head * 0.7); ctx.stroke();
    if (head) {
      const wide = head * 0.45;
      ctx.beginPath(); ctx.moveTo(s.w, s.h); ctx.lineTo(s.w - x * head - y * wide, s.h - y * head + x * wide); ctx.lineTo(s.w - x * head + y * wide, s.h - y * head - x * wide); ctx.closePath(); ctx.fill();
    }
    return;
  }
  const path = pathOf(s);
  ctx.lineCap = 'butt'; ctx.lineJoin = s.form === 'rect' ? 'miter' : 'round';
  if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(path); }
  if (s.stroke) { ctx.strokeStyle = s.stroke; ctx.stroke(path); }
}

/** The rectangle somebody takes hold of, in the coordinates of the shape. */
export const boxOfShape = s => ({ x: Math.min(0, s.w), y: Math.min(0, s.h), w: Math.abs(s.w), h: Math.abs(s.h) });

// ---- tiles ---------------------------------------------------------------------------------------------------------------------------------

function tilesOf(box, matrix, width, height, draw) {
  const out = new Map(), area = intersect(outward(inflate(around4(corners(box, matrix)), 2)), { x: 0, y: 0, w: width, h: height });
  if (!area) { return out; }
  const ctx = context(), [a, b, c, d, e, f] = matrix;
  for (const key of tilesIn(area, width, height)) {
    const t = tileRect(key, width, height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.setTransform(a, d, b, e, c - t.x, f - t.y);
    draw(ctx);
    const s = Snapshot.from(t.w, t.h, premultiply(new Uint8Array(ctx.getImageData(0, 0, t.w, t.h).data.buffer)));
    if (!s.isEmpty) { out.set(key, s); }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}

let there = () => true;
/** The texts that were drawn while their font was still on its way, so with another one. */
export const drawnTooEarly = new WeakSet();
/** test(css): is this font at hand? The window knows; without one (the checks) every font is. */
export const askForFonts = test => { there = test; };

export function textTiles(text, width, height) {
  if (!text.content.trim()) { return new Map(); }
  if (!there(fontOf(text))) { drawnTooEarly.add(text); }
  const { box, height: line, base, lines } = layOut(text);
  // letters may reach out of their box: slanted ones, long tails
  return tilesOf(inflate(box, text.size * 0.6), text.matrix, width, height, ctx => {
    ctx.font = fontOf(text);
    ctx.fillStyle = text.colour;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    lines.forEach((l, i) => ctx.fillText(l.text, l.x, i * line + base));
  });
}

export function shapeTiles(shape, width, height) {
  const reach = (shape.stroke || isLine(shape.form) ? shape.width : 0) * (shape.form === 'arrow' ? 2.5 : shape.form === 'triangle' || shape.form === 'star' ? 1 : 0.75);
  return tilesOf(inflate(boxOfShape(shape), reach), shape.matrix, width, height, ctx => drawShape(ctx, shape));
}
