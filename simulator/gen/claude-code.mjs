// 作る役を Claude Code にする道（既定）。PC で Claude Code のセッションを立て、そのセッションが定義を書いて検査を通す。
//   1 回の生成 = 1 つのセッション。質問で止まったら、答えを --resume で同じセッションに渡して続ける。
//   作業場所は out/gen/claude/<job>/。GUIDE.md（決まり・部品目録・見本）と request.md を置き、
//   セッションは app.yaml を書いて `node check.mjs app.yaml` で検査し、合格するまで自分で直す。
// 実行ファイル: BROOD_CLAUDE_EXE、無ければ Claude デスクトップに入っている claude.exe の一番新しい物、無ければ PATH の claude。
// 模型: BROOD_CLAUDE_MODEL（既定 sonnet）。料金はセッションが返す total_cost_usd をそのまま使う（定額の契約なら実際の請求ではない）。
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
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

/** 作業場所を作る: GUIDE.md・request.md・check.mjs */
export function prepareWorkdir(jobId, { guide, request }) {
  const dir = join(mockRoot, 'out', 'gen', 'claude', jobId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'GUIDE.md'), guide);
  writeFileSync(join(dir, 'request.md'), request);
  const validateUrl = 'file:///' + join(here, 'validate.mjs').replace(/\\/g, '/');
  writeFileSync(join(dir, 'check.mjs'), `// 検査: node check.mjs app.yaml（結果は checks.jsonl にも残す）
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
  return dir;
}

export const FIRST_PROMPT = `あなたは「土台アプリ」の小アプリを作る係です。この作業場所だけを使います。
1. GUIDE.md を全部読みます（決まり・部品目録・見本の定義）。部品目録にある部品と画面部品だけを使います。
2. request.md の頼みごとを読みます。
3. 作る物（画面・記録する項目・通知の有無）が答えによって大きく変わる時だけ、questions.json に
   {"name": "ランチャーの名前（日本語 6 字以内の名詞）", "summary": "40 字以内", "questions": [{"text": "30 字以内の問い", "choices": ["12 字以内", "…"]}]}
   を書いて、そこで止まります（問いは 2 個まで、選択肢は 2〜3 個で最初がおすすめ。あとから設定で変えられる物は聞かない）。
4. 聞くことが無ければ plan.json に {"name": …, "summary": …} を書き、app.yaml に定義（YAML）を書きます。
5. \`node check.mjs app.yaml\` で検査します。不合格なら指摘を読んで app.yaml を直し、合格するまで繰り返します（4 回まで）。
頼みごとに書かれた機能を、書く前に一つずつ箇条にして、部品目録で作れる物はすべて入れます（位置・地図・天気・写真の列・書き出しも目録にあります）。作れない物は入れず、最後の返事に「作れなかった物」として一行ずつ書きます。
最後の返事は短く: 合格したか、そして頼みごとの機能を一つずつ「作った／作れなかった（理由）」に分けた一覧。`;

export function answersPrompt(questions, answers) {
  const qa = questions.map((q, i) => `- ${q.text} → ${answers?.[i] ?? q.choices[0]}`).join('\n');
  return `質問への答えです。\n${qa}\nこの答えで、手順 4〜5 を続けてください（plan.json と app.yaml を書き、検査に合格するまで直す）。`;
}

/** セッションを 1 回動かす。resume にセッション id を渡すと続きになる。 */
export function runClaude({ cwd, prompt, resume = null, model = CLAUDE_MODEL, signal, timeoutMs = 10 * 60 * 1000 }) {
  const args = ['-p', prompt, '--output-format', 'json', '--model', model, '--max-turns', String(MAX_TURNS),
    '--permission-mode', 'acceptEdits', '--allowedTools', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash(node check.mjs:*)', 'Bash(node check.mjs)'];
  if (resume) args.push('--resume', resume);
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const p = spawn(claudeExe(), args, { cwd, windowsHide: true, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'brood-gen' }, stdio: ['ignore', 'pipe', 'pipe'] });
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
