// 処理: AI に聞く（模擬。§ proc.ask_ai）。本物の LLM は呼ばない。
// 出口: state（idle | thinking | done | refused | error）・result（output の形の答え）・latency_ms・engine。
// 出来事: <id>.thinking（聞き始め）・<id>.result（答え。result と同じ物）・<id>.refused・<id>.error。
// 動かし方: from の出来事が来た時、または run:<id>（call:<id>.run）で聞く。input は定義の input（式）か from の値。
// 遅れ: engine が on_device なら 700ms、cloud なら 1600ms（on_device_then_cloud は 700ms）。timeout を超える遅れは出さない。
// 答えの中身: アプリごとに defineAiAnswer(fn, { app }) で決める（fn(input, ctx) → output の形の値。null なら既定）。
//   既定は output の形から作る見本（文字 → 「（模擬の答え）」、数 → 0、真偽 → false、列 → []、物 → 各鍵を同じ規則で）。
//   ctx = { id, prompt, output, runtime }。'refused' を返すと断った扱い（on_refused: show なら state が refused のまま残る）。
// アプリ固有の部品（registerBlock('proc.ask_ai', 実装, { app })）がある時はそちらが使われる。
import { registerBlock } from '../core/registry.js';

const ANSWERS = new Map();   // app id（'*' は全アプリ）→ fn
/** アプリの答え方を決める。app を付けるとそのアプリだけ */
export function defineAiAnswer(fn, { app = '*' } = {}) { ANSWERS.set(app, fn); }

/** 鍵の名前から、それらしい見本（名刺・ラベルの読み取りなど。生成した小アプリの模擬で使う） */
const SAMPLE_BY_KEY = [
  [/^(name|full_?name|person)$/, '山田 花子'], [/company|org|organization/, 'みどり商事株式会社'], [/phone|tel/, '03-1234-5678'],
  [/mail/, 'hanako@example.jp'], [/^(title|role|position|job)/, '営業部 主任'], [/address/, '東京都千代田区丸の内1-1'], [/url|web|site/, 'https://example.jp'],
  [/summary|memo|note/, '（模擬の要約）'], [/category|kind|type/, 'その他'],
];
/** output の形から見本の値を作る */
export function sampleOf(spec, key = '') {
  if (spec == null) return '（模擬の答え）';
  if (Array.isArray(spec)) return [];
  if (typeof spec === 'object') {
    if (spec.type) return sampleOf(spec.type, key);
    return Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, sampleOf(v, k)]));
  }
  if (key && /^(string|text|str)\b/.test(String(spec))) { const hit = SAMPLE_BY_KEY.find(([re]) => re.test(key)); if (hit) return hit[1]; }
  const s = String(spec);
  if (/^(string|text|str)\b/.test(s)) return '（模擬の答え）';
  if (/^(int|integer|number|float|num)\b/.test(s)) return 0;
  if (/^(bool|boolean)\b/.test(s)) return false;
  if (/^(list|array)\b|\[\]$/.test(s)) return [];
  if (/^enum\(([^)]*)\)/.test(s)) return s.match(/^enum\(([^,)]*)/)[1].trim();
  return '（模擬の答え）';
}

registerBlock('proc.ask_ai', {
  primary: 'result',
  create(api) {
    const rt = api.runtime;
    const app = rt.def.meta?.id;
    api.set('state', 'idle'); api.set('result', null);
    const ask = (from) => {
      if (!api.enabled()) return;
      const engine = api.get('engine') || 'on_device';
      const input = api.raw('input') != null ? api.get('input') : (from ?? api.input());
      const delay = Math.min(engine === 'cloud' ? 1600 : 700, parseDur(api.raw('timeout')) ?? 20000);
      const t0 = api.now();
      api.set('state', 'thinking'); api.set('engine', engine);
      api.signal('thinking', { input });
      // 本物の AI（試作の画面で、録画の再生でない時だけ）。駄目なら下の模擬に落ちる
      const hookApp = ANSWERS.get(app);
      if (rt.liveAi && !hookApp && typeof fetch === 'function') {
        askLive({ prompt: api.raw('prompt'), input, output: api.raw('output') }).then((result) => {
          api.set('latency_ms', api.now() - t0); api.set('state', 'done'); api.emit('result', result);
        }).catch(() => { rt.liveAi = false; mock(); });
        return;
      }
      mock();
      function mock() { api.after(delay, () => {
        const hook = ANSWERS.get(app) || ANSWERS.get('*');
        let ans = null;
        try { ans = hook ? hook(input, { id: api.id, prompt: api.raw('prompt'), output: api.raw('output'), runtime: rt }) : null; }
        catch (e) { api.set('state', 'error'); api.signal('error', { message: String(e?.message ?? e) }); return; }
        api.set('latency_ms', api.now() - t0);
        if (ans === 'refused') {
          api.set('state', api.get('on_refused') === 'show' ? 'refused' : 'idle');
          api.signal('refused', {});
          return;
        }
        const result = ans ?? sampleOf(api.raw('output'));
        api.set('state', 'done');
        api.emit('result', result);
      }); }
    };
    api.onFrom((p) => ask(p));
    return { actions: { run: () => ask(), retry: () => ask(), cancel: () => api.set('state', 'idle') } };
  },
});

/** output の形を Gemini の responseSchema に直す */
export function schemaOf(spec) {
  if (spec == null) return { type: 'STRING' };
  if (Array.isArray(spec)) return { type: 'ARRAY', items: schemaOf(spec[0]) };
  if (typeof spec === 'object') {
    if (spec.type) return schemaOf(spec.type);
    const props = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, schemaOf(v)]));
    return { type: 'OBJECT', properties: props, required: Object.keys(props) };
  }
  const s = String(spec);
  const list = /^(?:list|array)\s*[<(]\s*([^>)]+)[>)]|^(.+)\[\]$/.exec(s);
  if (list) return { type: 'ARRAY', items: schemaOf((list[1] || list[2]).trim()) };
  if (/^(list|array)\b/.test(s)) return { type: 'ARRAY', items: { type: 'STRING' } };
  if (/^(int|integer)\b/.test(s)) return { type: 'INTEGER' };
  if (/^(number|float|num)\b/.test(s)) return { type: 'NUMBER' };
  if (/^(bool|boolean)\b/.test(s)) return { type: 'BOOLEAN' };
  const en = /^enum\(([^)]*)\)/.exec(s);
  if (en) return { type: 'STRING', enum: en[1].split(',').map((x) => x.trim()).filter(Boolean) };
  return { type: 'STRING' };
}

async function askLive({ prompt, input, output }) {
  const wrap = output != null && (typeof output !== 'object' || Array.isArray(output) || output.type);
  const schema = wrap ? { type: 'OBJECT', properties: { value: schemaOf(output) }, required: ['value'] } : schemaOf(output);
  const text = `${prompt || ''}\n\n入力:\n${typeof input === 'string' ? input : JSON.stringify(input ?? null)}`;
  const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: text, schema }) });
  if (!r.ok) throw new Error('ai ' + r.status);
  const d = await r.json();
  return wrap ? d.json?.value : d.json;
}

function parseDur(v) {
  if (v == null) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m)?$/.exec(String(v));
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === 'ms' ? n : m[2] === 'm' ? n * 60000 : n * 1000;
}
