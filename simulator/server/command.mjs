// 「まとめて頼む」の解釈（PC 側）。ランチャーで話した・書いた言葉を、どの小アプリに何をするかの操作の列にする。
// serve.mjs の POST /api/command がここの handleCommand を呼ぶ。鍵（GEMINI_API_KEY）はこの PC の中だけで使い、ブラウザへは返さない。
//
// 受ける: {text, apps: [{id, name, about, accent, icon, archived}], now: "20:40", record?: true}
// 返す:   {ok, ops: [...], unknown: [...], model, ms, fixture}
//   op: archive | restore | notify | arrange | remind | appearance | accent（下の SCHEMA）。
//   実行はしない（土台が人の言葉の一覧にして確かめてから行う）。
// 解釈の結果は fixtures/command/<key>.json に録り（index.json に言葉→ファイル）、台本はそれを再生する（撮影と動画を同じにするため）。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(here, 'fixtures', 'command');
const MODEL = process.env.BROOD_COMMAND_MODEL || 'gemini-3.8-flash';
const ACCENTS = ['blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'mint', 'teal', 'cyan', 'brown', 'gray'];

export const SCHEMA = {
  type: 'object',
  properties: {
    ops: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: ['archive', 'restore', 'notify', 'arrange', 'remind', 'appearance', 'accent'] },
          apps: { type: 'array', items: { type: 'string' }, description: '対象の小アプリの id。remind で土台だけの物は空' },
          words: { type: 'string', description: 'この操作に当たる、利用者の言葉の部分（そのまま抜き出す）' },
          note: { type: 'string', description: '「運動系」のように範囲がぼんやりした言葉を、どのアプリと読んだか。はっきりしていれば空' },
          notify_on: { type: 'boolean', description: 'notify: 通知を許可するか（止める→false）' },
          slots: { type: 'array', items: { type: 'string', enum: ['朝', '昼', '夜'] }, description: 'notify: 受け取る時間帯。指定が無ければ空' },
          summary: { type: 'boolean', description: 'notify: まとめて届けるか' },
          folder: { type: 'boolean', description: 'arrange: フォルダを頼まれたか（土台はフォルダを作らず隣に並べる）' },
          title: { type: 'string', description: 'remind: 知らせる文（体言止めか辞書形。例「天気と予定を確かめる」）' },
          time: { type: 'string', description: 'remind: 24 時間の H:MM' },
          repeat: { type: 'string', enum: ['none', 'daily', 'weekdays', 'weekly'] },
          weekday: { type: 'integer', description: 'remind weekly: 0=日〜6=土' },
          place: { type: 'string', description: 'remind: 着いたら知らせる場所（自宅・弥生町駅・会社）' },
          screen: { type: 'string', description: 'remind: 開く画面の id（分かる時だけ）' },
          theme: { type: 'string', enum: ['dark', 'light', 'auto'] },
          accent: { type: 'string', enum: ACCENTS },
        },
        required: ['op', 'apps', 'words', 'note'],
      },
    },
    unknown: { type: 'array', items: { type: 'string' }, description: 'できない・分からない部分（利用者の言葉のまま）' },
  },
  required: ['ops', 'unknown'],
};

const SYSTEM = `あなたは iPhone の「土台アプリ」の中のランチャーで、利用者が並んだ小アプリにまとめて頼んだ言葉を、操作の列に直す係です。
実行はしません。土台が操作を人の言葉で一覧にして確かめてから行います。

できる操作（op）:
- archive: 小アプリをランチャーから外す（「いらない」「消して」「使わない」）。記録は消えず戻せる。
- restore: アーカイブした小アプリを戻す。
- notify: 小アプリの通知の設定。止める→notify_on=false。「昼と夜だけ」→slots=["昼","夜"]（朝=5〜11時、昼=11〜15時、夜=17〜24時）。「まとめて」→summary=true。
- arrange: 小アプリを隣どうしに並べる（「並べて」「近くに」「まとめて置いて」）。「フォルダ」と言われたら folder=true（土台はフォルダを作らず隣に並べる）。
- remind: リマインダー（「毎朝7時に〜」「〜に着いたら〜」）。title は知らせる文。小アプリの画面を開くのが自然なら apps にその id、screen に画面 id。
- appearance: 小アプリの表示をダーク/ライトに固定（theme）。「全部」なら並んでいる全部。
- accent: 小アプリの色をそろえる・変える（accent は ${ACCENTS.join(', ')} から 1 つ。「そろえて」だけなら、対象の中で一番多い色か最初の小アプリの色）。

決まり:
- apps には下の一覧の id だけを書く。名前は少し違っても（「家電」→家電操作、「ノラリ」→ノラリさんぽ）近い物を選ぶ。
- 「運動系」「写真のアプリ」のような範囲の言葉は、説明から当てはまる物を全部選び、note にどう読んだかを短く書く（例「運動記録・姿勢トレを運動系と読みました」）。
- 1 つの文に複数の頼みがあれば、頼みごとに op を分ける。words にその頼みの元の言葉を入れる。
- 当てはまる小アプリが無い・できない頼みは unknown に元の言葉で入れる（推測で別の操作にしない）。`;

let KEY = null;
function apiKey() {
  if (KEY) return KEY;
  KEY = process.env.GEMINI_API_KEY || null;
  if (!KEY && process.platform === 'win32') {
    try { KEY = execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')"], { encoding: 'utf8' }).trim() || null; } catch { KEY = null; }
  }
  if (!KEY) throw new Error('GEMINI_API_KEY がありません');
  return KEY;
}

export function normText(s) { return String(s || '').normalize('NFKC').replace(/[\s。、，,.！!？?「」]/g, ''); }
export function keyOf(s) { return createHash('sha1').update(normText(s)).digest('hex').slice(0, 10); }

export async function interpret({ text, apps = [], now = '' }) {
  const list = apps.map((a) => `- ${a.id}: ${a.name}${a.archived ? '（アーカイブ中）' : ''} — ${a.about || ''}（色 ${a.accent}）`).join('\n');
  const user = `今の時刻: ${now}\n並んでいる小アプリ:\n${list}\n\n利用者の言葉:「${text}」`;
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, thinkingConfig: { thinkingLevel: 'low' }, temperature: 0.2, maxOutputTokens: 4096 },
  };
  const t0 = Date.now();
  let res, data;
  for (let i = 0; i < 3; i++) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() }, body: JSON.stringify(body) });
    data = await res.json().catch(() => ({}));
    if (res.ok || ![429, 500, 503].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  if (!res.ok) throw new Error(`Gemini ${MODEL} ${res.status}: ${data?.error?.message || ''}`.slice(0, 300));
  const out = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  const plan = JSON.parse(out);
  const ids = new Set(apps.map((a) => a.id));
  // 一覧に無い id は落とす（推測の名前を通さない）
  plan.ops = (plan.ops || []).map((o) => ({ ...o, apps: (o.apps || []).filter((id) => ids.has(id)) })).filter((o) => o.op === 'remind' || o.apps.length);
  return { ...plan, unknown: plan.unknown || [], model: MODEL, ms: Date.now() - t0, usage: data.usageMetadata || {} };
}

/** 録る: fixtures/command/<key>.json と index.json */
export async function record(text, result) {
  await mkdir(FIX, { recursive: true });
  const key = keyOf(text);
  const file = `${key}.json`;
  await writeFile(join(FIX, file), JSON.stringify({ format: 'brood-command/1', text, recorded_at: new Date().toISOString(), ...result }, null, 2));
  const idxPath = join(FIX, 'index.json');
  const idx = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : { about: '「まとめて頼む」の解釈の録り（server/command.mjs が書く）。norm は空白と句読点を除いた言葉', items: [] };
  idx.items = idx.items.filter((x) => x.key !== key);
  idx.items.push({ key, norm: normText(text), text, file });
  await writeFile(idxPath, JSON.stringify(idx, null, 2));
  return `fixtures/command/${file}`;
}

/** serve.mjs から: POST /api/command */
export async function handleCommand(req, res) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 64 * 1024) { res.writeHead(413).end('too large'); return; } chunks.push(c); }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { res.writeHead(400).end('bad json'); return; }
  if (!body.text || typeof body.text !== 'string' || body.text.length > 400) { res.writeHead(400).end('bad text'); return; }
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  try {
    const r = await interpret(body);
    const fixture = body.record === false ? null : await record(body.text, r);
    res.writeHead(200).end(JSON.stringify({ ok: true, ...r, fixture }));
  } catch (e) {
    res.writeHead(200).end(JSON.stringify({ ok: false, reason: '頼んだことを読み取れませんでした', detail: String(e.message || e) }));
  }
}

// node server/command.mjs "言葉" … で、今の 10 本に対して解釈して録る（台本の fixtures を作る）
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parse } = await import('./apps-brief.mjs');
  const apps = await parse();
  for (const text of process.argv.slice(2)) {
    const r = await interpret({ text, apps, now: process.env.NOW || '20:40' });
    const f = await record(text, r);
    console.log(`${f}  ${r.ms}ms\n${JSON.stringify({ ops: r.ops, unknown: r.unknown }, null, 1)}`);
  }
}
