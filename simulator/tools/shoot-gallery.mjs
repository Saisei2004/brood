// 部品の一覧（gallery.html）をライト・ダークで撮る。node tools/shoot-gallery.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5490 + Math.floor(Math.random() * 100);
const server = spawn(process.execPath, [join(root, 'serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--mute-audio'] });
const errors = [];
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 2620, height: 1000 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/gallery.html?theme=${theme}`);
  await page.waitForFunction(() => window.__ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(root, 'shots', 'core', `gallery-${theme}.png`), fullPage: true });
  await page.close();
}
console.log(JSON.stringify({ errors }));
await browser.close(); server.kill();
process.exit(errors.length ? 1 : 0);
