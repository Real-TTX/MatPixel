/* Small helpers for making elements. Texts only ever become text nodes, never markup; styles go through the CSSOM (the page forbids inline styles). */
const SVG = 'http://www.w3.org/2000/svg';

/** el('button.mp-btn', { title: 'x', onclick: fn, 'aria-label': 'x', hidden: true }, child, 'text', …) */
export function el(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (classes.length) { node.className = classes.join(' '); }
  if (name === 'button') { node.type = 'button'; }
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) { continue; }
    if (key.startsWith('on')) { node.addEventListener(key.slice(2), value); } else if (key in node && !key.startsWith('aria') && key !== 'list' && key !== 'form') { node[key] = value; } else { node.setAttribute(key, value === true ? '' : value); }
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

/** An icon of the sprite in the page (the toolkit's and the app's own, all mat-i-…). */
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg'), use = document.createElementNS(SVG, 'use');
  svg.setAttribute('class', 'mat-icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#mat-i-${name}`);
  svg.append(use);
  return svg;
}

export function setIcon(node, name) { node.querySelector('.mat-icon').replaceWith(icon(name)); }

/** Runs a function a moment after the last call. */
export function later(ms, run) {
  let timer = 0;
  const call = () => { clearTimeout(timer); timer = setTimeout(run, ms); };
  call.now = () => { clearTimeout(timer); return run(); };
  call.cancel = () => clearTimeout(timer);
  return call;
}

/** A small picture from the graphics card (colours times alpha) onto a canvas. */
export function paintSmall(canvas, { width, height, bytes }) {
  const data = new Uint8ClampedArray(bytes.length);
  for (let i = 0; i < bytes.length; i += 4) {
    const a = bytes[i + 3];
    if (!a) { continue; }
    data[i] = bytes[i] * 255 / a; data[i + 1] = bytes[i + 1] * 255 / a; data[i + 2] = bytes[i + 2] * 255 / a; data[i + 3] = a;
  }
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
}

/** A slider with its name and its value: { node, set(value) }. scale turns its steps into the value and back (a size grows faster than its slider). */
export function slider({ label, min, max, step = 1, format, input, change, scale = { to: x => x, from: x => x } }) {
  const range = el('input.mat-range', { type: 'range', min: scale.from(min), max: scale.from(max), step, 'aria-label': label });
  const value = el('output');
  const show = v => {
    value.textContent = format(v);
    range.setAttribute('aria-valuetext', format(v));
    range.style.setProperty('--mat-range', `${(range.value - range.min) / (range.max - range.min) * 100}%`);
  };
  range.addEventListener('input', () => { const v = scale.to(Number(range.value)); show(v); input?.(v); });
  range.addEventListener('change', () => change?.(scale.to(Number(range.value))));
  return {
    node: el('label.mp-slider', {}, el('span.mp-slider__head', {}, el('span', {}, label), value), range),
    set: v => { range.value = scale.from(v); show(v); }
  };
}
