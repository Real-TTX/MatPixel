/* How long a frame takes on this computer: see speed-page.js. NODE_PATH=<folder with playwright-core> node tests/e2e/speed.js <address> [--software] [layers …] */
const { launch, open } = require('./lib');
const { measure } = require('./speed-page');

(async () => {
  const [base, ...rest] = process.argv.slice(2);
  const browser = await launch({ gpu: !rest.includes('--software') });
  for (const layers of rest.filter(a => /^\d+$/.test(a)).map(Number).concat(rest.some(a => /^\d+$/.test(a)) ? [] : [4, 8])) {
    const { context, page, problems } = await open(browser, `${base}/Editor`, { viewport: { width: 1920, height: 1080 } });
    await page.waitForSelector('#mp-editor[data-ready]');
    console.log(JSON.stringify(await page.evaluate(measure, { layers }), null, 1).replace(/\{\n\s+/g, '{ ').replace(/,\n {2}/g, ', ').replace(/\n \}/g, ' }'));
    if (problems.length) { console.log(problems); process.exitCode = 1; }
    await context.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
