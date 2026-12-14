// MCP の道具（PC の Claude Code が使う）。中身は普通の関数なので node --test でそのまま試せる。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { Apps } from './apps.mjs';
import { Bundles } from './bundles.mjs';
import { listRequests } from './http.mjs';
import { Modules } from './modules.mjs';
import { createServices } from './services/index.mjs';
import { Shares } from './share.mjs';
import { writeJson } from './util.mjs';
import { searchBlocks } from './blocks.mjs';
import { Recordings } from './recordings.mjs';
import { Inbox, Models, Sync } from './store.mjs';
import { UserError, exists, need } from './util.mjs';

const appId = z.string().describe('小アプリの id（定義の meta.id。例: journal、pose_fitness）');

export function makeTools(cfg) {
  const apps = new Apps(cfg), recs = new Recordings(cfg), inbox = new Inbox(cfg), models = new Models(cfg), sync = new Sync(cfg);
  const bundles = new Bundles(cfg), modules = new Modules(cfg), services = createServices(cfg), shares = new Shares(cfg);
  const dirArg = z.string().describe('PC の上のフォルダの絶対パス（brood.json と入口の HTML がある所。ビルドが要る物はビルドした結果のフォルダ）');

  return [
    {
      name: 'apps_list',
      description: 'PC に保存されている小アプリの定義の一覧。id・名前・最新の版・スマホに配置中の版を返す。どのアプリがあるか分からない時に最初に呼ぶ。入力なし。例: {}',
      schema: {},
      run: () => ({ apps: apps.list(), synced_tables: sync.tables() }),
    },
    {
      name: 'app_get',
      description: '小アプリの定義（YAML の本文）と版の履歴を読む。直す前に必ずこれで最新を読み、返った version を app_put の base_version に入れる。' +
        '例: {"id": "journal"}（最新）/ {"id": "journal", "version": 3}（版 3）',
      schema: { id: appId, version: z.number().int().positive().optional().describe('読む版。省くと最新') },
      run: ({ id, version }) => apps.get(id, version),
    },
    {
      name: 'app_put',
      description: '定義の YAML を検査（spec/tools/check.py: スキーマ・from の参照・大きさの予算 生 16KB/gzip 6KB）して、通れば新しい版として保存する。meta.version は自動で 1 つ上がる（YAML に書いた値は上書き）。' +
        '検査に落ちたら保存せず errors を返すので、直して呼び直す。既にあるアプリでは base_version（app_get で読んだ版）が必須で、間に別の版が入っていたら衝突として断る。' +
        '部品・つなぎ（from）・値を変える時も、YAML 全体を直して渡す。既定値と同じ値は書かない（warnings に「省ける」と出る）。配置はしない（deploy は別）。' +
        '例（新規）: {"yaml": "spec: brood/1\\nmeta:\\n  id: water\\n  name: 水分\\n  version: 1\\n  icon: drop.fill\\n  accent: blue\\n  entry: home\\nscreens:\\n  home: {type: stack, body: [...]}\\n", "note": "初版"}' +
        ' 例（更新）: {"yaml": "…直した全文…", "base_version": 3, "note": "休憩を 90 秒に"}',
      schema: {
        yaml: z.string().describe('定義の YAML 全文（brood/1）'),
        base_version: z.number().int().positive().optional().describe('直す元にした版（既存のアプリでは必須）'),
        note: z.string().optional().describe('何を変えたかの一言（履歴に残る）'),
      },
      run: ({ yaml, base_version, note }) => apps.put(yaml, { base_version, note }),
    },
    {
      name: 'app_validate',
      description: '保存せずに検査だけする。yaml を渡すとその本文を、id を渡すと保存済みの版を検査する。返り値: ok・errors（NG の行）・warnings（省ける既定値など）・size（生/gzip の大きさ）。' +
        '例: {"yaml": "spec: brood/1\\n…"} / {"id": "journal", "version": 2}',
      schema: { yaml: z.string().optional(), id: appId.optional(), version: z.number().int().positive().optional() },
      run: ({ yaml, id, version }) => {
        need(yaml || id, 'yaml か id のどちらかを渡してください');
        return apps.check(yaml ?? apps.get(id, version).yaml);
      },
    },
    {
      name: 'app_diff',
      description: '定義の 2 つの版の差。summary は部品（nodes）・画面・規則・設定・表・試験の増減と変更、diff は行の差分。' +
        '省略時は「最新とその 1 つ前」。yaml を渡すと保存前の案と最新（または from）を比べる（app_put の前の確認用）。' +
        '例: {"id": "journal"} / {"id": "journal", "from": 2, "to": 5} / {"id": "journal", "yaml": "…案の全文…"}',
      schema: { id: appId, from: z.number().int().positive().optional(), to: z.number().int().positive().optional(), yaml: z.string().optional() },
      run: ({ id, from, to, yaml }) => apps.diff(id, { from, to, yaml }),
    },
    {
      name: 'app_rollback',
      description: '前の版の中身で新しい版を作る（履歴は消さない。版 5 で版 3 に戻すと、版 3 と同じ中身の版 6 ができる）。配置中の版は変わらないので、スマホに戻すなら続けて deploy。' +
        '例: {"id": "journal", "to_version": 3, "note": "検索を壊したので戻す"}',
      schema: { id: appId, to_version: z.number().int().positive(), note: z.string().optional() },
      run: ({ id, to_version, note }) => apps.rollback(id, to_version, { note }),
    },
    {
      name: 'blocks_search',
      description: '部品カタログ（spec/blocks.yaml）から部品を探す。定義に書く部品はここで見つけた名前だけを使う。query は日本語か英語の言葉（スペース区切りで全部含むもの）、または部品名そのもの（設定値・入出力の全体が出る）。' +
        'category で区分（input・proc・output・data・ctrl・ui・recipe）、tier で core/ext/later、persona でペルソナ番号に絞れる。tier が later の部品はスキーマに無いので使えない。' +
        '例: {"query": "骨格"} / {"query": "往復 数える"} / {"query": "proc.rep_counter"} / {"category": "recipe"} / {"query": "地図", "category": "ui"}',
      schema: {
        query: z.string().optional().describe('探す言葉か部品名'),
        category: z.enum(['input', 'proc', 'output', 'data', 'ctrl', 'ui', 'recipe']).optional(),
        tier: z.enum(['core', 'ext', 'later']).optional(),
        persona: z.number().int().min(1).max(99).optional().describe('ペルソナ番号（例: 4 = 姿勢フィットネス）'),
        limit: z.number().int().min(1).max(50).optional().describe('返す数（既定 10）'),
      },
      run: (a) => searchBlocks(cfg.blocksYaml, a),
    },
    {
      name: 'recordings_list',
      description: 'スマホから届いた録画（MCAP か JSON の束）の一覧。新しい順。id は "アプリ/録画名" で、試験の recording には "rec://アプリ/録画名" と書く。' +
        '例: {} / {"app": "pose_fitness"} / {"app": "pose_fitness", "limit": 5}',
      schema: { app: appId.optional(), limit: z.number().int().min(1).max(500).optional() },
      run: ({ app, limit }) => recs.list({ app, limit }),
    },
    {
      name: 'recording_get',
      description: '1 本の録画の概要。話題（topic）ごとに件数・時間の範囲（録画の頭からのミリ秒）・数値の最小/最大/平均と、均等に間引いた点（max_points 個）を返す。' +
        '大きな値（画像の base64 など）は省く。frames は代表フレームの画像のパス（Read で開いて見られる）。動画しか無ければ ffmpeg で 1 秒ごとに切り出す。' +
        '一部だけ細かく見るには from_ms・to_ms と topics で絞る。例: {"id": "pose_fitness/squat_side_30"} / {"id": "rec://pose_fitness/squat_side_30", "topics": ["pose", "labels"], "from_ms": 5000, "to_ms": 8000, "max_points": 100, "frames": 3}',
      schema: {
        id: z.string().describe('録画の id（"アプリ/録画名" か "rec://アプリ/録画名"）'),
        topics: z.array(z.string()).optional().describe('この話題だけ点を出す'),
        from_ms: z.number().optional(), to_ms: z.number().optional(),
        max_points: z.number().int().min(2).max(500).optional().describe('話題ごとの点の数（既定 40）'),
        frames: z.number().int().min(0).max(60).optional().describe('代表フレームの数（既定 6）'),
      },
      run: (a) => recs.get(a.id, a),
    },
    {
      name: 'test_run',
      description: '録画で小アプリを試験する。定義の tests にある試験 id を指定する（例: T-COUNT-01）。実行器はモック側の simulator/tools/run-test.mjs で、' +
        '`node simulator/tools/run-test.mjs --app <id> --test <試験id>` を呼んで結果（合否・数値・出力）を返す。合格を確かめてから deploy する。実行器が無ければ「実行器が未配置」と返す。' +
        '例: {"app": "pose_fitness", "test": "T-COUNT-01"}',
      schema: { app: appId, test: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/).describe('定義の tests[].id'), timeout_s: z.number().int().min(5).max(1800).optional().describe('打ち切り秒（既定 300）') },
      run: ({ app, test, timeout_s }) => runTest(cfg, apps, app, test, timeout_s ?? 300),
    },
    {
      name: 'deploy',
      description: '定義の版をスマホ（モック・実機）に配置する。もう一度検査し、通れば配置中の版として記録し、スマホは GET /v1/apps/<id> で取りに来る。' +
        'version を省くと最新。前の版に戻すのも deploy で版を指定すればよい。例: {"id": "journal"} / {"id": "journal", "version": 4}',
      schema: { id: appId, version: z.number().int().positive().optional() },
      run: ({ id, version }) => apps.deploy(id, version),
    },
    {
      name: 'model_train',
      description: '（雛形）自作の小モデルの学習を依頼する。今は store/models/jobs に依頼を積むだけで、学習は始まらない（README の手順で PyTorch→Core ML/LiteRT）。' +
        'task: image_classify・object_detect・sound_classify・pose_classify・embedding・tabular。recordings は学習に使う録画の id。' +
        '例: {"name": "plate_detector", "task": "object_detect", "recordings": ["meal_log/lunch_01", "meal_log/lunch_02"], "targets": ["coreml"], "params": {"epochs": 30}}',
      schema: {
        name: z.string(), task: z.string(), recordings: z.array(z.string()),
        labels_from: z.enum(['speech', 'labels', 'touch']).optional().describe('正解ラベルの出どころ（既定 speech = 喋った内容）'),
        base: z.string().optional().describe('元にするモデル（例: mobilenet_v3_small）'),
        targets: z.array(z.enum(['coreml', 'litert'])).optional(), params: z.record(z.string(), z.any()).optional(),
      },
      run: (a) => models.train(a),
    },
    {
      name: 'model_status',
      description: '学習の依頼の状態。job_id を渡すとその 1 件の全体、省くと一覧。例: {} / {"job_id": "job-20261213093000-1a2b3c4d"}',
      schema: { job_id: z.string().optional() },
      run: ({ job_id }) => models.status(job_id),
    },
    {
      name: 'request_capture',
      description: 'スマホへの依頼を受け箱（inbox）に積む。スマホは GET /v1/inbox で受け取り、次に開いた時に出す（閉じている時の通知はまだ無い）。' +
        'kind: capture（追加で撮って）・capture_now（今撮って）・measure_now（今測って）・label（ラベルを付けて）・note（伝えるだけ）。message はスマホにそのまま出す短い日本語。' +
        '例: {"app": "visual_lens", "kind": "capture", "message": "このマグカップを横と上からも撮ってください", "target": "mug", "count": 5} / {"app": "pose_fitness", "kind": "capture_now", "message": "スクワットを横から 10 回撮ってください"}',
      schema: {
        app: appId, kind: z.enum(['capture', 'capture_now', 'measure_now', 'label', 'note']).optional(),
        message: z.string().max(300), target: z.string().optional().describe('対象（物の名前やラベル）'),
        count: z.number().int().positive().optional().describe('欲しい枚数・回数'), hint: z.string().optional().describe('撮り方の補足（角度・明るさ）'),
        expires_in_h: z.number().positive().max(24 * 30).optional().describe('何時間で取り下げるか（既定 72）'),
      },
      run: (a) => inbox.add(a),
    },
    {
      name: 'inbox_list',
      description: 'スマホへの依頼の一覧と答え（done・declined・seen と、撮った録画の id）。例: {} / {"app": "visual_lens", "status": "all"}',
      schema: { app: appId.optional(), status: z.enum(['pending', 'seen', 'done', 'declined', 'expired', 'all']).optional() },
      run: ({ app, status }) => ({ items: inbox.list({ app, status: status ?? 'all' }) }),
    },
    // ---------- コード小アプリ（brood-bundle/1。docs/advanced.md） ----------
    {
      name: 'bundle_check',
      description: 'コード小アプリのフォルダを検査する（目録 brood.json・大きさ 5 MB・外の URL を読み込んでいないか）。開いて動かす検査は simulator の `node gen/bundle-check.mjs <フォルダ>`。例: {"dir": "D:/work/kanban"}',
      schema: { dir: dirArg },
      run: ({ dir }) => { const c = bundles.check(dir); return { ok: c.ok, errors: c.errors, warnings: c.warnings, id: c.manifest?.id, files: c.files?.length, total: c.total }; },
    },
    {
      name: 'bundle_put',
      description: 'コード小アプリのフォルダを新しい版として取り込む（検査に通った時だけ）。同じ id があれば base_version（今の最新）が要る。例: {"dir": "D:/work/kanban", "note": "列を3つに"}',
      schema: { dir: dirArg, base_version: z.number().int().positive().optional(), note: z.string().max(200).optional() },
      run: ({ dir, base_version, note }) => bundles.put(dir, { base_version, note }),
    },
    { name: 'bundles_list', description: 'コード小アプリの一覧（最新の版・配置中の版）。例: {}', schema: {}, run: () => ({ bundles: bundles.list() }) },
    {
      name: 'bundle_get', description: 'コード小アプリの版の中身（目録・ファイル一覧・履歴・置き場所）。例: {"id": "kanban"}',
      schema: { id: appId, version: z.number().int().positive().optional() }, run: ({ id, version }) => bundles.get(id, version),
    },
    {
      name: 'bundle_deploy', description: 'コード小アプリの版をスマホに配置する（もう一度検査する）。ホーム画面に巣房が増える。例: {"id": "kanban"}',
      schema: { id: appId, version: z.number().int().positive().optional() }, run: ({ id, version }) => bundles.deploy(id, version),
    },
    // ---------- 部品を足す（brood-module/1） ----------
    {
      name: 'module_put',
      description: '足す部品（JS 1 本）を新しい版として取り込む。export default { format: "brood-module/1", type: "ext.…", kind, create(api) | render(item, c), needs?, selfTest? }。' +
        'import・ネットワーク・eval は使えない。needs は土台の機能だけ。例: {"file": "D:/work/ext.qr_scan.js"}',
      schema: { file: z.string().describe('JS ファイルの絶対パス'), base_version: z.number().int().positive().optional(), note: z.string().max(200).optional() },
      run: ({ file, base_version, note }) => modules.put(readFileSync(file, 'utf8'), { base_version, note }),
    },
    { name: 'modules_list', description: '足した部品の一覧。例: {}', schema: {}, run: () => ({ modules: modules.list() }) },
    {
      name: 'module_deploy', description: '足した部品を土台に配る。次から定義の nodes で type: ext.… として使える。例: {"type": "ext.qr_scan"}',
      schema: { type: z.string(), version: z.number().int().positive().optional() }, run: ({ type, version }) => modules.deploy(type, version),
    },
    // ---------- 外の機能・共有 ----------
    {
      name: 'service_call',
      description: 'コード小アプリとして外の機能を呼ぶ（試す時）。目録の services に書いてあり、利用者が許した物だけ。use: postgres（query・exec・tables）・slack（post・history）・http（fetch）・gcp（deploy・status・delete）。' +
        '例: {"app": "kanban", "use": "postgres", "op": "query", "args": {"sql": "select * from card where col = $1", "params": ["todo"]}}',
      schema: { app: appId, use: z.enum(['postgres', 'slack', 'http', 'gcp']), op: z.string(), args: z.record(z.string(), z.any()).optional() },
      run: (a) => services.call(a),
    },
    { name: 'grants_list', description: '利用者が許した外の機能（小アプリ × use）。許すのは利用者だけで、この道具では変えられない。例: {}', schema: {}, run: () => ({ grants: services.grants.all() }) },
    {
      name: 'share_start',
      description: 'コード小アプリを同じネットワーク（同じ Wi-Fi・テザリング）に共有する。目録に "share": {"lan": true} がある物だけ。開いた人は「お客」で、持ち主のデータには触れない。返す urls を相手のブラウザで開く。例: {"app": "kanban", "minutes": 60}',
      schema: { app: appId, minutes: z.number().int().min(1).max(1440).optional() }, run: ({ app, minutes }) => shares.start(app, { minutes }),
    },
    { name: 'share_stop', description: '共有を止める。例: {"app": "kanban"}', schema: { app: appId }, run: ({ app }) => shares.stop({ app }) },
    { name: 'share_list', description: '今の共有と URL。例: {}', schema: {}, run: () => ({ shares: shares.list() }) },
    {
      name: 'cloudrun_deploy',
      description: 'コード小アプリを Cloud Run に載せる（ネットワークの外の人にも見せる）。gcloud のログインと BROOD_GCP_PROJECT が要る。無ければ送るコマンドだけ返す。public: true で誰でも開ける。例: {"app": "kanban", "public": true}',
      schema: { app: appId, region: z.string().optional(), project: z.string().optional(), public: z.boolean().optional(), dry_run: z.boolean().optional() },
      run: ({ app, ...a }) => services.impl.gcp.ops.deploy(app, a),
    },
    {
      name: 'requests_list', description: '作る頼み（Slack から「〜を作って」など）の一覧。作り終えたら request_done。例: {} / {"status": "done"}', schema: { status: z.enum(['pending', 'done', 'declined']).optional() },
      run: ({ status }) => ({ requests: listRequests(cfg, { status: status ?? 'pending' }) }),
    },
    {
      name: 'request_done', description: '作る頼みを終わりにする（できた小アプリの id、または断った理由）。例: {"id": "rq-…", "app": "kanban"}',
      schema: { id: z.string().regex(/^rq-[0-9]{14}-[0-9a-f]{8}$/), app: appId.optional(), declined: z.string().max(200).optional() },
      run: ({ id, app, declined }) => {
        const r = listRequests(cfg).find(x => x.id === id);
        need(r, `頼み ${id} はありません`, 404);
        const next = { ...r, status: declined ? 'declined' : 'done', app: app ?? null, reason: declined ?? null, done_at: new Date().toISOString() };
        writeJson(path.join(cfg.store, 'requests', `${id}.json`), next);
        return next;
      },
    },
  ];
}

function runTest(cfg, apps, app, test, timeout_s) {
  if (!exists(cfg.runTest)) {
    throw new UserError(`実行器が未配置です: ${cfg.runTest} がありません。モック側（simulator/tools/run-test.mjs）ができるまで録画での試験はできません`, 503);
  }
  let appFile;
  try { appFile = apps.get(app).path; } catch {}
  return new Promise((resolve) => {
    const args = [cfg.runTest, '--app', app, '--test', test];
    const p = spawn(process.execPath, args, { cwd: cfg.root, windowsHide: true,
      env: { ...process.env, BROOD_STORE: cfg.store, ...(appFile ? { BROOD_APP_FILE: appFile } : {}) } });
    let stdout = '', stderr = '', killed = false;
    const timer = setTimeout(() => { killed = true; p.kill(); }, timeout_s * 1000);
    p.stdout.on('data', d => stdout += d);
    p.stderr.on('data', d => stderr += d);
    p.on('error', e => { clearTimeout(timer); resolve({ ok: false, error: e.message }); });
    p.on('close', code => {
      clearTimeout(timer);
      let result;
      try { result = JSON.parse(stdout); } catch {
        const last = stdout.trim().split(/\r?\n/).at(-1);
        try { result = JSON.parse(last); } catch {}
      }
      resolve({ ok: code === 0 && !killed, exit_code: code, timed_out: killed || undefined,
        command: `node ${path.relative(cfg.root, cfg.runTest)} --app ${app} --test ${test}`, result,
        stdout: result ? undefined : stdout.slice(-4000), stderr: stderr.slice(-4000) || undefined });
    });
  });
}

// MCP の返し方にそろえる
export async function callTool(tool, args) {
  try {
    const out = await tool.run(args ?? {});
    const failed = out?.saved === false || (out?.ok === false && 'exit_code' in out);
    return { ...(failed ? { isError: true } : {}), content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: e instanceof UserError ? e.message : `内部エラー: ${e.message}` }] };
  }
}
