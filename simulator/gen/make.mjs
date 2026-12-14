// PC 側の生成: 頼む言葉 → アプリ定義（brood/1 の YAML）。serve.mjs の POST /api/make と持ち帰りの試験（gen/eval.mjs）が使う。
//
// 段（ランチャーの輪の 4 段と同じ）:
//   0 理解     … 頼みを読んで、名前・記号・色を決め、足りない情報があれば選択肢付きの質問（2 個まで）を作る（速い模型）
//   1 組み立て … 決まり（rules.md・DESIGN-SYSTEM §7）・部品目録（spec/catalog.md）・見本の定義 2〜3 本を渡して YAML を作らせる
//   2 検査     … gen/validate.mjs（スキーマ・模擬のローダー・予算）。落ちたら指摘を渡して直させる（最大 3 回）
//   3 配置     … apps/generated/<id>.yaml に書き、apps/generated/index.json に足す
// 鍵は Windows のユーザー環境変数 GEMINI_API_KEY（このファイルの外には出さない。ブラウザへは渡さない）。
// 記録: 生成ごとに out/gen/<時刻>-<id>.json（頼み・質問・答え・模型・トークン・秒・直した回数・指摘・YAML・出来事の時刻）。
//   同じ形を fixtures/gen/<名前>.json に置くと、端末の ?gen=replay で同じ結果を再生できる（撮影・動画用）。
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { validate, errorText, humanReason } from './validate.mjs';
import { ICON_MAP } from '../src/ui/icon-map.js';
import { openCheck } from './open-check.mjs';
import { attachAssets } from './image.mjs';
import { prepareWorkdir, runClaude, FIRST_PROMPT, answersPrompt, CLAUDE_MODEL } from './claude-code.mjs';
import { Bundles } from '../../pc-server/src/bundles.mjs';
import { loadConfig } from '../../pc-server/src/config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const mockRoot = resolve(here, '..');
const factoryRoot = resolve(mockRoot, '..');

// ---- 模型（models の一覧で確かめた物。gen/README の「模型の選び方」）----
// 作る役: claude（既定。PC で Claude Code のセッションが作る）/ gemini（Gemini の API で作る）。BROOD_GEN_BUILDER で替える
export const BUILDER = process.env.BROOD_GEN_BUILDER || 'claude';
export const MODELS = {
  build: process.env.BROOD_GEN_MODEL || 'gemini-3.8-flash',
  understand: process.env.BROOD_GEN_UNDERSTAND || 'gemini-3.8-flash',
};
// 料金の概算（USD / 100 万トークン。入力・出力（考えた分を含む））。公開の値が無い模型は同じ系の値で見積もる
export const PRICES = {
  'gemini-3.8-flash': { in: 0.75, out: 3.75 },   // 2026 年の導入価格（2027-01 から倍の予定）
  'gemini-3.5-flash': { in: 0.5, out: 3.0 },
  'gemini-3-flash-preview': { in: 0.5, out: 3.0 },
  'gemini-flash-latest': { in: 0.5, out: 3.0 },
  'gemini-3.1-pro-preview': { in: 2.0, out: 12.0 },
  'gemini-pro-latest': { in: 2.0, out: 12.0 },
  'gemini-3.1-flash-lite': { in: 0.25, out: 1.5 },
};
export const JPY_PER_USD = 155;
const MAX_REPAIRS = 3;
// 生成の中で開いて試す（BROOD_OPEN_CHECK=0 で止める）
export const OPEN_CHECK = process.env.BROOD_OPEN_CHECK !== '0';

// ---- 鍵 ----
let KEY = null;
function apiKey() {
  if (KEY) return KEY;
  KEY = process.env.GEMINI_API_KEY || null;
  if (!KEY && process.platform === 'win32') {
    try { KEY = execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')"], { encoding: 'utf8', windowsHide: true }).trim() || null; } catch { KEY = null; }
  }
  if (!KEY) throw new Error('GEMINI_API_KEY がありません（Windows のユーザー環境変数に入れてください）');
  return KEY;
}

// ---- Gemini ----
async function gemini(model, { system, contents, json = null, thinking = null, temperature = null, signal }) {
  const body = {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents,
    generationConfig: {
      ...(json ? { responseMimeType: 'application/json', responseSchema: json } : {}),
      ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
      ...(temperature != null ? { temperature } : {}),
      maxOutputTokens: 32768,
    },
  };
  const t0 = Date.now();
  let res, data;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() }, body: JSON.stringify(body), signal,
    });
    data = await res.json().catch(() => ({}));
    if (res.ok) break;
    if (![429, 500, 503].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`Gemini ${model} ${res.status}: ${data?.error?.message || ''}`.slice(0, 300));
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  const u = data.usageMetadata || {};
  return { text, ms: Date.now() - t0, usage: { prompt: u.promptTokenCount || 0, output: u.candidatesTokenCount || 0, thinking: u.thoughtsTokenCount || 0, cached: u.cachedContentTokenCount || 0 }, finish: cand?.finishReason, model };
}

export function costUSD(calls) {
  let usd = 0;
  for (const c of calls) { if (c.usd != null) { usd += c.usd; continue; } const p = PRICES[c.model] || PRICES['gemini-3.8-flash']; usd += (c.usage.prompt * p.in + (c.usage.output + c.usage.thinking) * p.out) / 1e6; }
  return usd;
}

// ---- 渡す材料 ----
function sectionOf(md, from, to) { const a = md.indexOf(from); const b = md.indexOf(to, a + 1); return a < 0 ? '' : md.slice(a, b < 0 ? undefined : b); }

/** 部品目録（spec/catalog.md）。blocks.yaml・catalog-notes.yaml の方が新しければ作り直す */
function catalog() {
  const out = join(factoryRoot, 'spec', 'catalog.md');
  const src = [join(factoryRoot, 'spec', 'blocks.yaml'), join(factoryRoot, 'spec', 'tools', 'catalog-notes.yaml'), join(factoryRoot, 'spec', 'tools', 'catalog.py')];
  const stale = !existsSync(out) || src.some((f) => statSync(f).mtimeMs > statSync(out).mtimeMs);
  if (stale) spawnSync(process.env.PYTHON || 'python', [join(factoryRoot, 'spec', 'tools', 'catalog.py')], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return readFileSync(out, 'utf8');
}

/** §7 の決まり（7.1〜7.4。7.5 の例は別の書き方なので渡さない） */
function rulesSection7() {
  const ds = readFileSync(join(factoryRoot, 'docs', 'design-system.md'), 'utf8');
  return sectionOf(ds, '### 7.1 AI が指定できるもの', '### 7.5 良い例と悪い例')
    .replace('### 7.2 型の選び方（判定表）', '### 7.2 型の選び方（判定表。型の名前は定義に書かない。部品と画面の種類から土台が決める）');
}

const EXAMPLES = ['water.yaml', 'watchlist.yaml', 'tea_timer.yaml'];
export function systemPrompt() {
  const rules = readFileSync(join(here, 'prompt', 'rules.md'), 'utf8');
  const icons = Object.keys(ICON_MAP).filter((k) => !/^figure\.(strength|cross|core|step)|^(gyroscope|move\.3d|antenna|hand\.point\.up|iphone\.radiowaves|dot\.radiowaves|square\.dashed|record|stop\.circle|remote|air\.conditioner|blinds|heater|fan|powerplug|wifi\.router|cpu|faceid)/.test(k));
  const ex = EXAMPLES.map((f) => `### 見本: ${f}\n\n${readFileSync(join(here, 'examples', f), 'utf8').trim()}`).join('\n\n');
  return [rules, '# DESIGN-SYSTEM §7（AI 向けの決まり）\n\n' + rulesSection7(), catalog(), `# 記号の一覧（icon に使える名前）\n\n${icons.join(' ')}`, `# 見本の定義\n\n${ex}`].join('\n\n---\n\n');
}

const UNDERSTAND_SYSTEM = `あなたは「土台アプリ」の小アプリを作る前に、頼みごとを読む係です。
小アプリは「記録の一覧・入力のシート・集計（合計・平均・連続日数）・目標の輪・タイマー・時刻の通知・カメラで撮って AI が読み取る・振り返りのグラフ」を組み合わせて作れます。
地図・外のサービスとの連携・ほかのアプリの操作はできません。
次を JSON で返します:
- name: ランチャーの名前（日本語 6 字以内。名詞。「〜アプリ」「〜管理」は付けない）
- summary: 何をする小アプリか（40 字以内）
- questions: 作る前に聞くこと。0〜2 個。答えによって作る物（画面・記録する項目・通知の有無）が大きく変わる時だけ聞く。
  ふつうの使い方で決められる物・設定の画面であとから変えられる物（目標の値・時刻）は聞かない。
  各問いは text（30 字以内の問い）と choices（2〜3 個。各 12 字以内。最初の物がおすすめ）。`;
const UNDERSTAND_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' }, summary: { type: 'string' },
    questions: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } } }, required: ['text', 'choices'] } },
  },
  required: ['name', 'summary', 'questions'],
};

function requestText(job) {
  const qa = (job.questions || []).map((q, i) => `- 問い: ${q.text} → 答え: ${job.answers?.[i] ?? q.choices[0]}`).join('\n');
  return `# 頼みごと\n\n${job.text}\n\n${qa ? `# 作る前に聞いたことと答え\n\n${qa}\n\n` : ''}# 理解したこと\n\n名前の案: ${job.plan?.name || '（決めてよい）'}\n要約: ${job.plan?.summary || ''}\n\nこの頼みごとの小アプリの定義（YAML）を出してください。`;
}

function extractYaml(text) {
  let t = String(text || '').trim();
  const m = /```(?:yaml|yml)?\s*\n([\s\S]*?)```/.exec(t);
  if (m) t = m[1];
  const i = t.indexOf('spec:');
  if (i > 0) t = t.slice(i);
  return t.trim() + '\n';
}

// ---- 作業（1 回の生成）----
const JOBS = new Map();   // id -> job（質問の答えを待つ間だけ持つ）

/**
 * 生成を始める（または答えを受けて続ける）。emit(ev) で進み具合を流す:
 *   {type: 'stage', stage: 0..3, label} / {type: 'questions', job, questions} / {type: 'retry', n, errors}
 *   {type: 'done', app: {id, name, icon, accent, definition}, yaml} / {type: 'failed', reason, detail, stage}
 * @returns 終わった時の job（質問で止まった時は status: 'asking'）
 */
export async function make(opts) {
  const job0 = opts.job ? JOBS.get(opts.job) : null;
  const builder = job0?.builder || opts.builder || BUILDER;
  return builder === 'claude' ? makeClaude(opts) : makeGemini(opts);
}

async function makeGemini({ text, job: jobId, answers, emit = () => {}, models = MODELS, thinking = 'low', save = true, logName = null, deploy = true }) {
  let job = jobId ? JOBS.get(jobId) : null;
  const ev = (e) => { job.events.push({ t: Date.now() - job.t0, ...e }); emit({ ...e, job: job.id }); };
  if (!job) {
    if (!text || !String(text).trim()) throw new Error('頼む言葉がありません');
    job = { id: randomUUID().slice(0, 8), builder: 'gemini', text: String(text).trim(), t0: Date.now(), events: [], calls: [], repairs: 0, models, thinking, status: 'running', logName };
    JOBS.set(job.id, job);
    ev({ type: 'stage', stage: 0, label: '理解' });
    try {
      const r = await gemini(models.understand, { system: UNDERSTAND_SYSTEM, contents: [{ role: 'user', parts: [{ text: job.text }] }], json: UNDERSTAND_SCHEMA, thinking: 'low' });
      job.calls.push({ phase: 'understand', model: r.model, usage: r.usage, ms: r.ms });
      const plan = JSON.parse(r.text);
      job.plan = { name: String(plan.name || '').slice(0, 6), summary: plan.summary };
      job.questions = (plan.questions || []).slice(0, 2).map((q) => ({ text: q.text, choices: (q.choices || []).slice(0, 3) })).filter((q) => q.choices.length >= 2);
      ev({ type: 'plan', name: job.plan.name, summary: job.plan.summary });
    } catch (e) { return finish(job, ev, { ok: false, stage: 0, reason: '頼みごとを読み取れませんでした', detail: e.message }, save); }
    if (job.questions.length && answers == null) {
      job.status = 'asking';
      ev({ type: 'questions', questions: job.questions });
      return job;
    }
  }
  if (answers != null) { job.answers = answers; ev({ type: 'answers', answers }); }
  job.status = 'running';
  // ---- 組み立て ----
  ev({ type: 'stage', stage: 1, label: '組み立て' });
  const system = systemPrompt();
  job.promptHash = createHash('sha1').update(system).digest('hex').slice(0, 10);
  job.promptBytes = Buffer.byteLength(system);
  const promptFile = join(mockRoot, 'out', 'gen', 'prompts', `${job.promptHash}.md`);
  if (save && !existsSync(promptFile)) { mkdirSync(dirname(promptFile), { recursive: true }); writeFileSync(promptFile, system); }
  const contents = [{ role: 'user', parts: [{ text: requestText(job) }] }];
  let yamlText, res;
  try {
    const r = await gemini(job.models.build, { system, contents, thinking: job.thinking });
    job.calls.push({ phase: 'build', model: r.model, usage: r.usage, ms: r.ms });
    yamlText = extractYaml(r.text);
    contents.push({ role: 'model', parts: [{ text: yamlText }] });
  } catch (e) { return finish(job, ev, { ok: false, stage: 1, reason: '組み立てに失敗しました', detail: e.message }, save); }
  // ---- 検査（落ちたら直させる）----
  ev({ type: 'stage', stage: 2, label: '検査' });
  for (;;) {
    res = await validate(yamlText);
    // 検査に通ったら、定義の絵（assets）を作って src を入れる
    if (res.ok) yamlText = await withAssets(job, yamlText);
    // 検査に通ったら、開いて主な操作を押してみる（壊れた表示・エラーがあれば直させる）
    if (res.ok && OPEN_CHECK) {
      const oc = await openCheck(yamlText).catch((e) => ({ ok: true, errors: [], skipped: e.message }));
      if (!oc.ok) { res = { ...res, ok: false, errors: oc.errors.map((t) => ({ kind: 'open', at: '', text: t })) }; }
    }
    job.checks = (job.checks || []).concat([{ ok: res.ok, errors: res.errors.map((e) => `${e.kind}|${e.at}|${e.text}`), size: res.size }]);
    if (res.ok || job.repairs >= MAX_REPAIRS) break;
    job.repairs++;
    ev({ type: 'retry', n: job.repairs, errors: res.errors.slice(0, 5).map((e) => e.text) });
    contents.push({ role: 'user', parts: [{ text: `検査で次の指摘がありました。直した定義（YAML 全体）だけを出してください。\n\n${errorText(res.errors.slice(0, 20))}` }] });
    try {
      const r = await gemini(job.models.build, { system, contents, thinking: job.thinking });
      job.calls.push({ phase: `repair${job.repairs}`, model: r.model, usage: r.usage, ms: r.ms });
      yamlText = extractYaml(r.text);
      contents.push({ role: 'model', parts: [{ text: yamlText }] });
    } catch (e) { return finish(job, ev, { ok: false, stage: 2, reason: '直す途中で失敗しました', detail: e.message, yaml: yamlText }, save); }
  }
  job.yaml = yamlText;
  job.size = res.size;
  job.warnings = res.warnings;
  if (!res.ok) return finish(job, ev, { ok: false, stage: 2, reason: humanReason(res.errors), detail: errorText(res.errors.slice(0, 8)), yaml: yamlText }, save);
  // ---- 配置 ----
  ev({ type: 'stage', stage: 3, label: '配置' });
  const def = res.def;
  let app = { id: def.meta.id, name: def.meta.name, icon: def.meta.icon, accent: def.meta.accent, about: def.meta.description };
  if (deploy) app = deployApp(def, yamlText);
  return finish(job, ev, { ok: true, app, yaml: yamlText }, save);
}

// ---- Claude Code が作る道 ----
function readJson(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
function readChecks(dir) {
  const f = join(dir, 'checks.jsonl');
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

async function makeClaude({ text, job: jobId, answers, base = null, emit = () => {}, model = CLAUDE_MODEL, save = true, logName = null, deploy = true }) {
  let job = jobId ? JOBS.get(jobId) : null;
  const ev = (e) => { job.events.push({ t: Date.now() - job.t0, ...e }); emit({ ...e, job: job.id }); };
  let r;
  if (!job) {
    if (!text || !String(text).trim()) throw new Error('頼む言葉がありません');
    job = { id: randomUUID().slice(0, 8), builder: 'claude', text: String(text).trim(), t0: Date.now(), events: [], calls: [], repairs: 0, models: { build: `claude-code:${model}` }, claudeModel: model, thinking: null, status: 'running', logName };
    JOBS.set(job.id, job);
    const guide = systemPrompt();
    job.promptHash = createHash('sha1').update(guide).digest('hex').slice(0, 10);
    job.promptBytes = Buffer.byteLength(guide);
    job.dir = prepareWorkdir(job.id, { guide, request: `# 頼みごと\n\n${job.text}\n${base ? `\n元にする小アプリ: ${base}（base/ にあります）\n` : ''}` });
    if (base) { copyBase(base, join(job.dir, 'base')); job.base = base; }
    ev({ type: 'stage', stage: 0, label: '理解' });
    try {
      r = await runClaude({ cwd: job.dir, prompt: FIRST_PROMPT, model });
    } catch (e) { return finish(job, ev, { ok: false, stage: 0, reason: 'Claude Code を動かせませんでした', detail: e.message }, save); }
    job.session = r.session;
    job.calls.push({ phase: 'session', model: r.model, usage: r.usage, ms: r.ms, usd: r.usd, turns: r.turns });
    const q = readJson(join(job.dir, 'questions.json'));
    const plan = q || readJson(join(job.dir, 'plan.json'));
    if (plan) { job.plan = { name: String(plan.name || '').slice(0, 6), summary: plan.summary }; ev({ type: 'plan', name: job.plan.name, summary: job.plan.summary }); }
    if (q && !existsSync(join(job.dir, 'app.yaml'))) {
      job.questions = (q.questions || []).slice(0, 2).map((x) => ({ text: x.text, choices: (x.choices || []).slice(0, 3) })).filter((x) => x.choices.length >= 2);
      if (job.questions.length && answers == null) { job.status = 'asking'; ev({ type: 'questions', questions: job.questions }); return job; }
    }
  }
  if (job.questions?.length && !existsSync(join(job.dir, 'app.yaml'))) {
    job.answers = answers ?? job.questions.map((x) => x.choices[0]);
    ev({ type: 'answers', answers: job.answers });
    job.status = 'running';
    ev({ type: 'stage', stage: 1, label: '組み立て' });
    try {
      r = await runClaude({ cwd: job.dir, prompt: answersPrompt(job.questions, job.answers), resume: job.session, model: job.claudeModel });
    } catch (e) { return finish(job, ev, { ok: false, stage: 1, reason: 'Claude Code を動かせませんでした', detail: e.message }, save); }
    job.calls.push({ phase: 'session-after-answers', model: r.model, usage: r.usage, ms: r.ms, usd: r.usd, turns: r.turns });
    const plan = readJson(join(job.dir, 'plan.json'));
    if (plan && !job.plan?.name) job.plan = { name: String(plan.name || '').slice(0, 6), summary: plan.summary };
  }
  job.note = r?.text || '';
  ev({ type: 'stage', stage: 2, label: '検査' });
  // コード小アプリの道: bundle/ を検査して、本物の置き場に取り込んで配置する
  if (existsSync(join(job.dir, 'bundle', 'brood.json')) && !existsSync(join(job.dir, 'app.yaml'))) return finishBundle(job, ev, save, deploy);
  const yf = join(job.dir, 'app.yaml');
  if (!existsSync(yf)) return finish(job, ev, { ok: false, stage: 1, reason: '定義が書かれませんでした', detail: job.note.slice(0, 400) }, save);
  let yamlText = readFileSync(yf, 'utf8');
  const sessChecks = readChecks(job.dir);
  let res = await validate(yamlText);
  if (res.ok) yamlText = await withAssets(job, yamlText);
  const sessLast = readChecks(job.dir).pop();
  if (res.ok && OPEN_CHECK && !sessLast?.ok) {
    const oc = await openCheck(yamlText).catch(() => ({ ok: true, errors: [] }));
    if (!oc.ok) res = { ...res, ok: false, errors: oc.errors.map((t) => ({ kind: 'open', at: '', text: t })) };
  }
  // セッションの中で回した検査を、そのまま記録に残す（最初の検査が合格なら一発合格）
  job.checks = sessChecks.concat([{ ok: res.ok, errors: res.errors.map((e) => `${e.kind}|${e.at}|${e.text}`), size: res.size, final: true }]);
  job.repairs = Math.max(0, sessChecks.filter((c) => !c.ok).length);
  job.yaml = yamlText; job.size = res.size; job.warnings = res.warnings;
  if (!res.ok) return finish(job, ev, { ok: false, stage: 2, reason: humanReason(res.errors), detail: errorText(res.errors.slice(0, 8)), yaml: yamlText }, save);
  ev({ type: 'stage', stage: 3, label: '配置' });
  const def = res.def;
  let app = { id: def.meta.id, name: def.meta.name, icon: def.meta.icon, accent: def.meta.accent, about: def.meta.description };
  if (deploy) app = deployApp(def, yamlText);
  return finish(job, ev, { ok: true, app, yaml: yamlText }, save);
}

/** 元にする小アプリを作業場所の base/ に写す（配置中のコード小アプリか、定義の YAML） */
function copyBase(id, dest) {
  mkdirSync(dest, { recursive: true });
  const bundles = new Bundles(loadConfig());
  const d = bundles.deployed(id);
  if (d) { cpSync(bundles.deployedDir(id), dest, { recursive: true }); return; }
  for (const f of [join(mockRoot, 'apps', 'generated', `${id}.yaml`), join(mockRoot, 'apps', `${id}.yaml`), join(factoryRoot, 'apps', `${id}.yaml`)]) {
    if (existsSync(f)) { cpSync(f, join(dest, 'app.yaml')); return; }
  }
}

async function finishBundle(job, ev, save, deploy) {
  const bundles = new Bundles(loadConfig());
  const dir = join(job.dir, 'bundle');
  const c = bundles.check(dir);
  const sess = readChecks(job.dir).filter((x) => x.kind === 'bundle');
  job.checks = sess.concat([{ ok: c.ok, errors: c.errors, final: true }]);
  job.repairs = sess.filter((x) => !x.ok).length;
  job.route = 'bundle';
  if (!c.ok) return finish(job, ev, { ok: false, stage: 2, reason: 'コード小アプリが検査に通りませんでした', detail: c.errors.slice(0, 8).join(' / ') }, save);
  if (!sess.at(-1)?.ok) return finish(job, ev, { ok: false, stage: 2, reason: '開いて試す検査に通っていません', detail: (sess.at(-1)?.errors || ['検査が回されていません']).slice(0, 6).join(' / ') }, save);
  ev({ type: 'stage', stage: 3, label: '配置' });
  const m = c.manifest;
  let app = { id: m.id, name: m.name, icon: m.icon, accent: m.accent, about: m.description, kind: 'bundle' };
  if (deploy) {
    // 既にある小アプリと id が重なったら、改造の元（base）でない限り新しい id にする（許可・記録・room を乗っ取らせない）
    if (bundles.list().some((x) => x.id === m.id) && job.base !== m.id) {
      const ids = new Set(bundles.list().map((x) => x.id));
      let n = 2; while (ids.has(`${m.id}_${n}`.slice(0, 32))) n++;
      m.id = `${m.id}_${n}`.slice(0, 32);
      const f = join(dir, 'brood.json'); const j = JSON.parse(readFileSync(f, 'utf8')); j.id = m.id; writeFileSync(f, JSON.stringify(j, null, 2));
      app = { ...app, id: m.id };
    }
    const cur = bundles.list().find((x) => x.id === m.id);
    const put = bundles.put(dir, cur ? { base_version: cur.latest, note: job.text.slice(0, 80) } : { note: job.text.slice(0, 80) });
    if (!put.saved) return finish(job, ev, { ok: false, stage: 3, reason: '取り込めませんでした', detail: (put.errors || []).join(' / ') }, save);
    const dep = bundles.deploy(m.id, put.version);
    app = { ...app, version: dep.version, bundle: { ...m, version: dep.version } };
  }
  return finish(job, ev, { ok: true, app }, save);
}

/** 定義の絵（assets）を作り、src を入れた定義を返す。費用は job.calls に足す。作れなかった絵は記号で代わりに出る */
async function withAssets(job, yamlText) {
  const a = await attachAssets(yamlText).catch((e) => ({ yamlText, made: 0, usd: 0, errors: [e.message] }));
  if (a.usd) job.calls.push({ model: 'image', usd: a.usd, usage: { prompt: 0, output: 0, thinking: 0 } });
  job.images = { made: a.made, errors: a.errors };
  return a.yamlText;
}

function finish(job, ev, out, save) {
  job.status = out.ok ? 'done' : 'failed';
  job.seconds = Math.round((Date.now() - job.t0) / 100) / 10;
  job.usd = costUSD(job.calls);
  if (out.ok) ev({ type: 'done', app: out.app, yaml: out.yaml });
  else ev({ type: 'failed', stage: out.stage, reason: out.reason, detail: out.detail });
  job.result = out;
  JOBS.delete(job.id);
  if (save) writeLog(job);
  return job;
}

export function logRecord(job) {
  const tok = job.calls.reduce((a, c) => ({ prompt: a.prompt + c.usage.prompt, output: a.output + c.usage.output, thinking: a.thinking + c.usage.thinking }), { prompt: 0, output: 0, thinking: 0 });
  return {
    format: 'brood-gen/1', id: job.id, builder: job.builder || 'gemini', session: job.session || null, workdir: job.dir || null, note: job.note || null, at: new Date(job.t0).toISOString(), request: job.text, plan: job.plan, questions: job.questions || [], answers: job.answers || null,
    models: job.models, thinking: job.thinking, prompt: { hash: job.promptHash, bytes: job.promptBytes, file: job.promptHash ? `out/gen/prompts/${job.promptHash}.md` : null },
    calls: job.calls, tokens: tok, usd: Math.round(job.usd * 10000) / 10000, jpy: Math.round(job.usd * JPY_PER_USD * 100) / 100,
    seconds: job.seconds, repairs: job.repairs, ok: job.status === 'done', checks: job.checks || [], size: job.size || null,
    result: job.result ? { ok: job.result.ok, app: job.result.app || null, reason: job.result.reason || null, detail: job.result.detail || null } : null,
    yaml: job.yaml || job.result?.yaml || null, events: job.events,
  };
}

function writeLog(job) {
  const dir = join(mockRoot, 'out', 'gen');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date(job.t0).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const id = job.result?.app?.id || job.plan?.name || 'failed';
  const f = join(dir, `${stamp}-${job.logName || String(id).replace(/[^a-z0-9_]/gi, '_')}.json`);
  writeFileSync(f, JSON.stringify(logRecord(job), null, 1));
  job.logFile = f;
}

/** 配置: apps/generated/<id>.yaml と index.json。同じ id があれば _2, _3 … を付ける */
export function deployApp(def, yamlText) {
  const dir = join(mockRoot, 'apps', 'generated');
  mkdirSync(dir, { recursive: true });
  const idxFile = join(dir, 'index.json');
  const idx = existsSync(idxFile) ? JSON.parse(readFileSync(idxFile, 'utf8')) : { apps: [] };
  const taken = new Set([...idx.apps.map((a) => a.id), ...JSON.parse(readFileSync(join(mockRoot, 'apps', 'index.json'), 'utf8')).apps.map((a) => a.id)]);
  let id = def.meta.id, n = 2;
  while (taken.has(id)) id = `${def.meta.id}_${n++}`;
  if (id !== def.meta.id) yamlText = yamlText.replace(/^(\s+id:\s*)\S+/m, `$1${id}`);
  writeFileSync(join(dir, `${id}.yaml`), yamlText);
  const app = { id, definition: `/apps/generated/${id}.yaml`, status: 'ready', name: def.meta.name, icon: def.meta.icon, accent: def.meta.accent, about: def.meta.description || '', made_at: new Date().toISOString() };
  idx.apps.push(app);
  writeFileSync(idxFile, JSON.stringify(idx, null, 1));
  return app;
}
