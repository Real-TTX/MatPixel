/* Every tool by its name. A tool is an object with some of these; e is the event of the pointer, p a point of the picture ({ x, y, pressure? }):
   down(e, p) → false when nothing begins   move(e, points) → false when it stops   up(e)   cancel()   hover(e, p)   leave()   double(e, p)
   cursor(e, p)   the shape of the pointer: 'cross', 'move', 'text', 'turn', '…-resize'     paint(overlay)   draws above the picture
   ring           shows the size of the brush       picks   Alt takes a colour */
import { brush, clone, eraser } from './paint.js';
import { crop } from './crop.js';
import { fill, gradient } from './fill.js';
import { mover } from './move.js';
import { select } from './select.js';
import { shape } from './shape.js';
import { text } from './text.js';

/** parts: { redraw(), overlay, stage } */
export const makeTools = (app, state, parts) => ({
  move: mover(app, state, parts), select: select(app, state, parts), crop: crop(app, state, parts), brush: brush(app, state), eraser: eraser(app, state), clone: clone(app, state, parts),
  fill: fill(app), gradient: gradient(app, state, parts), text: text(app, state, parts), shape: shape(app, state, parts), pipette: {}, hand: {}
});
