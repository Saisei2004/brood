// 生成した小アプリを Playwright で開き、主な操作をして撮る（持ち帰りの試験・見本の確認）。
//   node gen/try-app.mjs <定義の道（mock からの道。例 /gen/examples/water.yaml）> [--out out/gen/shots] [--name 名前] [--theme dark]
// 主な操作（定義から決める。決め打ちの台本は要らない）:
//   1. 開いた画面を撮る（home）
//   2. 主ボタン（role: primary）か、一覧の右上の「追加」を押す → 撮る（action）
//   3. 入力欄が出たら、文字の欄に見本の文字・数の欄に数を入れて「保存」→ 撮る（saved）
//   4. ほかのタブがあれば 2 つ目のタブを開いて撮る（tab2）
// 合格: 開けた・警告とコンソールのエラーが無い・主な操作で表の行が増えたか、動きの部品の状態が変わった
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { dirname, join, basename } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function startServer() {
  const port = await new Promise((r) => { const sv = createServer(); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => r(p)); }); });
  const server = spawn(process.execPath, [join(root, 'serve.mjs'), String(port)], { stdio: 'ignore', env: { ...process.env, BROOD_NO_GEN: '1' } });
  await new Promise((r) => setTimeout(r, 500));
  return { port, kill: () => server.kill() };
}

/** 見本の入力（欄の名前の言葉から選ぶ。無ければ「見本」） */
function sampleText(label) {
  const L = String(label || '');
  const table = [[/薬|くすり/, 'ビタミンD'], [/植物|鉢/, 'パキラ'], [/著者|作者/, 'V・E・フランクル'], [/本|書名|題/, '夜と霧'], [/単語|英語|word/i, 'abundant'], [/意味|訳/, '豊富な'], [/例文/, 'an abundant harvest'], [/払った人|立て替え|立替|人|メンバー|参加/, '佐藤'], [/用途|内容|何に|項目/, '夕食（居酒屋）'], [/品|在庫|物/, 'トイレットペーパー'], [/会社|社名/, '山田製作所'], [/感想/, '苦しみの意味を考え直した'], [/メモ|ひとこと|備考/, '日当たりの良い窓辺'], [/場所|置き場/, '台所の棚'], [/店/, '駅前のカフェ'], [/科目|教科/, '数学'], [/ゴミ|種類|分別/, '燃えるゴミ'], [/名前|氏名/, '山田 花子']];
  for (const [re, v] of table) if (re.test(L)) return v;
  return '見本';
}

/** 見本の数（欄の名前・単位から、頼みに合った値を選ぶ。どれも 3 では画面が嘘に見える） */
function sampleNumber(label) {
  const L = String(label || '');
  const table = [[/円|金額|額/, '12400'], [/km|距離/, '5.2'], [/分|時間（分）/, '28'], [/cm|身長/, '118.4'], [/kg|体重/, '21.6'], [/間隔|日ごと|日）/, '3'], [/個|本|数|残り/, '2'], [/人/, '4'], [/回/, '10'], [/時間/, '7.5']];
  for (const [re, v] of table) if (re.test(L)) return v;
  return '3';
}

export async function tryApp(page, { port, def, name, out, theme = 'light' }) {
  const errors = [];
  const onCons = (m) => { if (m.type() === 'error') errors.push(m.text()); };
  const onErr = (e) => errors.push(String(e.message || e));
  const onResp = (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); };
  page.on('console', onCons); page.on('pageerror', onErr); page.on('response', onResp);
  const shots = [];
  const shot = async (tag) => { await page.waitForTimeout(350); const f = join(out, `${name}-${theme}-${tag}.png`); await page.locator('.device').screenshot({ path: f }); shots.push(f);
    // 画面に壊れた値（NaN・undefined・[object Object]・Infinity）が出ていたら失敗にする（検査では見つからない）
    const txt = await page.locator('.app-window').innerText().catch(() => '');
    const bad = /NaN|undefined|\[object Object\]|Infinity/.exec(txt);
    if (bad && !errors.some((e) => e.startsWith('画面に'))) errors.push(`画面に「${bad[0]}」が出ています（${tag}）: ${txt.slice(Math.max(0, bad.index - 30), bad.index + 30).replace(/\s+/g, ' ')}`);
    // 値が空のまま単位だけ出ている（「授乳 回」「通算  km」）
    const empty = /([^\d\s—\-])[ \u3000](回|件|円|km|分|個|kg|ml|時間)(?=[ \u3000・）)]|$)/m.exec(txt);
    if (empty && !errors.some((e) => e.startsWith('画面の値が空'))) errors.push(`画面の値が空のまま単位だけ出ています（${tag}）: ${txt.slice(Math.max(0, empty.index - 20), empty.index + 20).replace(/\s+/g, ' ')}`); };
  const result = { name, def, opened: false, acted: false, saved: false, rowsBefore: 0, rowsAfter: 0, warnings: [], errors, steps: [] };
  try {
    await page.goto(`http://127.0.0.1:${port}/?def=${encodeURIComponent(def)}&panel=0&theme=${theme}&clock=12:30`);
    await page.waitForFunction(() => window.__ready && window.__stage?.view, null, { timeout: 15000 });
    result.opened = true;
    const count = () => page.evaluate(() => { const rt = window.__stage.view.rt; let n = 0; for (const t of Object.keys(rt.def.data?.tables || {})) if (rt.db.has(t)) n += rt.db.all(`SELECT COUNT(*) AS n FROM "${t}"`)[0].n; return n; });
    const states = () => page.evaluate(() => JSON.stringify([...window.__stage.view.rt.nodes.values()].map((n) => n.out.state ?? n.out.running ?? n.out.tracking ?? null)));
    result.rowsBefore = await count();
    const s0 = await states();
    await shot('home');
    // 2. 主ボタンか「追加」。無ければ中身のボタン（同格の 2 つなど）。それも無ければ、主ボタンのあるタブへ移る
    const findTarget = () => page.evaluate(() => {
      const root = window.__stage.phone.phone.querySelector('.app-window');
      const vis = (el) => el && el.offsetParent !== null && !el.closest('[aria-hidden="true"]') && !el.closest('.tabbar');
      const btns = [...root.querySelectorAll('button')].filter(vis);
      const body = btns.filter((b) => b.classList.contains('btn') && !b.closest('.nav, .navbar, .nav-bar'));
      const el = btns.filter((b) => b.classList.contains('primary') || b.classList.contains('shutter')).pop() || btns.find((b) => /追加/.test(b.getAttribute('aria-label') || b.textContent)) || body[0];
      if (!el) return null;
      el.dataset.tryTarget = '1';
      return el.getAttribute('aria-label') || el.textContent.trim();
    });
    let target = await findTarget();
    const nTabs = await page.locator('.app-window .tabbar [role="tab"]').count();
    for (let i = 1; !target && i < nTabs; i++) {
      const lab = await page.evaluate(async (k) => { const el = window.__stage.phone.phone.querySelectorAll('.app-window .tabbar [role="tab"]')[k]; await window.__stage.director.tap(el); return el.textContent.trim(); }, i);
      if (lab === '設定') continue;
      await page.waitForTimeout(500);
      target = await findTarget();
      if (target) result.steps.push(`タブ: ${lab}`);
    }
    if (target) {
      result.steps.push(`押す: ${target}`);
      const before = await page.locator('.app-window').innerText().catch(() => '');
      await page.evaluate(async () => { const el = document.querySelector('[data-try-target]'); delete el.dataset.tryTarget; await window.__stage.director.tap(el); await new Promise((r) => setTimeout(r, 700)); });
      result.acted = true;
      await shot('action');
      // 入力欄が出ず、別の主ボタン（カメラの「撮る」など）が出たら、もう 1 回押して待つ（AI の答えを待つ）
      if (!(await page.locator('.gen-form').count())) {
        const again = await page.evaluate(() => {
          const vis = (el) => el && el.offsetParent !== null && !el.closest('.tabbar');
          const el = [...window.__stage.phone.phone.querySelectorAll('.app-window button, .shutter')].filter(vis).filter((b) => b.classList.contains('primary') || b.classList.contains('shutter')).pop();
          if (!el) return null; el.dataset.tryTarget = '1'; return el.getAttribute('aria-label') || el.textContent.trim();
        });
        const moved = (await page.locator('.app-window').innerText().catch(() => '')) !== before;
        if (again && (again !== target || moved)) {
          result.steps.push(`押す: ${again}`);
          await page.evaluate(async () => { const el = document.querySelector('[data-try-target]'); delete el.dataset.tryTarget; await window.__stage.director.tap(el); });
          await page.waitForTimeout(3000);
          await shot('action2');
        }
      }
      // 写真を選ぶ画面が開いていたら、1 枚目を選ぶ（選ぶと規則で入力の画面へ進むことが多い）
      if (await page.locator('.pp-cell').count()) {
        await page.locator('.pp-cell').first().click();
        result.steps.push('写真を選ぶ');
        await page.waitForTimeout(1500);
        await shot('picked');
      }
      // 3. 入力欄
      const hasForm = await page.locator('.gen-form').count();
      if (hasForm) {
        const texts = page.locator('.gen-form input.gf-text, .gen-form textarea.gf-text');
        for (let i = 0; i < await texts.count(); i++) { const el = texts.nth(i); const lab = await el.getAttribute('aria-label'); if (!(await el.inputValue())) await el.fill(sampleText(lab)); }
        const nums = page.locator('.gen-form input.gf-num');
        for (let i = 0; i < await nums.count(); i++) { const el = nums.nth(i); const lab = await el.getAttribute('aria-label'); if (!(await el.inputValue())) await el.fill(sampleNumber(lab)); }
        await shot('form');
        await page.evaluate(() => window.__stage.director.play([{ tap: 'button:保存' }, { wait: 900 }]));
        result.steps.push('保存');
      } else {
        // 時計などは少し進めて状態の変化を見る
        await page.evaluate(() => window.__stage.fastForward(5000));
      }
      await shot('after');
    }
    result.rowsAfter = await count();
    const s1 = await states();
    result.saved = result.rowsAfter > result.rowsBefore;
    result.changed = s1 !== s0;
    // 4. 2 つ目のタブ
    const tabs = await page.locator('.app-window .tabbar [role="tab"]').count();
    if (tabs > 1) {
      await page.evaluate(async () => { const el = window.__stage.phone.phone.querySelectorAll('.app-window .tabbar [role="tab"]')[1]; await window.__stage.director.tap(el); });
      await page.waitForTimeout(500);
      await shot('tab2');
      result.steps.push('2つ目のタブ');
    }
    result.warnings = await page.evaluate(() => window.__stage.view?.rt.warnings || []);
  } catch (e) {
    errors.push('試し: ' + e.message);
    try { await page.screenshot({ path: join(out, `${name}-${theme}-FAILED.png`) }); } catch { /* 撮れない */ }
  }
  page.off('console', onCons); page.off('pageerror', onErr); page.off('response', onResp);
  result.shots = shots.map((f) => basename(f));
  result.ok = result.opened && !errors.length && !result.warnings.length && (result.saved || result.changed || !result.acted ? true : false) && result.acted;
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const def = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const out = join(root, opt('out', 'out/gen/shots'));
  mkdirSync(out, { recursive: true });
  const sv = await startServer();
  const browser = await chromium.launch({ args: ['--lang=ja-JP', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await page.addInitScript(() => { window.__playwright = true; });
  const r = await tryApp(page, { port: sv.port, def, name: opt('name', basename(def, '.yaml')), out, theme: opt('theme', 'light') });
  console.log(JSON.stringify(r, null, 1));
  await browser.close(); sv.kill();
}
