/* A small reader and writer of XML for stack.xml: elements and their attributes, nothing else (a worker has no DOMParser). Pure. */
const NAMES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : -1;
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : NAMES[name] ?? all;
});

/** → { name, at: { attribute: value }, inside: [ elements ] }. Throws an Error with 'unreadable'. */
export function readXml(text) {
  const root = { name: '', at: {}, inside: [] }, way = [root];
  const clean = text.replace(/<!--[^]*?-->|<\?[^]*?\?>|<!DOCTYPE[^>]*>/g, '');
  for (const [, close, name, rest, end] of clean.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (close) { if (way.length < 2 || way.pop().name !== name) { throw new Error('unreadable'); } continue; }
    const node = { name, at: {}, inside: [] };
    for (const [, key, a, b] of rest.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { node.at[key] = plain(a ?? b); }
    way.at(-1).inside.push(node);
    if (!end) { way.push(node); }
    if (way.length > 200) { throw new Error('unreadable'); }
  }
  if (way.length !== 1 || root.inside.length !== 1) { throw new Error('unreadable'); }
  return root.inside[0];
}

// characters XML does not know at all are left out
const safe = v => String(v).replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/[&<>"\n\r\t]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || `&#${c.charCodeAt(0)};`));

/** The other way round. Attributes that are null are left out. */
export function writeXml(node, depth = 0) {
  const at = Object.entries(node.at || {}).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${safe(v)}"`).join(''), pad = ' '.repeat(depth);
  const inside = (node.inside || []).map(n => writeXml(n, depth + 1)).join('');
  return `${depth ? '' : '<?xml version="1.0" encoding="UTF-8"?>\n'}${pad}<${node.name}${at}${inside ? `>\n${inside}${pad}</${node.name}>` : '/>'}\n`;
}
