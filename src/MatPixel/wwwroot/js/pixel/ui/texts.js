/* The texts of the scripts: every key of the catalogue that starts with "Js." is in the JSON block #mp-texts of the page (Localization/ClientTexts.cs).
   t('Js.Layer.Numbered', 3) fills {0}, {1} … A missing key shows itself; TextCatalogTests finds it before that. */
let texts = null;

export function setTexts(map) { texts = map; }

export function t(key, ...args) {
  texts ??= JSON.parse(document.getElementById('mp-texts')?.textContent || '{}');
  const text = texts[key] ?? key;
  return args.length ? text.replace(/\{(\d+)\}/g, (all, i) => args[i] ?? all) : text;
}

export const language = () => document.documentElement.lang || 'en';
export const number = (value, digits = 0) => value.toLocaleString(language(), { maximumFractionDigits: digits });
