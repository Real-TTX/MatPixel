/* How the place of a slider (0 to 1) becomes the value of an option and how that is written. An app around the editor calculates the same (docs/HOST.md, "An option of a tool").
   An option: { min, max, step, unit, times: what is written is the value times this, power: 1 is even, above 1 the value grows faster than the slider, digits: after the point, signed: a plus is written too }. */
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export function valueAt({ min, max, step = 1, power = 1 }, place) {
  const value = min + (max - min) * clamp(place, 0, 1) ** power;
  // 0.01 is no number of a computer: without the second rounding 0.29 would be 0.29000000000000004
  return clamp(Number((Math.round(value / step) * step).toFixed(6)), min, max);
}

export const placeOf = ({ min, max, power = 1 }, value) => clamp((value - min) / (max - min), 0, 1) ** (1 / power);

/** "24 px", "+12°", "−5", "1.25": a real minus, and a degree stands close to its number. */
export function written({ times = 1, unit = '', digits = 0, signed = false }, value) {
  const by = 10 ** digits, size = Math.round(Number((Math.abs(value * times) * by).toFixed(6))) / by;
  return `${size === 0 ? '' : value < 0 ? '−' : signed ? '+' : ''}${size.toFixed(digits)}${unit === '°' || !unit ? unit : ` ${unit}`}`;
}
