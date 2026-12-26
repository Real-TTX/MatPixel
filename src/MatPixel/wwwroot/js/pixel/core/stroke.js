/* A stroke: the points of a pointer become short pieces with a round end on both sides ({ x0, y0, r0, x1, y1, r1 } in pixels of the picture). The graphics card
   draws each piece as the distance to its middle line, so a stroke has no beads, whatever the spacing of the points. Pure, no DOM. */

const PIECES = 24;

export class Stroke {
  /** @param size the width in pixels  @param pressure true when the pressure of the pen makes it thinner */
  constructor({ size, pressure = false }) {
    this.radius = Math.max(0.5, size / 2);
    this.pressure = pressure;
    this.last = null;   // the last point the pointer sent
    this.at = null;     // how far the stroke is drawn
    this.empty = true;
  }

  point({ x, y, pressure = 1 }) {
    return { x, y, r: this.pressure ? Math.max(0.5, this.radius * Math.max(0.02, Math.min(1, pressure))) : this.radius };
  }

  /** New points of the pointer → the pieces to draw. The line runs smoothly through the middles between the points. */
  add(points) {
    const out = [];
    for (const raw of points) {
      const p = this.point(raw);
      if (!this.last) {
        this.last = this.at = p;
        out.push(piece(p, p));
        this.empty = false;
        continue;
      }
      if (Math.hypot(p.x - this.last.x, p.y - this.last.y) < 0.25 && Math.abs(p.r - this.last.r) < 0.25) { continue; }
      // the hand turned back: the line goes out to the point where it turned, a curve would cut that corner off
      if ((this.last.x - this.at.x) * (p.x - this.last.x) + (this.last.y - this.at.y) * (p.y - this.last.y) < 0) {
        out.push(piece(this.at, this.last));
        this.at = this.last;
      }
      const middle = { x: (p.x + this.last.x) / 2, y: (p.y + this.last.y) / 2, r: (p.r + this.last.r) / 2 };
      this.curve(this.last, middle, out);
      this.last = p;
    }
    return out;
  }

  /** From where the smooth line ends to the last point: seen while the hand moves, and drawn over again with the next point. */
  rest() { return !this.last || (this.at.x === this.last.x && this.at.y === this.last.y) ? [] : [piece(this.at, this.last)]; }

  /** The rest up to the last point, for good. */
  end() {
    const out = this.rest();
    this.at = this.last;
    return out;
  }

  curve(control, to, out) {
    const from = this.at;
    const n = Math.max(1, Math.min(PIECES, Math.ceil(Math.sqrt(bend(from, control, to) / 0.5))));
    let a = from;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const mix = k => u * u * from[k] + 2 * u * t * control[k] + t * t * to[k];
      const b = i === n ? to : { x: mix('x'), y: mix('y'), r: mix('r') };
      out.push(piece(a, b));
      a = b;
    }
    this.at = to;
  }
}

/** How far a curve is from a straight line, in pixels: it decides how many pieces the curve needs. */
function bend(from, control, to) {
  const ax = control.x - from.x, ay = control.y - from.y, bx = to.x - control.x, by = to.y - control.y;
  const chord = Math.hypot(to.x - from.x, to.y - from.y);
  return chord < 0.01 ? 0 : Math.abs(ax * by - ay * bx) / chord;
}

const piece = (a, b) => ({ x0: a.x, y0: a.y, r0: a.r, x1: b.x, y1: b.y, r1: b.r });

/** The pixels a piece can touch. */
export function boundsOf(p) {
  const r = Math.max(p.r0, p.r1) + 1.5;
  const x = Math.min(p.x0, p.x1) - r, y = Math.min(p.y0, p.y1) - r;
  return { x, y, w: Math.max(p.x0, p.x1) + r - x, h: Math.max(p.y0, p.y1) + r - y };
}

/** How much a pixel is covered at a distance from the middle line: the same as in gpu.js, for the tests. */
export function coverage(distance, radius, hardness) {
  const soft = Math.max(1, radius * (1 - hardness));
  const t = Math.max(0, Math.min(1, (radius + 0.5 - distance) / soft));
  return soft > 1 ? t * t * (3 - 2 * t) : t;
}
