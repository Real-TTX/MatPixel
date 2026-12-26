/* The editor loads app.css and editor.css: a class of the pages must not change a part of the editor. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const names = file => new Set([...fs.readFileSync(fileURLToPath(new URL(`../../src/MatPixel/wwwroot/css/${file}`, import.meta.url)), 'utf8').matchAll(/\.(mp-[\w-]+)/g)].map(m => m[1]));

test('no class belongs to the pages and to the editor', () => {
  const editor = names('editor.css');
  assert.deepEqual([...names('app.css')].filter(name => editor.has(name)), []);
});
