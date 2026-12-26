/* Adjustments: layers that change the colours of what is below them. Each one is { type, … } with numbers. Brightness, levels and curves become a table with a value for each of the
   256 steps per channel; the others are computed. Everything exists twice, in GLSL for the screen and in JavaScript for the checks. Pure, no DOM. */
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** The values of every adjustment: [start, least, most]. */
export const ADJUSTMENTS = {
  light: { brightness: [0, -100, 100], contrast: [0, -100, 100] },
  levels: { black: [0, 0, 254], gamma: [1, 0.1, 9.99], white: [255, 1, 255], from: [0, 0, 255], to: [255, 0, 255] },
  curves: {},
  colour: { hue: [0, -180, 180], saturation: [0, -100, 100], lightness: [0, -100, 100] },
  mono: { red: [30, -100, 200], green: [59, -100, 200], blue: [11, -100, 200] }
};
export const CURVES = ['all', 'red', 'green', 'blue'];
export const isAdjustment = type => Object.hasOwn(ADJUSTMENTS, type);

/** An adjustment with every value in its limits; what is missing is at its start, so it changes nothing (but black and white). */
export function cleanAdjust(adjust) {
  if (!isAdjustment(adjust?.type)) { return null; }
  const out = { type: adjust.type };
  for (const [name, [start, least, most]] of Object.entries(ADJUSTMENTS[adjust.type])) {
    out[name] = Number.isFinite(adjust[name]) ? clamp(adjust[name], least, most) : start;
  }
  if (out.type === 'levels' && out.white <= out.black) { out.white = out.black + 1; }
  if (out.type === 'curves') { for (const name of CURVES) { out[name] = cleanCurve(adjust[name]); } }
  return out;
}

/** The points of a curve [[x, y], …] from 0 to 255: in order, no two above each other, at least two. */
export function cleanCurve(points) {
  const fine = (Array.isArray(points) ? points : []).filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    .map(p => p.map(v => Math.round(clamp(v, 0, 255)))).sort((a, b) => a[0] - b[0]).filter((p, i, all) => !i || p[0] > all[i - 1][0]).slice(0, 16);
  return fine.length < 2 ? [[0, 0], [255, 255]] : fine;
}

/** A smooth line through the points that never runs back: a value for 0 to 255. */
export function curveTable(points) {
  const n = points.length, slopes = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { slopes.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])); }
  m[0] = slopes[0]; m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) { m[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : 2 / (1 / slopes[i - 1] + 1 / slopes[i]); }
  const out = new Float64Array(256);
  for (let x = 0, i = 0; x < 256; x++) {
    if (x <= points[0][0]) { out[x] = points[0][1]; continue; }
    if (x >= points[n - 1][0]) { out[x] = points[n - 1][1]; continue; }
    while (x > points[i + 1][0]) { i++; }
    const [x0, y0] = points[i], [x1, y1] = points[i + 1], h = x1 - x0, t = (x - x0) / h, s = 1 - t;
    out[x] = clamp(y0 * (1 + 2 * t) * s * s + h * m[i] * t * s * s + y1 * t * t * (3 - 2 * t) - h * m[i + 1] * t * t * s, 0, 255);
  }
  return out;
}

/** The table of an adjustment: 256 x RGBA, or null when it is computed. */
export function tableOf(adjust) {
  let value;
  if (adjust.type === 'light') {
    // brightness keeps black and white where they are; contrast bends around the middle, less of it draws everything towards the middle
    const power = 2 ** (-adjust.brightness / 60), bend = 2 ** (adjust.contrast / 50), flat = 1 + adjust.contrast / 100;
    const one = v => {
      const b = v ** power;
      return adjust.contrast >= 0 ? (b < 0.5 ? 0.5 * (2 * b) ** bend : 1 - 0.5 * (2 - 2 * b) ** bend) : 0.5 + (b - 0.5) * flat;
    };
    value = v => { const o = one(v / 255) * 255; return [o, o, o]; };
  } else if (adjust.type === 'levels') {
    value = v => { const o = adjust.from + clamp((v - adjust.black) / (adjust.white - adjust.black)) ** (1 / adjust.gamma) * (adjust.to - adjust.from); return [o, o, o]; };
  } else if (adjust.type === 'curves') {
    const all = curveTable(adjust.all), each = [adjust.red, adjust.green, adjust.blue].map(curveTable);
    value = v => each.map(t => all[Math.round(t[v])]);
  } else { return null; }
  const out = new Uint8Array(1024);
  for (let v = 0; v < 256; v++) { const [r, g, b] = value(v); out.set([Math.round(r), Math.round(g), Math.round(b), 255], v * 4); }
  return out;
}

/** What the shader needs: { kind, values: [x, y, z] }; kind 1 = the table. */
export function numbersOf(adjust) {
  if (adjust.type === 'colour') { return { kind: 2, values: [adjust.hue / 360, adjust.saturation / 100, adjust.lightness / 100] }; }
  if (adjust.type === 'mono') { return { kind: 3, values: [adjust.red / 100, adjust.green / 100, adjust.blue / 100] }; }
  return { kind: 1, values: [0, 0, 0] };
}

export const ADJUST_GLSL = `
uniform int uAdjust;uniform vec3 uValues;uniform sampler2D uTable;
vec3 toHsl(vec3 c){float hi=max(c.r,max(c.g,c.b)),lo=min(c.r,min(c.g,c.b)),d=hi-lo,l=(hi+lo)*.5;if(d<1e-5)return vec3(0.,0.,l);
float s=d/(1.-abs(2.*l-1.)),h=hi==c.r?(c.g-c.b)/d:hi==c.g?2.+(c.b-c.r)/d:4.+(c.r-c.g)/d;return vec3(fract(h/6.),s,l);}
vec3 fromHsl(vec3 h){vec3 k=clamp(abs(mod(h.x*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);return h.z+h.y*(k-.5)*(1.-abs(2.*h.z-1.));}
vec3 adjusted(vec3 c){
if(uAdjust==1){ivec3 i=ivec3(c*255.+.5);return vec3(texelFetch(uTable,ivec2(i.r,0),0).r,texelFetch(uTable,ivec2(i.g,0),0).g,texelFetch(uTable,ivec2(i.b,0),0).b);}
if(uAdjust==2){vec3 h=toHsl(c);h.x=fract(h.x+uValues.x);h.y=clamp(uValues.y<0.?h.y*(1.+uValues.y):h.y*(1.+2.*uValues.y),0.,1.);
vec3 o=fromHsl(h);return uValues.z<0.?o*(1.+uValues.z):o+(1.-o)*uValues.z;}
return vec3(clamp(dot(c,uValues),0.,1.));}`;

const fract = v => v - Math.floor(v);
function toHsl([r, g, b]) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  if (d < 1e-5) { return [0, 0, l]; }
  const h = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return [fract(h / 6), d / (1 - Math.abs(2 * l - 1)), l];
}
const fromHsl = ([h, s, l]) => [0, 4, 2].map(o => l + s * (clamp(Math.abs(((h * 6 + o) % 6) - 3) - 1) - 0.5) * (1 - Math.abs(2 * l - 1)));

/** One colour [r, g, b] from 0 to 1 after the adjustment: the same as the shader. */
export function adjustColour(adjust, c, table = tableOf(adjust)) {
  if (table) { return c.map((v, i) => table[Math.round(v * 255) * 4 + i] / 255); }
  const { kind, values } = numbersOf(adjust);
  if (kind === 3) { const v = clamp(c[0] * values[0] + c[1] * values[1] + c[2] * values[2]); return [v, v, v]; }
  const h = toHsl(c);
  h[0] = fract(h[0] + values[0]);
  h[1] = clamp(values[1] < 0 ? h[1] * (1 + values[1]) : h[1] * (1 + 2 * values[1]));
  return fromHsl(h).map(v => (values[2] < 0 ? v * (1 + values[2]) : v + (1 - v) * values[2]));
}
