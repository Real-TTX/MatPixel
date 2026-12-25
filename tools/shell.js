/* Writes the list of the editor's modules into wwwroot/sw.js (between modules:start and modules:end), so the installed app has all of them without a network.
   node tools/shell.js – after adding, renaming or removing a module; tests/js/shell.test.js says when it is due. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'src', 'MatPixel', 'wwwroot');

function modules(folder = path.join(root, 'js', 'pixel')) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? modules(path.join(folder, e.name)) : e.name.endsWith('.js') ? ['/' + path.relative(root, path.join(folder, e.name)).replaceAll('\\', '/')] : [])).sort();
}

const between = /(\/\* modules:start \*\/)[\s\S]*?(\s*\/\* modules:end \*\/)/;

if (require.main === module) {
  const file = path.join(root, 'sw.js');
  const list = modules().map(m => `\n  '${m}'`).join(',');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(between, (_, start, end) => start + list + end));
  console.log(`${modules().length} modules`);
}

module.exports = { modules, root };
