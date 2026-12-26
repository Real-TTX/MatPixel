/* What the tools draw above the picture: the line of a selection that is being drawn, handles, the frame of the crop, guides. One plain canvas over the one with the picture; it
   takes no pointer. Everything is given in pixels of the picture and drawn in those of the screen, so lines and handles have the same size at every zoom. */
import { el } from './dom.js';
import { toScreen } from '../core/view.js';

export class Overlay {
  /** paint(o): draws what there is to see at the moment, with the functions below. */
  constructor(app, canvas, paint) {
    this.app = app;
    this.canvas = canvas;
    this.paint = paint;
    this.node = el('canvas.mp-overlay', { width: 1, height: 1, 'aria-hidden': 'true' });
    canvas.after(this.node);
    this.ctx = this.node.getContext('2d');
    this.raf = 0;
    this.used = false;
    app.on('view document tool session shown colour look', () => this.draw());
  }

  draw() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.frame(); }); }

  frame() {
    const { app, canvas, node, ctx } = this;
    if (node.width !== canvas.width || node.height !== canvas.height) { node.width = canvas.width; node.height = canvas.height; } else if (this.used) { ctx.clearRect(0, 0, node.width, node.height); }
    this.used = false;
    this.ratio = canvas.clientWidth ? canvas.width / canvas.clientWidth : 1;
    this.accent = getComputedStyle(node).getPropertyValue('--mat-app-accent').trim() || '#ff5470';
    if (app.doc && !app.engine.gpu.lost) { ctx.save(); this.paint(this); ctx.restore(); }
  }

  /** A point of the picture on the screen (in the pixels of the canvas). */
  at(p) { return toScreen(this.app.engine.view, p.x, p.y); }

  /** Everything after this is drawn in the pixels of the picture, moved by a matrix. */
  inPicture(m) {
    const { z, x, y } = this.app.engine.view;
    this.ctx.setTransform(z * m[0], z * m[3], z * m[1], z * m[4], z * m[2] + x, z * m[5] + y);
    this.used = true;
  }

  /** A line that is seen on every colour: light on dark. */
  stroke(path, { dash = false, colour = '#fff', width = 1.25 } = {}) {
    const { ctx, ratio } = this;
    this.used = true;
    ctx.lineWidth = (width + 1.5) * ratio; ctx.strokeStyle = 'rgb(0 0 0 / 45%)'; ctx.setLineDash([]);
    ctx.stroke(path);
    ctx.lineWidth = width * ratio; ctx.strokeStyle = colour;
    if (dash) { ctx.setLineDash([5 * ratio, 4 * ratio]); }
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  line(points, { close = false, ...look } = {}) {
    const path = new Path2D();
    points.map(p => this.at(p)).forEach((p, i) => { if (i) { path.lineTo(p.x, p.y); } else { path.moveTo(p.x, p.y); } });
    if (close) { path.closePath(); }
    this.stroke(path, look);
  }

  /** A handle: a white square or (round) circle with a coloured edge. */
  handle(p, { round = false, size = 9, fill = '#fff' } = {}) {
    const { ctx, ratio } = this, q = this.at(p), r = size * ratio / 2, path = new Path2D();
    this.used = true;
    if (round) { path.arc(q.x, q.y, r, 0, Math.PI * 2); } else { path.roundRect(q.x - r, q.y - r, r * 2, r * 2, 2 * ratio); }
    ctx.shadowColor = 'rgb(0 0 0 / 45%)'; ctx.shadowBlur = 3 * ratio;
    ctx.fillStyle = fill; ctx.fill(path);
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5 * ratio; ctx.strokeStyle = this.accent; ctx.stroke(path);
  }

  /** A small sign with numbers beside a point. */
  label(text, p) {
    const { ctx, ratio, node } = this, q = this.at(p), h = 22 * ratio;
    this.used = true;
    ctx.font = `600 ${12 * ratio}px ${getComputedStyle(node).fontFamily}`;
    const w = ctx.measureText(text).width + 14 * ratio, x = Math.min(node.width - w - 4, q.x + 16 * ratio), y = Math.min(node.height - h - 4, q.y + 18 * ratio);
    ctx.fillStyle = 'rgb(20 20 22 / 85%)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6 * ratio); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(text, x + 7 * ratio, y + h / 2 + ratio / 2);
  }

  /** Is a point of the canvas near one of the picture? */
  near(screen, p, by = 11) { const q = this.at(p); return Math.hypot(q.x - screen.x, q.y - screen.y) <= by * this.ratio; }
}
