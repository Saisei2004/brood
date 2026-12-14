// 生成はそのままで、開いて主な操作の試しだけをやり直す: node gen/retry-try.mjs <run> [--only a,b] [--theme dark]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer, tryApp } from './try-app.mjs';
const mockRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const run = args[0];
const theme = args.includes('--theme') ? args[args.indexOf('--theme') + 1] : 'light';
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const dir = join(mockRoot, 'out', 'gen', 'eval', run);
const res = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
const sv = await startServer();
const browser = await chromium.launch({ args: ['--lang=ja-JP', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
await page.addInitScript(() => { window.__playwright = true; });
for (const r of res.rows) {
  if (only && !only.includes(r.id)) continue;
  if (!existsSync(join(dir, `${r.id}.yaml`))) continue;
  const t = await tryApp(page, { port: sv.port, def: `/out/gen/eval/${run}/${r.id}.yaml`, name: r.id, out: join(dir, 'shots'), theme });
  if (theme !== 'light') { console.log(`${r.id}: ${t.ok ? '動いた' : '動かない'}（${theme}）`); continue; }
  r.tried = { ok: t.ok, acted: t.acted, saved: t.saved, changed: t.changed, steps: t.steps, errors: t.errors, warnings: t.warnings, shots: t.shots };
  console.log(`${r.id}: ${t.ok ? '動いた' : '動かない'} ${t.steps.join(' → ')} ${[...t.errors, ...t.warnings].join(' / ').slice(0, 300)}`);
}
if (theme === 'light') res.summary.worked = res.rows.filter((r) => r.tried?.ok).length;
writeFileSync(join(dir, 'results.json'), JSON.stringify(res, null, 1));
await browser.close(); sv.kill();
console.log('worked', res.summary.worked, '/', res.rows.length);
