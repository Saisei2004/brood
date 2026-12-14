#!/usr/bin/env node
// 録画での試験の実行器（ブラウザなし）。PC の MCP の test_run が呼ぶ。
//   node simulator/tools/run-test.mjs --app <id> --test <試験id> [--def <yaml>] [--rec <json>] [--quiet]
// カレントディレクトリは app-factory でも mock でもよい。
// アプリ定義: --def ＞ 環境変数 BROOD_APP_FILE ＞ $BROOD_STORE/apps/<id> の最新版 ＞ simulator/apps/index.json ＞ spec/examples の meta.id 一致
// 録画: tests[].recording の rec://<app>/<name> を $BROOD_STORE/recordings/<app>/<name>/data.json、無ければ simulator/fixtures/rec/<app>/<name>.json から読む
// 出力: 標準出力の最後の 1 行に結果の JSON。合格なら終了コード 0、不合格 1、実行できない 2。
//
// expect の式で使えるもの（実行系の式の言葉に、試験の関数を足した物）:
//   count(表)                  表の行の数（削除済みを除く）。count(a.ev) は出来事 a.ev の数
//   a.ev[0]・a.ev[2]           出来事の列の n 番目の時刻（ms。0 から数える）
//   exact_rate(表)             その表の行のうち reps（回数の列）が label.count と同じ割合
//   recall(表, label.bad_form) ラベルの悪いフォームのうち、前後 2.5 秒に表の行がある割合
//   <部品>.state_at(t)         その時刻の部品の state（例 sets.state_at(label.out + 1.5s)）
//   p95(a.ev - b.ev)           出来事 b のあと最初の a までの遅れ（ms）の 95 パーセンタイル（p50 も可）
//   label.count / label.out / label.bad_form   録画のラベルから作った正解
//   時間は 300ms・1.5s のように書ける（ms の数になる）

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setSchema, parseDefinition } from '../src/core/loader.js';
import { Runtime } from '../src/core/runtime.js';
import { evaluate, truthy } from '../src/core/expr.js';
import { normalizeRec, recTruth } from '../src/sim/recording.js';
import { createNodePlatform, loadSql } from '../src/platform/node.js';
import '../src/blocks/index.js';

const mockRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const factoryRoot = resolve(mockRoot, '..');
const args = parseArgs(process.argv.slice(2));

function parseArgs(a) { const o = {}; for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } return o; }
// 書き終えてから終える（Windows で書き込み中に exit すると libuv の assert で落ちることがある）
// 最後の結果は exit せずに終える（Windows で実行系の後に process.exit すると libuv の assert で落ちることがある）
function done(result, code) { process.exitCode = code; process.stdout.write(JSON.stringify(result) + '\n'); }
function fail(msg, extra = {}) { process.stdout.write(JSON.stringify({ ok: false, pass: false, error: msg, app: args.app, test: args.test, ...extra }) + '\n'); process.exit(2); }

if (!args.app || !args.test) fail('使い方: node simulator/tools/run-test.mjs --app <id> --test <試験id>');

// ---- アプリ定義を探す ----
function findDefinition(id) {
  if (args.def) return resolve(args.def);
  if (process.env.BROOD_APP_FILE && existsSync(process.env.BROOD_APP_FILE)) return process.env.BROOD_APP_FILE;
  const store = process.env.BROOD_STORE || join(factoryRoot, 'store');
  const vdir = join(store, 'apps', id, 'versions');
  if (existsSync(vdir)) { const v = readdirSync(vdir).filter((f) => f.endsWith('.yaml')).sort().at(-1); if (v) return join(vdir, v); }
  try {
    const idx = JSON.parse(readFileSync(join(mockRoot, 'apps', 'index.json'), 'utf8'));
    const a = idx.apps.find((x) => x.id === id && x.definition);
    if (a) { const p = a.definition.startsWith('/spec/') ? join(factoryRoot, 'spec', a.definition.slice(6)) : join(mockRoot, a.definition); if (existsSync(p)) return p; }
  } catch { /* 次へ */ }
  const ex = join(factoryRoot, 'spec', 'examples');
  for (const f of existsSync(ex) ? readdirSync(ex) : []) {
    const text = readFileSync(join(ex, f), 'utf8');
    if (new RegExp(`^\\s+id:\\s*${id}\\s*$`, 'm').test(text)) return join(ex, f);
  }
  return null;
}

function findRecording(uri) {
  if (args.rec) return resolve(args.rec);
  const m = /^rec:\/\/([^/]+)\/(.+)$/.exec(uri || '');
  if (!m) return null;
  const store = process.env.BROOD_STORE || join(factoryRoot, 'store');
  const cands = [join(store, 'recordings', m[1], m[2], 'data.json'), join(mockRoot, 'fixtures', 'rec', m[1], `${m[2]}.json`)];
  return cands.find((p) => existsSync(p)) || null;
}

const defPath = findDefinition(args.app);
if (!defPath) fail(`アプリ定義が見つかりません: ${args.app}`);
setSchema(JSON.parse(readFileSync(join(factoryRoot, 'spec', 'app-definition.schema.json'), 'utf8')));
const { def, ok: schemaOk, errors } = parseDefinition(readFileSync(defPath, 'utf8'));
if (!schemaOk) fail('アプリ定義がスキーマに合いません', { definition: defPath, errors: errors.slice(0, 10) });
const test = (def.tests || []).find((t) => t.id === args.test);
if (!test) fail(`試験がありません: ${args.test}（あるもの: ${(def.tests || []).map((t) => t.id).join(', ')}）`, { definition: defPath });
const recPath = findRecording(test.recording);
if (!recPath) fail(`録画が見つかりません: ${test.recording}`, { definition: defPath });
let rec;
try { rec = normalizeRec(JSON.parse(readFileSync(recPath, 'utf8'))); } catch (e) { fail(`録画を読めません: ${e.message}`, { recording: recPath }); }

// ---- 動かす ----
const t0 = Date.now();
const SQL = await loadSql();
const rt = new Runtime({ def, SQL, platform: createNodePlatform({ mockRoot }), replay: rec, perms: { microphone: true, camera: true } });
await rt.init();
// 出来事の記録は始める前に付ける（app.open の規則や入口の動作が出す最初の出来事も列に入る）
const timelines = new Map();   // '部品.出来事' -> [t]
rt.on('event', (e) => { if (!timelines.has(e.evt)) timelines.set(e.evt, []); timelines.get(e.evt).push(e.t); });
rt.start();
// 意図（entry_points の intent）から始める＝ショートカットで開いたのと同じ
const ep = Object.values(def.meta?.entry_points || {}).find((e) => e.do) || null;
if (ep) rt.exec(ep.do);

const states = new Map();      // 部品 id -> [{t, state}]
const sample = () => { for (const [id, n] of rt.nodes) if ('state' in n.out && typeof n.out.state === 'string') { const a = states.get(id) || []; if (a.at(-1)?.state !== n.out.state) a.push({ t: rt.t, state: n.out.state }); states.set(id, a); } };
const total = (rec.duration_ms || 30000) + 3000;
while (rt.t < total) { rt.advance(1000 / 30); sample(); }

// ---- 判定 ----
const truth = recTruth(rec);
const tableRows = (t) => { if (!rt.db.has(t)) throw new Error(`表がありません: ${t}`); return rt.db.all(`SELECT * FROM "${t}"${rt.db.tables[t].withDeleted ? ' WHERE deleted_at IS NULL' : ''}`, [], t); };
const toSim = (wall) => wall - rt.startedAt;
const pct = (arr, p) => { if (!arr?.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const fns = {
  count: { lazy: true, call: null },
  exact_rate: { lazy: true },
  recall: { lazy: true },
  p95: (x) => pct(x, 95), p50: (x) => pct(x, 50), mean: (x) => (x?.length ? x.reduce((a, b) => a + b, 0) / x.length : null),
};
// 表の名前は文字ではなく名前で書かれるので、引数の木を見て名前を取る
const nameArg = (node) => (node.k === 'id' ? node.name : null);
// count(表) は表の行の数。count(a.b) のように出来事（や列）を渡すと、その数（出来事の種類ごとの数）
fns.count = Object.assign((argsN, ctx, ev) => {
  const name = nameArg(argsN[0]);
  if (name && rt.db.has(name)) return tableRows(name).length;
  const v = ev(argsN[0], ctx);
  if (Array.isArray(v)) return v.length;
  if (name) return tableRows(name).length;   // 表が無い時のいつもの失敗
  return v == null ? 0 : 1;
}, { lazy: true });
fns.exact_rate = Object.assign((argsN) => { const r = tableRows(nameArg(argsN[0])); return r.length ? r.filter((x) => Number(x.reps_corrected ?? x.reps) === truth.count).length / r.length : 0; }, { lazy: true });
fns.recall = Object.assign((argsN, ctx, ev) => {
  const rows = tableRows(nameArg(argsN[0]));
  const labels = ev(argsN[1], ctx) || [];
  if (!labels.length) return 1;
  const hit = labels.filter((l) => rows.some((r) => Math.abs(toSim(r.created_at) - l.t) <= 2500));
  return hit.length / labels.length;
}, { lazy: true });
for (const id of rt.nodes.keys()) fns[`${id}.state_at`] = (t) => { const a = states.get(id) || []; let s = a[0]?.state ?? null; for (const x of a) if (x.t <= t) s = x.state; return s; };

const ctx = {
  fns,
  resolve: (n) => (n === 'label' ? truth : rt.ref(n)),
  resolvePath: (p) => {
    if (p[0] === 'label') return p.slice(1).reduce((o, k) => o?.[k], truth);
    const key = p.join('.');
    // a.ev[0] のような添字: 出来事の列の n 番目
    if (p.length >= 3 && /^-?\d+$/.test(p.at(-1))) {
      const k = p.slice(0, -1).join('.');
      const ok = timelines.has(k) || (p.length === 3 && rt.nodes.has(p[0]) && !(p[1] in (rt.nodes.get(p[0]).out)));
      if (ok) { const a = timelines.get(k) || []; const i = Number(p.at(-1)); return a.at(i) ?? null; }
    }
    if (timelines.has(key) || (p.length === 2 && rt.nodes.has(p[0]) && !(p[1] in (rt.nodes.get(p[0]).out)))) return timelines.get(key) || [];
    return rt.resolvePath(p);
  },
  // 出来事の列どうしの引き算 = 遅れの列
  binHook: (op, l, r) => {
    if (op !== '-' || !Array.isArray(l) || !Array.isArray(r)) return undefined;
    const lat = [];
    for (const b of r) { const a = l.find((x) => x >= b - 1e-6); if (a != null) lat.push(a - b); }
    return lat;
  },
};
const expects = Array.isArray(test.expect) ? test.expect : [test.expect];
const results = expects.map((ex) => {
  try {
    const value = evaluate(ex, ctx);
    // 式の左辺の値（測った値）も返す
    const m = /^(.*?)(<=|>=|==|!=|<|>)(.*)$/.exec(ex);
    let measured;
    if (m) { try { measured = evaluate(m[1].trim(), ctx); } catch { /* 無し */ } }
    return { expect: ex, pass: truthy(value), measured: roundAll(measured) };
  } catch (e) { return { expect: ex, pass: false, error: e.message }; }
});
const pass = results.every((r) => r.pass);
function roundAll(v) { return typeof v === 'number' ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.slice(0, 50).map(roundAll) : v; }

const setsTable = Object.keys(def.data?.tables || {}).includes('sets') ? tableRows('sets').map((s) => ({ reps: s.reps, partial: s.partial, avg_score: s.avg_score })) : undefined;
done({
  ok: true, pass, app: args.app, test: test.id,
  definition: defPath.replace(/\\/g, '/'), recording: recPath.replace(/\\/g, '/'),
  expects: results,
  measured: {
    label_count: truth.count, label_bad_form: truth.bad_form.length,
    events: Object.fromEntries([...timelines].filter(([k]) => /\.(rep|partial|violations|set_done|paused|lost|ok)$/.test(k)).map(([k, v]) => [k, v.length])),
    sets: setsTable,
    sim_ms: Math.round(rt.t), wall_ms: Date.now() - t0,
  },
  warnings: rt.warnings.slice(0, 20),
}, pass ? 0 : 1);
