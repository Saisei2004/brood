// 作る役を Claude Code にする道（既定）。PC で Claude Code のセッションを立て、そのセッションが定義を書いて検査を通す。
//   1 回の生成 = 1 つのセッション。質問で止まったら、答えを --resume で同じセッションに渡して続ける。
//   作業場所は out/gen/claude/<job>/。GUIDE.md（決まり・部品目録・見本）と request.md を置き、
//   セッションは app.yaml を書いて、作業フォルダの外の検査（checkCmd）で確かめ、合格するまで自分で直す。
// 実行ファイル: BROOD_CLAUDE_EXE、無ければ Claude デスクトップに入っている claude.exe の一番新しい物、無ければ PATH の claude。
// 模型: BROOD_CLAUDE_MODEL（既定 sonnet）。料金はセッションが返す total_cost_usd をそのまま使う（定額の契約なら実際の請求ではない）。
import { ICON_MAP } from '../src/ui/icon-map.js';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mockRoot = resolve(here, '..');

export const CLAUDE_MODEL = process.env.BROOD_CLAUDE_MODEL || 'sonnet';
export const MAX_TURNS = Number(process.env.BROOD_CLAUDE_MAX_TURNS || 30);

export function claudeExe() {
  if (process.env.BROOD_CLAUDE_EXE) return process.env.BROOD_CLAUDE_EXE;
  const base = join(process.env.APPDATA || '', 'Claude', 'claude-code');
  if (existsSync(base)) {
    const found = [];
    for (const v of readdirSync(base)) {
      const vd = join(base, v);
      try { for (const h of readdirSync(vd)) { const f = join(vd, h, 'claude.exe'); if (existsSync(f)) found.push(f); } } catch { /* 読めない物は飛ばす */ }
    }
    found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (found.length) return found[0];
  }
  return 'claude';
}

/** 検査スクリプトの置き場（作業フォルダの外）。作る役にはこの絶対パスのコマンドだけを許す */
export const checkDir = (jobId) => join(mockRoot, 'out', 'gen', 'checks', jobId).replace(/\\/g, '/');
export const checkCmd = (jobId, kind) => `node ${checkDir(jobId)}/${kind === 'bundle' ? 'check-bundle.mjs bundle' : 'check.mjs app.yaml'}`;

/** 作業場所を作る: GUIDE.md・request.md（検査は外の checkDir に） */
export function prepareWorkdir(jobId, { guide, request }) {
  const dir = join(mockRoot, 'out', 'gen', 'claude', jobId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'GUIDE.md'), guide);
  writeFileSync(join(dir, 'request.md'), request);
  const validateUrl = 'file:///' + join(here, 'validate.mjs').replace(/\\/g, '/');
  // 検査スクリプトは作業フォルダの外に置く（作る役は作業フォルダの中しか書けないので、検査を書き換えて別のことをさせられない）
  const chk = checkDir(jobId);
  mkdirSync(chk, { recursive: true });
  writeFileSync(join(chk, 'check.mjs'), `// 検査: node check.mjs app.yaml（結果は checks.jsonl にも残す）
import { readFileSync, appendFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate, errorText } from '${validateUrl}';
import { attachAssets, IMAGE_DIR as IMAGES } from '${validateUrl.replace('validate.mjs', 'image.mjs')}';
import { openCheck, closeOpenCheck } from '${validateUrl.replace('validate.mjs', 'open-check.mjs')}';
const f = process.argv[2] || 'app.yaml';
const res = await validate(readFileSync(f, 'utf8'), { quiet: true });
let ok = res.ok, errs = res.errors;
let pics = [];
if (ok) {
  // 検査に通ったら、定義の絵（assets）を作り、assets/<名前>.webp に写す（Read で見て確かめられる）
  const a = await attachAssets(readFileSync(f, 'utf8'));
  const y = (await import('js-yaml')).load(a.yamlText);
  mkdirSync('assets', { recursive: true });
  for (const [n, v] of Object.entries(y?.assets || {})) if (v.src) { copyFileSync(join(IMAGES, v.src.split('/').pop()), join('assets', n + '.webp')); pics.push('assets/' + n + '.webp'); }
  for (const e of a.errors) console.log('絵を作れませんでした: ' + e);
  // 土台の模擬で開いて主な操作を押してみる（画面の NaN・空の値・エラー）
  const oc = await openCheck(a.yamlText);
  await closeOpenCheck();
  if (!oc.ok) { ok = false; errs = oc.errors.map((t) => ({ kind: 'open', at: '', text: t })); }
}
appendFileSync('checks.jsonl', JSON.stringify({ t: Date.now(), ok, errors: errs.map((e) => e.kind + '|' + e.at + '|' + e.text), size: res.size || null }) + '\\n');
if (ok) console.log('合格（大きさ 生 ' + res.size.raw + 'KB・gzip ' + res.size.gz + 'KB。開いて主な操作も通った）' + (pics.length ? '\\n絵: ' + pics.join('・') + '（Read で見て、頼みに合わなければ prompt を直す）' : '') + (res.warnings.length ? '\\n注意: ' + res.warnings.map((w) => w.text).join(' / ') : ''));
else { console.log('不合格\\n' + errorText(errs.slice(0, 20))); process.exitCode = 1; }
`);
  // コード小アプリの道: 決まり（bundle-rules.md）・見本 1 本・検査（check-bundle.mjs）
  writeFileSync(join(dir, 'BUNDLE-GUIDE.md'), bundleGuide());
  const pcUrl = 'file:///' + join(here, '..', '..', 'pc-server', 'src', 'bundles.mjs').replace(/\\/g, '/');
  const bcUrl = 'file:///' + join(here, 'bundle-check.mjs').replace(/\\/g, '/');
  writeFileSync(join(chk, 'check-bundle.mjs'), `// 検査: node check-bundle.mjs bundle（目録・大きさ・外の URL → 土台の中で開いて試す。結果は checks.jsonl にも残す）
import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
process.env.BROOD_STORE = resolve('.check-store');   // 試しの置き場（本物の置き場には入れない）
const { Bundles } = await import('${pcUrl}');
const { loadConfig } = await import('${pcUrl.replace('bundles.mjs', 'config.mjs')}');
const dir = resolve(process.argv[2] || 'bundle');
const b = new Bundles(loadConfig());
const c = b.check(dir);
let ok = c.ok, errors = c.errors, shots = [], calls = [];
if (ok) {
  const id = c.manifest.id;
  const cur = b.list().find((x) => x.id === id);
  const put = b.put(dir, cur ? { base_version: cur.latest } : {});
  if (!put.saved) { ok = false; errors = put.errors; }
  else {
    b.deploy(id, put.version);
    const { bundleCheck } = await import('${bcUrl}');
    mkdirSync('shots', { recursive: true });
    const r = await bundleCheck(id, { shots: resolve('shots'), port: 5300 + Math.floor(Math.random() * 400) });
    ok = r.ok; errors = r.errors; shots = r.shots; calls = r.calls;
    if (r.warnings.length) console.log('注意: ' + r.warnings.slice(0, 5).join(' / '));
  }
}
appendFileSync('checks.jsonl', JSON.stringify({ t: Date.now(), kind: 'bundle', ok, errors }) + '\\n');
if (ok) console.log('合格（開いて 5 秒動かし、ボタンを押しても例外なし）\\n呼んだ橋: ' + calls.join(', ') + '\\n撮った絵: ' + shots.join(' ') + '（Read で見て確かめる）' + (c.warnings.length ? '\\n注意: ' + c.warnings.join(' / ') : ''));
else { console.log('不合格\\n- ' + errors.slice(0, 15).join('\\n- ')); process.exitCode = 1; }
`);
  return dir;
}

/** コード小アプリの決まり＋見本（ピッと）＋使える記号 */
function bundleGuide() {
  const rules = readFileSync(join(here, 'prompt', 'bundle-rules.md'), 'utf8');
  const sample = join(mockRoot, 'bundles', 'pitto');
  const files = ['brood.json', 'index.html', 'pitto.css', 'pitto.js'].map((f) => `### bundle/${f}\n\n\`\`\`${f.split('.').pop()}\n${readFileSync(join(sample, f), 'utf8')}\n\`\`\``).join('\n\n');
  return `${rules}\n\n## 使える記号（icon）\n\n${Object.keys(ICON_MAP).join(', ')}\n\n## 見本（ピッと: NFC で残高と履歴を読む）\n\n${files}\n`;
}

export const FIRST_PROMPT = `あなたは「土台アプリ」の小アプリを作る係です。この作業場所だけを使います。
1. GUIDE.md を全部読みます（決まり・部品目録・見本の定義）。部品目録にある部品と画面部品だけを使います。
2. request.md の頼みごとを読みます。
3. 作る物（画面・記録する項目・通知の有無）が答えによって大きく変わる時だけ、questions.json に
   {"name": "ランチャーの名前（日本語 6 字以内の名詞）", "summary": "40 字以内", "questions": [{"text": "30 字以内の問い", "choices": ["12 字以内", "…"]}]}
   を書いて、そこで止まります（問いは 2 個まで、選択肢は 2〜3 個で最初がおすすめ。あとから設定で変えられる物は聞かない）。
4. 聞くことが無ければ plan.json に {"name": …, "summary": …, "route": "blocks" か "bundle"} を書きます。
   - 部品目録で作れるなら route は "blocks"。app.yaml に定義（YAML）を書き、\`{CHECK}\` で検査します（このコマンドをそのまま使う）。
   - 部品目録では作れない物（ゲーム・独自の絵や動き・Bluetooth・NFC・カメラの連写・声のやりとり・Postgres や Slack・近くの端末どうしなど）は route を "bundle" にし、BUNDLE-GUIDE.md を全部読んでから bundle/ にコード小アプリを書き、\`{CHECK_BUNDLE}\` で検査します（このコマンドをそのまま使う）。撮った絵を Read で見て確かめます。
   - base/ がある時は、それが「元にする小アプリ」です。中身を読み、同じ形（base/app.yaml なら blocks、base/brood.json なら bundle）で、頼みに合わせて改造します（id は新しくする）。
5. 不合格なら指摘を読んで直し、合格するまで繰り返します（4 回まで）。
頼みごとに書かれた機能を、書く前に一つずつ箇条にして、部品目録で作れる物はすべて入れます（位置・地図・天気・写真の列・書き出しも目録にあります）。作れない物は入れず、最後の返事に「作れなかった物」として一行ずつ書きます。
最後の返事は短く: 合格したか、そして頼みごとの機能を一つずつ「作った／作れなかった（理由）」に分けた一覧。`;

export function answersPrompt(questions, answers) {
  const qa = questions.map((q, i) => `- ${q.text} → ${answers?.[i] ?? q.choices[0]}`).join('\n');
  return `質問への答えです。\n${qa}\nこの答えで、手順 4〜5 を続けてください（plan.json と app.yaml か bundle/ を書き、検査に合格するまで直す）。`;
}

/** セッションを 1 回動かす。resume にセッション id を渡すと続きになる。 */
/** 作る役と検査に渡す環境変数。外の機能の鍵（Slack・Postgres・GCP・Notion・GitHub・Discord・家電）は渡さない。
 *  Gemini の鍵は定義の絵を作るのに要るので渡す（作る役の道具からは環境変数を読む手段が無い） */
export function genEnv(extra = {}) {
  const keep = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|HOMEDRIVE|HOMEPATH|USERNAME|LANG|ANTHROPIC_[A-Z_]+|CLAUDE_[A-Z_]+|GEMINI_API_KEY|BROOD_IMAGE_MODEL|BROOD_FAST_MODEL|PLAYWRIGHT_BROWSERS_PATH|NODE_OPTIONS)$/i;
  return { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => keep.test(k))), CLAUDE_CODE_ENTRYPOINT: 'brood-gen', ...extra };
}

export function runClaude({ cwd, prompt, resume = null, model = CLAUDE_MODEL, signal, timeoutMs = 10 * 60 * 1000 }) {
  const jobId = cwd.replace(/\\/g, '/').split('/').filter(Boolean).pop();
  prompt = prompt.replaceAll('{CHECK}', checkCmd(jobId, 'blocks')).replaceAll('{CHECK_BUNDLE}', checkCmd(jobId, 'bundle'));
  // 道具は作業フォルダの中だけ（Read・Write・Edit・Glob・Grep）。Bash は外に置いた検査の 2 つのコマンドだけ
  const allowed = ['Read(./**)', 'Write(./**)', 'Edit(./**)', 'Glob(./**)', 'Grep(./**)', `Bash(${checkCmd(jobId, 'blocks')})`, `Bash(${checkCmd(jobId, 'bundle')})`];
  const args = ['-p', prompt, '--output-format', 'json', '--model', model, '--max-turns', String(MAX_TURNS),
    '--permission-mode', 'acceptEdits', '--allowedTools', ...allowed, '--disallowedTools', 'WebFetch', 'WebSearch', 'Bash(curl:*)', 'Bash(powershell:*)'];
  if (resume) args.push('--resume', resume);
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const p = spawn(claudeExe(), args, { cwd, windowsHide: true, env: genEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => p.kill(), timeoutMs);
    signal?.addEventListener('abort', () => p.kill());
    p.on('error', (e) => { clearTimeout(timer); rej(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      let j = null;
      try { j = JSON.parse(out.trim().split('\n').filter(Boolean).pop()); } catch { /* 下で扱う */ }
      if (!j) return rej(new Error(`Claude Code が答えを返しませんでした（終了 ${code}）: ${(err || out).slice(0, 300)}`));
      const u = j.usage || {};
      res({
        text: j.result || '', session: j.session_id, ms: Date.now() - t0, turns: j.num_turns, usd: j.total_cost_usd || 0, isError: !!j.is_error, subtype: j.subtype,
        usage: { prompt: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0, thinking: 0, cached: u.cache_read_input_tokens || 0 },
        model: `claude-code:${model}`,
      });
    });
  });
}
