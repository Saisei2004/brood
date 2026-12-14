// 台本を Playwright で再生し、{shot} の所で端末を撮る。コンソールのエラーを数える（0 であること）。
// 使い方: node tools/shoot.mjs [台本名=pose_fitness] [--theme dark] [--out shots/core] [--url 追加のクエリ] [--full]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const scenario = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) || 'pose_fitness';
const theme = opt('theme', 'light');
const out = join(root, opt('out', 'shots/core'));
const extra = opt('url', '');
const full = args.includes('--full');
const port = await new Promise((r) => { const sv = createServer(); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => r(p)); }); });   // 空いている番号（決め打ちの範囲はほかの物と重なり 503 になることがある）
mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, [join(root, 'serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e.stack || e)));
await page.addInitScript(() => { window.__playwright = true; });
const url = `http://127.0.0.1:${port}/?scenario=${scenario}&theme=${theme}${extra ? '&' + extra : ''}`;
await page.goto(url);
const t0 = Date.now();
const shots = [];
try {
  for (;;) {
    const st = await page.evaluate(() => ({ shot: window.__shot, done: window.__scenarioDone, err: window.__scenarioError }));
    if (st.err) throw new Error(st.err);
    if (st.shot) {
      await page.waitForTimeout(120);
      const file = join(out, `${scenario}-${theme}-${st.shot}.png`);
      await (full ? page : page.locator('.device')).screenshot({ path: file });
      shots.push(file);
      await page.evaluate(() => window.__shotDone && window.__shotDone());
    }
    if (st.done) break;
    if (Date.now() - t0 > 240000) throw new Error('時間切れ');
    await page.waitForTimeout(60);
  }
} catch (e) {
  errors.push('台本: ' + e.message);
  await page.screenshot({ path: join(out, `${scenario}-${theme}-FAILED.png`) });
}
const warnings = await page.evaluate(() => window.__stage?.view?.rt.warnings || []);
console.log(JSON.stringify({ scenario, theme, shots: shots.length, errors, warnings, seconds: Math.round((Date.now() - t0) / 1000) }, null, 1));
await browser.close();
server.kill();
process.exit(errors.length ? 1 : 0);
