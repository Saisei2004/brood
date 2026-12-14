// コード小アプリの「開いて試す」検査。土台（シミュレーター）の中で開き、5 秒動かして、例外・コンソールのエラー・
// 外へ出ようとした読み込み（CSP で止まった物）を集め、主なボタンを押して撮る。作る役（Claude Code）の check.mjs からも呼ぶ。
//   node gen/bundle-check.mjs <id> [--shots <フォルダ>] [--port 5191] [--dark]
//   返り値（標準出力の最後の行）: {"ok":true,"errors":[],"warnings":[],"calls":["ready",…],"shots":[…]}
// 中身は store に配置済みの版を開く（bundle_put → bundle_deploy の後、または見本）。
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 試しの server には外の機能の鍵を渡さない（試しで本物の Slack・Postgres・Cloud Run を動かさない）
const SECRET = /^(SLACK_|BROOD_PG_URL$|BROOD_GCP_PROJECT$|NOTION_TOKEN$|BROOD_GITHUB_TOKEN$|GITHUB_TOKEN$|GH_TOKEN$|DISCORD_WEBHOOKS$|HA_URL$|HA_TOKEN$|GOOGLE_OAUTH_)/;
function checkEnv() { return { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !SECRET.test(k))), BROOD_NO_GEN: '1', BROOD_CHECK: '1' }; }
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function bundleCheck(id, { shots = null, port = 5191, dark = false, seconds = 5 } = {}) {
  const { chromium } = await import('playwright');
  const srv = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(port)], { cwd: here, env: checkEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server が起きません')), 20000);
    srv.stdout.on('data', (d) => { if (String(d).includes('http://')) { clearTimeout(t); resolve(); } });
    srv.on('exit', (c) => { clearTimeout(t); reject(new Error(`server が止まりました（${c}）`)); });
  });
  // マイクは偽物（会議の文を読んだ声 fixtures/speech-ja.wav を繰り返す）。音は鳴らさない
  const speech = path.join(here, 'gen', 'fixtures', 'speech-ja.wav');
  const browser = await chromium.launch({ args: ['--mute-audio', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${speech}`] });
  const errors = [], warnings = [], out = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2 });
    page.on('console', (m) => {
      const t = m.text();
      if (m.type() === 'error' && /Content Security Policy|Refused to (connect|load)/i.test(t)) errors.push(`外へ出ようとして止められました: ${t.slice(0, 160)}`);
      else if (m.type() === 'error' && !/favicon|\b404\b.*favicon/.test(t)) warnings.push(t.slice(0, 200));
    });
    page.on('pageerror', (e) => errors.push(`土台の例外: ${e.message}`));
    await page.goto(`http://127.0.0.1:${port}/?panel=0&app=${encodeURIComponent(id)}${dark ? '&theme=dark' : ''}`);
    await page.waitForFunction(() => window.__ready, null, { timeout: 15000 });
    const opened = await page.evaluate(() => !!window.__stage?.bundleView);
    if (!opened) { errors.push(`${id} を開けません（配置されていないか、id が違います）`); return { ok: false, errors, warnings, calls: [], shots: out }; }
    const frame = page.frameLocator('.bundle-frame');
    await page.waitForTimeout(seconds * 1000);
    const shoot = async (name) => { if (!shots) return; mkdirSync(shots, { recursive: true }); const p = path.join(shots, `${id}-${name}.png`); await page.locator('.phone').screenshot({ path: p }); out.push(p); };
    await shoot('open');
    // 主なボタンを 3 つまで押す（閉じる・消す系は押さない）
    const buttons = await frame.locator('button:visible').all();
    let pressed = 0;
    for (const b of buttons) {
      if (pressed >= 3) break;
      // 押すと描き直す小アプリもあるので、取れなかったボタンは飛ばす
      const label = await b.evaluate((x) => (x.getAttribute('aria-label') || x.textContent || '').trim(), null, { timeout: 1000 }).catch(() => null);
      if (label === null) continue;
      if (/消|削除|閉じ|止め|最初から|リセット|×/.test(label)) continue;
      await b.click({ timeout: 2000 }).catch(() => {});
      pressed++;
      await page.waitForTimeout(600);
      // 許可を聞かれたら許す（検査では外の機能も試す）
      const allow = page.locator('.dialog .btn', { hasText: '許可' }).last();
      if (await allow.isVisible().catch(() => false)) { await allow.click(); await page.waitForTimeout(800); }
      // NFC の「かざしてください」が出たら、模擬のカードをかざす
      const tap = page.locator('.nfc-opts .btn').first();
      if (await tap.isVisible().catch(() => false)) { await tap.click(); await page.waitForTimeout(800); }
    }
    await shoot('pressed');
    const st = await page.evaluate(() => ({ errors: window.__stage.bundleView?.errors || [], calls: window.__stage.bundleView?.calls || [] }));
    errors.push(...st.errors.map((e) => `小アプリの例外: ${e}`));
    if (!st.calls.includes('ready')) warnings.push('brood.ready() を呼んでいません（橋が使われていません）');
    const text = await frame.locator('body').innerText().catch(() => '');
    if (/\bNaN\b|undefined|\[object Object\]/.test(text)) errors.push(`画面に壊れた値が出ています: ${text.match(/.{0,20}(NaN|undefined|\[object Object\]).{0,20}/)?.[0]}`);
    return { ok: !errors.length, errors, warnings, calls: [...new Set(st.calls)], shots: out };
  } finally {
    await browser.close();
    srv.kill();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const id = args.find((a) => !a.startsWith('--'));
  const opt = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : null; };
  if (!id) { console.error('使い方: node gen/bundle-check.mjs <id> [--shots <フォルダ>] [--dark]'); process.exit(2); }
  bundleCheck(id, { shots: opt('shots'), port: Number(opt('port') || 5191), dark: args.includes('--dark') })
    .then((r) => { console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1); })
    .catch((e) => { console.log(JSON.stringify({ ok: false, errors: [e.message] })); process.exit(1); });
}
