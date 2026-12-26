import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { modules, root } = createRequire(import.meta.url)('../../tools/shell.js');

test('the service worker keeps every module of the editor, and only files that exist', () => {
  const list = /const SHELL = \[([\s\S]*?)\n\];/.exec(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'))[1].match(/'\/[^']+'/g).map(s => s.slice(1, -1));
  assert.deepEqual(list.filter(f => f.startsWith('/js/pixel/')).sort(), modules(), 'run: node tools/shell.js');
  // the libraries the modules import are part of it
  for (const m of modules()) { for (const [, lib] of fs.readFileSync(path.join(root, m), 'utf8').matchAll(/'(?:\.\.\/)+(lib\/[^']+)'/g)) { assert.ok(list.includes(`/${lib}`), `${lib} is not in sw.js`); } }
  for (const file of list) { assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing: the installation of the app would fail`); }
});

test('every import of a module leads to a file', () => {
  for (const m of modules()) {
    const text = fs.readFileSync(path.join(root, m), 'utf8');
    for (const [, target] of text.matchAll(/(?:from|import|new URL\()\s*'(\.[^']+)'/g)) { assert.ok(fs.existsSync(path.join(root, path.dirname(m), target)), `${m} → ${target}`); }
  }
});
