/* Where the picture is in the window: { z, x, y } - z is the number of screen pixels per pixel of the picture, x and y the place of its top left corner in screen
   pixels. Screen pixels are real ones (devicePixelRatio is already in them). Pure, no DOM. */

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 64;
/** The steps of the zoom buttons and keys. */
export const STEPS = [0.01, 0.02, 0.03, 0.05, 0.08, 0.12, 0.17, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

const clampZoom = z => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
/** The corner sits on a whole screen pixel: at 100 % every pixel of the picture is exactly one of the screen. */
const settle = v => ({ z: v.z, x: Math.round(v.x), y: Math.round(v.y) });

export const toPicture = (view, sx, sy) => ({ x: (sx - view.x) / view.z, y: (sy - view.y) / view.z });
export const toScreen = (view, x, y) => ({ x: x * view.z + view.x, y: y * view.z + view.y });

/** The whole picture in the middle of the free part of the window ({ x, y, w, h }), never larger than 100 %. */
export function fit(width, height, free) {
  const z = clampZoom(Math.min(free.w / width, free.h / height, 1));
  return settle({ z, x: free.x + (free.w - width * z) / 2, y: free.y + (free.h - height * z) / 2 });
}

/** Another zoom, the point under (sx, sy) stays where it is. */
export function zoomAt(view, z, sx, sy) {
  const to = clampZoom(z), p = toPicture(view, sx, sy);
  return settle({ z: to, x: sx - p.x * to, y: sy - p.y * to });
}

export const panBy = (view, dx, dy) => settle({ z: view.z, x: view.x + dx, y: view.y + dy });

export function nextStep(z, direction) {
  return direction > 0 ? STEPS.find(s => s > z * 1.001) ?? MAX_ZOOM : STEPS.findLast(s => s < z * 0.999) ?? MIN_ZOOM;
}

/** Some of the picture stays in the free part of the window. */
export function keepInSight(view, width, height, free, margin = 80) {
  const w = width * view.z, h = height * view.z;
  const mx = Math.min(margin, w), my = Math.min(margin, h);
  return settle({ z: view.z, x: Math.max(free.x + mx - w, Math.min(free.x + free.w - mx, view.x)), y: Math.max(free.y + my - h, Math.min(free.y + free.h - my, view.y)) });
}
