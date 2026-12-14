// 持ち帰りの試験: ペルソナとは別の 12 の頼みごとを生成し、検査・秒・料金・大きさ・開いて主な操作ができたかを測る。
//   node gen/eval.mjs [--model gemini-3.8-flash] [--thinking low] [--only med,plant] [--run 名前] [--par 4] [--fixtures]
// 出力: out/gen/eval/<run>/results.json・<case>.yaml・shots/*.png。--fixtures で fixtures/gen/<case>.json（再生用）も書く。
// 質問が来たら最初の選択肢（おすすめ）で答える（答えも記録に残る）。
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { make, MODELS, logRecord, JPY_PER_USD, BUILDER } from './make.mjs';
import { CLAUDE_MODEL } from './claude-code.mjs';
import { startServer, tryApp } from './try-app.mjs';
import { closeOpenCheck } from './open-check.mjs';

const mockRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CASES = [
  { id: 'med', genre: '薬の飲み忘れ', text: '薬の飲み忘れを防ぎたい。朝と夜に飲む薬がある' },
  { id: 'plant', genre: '植物の水やり', text: 'ベランダの植物の水やりを忘れないようにしたい。鉢ごとに水やりの間隔が違う' },
  { id: 'height', genre: '子どもの身長', text: '子どもの身長を記録して、伸びをグラフで見たい' },
  { id: 'split', genre: '割り勘', text: '旅行の割り勘を計算したい。誰がいくら払ったかを入れると、一人いくらか出してほしい' },
  { id: 'reading', genre: '読書メモ', text: '読んだ本のメモを残したい。題名と著者と感想と、読み終わった日' },
  { id: 'vocab', genre: '英単語', text: '英単語を覚えたい。単語と意味を登録して、覚えたかどうか印をつけたい' },
  { id: 'sleep', genre: '睡眠', text: '寝た時刻と起きた時刻を記録して、睡眠時間の平均を知りたい' },
  { id: 'running', genre: 'ランニングのペース', text: 'ランニングの距離とタイムを入れたら、1kmあたりのペースを出してほしい' },
  { id: 'card', genre: '名刺の読み取り', text: 'もらった名刺をカメラで撮って、名前と会社と電話番号を読み取って残したい' },
  { id: 'stock', genre: '在庫', text: '家の日用品の在庫を管理したい。残りが少なくなったら分かるようにしたい' },
  { id: 'study', genre: '勉強のタイマー', text: '勉強の時間を計るタイマーがほしい。25分集中したら記録して、今日の合計を見たい' },
  { id: 'garbage', genre: 'ゴミの日', text: 'ゴミの日を忘れないようにしたい。曜日ごとに何のゴミか決まっていて、前の晩に知らせてほしい' },
];

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const builder = opt('builder', BUILDER); // claude（既定）/ gemini
  const model = opt('model', builder === 'claude' ? CLAUDE_MODEL : MODELS.build);
  const thinking = opt('thinking', 'low');
  const only = opt('only', null)?.split(',');
  const run = opt('run', `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}-${model}`);
  const dir = join(mockRoot, 'out', 'gen', 'eval', run);
  mkdirSync(join(dir, 'shots'), { recursive: true });
  const pool0 = opt('cases', null) ? JSON.parse(readFileSync(opt('cases', null), 'utf8')) : CASES; // --cases 頼みごとの JSON（{id, genre, text} の並び）
  const cases = pool0.filter((c) => !only || only.includes(c.id));
  console.error(`run ${run}: ${cases.length} 件、${model}（考える量 ${thinking}）`);
  // 1. 生成（並べて）
  const gens = await pool(cases, Number(opt('par', 4)), async (c) => {
    const models = { build: model, understand: opt('understand', MODELS.understand) };
    let job = await make({ builder, model, text: c.text, models, thinking, deploy: false, logName: `eval-${run}-${c.id}` });
    if (job.status === 'asking') job = await make({ job: job.id, answers: job.questions.map((q) => q.choices[0]), deploy: false });
    const rec = logRecord(job);
    if (rec.yaml) writeFileSync(join(dir, `${c.id}.yaml`), rec.yaml);
    if (args.includes('--fixtures') && rec.ok) { mkdirSync(join(mockRoot, 'fixtures', 'gen'), { recursive: true }); writeFileSync(join(mockRoot, 'fixtures', 'gen', `${c.id}.json`), JSON.stringify(rec, null, 1)); }
    console.error(`${c.id}: ${rec.ok ? '合格' : '不合格'} ${rec.seconds}s 直し${rec.repairs} ${rec.jpy}円 ${rec.result?.reason || ''}`);
    return { case: c, rec };
  });
  await closeOpenCheck();
  // 2. 開いて主な操作（Playwright）
  const sv = await startServer();
  const browser = await chromium.launch({ args: ['--lang=ja-JP', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await page.addInitScript(() => { window.__playwright = true; });
  for (const g of gens) {
    if (!g.rec.yaml) { g.tryRes = null; continue; }
    const rel = `/out/gen/eval/${run}/${g.case.id}.yaml`;
    g.tryRes = await tryApp(page, { port: sv.port, def: rel, name: g.case.id, out: join(dir, 'shots') });
    console.error(`  試し ${g.case.id}: ${g.tryRes.ok ? '動いた' : '動かない'} ${g.tryRes.steps.join(' → ')} ${[...g.tryRes.errors, ...g.tryRes.warnings].join(' / ').slice(0, 200)}`);
  }
  await browser.close(); sv.kill();
  // 3. まとめ
  const rows = gens.map((g) => {
    const r = g.rec, firstOk = r.checks?.[0]?.ok ?? false;
    return {
      id: g.case.id, genre: g.case.genre, text: g.case.text, ok: r.ok, first_ok: firstOk, repairs: r.repairs, seconds: r.seconds, usd: r.usd, jpy: r.jpy,
      tokens: r.tokens, size: r.size, name: r.result?.app?.name || null, questions: r.questions, answers: r.answers,
      reason: r.result?.reason || null, detail: r.result?.detail || null, checks: r.checks,
      tried: g.tryRes ? { ok: g.tryRes.ok, acted: g.tryRes.acted, saved: g.tryRes.saved, changed: g.tryRes.changed, steps: g.tryRes.steps, errors: g.tryRes.errors, warnings: g.tryRes.warnings, shots: g.tryRes.shots } : null,
    };
  });
  const n = rows.length, pass = rows.filter((r) => r.ok).length, first = rows.filter((r) => r.first_ok).length, worked = rows.filter((r) => r.tried?.ok).length;
  const avg = (k) => Math.round((rows.reduce((a, r) => a + (r[k] || 0), 0) / n) * 100) / 100;
  const summary = { run, builder, model, thinking, n, pass, first, worked, avg_seconds: avg('seconds'), avg_usd: Math.round(rows.reduce((a, r) => a + r.usd, 0) / n * 10000) / 10000, avg_jpy: Math.round(rows.reduce((a, r) => a + r.usd, 0) / n * JPY_PER_USD * 100) / 100, avg_repairs: avg('repairs') };
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ summary, rows }, null, 1));
  console.log(JSON.stringify(summary));
}
