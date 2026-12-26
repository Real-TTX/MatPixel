/* 3 x 3 matrices for moving, scaling, turning and pulling the corners: [a, b, c, d, e, f, g, h, i], row by row; a point (x, y) goes to
   ((a x + b y + c) / w, (d x + e y + f) / w) with w = g x + h y + i. Pure. */
export const IDENTITY = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);

export const move = (x, y) => [1, 0, x, 0, 1, y, 0, 0, 1];
export const scale = (x, y = x) => [x, 0, 0, 0, y, 0, 0, 0, 1];
export function rotate(angle) {
  // the quarter turns exactly: no half pixels when somebody turns by 90 degrees
  const quarter = angle / (Math.PI / 2), whole = Math.abs(quarter - Math.round(quarter)) < 1e-9 ? ((Math.round(quarter) % 4) + 4) % 4 : -1;
  const cos = whole >= 0 ? [1, 0, -1, 0][whole] : Math.cos(angle), sin = whole >= 0 ? [0, 1, 0, -1][whole] : Math.sin(angle);
  return [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
}

/** The product: first b, then a, then the others before it: multiply(last, …, first). */
export function multiply(a, b, ...more) {
  if (more.length) { return multiply(a, multiply(b, ...more)); }
  const out = new Array(9);
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) { out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; } }
  return out;
}

/** Around a point instead of the corner of the picture. */
export const around = (m, x, y) => multiply(move(x, y), m, move(-x, -y));

/** The way back, or null when there is none (everything on one line). */
export function inverse(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) { return null; }
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det);
}

export function apply(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
}

/** Straight lines stay parallel: no corner was pulled. */
export const isAffine = m => Math.abs(m[6]) < 1e-12 && Math.abs(m[7]) < 1e-12;
/** Only moved, and by whole pixels. */
export const isShift = m => isAffine(m) && m[0] === 1 && m[4] === 1 && m[1] === 0 && m[3] === 0 && Number.isInteger(m[2]) && Number.isInteger(m[5]);
export const isSame = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

/** The corners of a rectangle after the matrix: top left, top right, bottom right, bottom left. */
export const corners = (r, m = IDENTITY) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) => apply(m, x, y));

/** The matrix that takes a rectangle to four corners (in the order of corners()), or null when they make no proper four-sided shape. */
export function fromCorners(r, p) {
  // a proper shape goes around in one direction
  const turn = p.map((a, i) => { const b = p[(i + 1) % 4], c = p[(i + 2) % 4]; return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)); });
  if (!turn[0] || turn.some(t => t !== turn[0])) { return null; }
  const dx1 = p[1].x - p[2].x, dx2 = p[3].x - p[2].x, dx3 = p[0].x - p[1].x + p[2].x - p[3].x;
  const dy1 = p[1].y - p[2].y, dy2 = p[3].y - p[2].y, dy3 = p[0].y - p[1].y + p[2].y - p[3].y;
  const det = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  const square = [p[1].x - p[0].x + g * p[1].x, p[3].x - p[0].x + h * p[3].x, p[0].x, p[1].y - p[0].y + g * p[1].y, p[3].y - p[0].y + h * p[3].y, p[0].y, g, h, 1];
  return multiply(square, scale(1 / r.w, 1 / r.h), move(-r.x, -r.y));
}

/** The upright rectangle around some points. */
export function around4(points) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
