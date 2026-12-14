// 相棒: 「いまこうしたい」に応える窓口。呼び名（既定「ブルード」）で呼ぶか、ホームの検索欄・作るから話す。
// 速さのために、まず端末の中の決まり（言葉の型・並んでいる小アプリの名前）で決め、決まらない時だけ PC の Flash-Lite に聞く（約 0.6〜1.2 秒）。
// 答えは 4 つ:
//   moment … その場でやる（集合写真など）。アプリにはしない。終わった後に「アプリとして残しますか」と聞く
//   open   … もうある小アプリを開く（「改造する」も出す）
//   suggest … 作ってと言われたが、近い物がある → 開く / これを元に改造 / それでも新しく作る
//   make   … 初めからアプリとして作りたい → 作る流れへ
// どれでもない言葉は null を返し、呼んだ側が「まとめて頼む」（並んだ小アプリへの指示）に回す。
import { h } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { speak } from './voice.js';

export const WAKE_DEFAULT = 'ブルード';
export function wakeName() { return localStorage.getItem('brood.wake') || WAKE_DEFAULT; }

// その場でやれること（中身は moment のコード小アプリ）。words に当たれば AI を呼ばずに決まる
export const MOMENTS = [
  {
    id: 'shuugou', words: /集合写真|記念写真|みんなで(写真|撮)|全員で(写真|撮)|グループ写真/,
    params(t) {
      const KAN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      const n = /(\d+|[一二三四五六七八九十])\s*人/.exec(t);
      const cue = /掛け声[はを]?[「『]?([^」』、。]+?)[」』]?(で|に|って|$)/.exec(t);
      return { ...(n ? { people: Number(n[1]) || KAN[n[1]] } : {}), ...(cue ? { cue: cue[1] } : {}) };
    },
    say: (p) => `集合写真ですね。${p.people ? `${p.people}人、` : ''}スマホを置いて、全員が入るように向けてください。`,
  },
];

const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s、。,.!！?？「」]/g, '');
const grams = (s) => { const t = norm(s); const g = new Set(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };

/** 並んでいる小アプリから、言葉に近い物を点数順に（名前がそのまま入っていれば強い） */
export function matchApps(apps, text) {
  const t = norm(text), tg = grams(text);
  return apps.filter((a) => a.status === 'ready' && a.name).map((a) => {
    const name = norm(a.name);
    let score = t.includes(name) && name.length >= 2 ? 10 : 0;
    const ag = grams(`${a.name} ${a.about || ''}`);
    let hit = 0; for (const g of tg) if (ag.has(g)) hit++;
    score += (hit / Math.max(4, tg.size)) * 6;
    return { app: a, score };
  }).filter((x) => x.score >= 2.2).sort((a, b) => b.score - a.score).slice(0, 3);
}

const WANT_APP = /(アプリ|小アプリ)(を|に|として)?(作|つく|して|化)|アプリ化|を作って(ほしい|欲しい)?$/;
const OPEN = /(を)?(開いて|ひらいて|起動|出して|見せて)/;

/** 端末の中の決まりだけで決める（待ち 0） */
export function routeLocal(apps, raw) {
  const text = stripWake(raw);
  if (!text) return null;
  const wantsApp = WANT_APP.test(text);
  if (!wantsApp) {
    for (const m of MOMENTS) if (m.words.test(text)) { const params = m.params(text); return { kind: 'moment', moment: m.id, params, reply: m.say(params), by: 'rule' }; }
  }
  const near = matchApps(apps, text);
  if (wantsApp) return near.length ? { kind: 'suggest', text, candidates: near.map((x) => x.app), reply: `近い物が${near.length === 1 ? '' : 'いくつか'}あります。「${near[0].app.name}」を元に改造することもできます。`, by: 'rule' } : { kind: 'make', text, reply: '新しく作ります。足りない所はあとで聞きます。', by: 'rule' };
  if (near[0]?.score >= 10 && (OPEN.test(text) || norm(text).length <= norm(near[0].app.name).length + 4)) return { kind: 'open', app: near[0].app, reply: `「${near[0].app.name}」を開きます。`, by: 'rule' };
  return null;
}

export function stripWake(raw) {
  let t = String(raw || '').trim();
  const w = wakeName();
  for (const p of [`ねえ${w}`, `ヘイ${w}`, `hey${w}`, w]) { const i = norm(t).startsWith(norm(p)) ? t.indexOf(w) + w.length : -1; if (i > 0) { t = t.slice(i).replace(/^[\s、,。!！]+/, ''); break; } }
  return t;
}

/** 決まりで決まらない時だけ PC の Flash-Lite に聞く */
export async function routeAi(apps, text) {
  const r = await fetch('/api/assist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: stripWake(text), apps: apps.filter((a) => a.status === 'ready').map((a) => ({ id: a.id, name: a.name, about: a.about || '' })), moments: MOMENTS.map((m) => m.id) }) }).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json();
  const byId = (id) => apps.find((a) => a.id === id);
  if (d.kind === 'moment' && MOMENTS.some((m) => m.id === d.moment)) return { kind: 'moment', moment: d.moment, params: d.params || {}, reply: d.reply, by: `${d.model}・${(d.ms / 1000).toFixed(1)}秒` };
  if (d.kind === 'open' && byId(d.app)) return { kind: 'open', app: byId(d.app), reply: d.reply, by: d.model };
  if (d.kind === 'suggest' && byId(d.app)) return { kind: 'suggest', text, candidates: [byId(d.app)], reply: d.reply, by: d.model };
  if (d.kind === 'make') return { kind: 'make', text: stripWake(text), reply: d.reply, by: d.model };
  return null;
}

/** 相棒の返事を良い声で話す（流しながら。最初の音まで約 0.5 秒。止まった時だけ端末の声） */
export function sayNow(text) { speak(text, { wait: false }).catch(() => {}); }

/** 決まった答えを、頼みの窓（body・foot）に描く。act は stage への操作 */
export function drawAssist(stage, r, { body, foot, close }) {
  sayNow(r.reply);
  stage.note(`相棒: ${r.kind}（${r.by === 'rule' ? '端末の中の決まり・待ち 0' : r.by}）`);
  const bubble = h('div', { class: 'as-bubble' }, h('p', {}, r.reply));
  const go = (fn) => () => { close(); setTimeout(fn, 280); };
  const openIt = (a) => go(() => stage.openApp(a));
  const remix = (a) => go(() => { stage.makeFlow.noSuggest = true; stage.makeFlow.open(`「${a.name}」を元に、${r.text}`); stage.makeFlow.base = a.id; });
  const make = () => go(() => { stage.makeFlow.noSuggest = true; stage.makeFlow.open(r.text); });
  if (r.kind === 'moment') {
    const a = stage.allApps.find((x) => x.id === r.moment);
    body.replaceChildren(bubble);
    foot.replaceChildren(button({ label: '始める', variant: 'primary', block: true, onTap: go(() => stage.openBundle(a, null, { params: r.params })) }));
    if (r.auto !== false) setTimeout(() => { if (body.isConnected) { close(); setTimeout(() => stage.openBundle(a, null, { params: r.params }), 280); } }, 900);
  } else if (r.kind === 'open') {
    body.replaceChildren(bubble);
    foot.replaceChildren(button({ label: '開く', variant: 'primary', block: true, onTap: openIt(r.app) }), button({ label: '改造する', variant: 'secondary', onTap: remix(r.app) }));
  } else if (r.kind === 'suggest') {
    body.replaceChildren(bubble, h('div', { class: 'as-cands' }, ...r.candidates.map((a) => h('div', { class: 'as-cand' },
      h('div', { class: 'as-name' }, a.name, h('span', {}, a.about || '')),
      h('div', { class: 'as-btns' }, button({ label: '開く', variant: 'secondary', size: 'small', onTap: openIt(a) }), button({ label: '元に改造', variant: 'secondary', size: 'small', onTap: remix(a) }))))));
    foot.replaceChildren(button({ label: 'それでも新しく作る', variant: 'primary', block: true, onTap: make }));
  } else if (r.kind === 'make') {
    body.replaceChildren(bubble);
    foot.replaceChildren(button({ label: '作る', variant: 'primary', block: true, onTap: make }));
  }
}
