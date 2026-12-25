/* The blend modes, twice: as GLSL for the graphics card and as JavaScript, the reference the tests compare with. Both work on plain colours from 0 to 1
   (b = what is below, s = the layer) like the W3C "Compositing and Blending" document; "add" is the sum. The order is the order of the list in the window. */

const each = f => (b, s) => [f(b[0], s[0]), f(b[1], s[1]), f(b[2], s[2])];
const overlay = (b, s) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s));
const lum = c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const sat = c => Math.max(...c) - Math.min(...c);
function clip(c) {
  const l = lum(c), n = Math.min(...c), x = Math.max(...c);
  if (n < 0) { c = c.map(v => l + (v - l) * l / (l - n)); }
  if (x > 1) { c = c.map(v => l + (v - l) * (1 - l) / (x - l)); }
  return c;
}
const setLum = (c, l) => { const d = l - lum(c); return clip(c.map(v => v + d)); };
const setSat = (c, s) => { const n = Math.min(...c), x = Math.max(...c); return x > n ? c.map(v => (v - n) * s / (x - n)) : [0, 0, 0]; };

/** id → [the GLSL expression (vec3), the same in JavaScript]. */
const TABLE = {
  normal: ['s', (b, s) => s],
  multiply: ['b*s', each((b, s) => b * s)],
  darken: ['min(b,s)', each(Math.min)],
  colorBurn: ['vec3(burn(b.r,s.r),burn(b.g,s.g),burn(b.b,s.b))', each((b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)))],
  lighten: ['max(b,s)', each(Math.max)],
  screen: ['b+s-b*s', each((b, s) => b + s - b * s)],
  colorDodge: ['vec3(dodge(b.r,s.r),dodge(b.g,s.g),dodge(b.b,s.b))', each((b, s) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))))],
  add: ['min(b+s,vec3(1))', each((b, s) => Math.min(1, b + s))],
  overlay: ['hard(s,b)', each(overlay)],
  softLight: ['vec3(soft(b.r,s.r),soft(b.g,s.g),soft(b.b,s.b))',
    each((b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b)))],
  hardLight: ['hard(b,s)', each((b, s) => overlay(s, b))],
  difference: ['abs(b-s)', each((b, s) => Math.abs(b - s))],
  exclusion: ['b+s-2.*b*s', each((b, s) => b + s - 2 * b * s)],
  hue: ['setLum(setSat(s,sat(b)),lum(b))', (b, s) => setLum(setSat(s, sat(b)), lum(b))],
  saturation: ['setLum(setSat(b,sat(s)),lum(b))', (b, s) => setLum(setSat(b, sat(s)), lum(b))],
  color: ['setLum(s,lum(b))', (b, s) => setLum(s, lum(b))],
  luminosity: ['setLum(b,lum(s))', (b, s) => setLum(b, lum(s))]
};

export const MODES = Object.keys(TABLE);
export const isMode = id => typeof id === 'string' && Object.hasOwn(TABLE, id);
export const modeIndex = id => MODES.indexOf(id);

/** The function `vec3 blend(int m, vec3 b, vec3 s)` with its helpers. */
export const BLEND_GLSL = `
float burn(float b,float s){return b>=1.?1.:s<=0.?0.:1.-min(1.,(1.-b)/s);}
float dodge(float b,float s){return b<=0.?0.:s>=1.?1.:min(1.,b/(1.-s));}
float soft(float b,float s){return s<=.5?b-(1.-2.*s)*b*(1.-b):b+(2.*s-1.)*((b<=.25?((16.*b-12.)*b+4.)*b:sqrt(b))-b);}
vec3 hard(vec3 b,vec3 s){return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),vec3(greaterThan(s,vec3(.5))));}
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
float sat(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}
vec3 clipColour(vec3 c){float l=lum(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
  if(n<0.)c=l+(c-l)*l/(l-n);if(x>1.)c=l+(c-l)*(1.-l)/(x-l);return c;}
vec3 setLum(vec3 c,float l){return clipColour(c+(l-lum(c)));}
vec3 setSat(vec3 c,float s){float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));return x>n?(c-n)*s/(x-n):vec3(0);}
vec3 blend(int m,vec3 b,vec3 s){
${MODES.map((id, i) => `  if(m==${i})return ${TABLE[id][0]};`).join('\n')}
  return s;}`;

/** One pixel of a layer over what is below. Both are [r, g, b, a] from 0 to 1 with colours times alpha, so is the answer. */
export function composite(below, layer, mode = 'normal', opacity = 1) {
  const as = layer[3] * opacity, ab = below[3];
  const cs = layer[3] > 0 ? layer.slice(0, 3).map(v => v / layer[3]) : [0, 0, 0];
  const cb = ab > 0 ? below.slice(0, 3).map(v => v / ab) : [0, 0, 0];
  const mixed = TABLE[mode][1](cb, cs);
  const out = [0, 1, 2].map(i => (1 - ab) * as * cs[i] + ab * as * mixed[i] + (1 - as) * below[i]);
  return [...out, as + ab - as * ab];
}
