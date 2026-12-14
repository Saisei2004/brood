// 生成を 1 回試す: node gen/cli.mjs "頼む言葉" [--model gemini-3.8-flash] [--thinking low] [--deploy] [--name ログ名]
// 質問が来たら最初の選択肢で答える。
import { make, MODELS } from './make.mjs';
import { closeOpenCheck } from './open-check.mjs';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const text = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const models = { build: opt('model', MODELS.build), understand: opt('understand', MODELS.understand) };
const emit = (e) => { if (e.type !== 'done') console.error(JSON.stringify(e).slice(0, 300)); };
let job = await make({ builder: opt("builder", undefined), model: opt("model", undefined), text, emit, models, thinking: opt('thinking', 'low'), deploy: args.includes('--deploy'), logName: opt('name', null) });
if (job.status === 'asking') job = await make({ job: job.id, answers: job.questions.map((q) => q.choices[0]), emit, deploy: args.includes('--deploy') });
console.log(JSON.stringify({ ok: job.status === 'done', seconds: job.seconds, repairs: job.repairs, usd: job.usd, log: job.logFile, reason: job.result?.reason, detail: job.result?.detail }, null, 1));
await closeOpenCheck();
