// 開いて試す検査（生成の中で使う）。定義を土台の模擬で開き、主な操作を押して、壊れた表示・エラーが無いかを見る。
//   スキーマ・模擬の読み込みの検査（validate.mjs）に合格した後に回す。見るのは「直させる価値がある」物だけ:
//   ページのエラー・部品の警告・画面の NaN / undefined / 空の値。保存まで進まなかった等は試しの道具の限界もあるので返さない。
// 使い方: const r = await openCheck(yamlText) → { ok, errors: [文], steps, shots }。closeOpenCheck() で片付け。
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { startServer, tryApp } from './try-app.mjs';

const mockRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let shared = null;   // { sv, browser }（同じ process の中で使い回す）

// 同時に呼ばれても 1 組だけ立てる（約束を共有する。以前は呼ぶたびにサーバーが立ち、片付け漏れが残った）
function env() {
  if (!shared) {
    shared = (async () => {
      const sv = await startServer();
      const browser = await chromium.launch({ args: ['--lang=ja-JP', '--mute-audio'] });
      return { sv, browser };
    })();
  }
  return shared;
}

export async function closeOpenCheck() {
  if (!shared) return;
  const p = shared;
  shared = null;
  const { sv, browser } = await p.catch(() => ({}));
  try { await browser?.close(); } catch { /* 閉じ済み */ }
  try { sv?.kill(); } catch { /* 止め済み */ }
}

export async function openCheck(yamlText, { name = null } = {}) {
  const id = name || createHash('sha1').update(yamlText).digest('hex').slice(0, 10);
  const dir = join(mockRoot, 'out', 'gen', 'open-check');
  mkdirSync(join(dir, 'shots'), { recursive: true });
  writeFileSync(join(dir, `${id}.yaml`), yamlText);
  const { sv, browser } = await env();
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await page.addInitScript(() => { window.__playwright = true; });
  let r;
  try { r = await tryApp(page, { port: sv.port, def: `/out/gen/open-check/${id}.yaml`, name: id, out: join(dir, 'shots') }); }
  finally { await page.close().catch(() => {}); }
  const errors = [...r.errors.map((e) => String(e).slice(0, 300)), ...r.warnings.map((w) => `動かすと警告: ${String(w).slice(0, 300)}`)]
    .filter((e) => !/favicon|404 .*\.(png|jpg|webp)/.test(e));
  if (!r.opened) errors.unshift('開けませんでした');
  return { ok: !errors.length, errors, steps: r.steps, shots: r.shots, worked: r.ok };
}

// node gen/open-check.mjs app.yaml（Claude Code のセッションの check.mjs から呼ぶ）
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { readFileSync } = await import('node:fs');
  const r = await openCheck(readFileSync(process.argv[2], 'utf8'));
  await closeOpenCheck();
  console.log(JSON.stringify(r));
}
