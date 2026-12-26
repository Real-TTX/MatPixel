/* Shared by the browser checks: the headless shell of Playwright (never the installed Edge or Chrome), a page that collects its errors, checks that count.
   NODE_PATH must name a folder with playwright-core. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

/** The newest headless shell Playwright has downloaded; on CI the browser Playwright installed itself. */
function shell() {
  if (process.env.CHROMIUM) { return process.env.CHROMIUM; }
  const base = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA, 'ms-playwright')
    : process.platform === 'darwin' ? path.join(process.env.HOME, 'Library/Caches/ms-playwright') : path.join(process.env.HOME, '.cache/ms-playwright');
  const names = { win32: ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-win/headless_shell.exe'], linux: ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'], darwin: ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-mac/headless_shell'] }[process.platform];
  const folders = fs.readdirSync(base).filter(f => f.startsWith('chromium_headless_shell-')).sort((a, b) => b.split('-')[1] - a.split('-')[1]);
  for (const folder of folders) { for (const name of names) { const file = path.join(base, folder, name); if (fs.existsSync(file)) { return file; } } }
  throw new Error(`No headless shell in ${base}: npx playwright-core install chromium-headless-shell`);
}

/** gpu: true = the real graphics card (measurements), false = the software one (the same everywhere). http://plain.test is this computer without what a browser only allows over HTTPS
    and on localhost (service worker, locks, the clipboard): how somebody opens a server at home. */
const flags = gpu => ({
  executablePath: shell(),
  args: ['--host-resolver-rules=MAP plain.test 127.0.0.1', ...(gpu ? ['--use-angle=' + (process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'metal' : 'gl'), '--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])]
});
const launch = ({ gpu = false } = {}) => chromium.launch(flags(gpu));
/** A browser that keeps what it stores in a folder. The other one is like a private window, and that crashes as soon as it reads a file handle back from its storage (Chromium). */
const launchKeeping = (folder, { gpu = false, ...options } = {}) => chromium.launchPersistentContext(folder, { ...flags(gpu), headless: true, viewport: { width: 1440, height: 900 }, locale: 'de-DE', ...options });

/** A page whose errors (console, script, failed requests, CSP) end up in `problems`. browser: or the context of launchKeeping. */
async function open(browser, url, options = {}) {
  const context = browser.newContext ? await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', ...options }) : browser;
  const page = await context.newPage();
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') { problems.push(`console: ${m.text()}`); } });
  page.on('crash', () => problems.push('the page crashed'));
  // Playwright only holds back the file dialog while somebody listens, and it begins too late now and then: a browser without a window cancels the dialog then
  page.on('filechooser', () => { /* the checks wait for it themselves */ });
  page.on('pageerror', e => problems.push(`error: ${e.message}`));
  page.on('response', r => { if (r.status() >= 400) { problems.push(`${r.status()} ${r.url()}`); } });
  if (url) { await page.goto(url, { waitUntil: 'load' }); }
  return { context, page, problems };
}

function checks() {
  let good = 0;
  const bad = [];
  return {
    ok(value, name) { if (value) { good++; } else { bad.push(name); console.log(`  FAILED ${name}`); } return !!value; },
    equal(a, b, name) { return this.ok(JSON.stringify(a) === JSON.stringify(b), `${name}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`); },
    done(title) { console.log(`${title}: ${good} passed, ${bad.length} failed`); if (bad.length) { process.exitCode = 1; } }
  };
}

module.exports = { launch, launchKeeping, open, checks };
