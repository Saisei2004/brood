// ショーケースのページ（showcase/index.html）を作る。アプリ定義から部品と画面の型を数え、
// spec/tools/check.py で定義の大きさを測り、out/video の動画と shots/core の画面写真を並べる。
// 画面写真は縮小版（showcase/img/*.webp）を作り、押すと元の PNG を開く。動画の表紙は showcase/poster/*.jpg。
// 使い方: node tools/build-showcase.mjs   （先に tools/record-video.mjs と tools/make-reel.mjs で動画を作っておく）
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setSchema, parseDefinition } from '../src/core/loader.js';
import { Runtime } from '../src/core/runtime.js';
import { createNodePlatform, loadSql } from '../src/platform/node.js';
import '../src/blocks/index.js';
import '../src/blocks/ext/p08/song.js';   // おとしるべの画面の型の規則
import { inferLayout } from '../src/app/infer.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const factory = resolve(root, '..');
const outDir = join(root, 'showcase');
mkdirSync(join(outDir, 'img'), { recursive: true });
mkdirSync(join(outDir, 'poster'), { recursive: true });

// ペルソナの番号順。line は 1 行の説明、shots は主な画面写真（shots/core/<scenario>-<theme>-<name>.png）
const APPS = [
  { id: 'location_game', line: '街にいる架空の生き物を、歩いて探してカメラで捕まえる', shots: ['02-map-walking', '04-ar-scan', '05-ar-aim', '07-caught', '09-dex'] },
  { id: 'maps', line: '近所の店を探し、徒歩・電車・車を比べて、曲がり角を声で案内する', shots: ['01-explore', '04-detail', '06-route-walk', '11-nav-turn', '12-arrived'] },
  { id: 'activity', line: '走る・歩く・自転車を GPS で記録し、区間と週の推移で振り返る', shots: ['02-start-ready', '04-live-lap', '06-summary', '08-history-week', '10-detail'] },
  { id: 'pose_fitness', line: 'カメラで姿勢を見て回数を数え、フォームを声で直す', shots: ['02-home', '04-countdown', '05-active', '07-knee', '08-summary'] },
  { id: 'photo_editor', line: '写真を言葉で直す。「空を青く」と言えば、その部分だけ変わる', shots: ['03-editor', '05-adjust', '06-plan', '08-compare', '10-export'] },
  { id: 'journal', line: '文章・写真・声・場所・気分で毎日を残し、日付や地図で読み返す', shots: ['02-timeline', '03-editor-new', '05-voice', '07-editor-filled', '09-entry'] },
  { id: 'visual_lens', line: '映した物の名前・文字・訳を調べて残す', shots: ['01-live-look', '02-result-pothos', '03-ask-streaming', '06-live-translate', '08-done'] },
  { id: 'sound_id', line: '流れている曲を当て、周りの音を聞き分けて知らせる', shots: ['02-listening', '04-result', '08-history', '13-alert', '20-teach-result'] },
  { id: 'meal_log', line: '料理を真上から撮って、料理と量を判定して記録する', shots: ['02-shoot', '04-result', '06-today', '07-review', '10-deployed'] },
  { id: 'home_control', line: '家の照明やエアコンを押して動かし、場面でまとめて切り替える', shots: ['01-home', '02-sending', '04-light-detail', '05-scene-undo', '08-bedroom'] },
];
const TPL = { T01: '一覧＋詳細', T02: '地図＋下シート', T03: 'カメラ全画面', T04: '記録中', T05: 'エディタ', T06: 'ダッシュボード', T07: 'フォーム', T08: '初回・権限', T09: '設定', T10: '1ボタン待受', T11: '結果・まとめ', T12: 'タイムライン' };
const KIND = { input: '入力', proc: '処理', recipe: 'レシピ', output: '出力', data: 'データ', ctrl: '制御', ui: '画面' };

setSchema(JSON.parse(readFileSync(join(factory, 'spec', 'app-definition.schema.json'), 'utf8')));
const SQL = await loadSql();
const index = JSON.parse(readFileSync(join(root, 'apps', 'index.json'), 'utf8'));

const apps = [];
for (const a of APPS) {
  const entry = index.apps.find((x) => x.id === a.id);
  const defPath = join(factory, 'spec', entry.definition.replace(/^\/spec\//, ''));
  const { def } = parseDefinition(readFileSync(defPath, 'utf8'));
  // 部品: nodes の型と、画面に置いた ui.* の型（種類の数）
  const types = new Set(Object.values(def.nodes || {}).map((n) => n.type));
  walk(def.screens, (o) => { if (typeof o.type === 'string' && /^ui\./.test(o.type)) types.add(o.type); });
  const byKind = {};
  for (const t of types) { const k = t.split('.')[0]; (byKind[k] ||= []).push(t); }
  // 画面の型: 定義の画面とレシピが作る画面（実行系を Node で起こして数える）。タブの入れ物は数えない
  const rt = new Runtime({ def, SQL, platform: createNodePlatform({ mockRoot: root }), perms: {} });
  await rt.init();
  const screens = { ...rt.virtualScreens, ...def.screens };
  const tpl = {};
  for (const [sid, sd] of Object.entries(screens)) { if (sd.type === 'tabs') continue; const k = inferLayout(sd, rt, sid).template; tpl[k] = (tpl[k] || 0) + 1; }
  rt.dispose?.();
  // 定義の大きさ（check.py）
  const chk = spawnSync('python', [join(factory, 'spec', 'tools', 'check.py'), defPath], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const m = /生\s*([\d.]+KB)\s*\/\s*gzip\s*([\d.]+KB)/.exec(chk.stdout || '');
  const size = m ? { raw: m[1], gz: m[2] } : null;
  if (!size) console.error(`${a.id}: check.py の値を読めません`, chk.stdout, chk.stderr);
  // 動画と画面写真
  const vjson = join(root, 'out', 'video', `${a.id}.json`);
  const vj = existsSync(vjson) ? JSON.parse(readFileSync(vjson, 'utf8')) : null;
  const video = vj ? { file: `${a.id}.mp4`, seconds: vj.seconds, fast: (vj.fast || []).length > 0 } : null;
  if (video) poster(a.id, 2.5);
  for (const s of a.shots) for (const th of ['light', 'dark']) thumb(`${a.id}-${th}-${s}`);
  apps.push({ ...a, name: def.meta.name, accent: def.meta.accent, defFile: defPath.slice(factory.length + 1).replace(/\\/g, '/'), byKind, nTypes: types.size, tpl, nScreens: Object.values(tpl).reduce((x, y) => x + y, 0), size, tests: (def.tests || []).length, video });
}
poster('showcase_make', 9.5);
poster('showcase_host', 3.2);

// 生成（GEN-EVAL）: 12 件の結果。割り勘は r5-split（proc.settle）に差し替える
const genRun = (run) => { const p = join(root, 'out', 'gen', 'eval', run, 'results.json'); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; };
const g4 = genRun('r4-flash'), g5 = genRun('r5-split');
const gen = g4 ? { summary: g4.summary, rows: g4.rows.map((r) => ({ ...r, run: 'r4-flash' })) } : null;
if (gen && g5) { const s5 = g5.rows.find((r) => r.id === 'split'); const i = gen.rows.findIndex((r) => r.id === 'split'); if (s5 && i >= 0) gen.rows[i] = { ...s5, run: 'r5-split', redo: true }; }
const genImg = (run, f) => {
  const src = join(root, 'out', 'gen', 'eval', run, 'shots', f), dst = join(outDir, 'img', `gen-${run}-${f.replace(/\.png$/, '')}.webp`);
  if (!existsSync(src)) return null;
  if (newer(src, dst)) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', 'scale=300:-1:flags=lanczos', '-c:v', 'libwebp', '-quality', '84', dst]);
  return `img/gen-${run}-${f.replace(/\.png$/, '')}.webp`;
};
// 土台の見どころの写真
const HOST_SHOTS = [['01-inbox', '通知はアプリごとにまとまる'], ['02-deeplink', '押すとその出来事の行へ'], ['03-remind-parsed', '言葉でリマインダー'], ['04-plan', 'まとめて頼むは確かめてから'], ['06-fired', '時刻に鳴る'], ['07-journal', '帯から書く画面へ']];
for (const [s] of HOST_SHOTS) { thumb(`showcase_host-light-${s}`); thumb(`showcase_host-dark-${s}`); }
poster('highlights', 1.6);
const vinfo = (n) => { const p = join(root, 'out', 'video', `${n}.json`); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; };

writeFileSync(join(outDir, 'index.html'), page());
console.log(JSON.stringify(apps.map((a) => ({ id: a.id, parts: a.nTypes, screens: a.nScreens, size: a.size, tests: a.tests, video: a.video?.seconds })), null, 0));

// ---------- 生成・土台の段 ----------
function genSection() {
  if (!gen) return '';
  const rows = gen.rows;
  // 数は 12 件を一度に回した r4 の値（割り勘の作り直しは別に書く）
  const sm = gen.summary;
  const n = sm.n, ok = sm.pass, worked = rows.filter((r) => r.tried?.ok).length, first = sm.first;
  const avg = (k) => (k === 'seconds' ? sm.avg_seconds : sm.avg_jpy);
  const cards = rows.map((r) => {
    const pick = (k) => (r.tried?.shots || []).find((f) => f.endsWith(`-light-${k}.png`));
    const sh = [pick('after') || pick('home'), pick('form') || pick('action') || pick('tab2')].filter(Boolean);
    const imgs = sh.map((f) => { const src = genImg(r.run, f); return src ? `<img loading="lazy" width="150" height="315" src="${src}" alt="${esc(r.name)}の画面">` : ''; }).join('');
    return `<li class="gcase"><div class="gimgs">${imgs}</div><div class="gtext"><h3>${esc(r.name)}</h3><p class="ask">「${esc(r.text)}」</p><p class="gmeta">${r.seconds.toFixed(1)} 秒・${r.jpy.toFixed(1)} 円・${r.tried?.ok ? '開いて主な操作が動いた' : '動かない所あり'}${r.redo ? '・割り勘の部品で作り直し' : ''}</p></div></li>`;
  }).join('');
  return `
  <section class="gen" id="gen" aria-labelledby="gen-h">
    <div class="wrap">
      <h2 id="gen-h">生成</h2>
      <p class="lead2">頼みの文から PC の AI（${esc(gen.summary.model)}）がアプリ定義を書き、検査を通ったものを開いて、主な操作を自動で試しました。12 件の頼みは、どれも見本に無い物です。数字は 12 件を一度に回した時の値です。割り勘だけは、割り勘の部品を足した後に作り直した物（${(() => { const r = rows.find((x) => x.redo); return r ? `${r.seconds.toFixed(1)} 秒・${r.jpy.toFixed(1)} 円` : ''; })()}）を載せています。</p>
      <dl class="counts">
        <div><dt>検査に通った</dt><dd>${ok}/${n}</dd></div>
        <div><dt>開いて動いた</dt><dd>${worked}/${n}</dd></div>
        <div><dt>1 回で通った</dt><dd>${first}/${n}</dd></div>
        <div><dt>1 件の時間</dt><dd>${avg('seconds').toFixed(1)}<small> 秒</small></dd></div>
        <div><dt>1 件の費用</dt><dd>${avg('jpy').toFixed(1)}<small> 円</small></dd></div>
      </dl>
      <ul class="gcases">${cards}</ul>
    </div>
  </section>`;
}
function hostSection() {
  const hv = vinfo('showcase_host');
  const shots = HOST_SHOTS.map(([s, cap]) => `<figure class="hshot"><a class="shot" href="../shots/core/showcase_host-light-${s}.png" data-light="../shots/core/showcase_host-light-${s}.png" data-dark="../shots/core/showcase_host-dark-${s}.png"><img loading="lazy" width="428" height="900" src="img/showcase_host-light-${s}.webp" data-light="img/showcase_host-light-${s}.webp" data-dark="img/showcase_host-dark-${s}.webp" alt="${esc(cap)}"></a><figcaption>${esc(cap)}</figcaption></figure>`).join('');
  return `
  <section class="host" id="host" aria-labelledby="host-h">
    <div class="wrap grid">
      <div>
        <h2 id="host-h">土台</h2>
        <p class="lead2">小アプリの外側は土台が受け持ちます。通知はアプリごとに束ねて、押すとその出来事の行を開いて光らせます。リマインダーは言葉で頼めば時刻と開く画面が埋まり、「まとめて頼む」は話した頼みを人の言葉の一覧にして、確かめてから行います。${hv ? `動画 ${dur(hv.seconds)}・音なし` : ''}</p>
        <div class="hshots">${shots}</div>
      </div>
      <div>${hv ? videoEl('showcase_host', '土台の動画') : '<p class="none">動画はまだありません</p>'}</div>
    </div>
  </section>`;
}

// ---------- 道具 ----------
function walk(o, fn) { if (!o || typeof o !== 'object') return; if (!Array.isArray(o)) fn(o); for (const v of Object.values(o)) walk(v, fn); }
function newer(src, dst) { return !existsSync(dst) || statSync(src).mtimeMs > statSync(dst).mtimeMs; }
function thumb(name) {
  const src = join(root, 'shots', 'core', `${name}.png`), dst = join(outDir, 'img', `${name}.webp`);
  if (!existsSync(src)) { console.error(`画面写真がありません: ${name}`); return; }
  if (newer(src, dst)) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', 'scale=428:-1:flags=lanczos', '-c:v', 'libwebp', '-quality', '86', dst]);
}
function poster(name, at) {
  const src = join(root, 'out', 'video', `${name}.mp4`), dst = join(outDir, 'poster', `${name}.jpg`);
  if (!existsSync(src)) return;
  if (newer(src, dst)) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', 'scale=540:-1', '-q:v', '4', dst]);
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function dur(sec) { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function videoEl(name, label) {
  return `<video class="vid" src="../out/video/${name}.mp4" poster="poster/${name}.jpg" controls muted playsinline preload="none" aria-label="${esc(label)}"></video>`;
}

function appSection(a, i) {
  const kinds = Object.keys(KIND).filter((k) => a.byKind[k]);
  const parts = kinds.map((k) => `<li><span class="k">${KIND[k]}</span><span class="v">${a.byKind[k].sort().map((t) => `<code>${esc(t)}</code>`).join(' ')}</span></li>`).join('');
  const tpls = Object.entries(a.tpl).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([t, n]) => `<li><code>${t}</code> ${TPL[t] || ''}${n > 1 ? `<span class="n">×${n}</span>` : ''}</li>`).join('');
  const shots = a.shots.map((s) => `<a class="shot" href="../shots/core/${a.id}-light-${s}.png" data-light="../shots/core/${a.id}-light-${s}.png" data-dark="../shots/core/${a.id}-dark-${s}.png"><img loading="lazy" width="428" height="900" src="img/${a.id}-light-${s}.webp" data-light="img/${a.id}-light-${s}.webp" data-dark="img/${a.id}-dark-${s}.webp" alt="${esc(a.name)}の画面 ${esc(s.replace(/^\d+-/, ''))}"></a>`).join('');
  return `
<section class="app" id="${a.id}" data-accent="${a.accent}">
  <div class="app-main">
    <div class="app-text">
      <p class="num">${String(i + 1).padStart(2, '0')}</p>
      <h2>${esc(a.name)}</h2>
      <p class="line">${esc(a.line)}</p>
      <dl class="facts">
        <div><dt>部品</dt><dd><b>${a.nTypes}</b> 種</dd></div>
        <div><dt>画面</dt><dd><b>${a.nScreens}</b> 枚</dd></div>
        <div><dt>定義の大きさ</dt><dd><b>${a.size ? a.size.gz : '—'}</b> gzip<span class="sub">${a.size ? `生 ${a.size.raw}` : ''}</span></dd></div>
        <div><dt>試験</dt><dd><b>${a.tests}</b> 本</dd></div>
      </dl>
      <div class="made-of">
        <h3>何でできているか</h3>
        <p class="sum">部品　${kinds.map((k) => `${KIND[k]} ${a.byKind[k].length}`).join('・')}</p>
        <ul class="tpls">${tpls}</ul>
        <details>
          <summary>部品の一覧</summary>
          <ul class="parts">${parts}</ul>
          <p class="src">定義 <code>${esc(a.defFile)}</code></p>
        </details>
      </div>
    </div>
    <figure class="app-video">${a.video ? videoEl(a.id, `${a.name}を使っている様子`) : '<p class="none">動画はまだありません</p>'}${a.video ? `<figcaption>${dur(a.video.seconds)}・音なし${a.video.fast ? '・早送りの所は速めて縮めています' : ''}</figcaption>` : ''}</figure>
  </div>
  <div class="shots">${shots}</div>
</section>`;
}

function page() {
  const make = vinfo('showcase_make'), hl = vinfo('highlights');
  const totalParts = new Set(apps.flatMap((a) => Object.values(a.byKind).flat())).size;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>app-factory 小アプリ 10 本</title>
<style>
:root {
  --bg: #FFFFFF; --bg-alt: #F5F5F7; --text: #1D1D1F; --text-2: #6E6E73; --line: #D2D2D7; --link: #0A63D6;
  --font: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", sans-serif;
  --mono: ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace;
}
[data-accent="green"] { --acc: #1E7B34; } [data-accent="blue"] { --acc: #0A63D6; } [data-accent="orange"] { --acc: #B45309; }
[data-accent="teal"] { --acc: #0F766E; } [data-accent="purple"] { --acc: #8233C2; } [data-accent="indigo"] { --acc: #4B4FD1; }
[data-accent="cyan"] { --acc: #0E7490; } [data-accent="pink"] { --acc: #C2185B; } [data-accent="yellow"], [data-accent="amber"] { --acc: #8A6100; }
[data-accent="red"], [data-accent="coral"] { --acc: #C2410C; } [data-accent="mint"] { --acc: #0B7558; }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-padding-top: 64px; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--font); font-size: 17px; line-height: 1.6; -webkit-font-smoothing: antialiased; }
a { color: var(--link); text-decoration: none; }
a:hover { text-decoration: underline; }
code { font-family: var(--mono); font-size: 0.86em; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 28px; }

/* 上の段: 題名・アプリへの道・ライト/ダーク */
.bar { position: sticky; top: 0; z-index: 10; background: rgba(255, 255, 255, 0.92); -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px); border-bottom: 1px solid rgba(0, 0, 0, 0.08); }
.bar .wrap { display: flex; align-items: center; gap: 20px; height: 52px; }
.bar .title { font-weight: 600; font-size: 15px; white-space: nowrap; color: var(--text); }
.bar nav { flex: 1; overflow-x: auto; scrollbar-width: none; }
.bar nav ol { display: flex; gap: 18px; list-style: none; margin: 0; padding: 0; font-size: 13px; white-space: nowrap; }
.bar nav a { color: var(--text-2); }
.bar nav a:hover { color: var(--text); text-decoration: none; }
.seg { display: inline-flex; padding: 2px; border-radius: 9px; background: #E8E8ED; flex: none; }
.seg button { font: inherit; font-size: 13px; border: 0; background: transparent; color: var(--text); padding: 4px 12px; border-radius: 7px; cursor: pointer; }
.seg button[aria-pressed="true"] { background: #FFFFFF; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); font-weight: 600; }

/* 始まり */
.intro { padding-top: 72px; padding-bottom: 40px; }
.intro h1 { font-size: 48px; line-height: 1.12; letter-spacing: -0.01em; margin: 0; font-weight: 700; }
.intro .lead { font-size: 21px; line-height: 1.5; color: var(--text-2); margin: 18px 0 0; max-width: 40em; }
.intro .counts, .gen .counts { display: flex; gap: 40px; margin: 36px 0 0; padding: 0; }
.intro .counts div, .gen .counts div { display: flex; flex-direction: column; }
.intro .counts dt, .gen .counts dt { font-size: 13px; color: var(--text-2); order: 2; }
.intro .counts dd, .gen .counts dd { margin: 0; font-size: 32px; font-weight: 600; font-variant-numeric: tabular-nums; }

.films { background: var(--bg-alt); padding: 56px 0 64px; }
.gen, .host { padding: 64px 0; border-top: 1px solid var(--line, rgba(0,0,0,.08)); }
.host { background: var(--bg-alt); }
.gen h2, .host h2 { font-size: 28px; margin: 0; }
.lead2 { color: var(--text-2); font-size: 15px; max-width: 46em; margin: 8px 0 24px; }
.gcases { list-style: none; padding: 0; margin: 28px 0 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 28px 32px; }
.gcase { display: grid; grid-template-columns: auto 1fr; gap: 16px; align-items: start; }
.gimgs { display: flex; gap: 6px; }
.gimgs img { width: 92px; height: auto; border-radius: 12px; display: block; }
.gtext h3 { font-size: 17px; margin: 0 0 4px; }
.gtext .ask { margin: 0 0 6px; font-size: 14px; }
.gtext .gmeta { margin: 0; font-size: 13px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.host .grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 48px; align-items: start; }
.hshots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.hshot { margin: 0; }
.hshot img { width: 100%; height: auto; display: block; }
.hshot figcaption { font-size: 13px; color: var(--text-2); margin-top: 6px; }
.counts small { font-size: 14px; font-weight: 500; }
.films .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; }
.films h2 { font-size: 28px; margin: 0; }
.films p { color: var(--text-2); margin: 6px 0 20px; font-size: 15px; }
.films .vid { max-height: 78vh; }

/* アプリ */
.app { padding: 72px 0 64px; border-top: 1px solid var(--line); }
.app:first-of-type { border-top: 0; }
.app-main { display: grid; grid-template-columns: 1fr 340px; gap: 56px; align-items: start; }
.num { margin: 0; font-size: 15px; color: var(--acc); font-weight: 600; font-variant-numeric: tabular-nums; }
.app h2 { font-size: 40px; line-height: 1.15; margin: 4px 0 0; font-weight: 700; }
.line { font-size: 21px; line-height: 1.5; margin: 12px 0 0; color: var(--text); max-width: 28em; }
.facts { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; gap: 0 36px; margin: 36px 0 0; }
.facts div { display: flex; flex-direction: column; }
.facts dt { font-size: 13px; color: var(--text-2); order: 2; }
.facts dd { margin: 0; font-size: 15px; color: var(--text-2); white-space: nowrap; }
.facts dd b { font-size: 28px; color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; margin-right: 2px; }
.facts .sub { display: block; font-size: 12px; line-height: 1.3; }
.made-of { margin-top: 36px; font-size: 14px; max-width: 560px; }
.made-of h3 { font-size: 13px; color: var(--text-2); font-weight: 600; margin: 0 0 8px; }
.made-of .sum { margin: 0 0 6px; }
.made-of details { margin-top: 14px; }
.made-of summary { cursor: pointer; color: var(--link); font-size: 14px; list-style: none; margin-bottom: 8px; }
.made-of summary::-webkit-details-marker { display: none; }
.made-of summary::after { content: " ›"; }
.made-of details[open] summary::after { content: ""; }
.made-of ul { list-style: none; margin: 0; padding: 0; }
.parts li { display: grid; grid-template-columns: 4.5em 1fr; gap: 8px; padding: 6px 0; border-top: 1px solid #ECECF0; }
.parts .k { color: var(--text-2); }
.parts code { display: inline-block; margin: 0 10px 2px 0; color: var(--text); }
.tpls { display: flex; flex-wrap: wrap; gap: 4px 22px; }
.tpls code { color: var(--text-2); margin-right: 4px; }
.tpls .n { color: var(--text-2); margin-left: 4px; font-variant-numeric: tabular-nums; }
.made-of .src { color: var(--text-2); margin: 16px 0 0; }
.app-video { margin: 0; }
.vid { display: block; width: 100%; height: auto; aspect-ratio: 9 / 16; background: var(--bg-alt); border-radius: 18px; }
figcaption { font-size: 13px; color: var(--text-2); margin-top: 8px; text-align: center; }
.none { color: var(--text-2); }
.shots { display: grid; grid-template-columns: repeat(5, 1fr); gap: 20px; margin-top: 48px; padding: 28px; background: var(--bg-alt); border-radius: 18px; }
body.dark-shots .shots { background: #1D1D1F; }
.shot { display: block; }
.shot img { display: block; width: 100%; height: auto; }

footer { border-top: 1px solid var(--line); padding: 28px 0 56px; font-size: 13px; color: var(--text-2); }
footer p { margin: 4px 0; }

@media (max-width: 860px) {
  .intro h1 { font-size: 36px; }
  .films .grid, .app-main { grid-template-columns: 1fr; }
  .app-video { max-width: 340px; }
  .facts { grid-template-columns: repeat(2, auto); gap: 16px 36px; }
  .shots { grid-template-columns: repeat(3, 1fr); padding: 16px; gap: 12px; }
  .bar nav { display: none; }
  .bar .wrap { justify-content: space-between; }
}
</style>
</head>
<body>
<header class="bar">
  <div class="wrap">
    <span class="title">app-factory</span>
    <nav aria-label="小アプリ"><ol>${apps.map((a) => `<li><a href="#${a.id}">${esc(a.name)}</a></li>`).join('')}<li><a href="#gen">生成</a></li><li><a href="#host">土台</a></li></ol></nav>
    <div class="seg" role="group" aria-label="画面写真の見た目"><button type="button" data-theme="light" aria-pressed="true">ライト</button><button type="button" data-theme="dark" aria-pressed="false">ダーク</button></div>
  </div>
</header>
<main>
  <div class="wrap intro">
    <h1>話して頼むと、その場で小アプリができる。</h1>
    <p class="lead">iPhone の中の「もう一つのホーム画面」に、自分専用の小さなアプリを並べます。頼むと PC の AI がアプリ定義を書き、土台の部品と画面の型で組み立てます。下の 10 本は、その定義を模擬で動かしたものです。</p>
    <dl class="counts">
      <div><dt>小アプリ</dt><dd>${apps.length}</dd></div>
      <div><dt>使った部品の種類</dt><dd>${totalParts}</dd></div>
      <div><dt>画面</dt><dd>${apps.reduce((n, a) => n + a.nScreens, 0)}</dd></div>
      <div><dt>試験</dt><dd>${apps.reduce((n, a) => n + a.tests, 0)}</dd></div>
    </dl>
  </div>
  <section class="films" aria-label="動画">
    <div class="wrap grid">
      <div>
        <h2>作るところ</h2>
        <p>ランチャーの「作る」で話して頼む → 作成中に質問に答える → できたら開く。触って話して直し、録画して試験に使う。${make ? `${dur(make.seconds)}・音なし` : ''}</p>
        ${videoEl('showcase_make', '作るところの動画')}
      </div>
      <div>
        <h2>10 本の総集編</h2>
        <p>作るところ、各アプリの見どころ、土台を約 20 秒ずつ。${hl ? `${dur(hl.seconds)}・音なし` : ''}</p>
        ${videoEl('highlights', '10 本の総集編')}
      </div>
    </div>
  </section>
  <div class="wrap">
${apps.map(appSection).join('\n')}
  </div>
${genSection()}
${hostSection()}
</main>
<footer>
  <div class="wrap">
    <p>画面はすべて模擬（mock）の描画です。カメラ・地図・音は録画の再生で、実機の動作ではありません。声は字幕で出しています。</p>
    <p>部品は定義の nodes と画面に置いた ui.* の種類の数、画面はレシピが作る画面を含む数（タブの入れ物を除く）、定義の大きさは spec/tools/check.py の値（tests を除く本体、最小化した JSON）です。</p>
  </div>
</footer>
<script>
// 画面写真のライト/ダーク
const btns = document.querySelectorAll('.seg button');
for (const b of btns) b.addEventListener('click', () => {
  const t = b.dataset.theme;
  btns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  document.body.classList.toggle('dark-shots', t === 'dark');
  document.querySelectorAll('.shot').forEach((a) => { a.href = a.dataset[t]; const img = a.querySelector('img'); img.src = img.dataset[t]; });
});
// 動画は同時に 1 本だけ再生
document.addEventListener('play', (e) => { document.querySelectorAll('video').forEach((v) => { if (v !== e.target) v.pause(); }); }, true);
</script>
</body>
</html>
`;
}
