// 生成したアプリ定義（YAML の文字）を 3 つの検査に通す。PC 側（serve.mjs の /api/make）と持ち帰りの試験が使う。
//   1. スキーマ: spec/tools/check.py（jsonschema・参照・既定値）
//   2. モックのローダー: parseDefinition（模擬のスキーマの検査）→ 実行系を作って開き、3 秒動かす。警告は落とす。
//      静的にも見る: 部品の実装の有無・画面と部品への参照・式・一覧の問い合わせ・記号・文言（lint）・主ボタンの数
//   3. 大きさの予算: check.py の「生 16KB・gzip 6KB」
// 返り値: { ok, errors: [{kind, at, text}], warnings: [...], size: {raw, gz}, def }
//   kind: yaml | schema | loader | budget。errors はそのまま AI に返して直させる（人の言葉で短く）。
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as yaml from 'js-yaml';
import { setSchema, parseDefinition } from '../src/core/loader.js';
import { Runtime } from '../src/core/runtime.js';
import { compile, referencedRoots, BUILTINS } from '../src/core/expr.js';
import { getBlock } from '../src/core/registry.js';
import { lintDefinition } from '../src/core/lint.js';
import { createNodePlatform, loadSql } from '../src/platform/node.js';
import { ICON_MAP } from '../src/ui/icon-map.js';
import '../src/blocks/index.js';

const mockRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const factoryRoot = resolve(mockRoot, '..');
const SCHEMA = JSON.parse(readFileSync(join(factoryRoot, 'spec', 'app-definition.schema.json'), 'utf8'));
setSchema(SCHEMA);
let SQL = null;

/** 画面部品の共通の実装（ブラウザだけで読むので、ファイルから名前を拾う） */
const UI_IMPL = new Set(readdirSync(join(mockRoot, 'src', 'blocks', 'ui')).filter((f) => f.endsWith('.js'))
  .flatMap((f) => [...readFileSync(join(mockRoot, 'src', 'blocks', 'ui', f), 'utf8').matchAll(/registerBlock\('([a-z_.]+)'/g)].map((m) => m[1])));
const ROOTS = new Set(['settings', 'perm', 'ui', 'today', 'month_start', 'year_start', 'week_start', 'now', 'app', 'net', 'row', 'ev', 'item', 'values', 'entry', 'data', 'base', 'true', 'false', 'null']);
const RESERVED = new Set(['settings', 'perm', 'ui', 'today', 'month_start', 'year_start', 'week_start', 'now', 'app', 'net', 'row', 'ev', 'item', 'values', 'data', 'label']);
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;

/** 定義の中の ${…} と、規則の if・画面の when の式を集める */
function expressions(def) {
  const out = [];
  const walk = (x, at, inUi) => {
    if (typeof x === 'string') {
      for (const m of x.matchAll(/\$\{((?:[^{}'"]|'[^']*'|"[^"]*")*)\}/g)) out.push({ src: m[1], at });
      return;
    }
    if (Array.isArray(x)) { x.forEach((v, i) => walk(v, `${at}[${i}]`, inUi)); return; }
    if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
      const p = at ? `${at}.${k}` : k;
      if ((k === 'when' && inUi && typeof v === 'string' && !v.includes('${')) || (k === 'if' && typeof v === 'string')) out.push({ src: v, at: p });
      else walk(v, p, inUi || k === 'screens' || k === 'rules' || k === 'body');
    }
  };
  walk({ nodes: def.nodes, screens: def.screens, rules: def.rules, settings: def.settings }, '', false);
  return out;
}

/** 動作の列を平らにして集める（tap・do・submit・on_open・toolbar・tabs） */
function actions(def) {
  const out = [];
  const add = (a, at) => {
    if (a == null) return;
    if (Array.isArray(a)) { a.forEach((x, i) => add(x, `${at}[${i}]`)); return; }
    if (typeof a === 'string') { const i = a.indexOf(':'); out.push({ verb: i < 0 ? a : a.slice(0, i), arg: i < 0 ? '' : a.slice(i + 1), at }); return; }
    if (typeof a === 'object') { const verb = Object.keys(a).find((k) => k !== 'if'); if (verb) out.push({ verb, arg: typeof a[verb] === 'string' ? a[verb] : '', at }); }
  };
  const walk = (x, at) => {
    if (Array.isArray(x)) { x.forEach((v, i) => walk(v, `${at}[${i}]`)); return; }
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      const p = at ? `${at}.${k}` : k;
      if (['tap', 'do', 'submit', 'on_open', 'tap_day'].includes(k)) add(v, p);
      else walk(v, p);
    }
  };
  walk({ nodes: def.nodes, screens: def.screens, rules: def.rules, meta: def.meta }, '');
  return out;
}

function runCheckPy(text) {
  const dir = mkdtempSync(join(tmpdir(), 'brood-gen-'));
  const f = join(dir, 'app.yaml');
  writeFileSync(f, text);
  const py = process.env.PYTHON || 'python';
  const r = spawnSync(py, [join(factoryRoot, 'spec', 'tools', 'check.py'), f], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  rmSync(dir, { recursive: true, force: true });
  const out = (r.stdout || '') + (r.stderr || '');
  const errors = [], warnings = [];
  let raw = null, gz = null, over = false;
  for (const line of out.split(/\r?\n/)) {
    const m = /^\s+NG (.*)$/.exec(line);
    if (m) errors.push(m[1]);
    const w = /^\s+注意 (.*)$/.exec(line);
    if (w) warnings.push(w[1]);
    const s = /大きさ: 生 ([\d.]+)KB \/ gzip ([\d.]+)KB\s+→ (\S+)/.exec(line);
    if (s) { raw = Number(s[1]); gz = Number(s[2]); over = s[3] !== 'OK' && !s[3].startsWith('OK'); }
  }
  if (r.status !== 0 && !errors.length && !over) errors.push(`check.py が動きません: ${out.slice(0, 300)}`);
  return { errors, warnings, raw, gz, over };
}

export async function validate(text, { quiet = false } = {}) {
  const errors = [], warnings = [];
  const err = (kind, at, t) => errors.push({ kind, at, text: t });
  // ---- 0. YAML ----
  let def;
  try { def = yaml.load(text, { schema: yaml.CORE_SCHEMA }); }
  catch (e) { err('yaml', '', `YAML として読めません: ${String(e.message).split('\n')[0]}`); return { ok: false, errors, warnings, def: null }; }
  if (!def || typeof def !== 'object') { err('yaml', '', 'アプリ定義（物）になっていません'); return { ok: false, errors, warnings, def: null }; }

  // ---- 1. スキーマ（check.py）と 3. 予算 ----
  const cp = runCheckPy(text);
  for (const e of cp.errors.slice(0, 15)) err('schema', '', e);
  for (const w of cp.warnings) warnings.push({ kind: 'schema', text: w });
  if (cp.over) err('budget', '', `大きすぎます（生 ${cp.raw}KB・gzip ${cp.gz}KB。上限は生 16KB・gzip 6KB）。画面と部品を減らしてください`);
  const size = { raw: cp.raw, gz: cp.gz };

  // ---- 2. モックのローダー ----
  const parsed = parseDefinition(text);
  if (!parsed.ok) for (const e of (parsed.errors || []).slice(0, 10)) err('loader', e.path || '', `模擬のローダー: ${e.message || e}`);
  if (errors.some((e) => e.kind === 'schema' || e.kind === 'yaml') || !parsed.ok) return { ok: false, errors, warnings, size, def };

  const nodes = def.nodes || {}, screens = def.screens || {};
  const appId = def.meta?.id;
  // 部品の実装
  for (const [id, n] of Object.entries(nodes)) {
    if (RESERVED.has(id)) err('loader', `nodes.${id}`, `部品の id「${id}」は予約語です（式の ${id} と重なる）。別の名前にしてください`);
    const b = getBlock(n.type, appId);
    if (!b || !b.create) err('loader', `nodes.${id}`, `部品 ${n.type} は土台にまだありません。部品目録にある物だけを使ってください`);
  }
  const uiItems = [];
  for (const [sid, sd] of Object.entries(screens)) (sd.body || []).forEach((b, i) => uiItems.push({ b, at: `screens.${sid}.body[${i}]`, sid }));
  for (const { b, at } of uiItems) if (!UI_IMPL.has(b.type)) err('loader', at, `画面部品 ${b.type} は土台にまだありません。部品目録にある物だけを使ってください`);

  // 実行系を作る（レシピが作る画面もここで分かる）
  let rt;
  try {
    SQL ??= await loadSql();
    rt = new Runtime({ def: JSON.parse(JSON.stringify(def)), SQL, platform: createNodePlatform({ mockRoot }), perms: { camera: true, microphone: true, notifications: true } });
    await rt.init();
  } catch (e) { err('loader', '', `開けません: ${e.message}`); return { ok: false, errors, warnings, size, def }; }
  const screenIds = new Set([...Object.keys(screens), ...Object.keys(rt.virtualScreens), 'settings']);
  const nodeIds = new Set(Object.keys(nodes));
  const tables = new Set(Object.keys(def.data?.tables || {}));
  const settings = new Set(Object.keys(def.settings || {}));
  // 画面の参照
  // 権限の理由は必須（無いと「〇〇を使うためです」の同語反復になる。CRITIQUE-r2 U-11）
  (def.meta?.permissions || []).forEach((p, i) => { if (!String(p?.reason || '').trim()) err('rule', `meta.permissions[${i}]`, `権限 ${p?.kind} に理由（reason）がありません。「〜するためです」の具体的な 1 文を書く`); });
  if (def.meta?.entry && !screenIds.has(def.meta.entry)) err('loader', 'meta.entry', `入口の画面「${def.meta.entry}」がありません`);
  for (const [sid, sd] of Object.entries(screens)) {
    for (const t of sd.tabs || []) if (!screenIds.has(t.screen)) err('loader', `screens.${sid}.tabs`, `タブの画面「${t.screen}」がありません（あるもの: ${[...screenIds].join(', ')}）`);
    if (sd.type === 'tabs' && !(sd.tabs || []).length) err('loader', `screens.${sid}`, 'タブの画面に tabs がありません');
    if (sd.type !== 'tabs' && !(sd.body || []).length && !(sd.tabs || []).length) err('loader', `screens.${sid}`, `画面「${sid}」の body が空です`);
    const prim = (sd.body || []).filter((b) => (b.type === 'ui.button' && b.role === 'primary') || (b.type === 'ui.form' && sd.type !== 'sheet' && false));
    if (prim.length > 1) err('loader', `screens.${sid}`, `画面「${sid}」に role: primary のボタンが ${prim.length} つあります（1 画面に 1 つ。DS-E01）。同じ時に見えないなら when で分けても 2 つ目は secondary に`);
  }
  // 動作の参照
  for (const a of actions(def)) {
    const arg = String(a.arg).trim();
    if (['go', 'sheet'].includes(a.verb) && !arg.includes('${') && !screenIds.has(arg)) err('loader', a.at, `${a.verb}:${arg} の画面がありません（あるもの: ${[...screenIds].join(', ')}）`);
    if (['run', 'start', 'stop'].includes(a.verb) && !nodeIds.has(arg)) err('loader', a.at, `${a.verb}:${arg} の部品がありません`);
    if (a.verb === 'call' && !nodeIds.has(arg.split('.')[0])) err('loader', a.at, `call:${arg} の部品がありません`);
    if (['write', 'delete'].includes(a.verb) && !tables.has(arg)) err('loader', a.at, `${a.verb}:${arg} の表がありません`);
    if (['toggle'].includes(a.verb) && !settings.has(arg.replace(/^settings\./, ''))) err('loader', a.at, `toggle:${arg} の設定がありません`);
  }
  // 式
  const known = new Set([...ROOTS, ...nodeIds, ...Object.keys(BUILTINS)]);
  const colsOf = (t) => Object.keys(def.data?.tables?.[t] || {}).concat(['id', 'created_at', 'updated_at']);
  const allCols = new Set([...tables].flatMap(colsOf));
  for (const { src, at } of expressions(def)) {
    try { compile(src); } catch (e) { err('loader', at, `式「${src}」が読めません: ${e.message}`); continue; }
    for (const r of referencedRoots(src)) {
      // 行の列（一覧の row・title・subtitle・fields の式は列の名前を直接書ける）
      if (known.has(r) || allCols.has(r) || /^[A-Z]/.test(r)) continue;
      err('loader', at, `式「${src}」の「${r}」が分かりません（部品の id・settings・ui・today・now・row・列の名前のどれか）`);
    }
    for (const m of src.matchAll(/settings\.([a-z0-9_]+)/g)) if (!settings.has(m[1])) err('loader', at, `settings.${m[1]} がありません。settings に足してください`);
  }
  // 一覧などの問い合わせ（source）
  const sources = [];
  for (const { b, at } of uiItems) if (typeof b.source === 'string' && /^[a-z]/.test(b.source) && b.type !== 'ui.camera_view') sources.push({ q: b.source, at });
  for (const [id, n] of Object.entries(nodes)) if (typeof n.source === 'string' && n.type === 'proc.aggregate') sources.push({ q: n.source, at: `nodes.${id}.source` });
  for (const { q, at } of sources) {
    const t = /^\s*([a-z][a-z0-9_]*)/.exec(q)?.[1];
    if (!tables.has(t)) { err('loader', at, `問い合わせ「${q}」の表「${t}」がありません（あるもの: ${[...tables].join(', ') || 'なし'}）`); continue; }
    try { rt.db.select(q, rt.ctx({ row: {} })); }
    catch (e) { err('loader', at, `問い合わせ「${q}」が動きません: ${String(e.message).slice(0, 160)}`); }
  }
  // ui.form の列・crud の fields の列
  const checkFields = (fields, table, at) => {
    if (!tables.has(table)) { err('loader', at, `表「${table}」がありません`); return; }
    for (const f of fields || []) { const c = typeof f === 'string' ? f : f?.bind; if (c && !colsOf(table).includes(c)) err('loader', at, `欄 ${c} は表「${table}」の列にありません（列: ${colsOf(table).join(', ')}）`); }
  };
  for (const { b, at } of uiItems) if (b.type === 'ui.form') checkFields(b.fields, b.bind, at);
  for (const [id, n] of Object.entries(nodes)) if (n.type === 'recipe.crud_list') { checkFields(n.fields, n.table, `nodes.${id}`); if (!n.fields) err('loader', `nodes.${id}`, 'recipe.crud_list に fields がありません（欄の名前と種類を書く）'); }
  for (const [id, n] of Object.entries(nodes)) if (n.type === 'data.write' && !tables.has(n.table)) err('loader', `nodes.${id}`, `表「${n.table}」がありません`);
  for (const [id, n] of Object.entries(nodes)) if (n.type === 'recipe.history') { if (!tables.has(n.table)) err('loader', `nodes.${id}`, `表「${n.table}」がありません`); else if (!colsOf(n.table).includes(n.date)) err('loader', `nodes.${id}`, `date の列「${n.date}」が表にありません`); }
  // 記号
  const icons = [['meta.icon', def.meta?.icon]];
  for (const [sid, sd] of Object.entries(screens)) { for (const t of sd.tabs || []) icons.push([`screens.${sid}.tabs`, t.icon]); }
  for (const { b, at } of uiItems) if (b.icon) icons.push([at, b.icon]);
  for (const [at, ic] of icons) if (ic && !ICON_MAP[ic]) err('loader', at, `記号「${ic}」は土台の記号表にありません。記号の一覧から選んでください`);
  // 文言
  for (const l of lintDefinition(def)) (l.level === 'error' ? errors : warnings).push({ kind: 'lint', at: l.at, text: l.text });
  const strings = JSON.stringify({ m: def.meta, s: def.screens, n: def.nodes, st: def.settings });
  if (EMOJI.test(strings)) err('loader', '', '絵文字が入っています（DS-E11）。消してください');
  if (/[！!](?![=])/.test(strings.replace(/"[^"]*\$\{[^}]*\}[^"]*"/g, '')) && /[ぁ-んァ-ン一-龥][！!]/.test(strings)) err('loader', '', '感嘆符（！）を使わないでください（DS-W03）');
  if (/しましょう|ましょう/.test(strings)) err('loader', '', '「〜しましょう」を使わないでください。短い言い切りに（DS-W03）');
  if ([...String(def.meta?.name || '')].length > 6) { /* lint が出す */ }

  // 絵の名前（"asset:名前"）が assets にあるか
  for (const m of text.matchAll(/asset:([A-Za-z0-9_]+)/g)) {
    if (!def.assets?.[m[1]]) err('loader', '', `asset:${m[1]} という絵は assets にありません（assets: ${Object.keys(def.assets || {}).join('・') || 'なし'}）`);
  }

  // 動かす（3 秒。開いてすぐの規則・部品の更新で落ちないか）
  try {
    rt.start();
    rt.advance(3000);
    for (const w of rt.warnings) err('loader', '', `動かすと警告: ${w}`);
    // 部品の出口の名前（${id.出口}）が本当にあるか。状態を持つ部品は開いた時に出口をそろえるので、無い名前は書き間違い
    const STATEFUL = new Set(['proc.aggregate', 'proc.distance_speed', 'input.timer', 'input.weather', 'input.location', 'proc.settle']);
    const seen = new Set();
    for (const { src, at } of expressions(def)) {
      for (const m of src.matchAll(/\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)/g)) {
        const [, id, port] = m;
        const n = rt.nodes.get(id);
        if (!n || !STATEFUL.has(n.cfg.type) || seen.has(id + '.' + port)) continue;
        seen.add(id + '.' + port);
        const ports = Object.keys(n.out || {});
        const EVENTS = { 'input.timer': ['tick', 'done'], 'input.location': ['fix'], 'input.weather': ['weather'], 'proc.settle': [] };
        if (ports.length && !ports.includes(port) && !(EVENTS[n.cfg.type] || []).includes(port)) err('loader', at, `${id}.${port} という出口はありません（${n.cfg.type} の出口: ${ports.join('・')}）`);
      }
    }
  } catch (e) { err('loader', '', `動かすと止まります: ${e.message}`); }
  try { rt.dispose(); } catch { /* 片付け */ }

  // 同じ指摘をまとめる
  const seen = new Set();
  const uniq = errors.filter((e) => { const k = e.text; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!quiet) { /* 呼ぶ側が出す */ }
  return { ok: uniq.length === 0, errors: uniq, warnings, size, def };
}

/** 指摘を AI に返す文に（1 行 1 件） */
export function errorText(errors) {
  return errors.map((e) => `- [${{ yaml: 'YAML', schema: 'スキーマ', loader: 'ローダー', budget: '予算', lint: '文言' }[e.kind] || e.kind}]${e.at ? ` ${e.at}:` : ''} ${e.text}`).join('\n');
}

/** 人に見せる短い言葉（失敗した時のランチャーの説明） */
export function humanReason(errors) {
  const e = errors[0];
  if (!e) return '';
  if (e.kind === 'budget') return '作った物が大きすぎました';
  if (/土台にまだありません/.test(e.text)) return 'まだ用意されていない部品が要る頼みごとでした';
  if (e.kind === 'yaml' || e.kind === 'schema') return '組み立てた定義が決まりに合いませんでした';
  return '組み立てた物が正しく動きませんでした';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const f = process.argv[2];
  const r = await validate(readFileSync(f, 'utf8'));
  console.log(JSON.stringify({ ok: r.ok, size: r.size, errors: r.errors, warnings: r.warnings }, null, 1));
}
