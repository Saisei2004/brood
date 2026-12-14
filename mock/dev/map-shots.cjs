// 使い方: node dev/map-shots.cjs [port] [seed]   （serve.mjs を先に起動）
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const port = process.argv[2] || 5181, seed = process.argv[3] || 1;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${port}/dev/map-preview.html?seed=${seed}`);
  await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const out = path.join(__dirname, '..', 'shots', 'core');
  const ids = await page.$$eval('.phone', (els) => els.map((e) => e.id));
  for (const id of ids) await (await page.$('#' + id)).screenshot({ path: path.join(out, `map-${id}${seed != 1 ? '-s' + seed : ''}.png`) });
  console.log(await page.textContent('#info'));
  console.log('console errors:', errors.length, errors.slice(0, 5));
  await browser.close();
})();
