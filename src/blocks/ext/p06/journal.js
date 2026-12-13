// p06 ひび帳の共通の道具（DOM 非依存。試験の実行器でも動く）。
// 下書き・日付・場所・天気・全文検索・端末内 AI の模擬をまとめる。画面部品（src/blocks/ui/ext/p06/）と処理系の部品の両方が使う。
import { createCity } from '../../../render/map.js';

export const APP_ID = 'journal';
export const isJournal = (rt) => rt?.def?.meta?.id === APP_ID;
export const T = 'entries';
export const A = 'attachments';

/** 小アプリ 1 回分の状態（実行系ごと） */
export function J(rt) {
  return (rt.__p06 ||= { draftId: null, editingId: null, unlocked: false, day: null, calOpen: false, month: null, recent: [], lastSaved: null, feedback: {}, mapSel: null });
}

// ---------- 日付 ----------
const W = '日月火水木金土';
export const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const monthDay = (ms) => { const d = new Date(ms); return (d.getMonth() + 1) * 100 + d.getDate(); };
export const keyToMs = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
export function jDate(ms, { year = false, week = true } = {}) { const d = new Date(ms); return `${year ? d.getFullYear() + '年' : ''}${d.getMonth() + 1}月${d.getDate()}日${week ? `（${W[d.getDay()]}）` : ''}`; }
export const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${pad(d.getMinutes())}`; };
export function dayLabel(key, now) {
  const t = keyToMs(key), t0 = keyToMs(dayKey(now));
  const n = Math.round((t0 - t) / 86400000);
  if (n === 0) return '今日';
  if (n === 1) return '昨日';
  return jDate(t, { year: new Date(t).getFullYear() !== new Date(now).getFullYear() });
}
export function timeFields(ms) { return { occurred_at: ms, local_date: dayKey(ms), month_day: monthDay(ms), tz: 'Asia/Tokyo' }; }

// ---------- 気分・天気 ----------
export const MOODS = [
  { v: 1, label: '沈んでいる', icon: 'face-slightly-frowning' },
  { v: 2, label: 'いまいち', icon: 'face-expressionless' },
  { v: 3, label: 'ふつう', icon: 'face-neutral' },
  { v: 4, label: 'よい', icon: 'face-slightly-smiling' },
  { v: 5, label: 'とてもよい', icon: 'face-grinning' },
];
export const moodOf = (v) => MOODS.find((m) => m.v === Number(v)) || null;
export const WEATHER = {
  sunny: { label: '晴れ', icon: 'sun' }, partly: { label: '晴れ時々くもり', icon: 'cloud-sun' }, cloudy: { label: 'くもり', icon: 'cloud' },
  rain: { label: '雨', icon: 'cloud-rain' }, snow: { label: '雪', icon: 'cloud-snow' },
};
export function weatherText(w) { if (!w || !w.c) return ''; return `${WEATHER[w.c]?.label ?? ''} ${w.t}℃`; }

/** その日時の天気（模擬。日付から決まる。過去の天気も同じ式で取り直せる） */
export function simWeather(ms) {
  const d = new Date(ms), n = Math.floor(ms / 86400000);
  const r = hash(n * 7 + 3) % 100;
  const c = r < 34 ? 'sunny' : r < 48 ? 'partly' : r < 78 ? 'cloudy' : r < 96 ? 'rain' : 'snow';
  const month = d.getMonth();
  const base = [5, 6, 9, 15, 19, 23, 27, 28, 24, 18, 13, 8][month];
  const hour = d.getHours();
  const diurnal = hour < 9 ? -3 : hour < 15 ? 2 : hour < 19 ? 0 : -2;
  return { c, t: base + diurnal + ((hash(n) % 5) - 2) - (c === 'rain' ? 1 : 0) };
}
function hash(x) { x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return (x ^ (x >>> 16)) >>> 0; }

// ---------- 場所（模擬の街 = src/render/map.js の種 7） ----------
export const CITY_SEED = 7;
let city = null;
export function getCity() { return (city ||= createCity(CITY_SEED)); }
export const HOME = { x: -520, y: 640 };
/** 座標 → 地名（近くの施設があれば施設名、無ければ町名）。precision: place | city | none */
export function geocode(p, precision = 'place') {
  if (!p || precision === 'none') return null;
  const c = getCity();
  const near = c.places.map((q) => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) })).sort((a, b) => a.d - b.d)[0];
  const dist = c.districts.map((q) => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) })).sort((a, b) => a.d - b.d)[0];
  if (precision === 'place' && near && near.d < 90) return { name: near.q.name, area: dist?.q.name ?? '', x: near.q.x, y: near.q.y };
  return { name: dist?.q.name ?? '現在地', area: dist?.q.name ?? '', x: p.x, y: p.y };
}
/** 近くの場所の候補（場所を選び直すシート用） */
export function nearbyPlaces(p, n = 6) {
  const c = getCity();
  return c.places.map((q) => ({ name: q.name, kind: q.kind, x: q.x, y: q.y, d: Math.hypot(q.x - p.x, q.y - p.y) })).sort((a, b) => a.d - b.d).slice(0, n);
}

// ---------- 記録の読み書き ----------
export const getEntry = (rt, id) => (id ? rt.db.get(T, id) : null);
export function attachmentsOf(rt, id, kind) {
  return rt.db.all(`SELECT * FROM "${A}" WHERE entry_id = ?${kind ? ' AND kind = ?' : ''} ORDER BY sort, created_at`, kind ? [id, kind] : [id], A);
}
export function firstPhoto(rt, id) { return attachmentsOf(rt, id, 'photo')[0] || null; }
/** 書く画面を開いた時の記録。row があればそれを直す。無ければ書きかけを続けるか新しく作る */
export function ensureDraft(rt, { row = null, at = null } = {}) {
  const s = J(rt);
  if (row?.id) { s.editingId = row.id; return row.id; }
  const cur = s.draftId && getEntry(rt, s.draftId);
  if (cur && cur.status === 'draft' && !cur.deleted_at && at == null) { s.editingId = cur.id; return cur.id; }
  const ms = at ?? rt.now();
  const r = rt.db.insert(T, { status: 'draft', body: '', starred: false, sample: false, ...timeFields(ms) });
  s.draftId = r.id; s.editingId = r.id;
  return r.id;
}
export function isEmptyEntry(rt, e) { return e && !String(e.body || '').trim() && !String(e.title || '').trim() && !attachmentsOf(rt, e.id).length; }
/** 完了: 空なら捨て、そうでなければ保存済みに。#タグを拾う */
export function finalize(rt, id) {
  const e = getEntry(rt, id);
  if (!e) return null;
  const s = J(rt);
  if (isEmptyEntry(rt, e)) { rt.db.remove(T, id, { soft: false }); if (s.draftId === id) s.draftId = null; return null; }
  const tags = [...new Set([...(e.tags || []), ...extractTags(e.body)])];
  const row = rt.db.update(T, id, { status: 'saved', tags });
  if (s.draftId === id) s.draftId = null;
  s.lastSaved = id;
  return row;
}
export function extractTags(body) { return [...String(body || '').matchAll(/#([^\s#、。，．]+)/g)].map((m) => m[1]); }
const plainLines = (e) => String(e?.body || '').split('\n').map((l) => l.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '').trim()).filter(Boolean);
/** 題名が無い時は、本文の最初の文（句点まで）を題名の代わりに使う */
function firstSentence(e) { const t = plainLines(e)[0] || ''; const m = /^.+?。/.exec(t); return m ? m[0] : t; }
export function entryTitle(e) { return e?.title || firstSentence(e).replace(/。$/, ''); }
/** 一覧の 2 行の抜粋（題名の代わりに使った最初の文は除く） */
export function entryExcerpt(e) {
  const all = plainLines(e).join(' ');
  return e?.title ? all : all.slice(firstSentence(e).length).trim();
}

// ---------- 全文検索 ----------
// 設計書（personas/06 B1〜B3）は SQLite FTS5 の trigram。sql.js の既定の組み立てには FTS5 が無いので、起動時に試して、
// 無ければ正規化した列に LIKE をかける（3 文字未満の語は FTS5 でも LIKE になるので、結果の並びは同じ式）。
const KATA = /[ァ-ヶ]/g;
export function norm(s) { return String(s ?? '').normalize('NFKC').toLowerCase().replace(KATA, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60)); }
const FIELDS = { title: 2, body: 1, tags: 3, place: 1.5, transcript: 0.8 };
export function searchIndex(rt) {
  const s = J(rt);
  if (s.index) return s.index;
  const db = rt.db.db;
  let engine = 'like';
  try { db.run('CREATE VIRTUAL TABLE temp.p06_fts USING fts5(entry_id UNINDEXED, all_text, tokenize = "trigram")'); engine = 'fts5'; } catch { /* sql.js の既定の組み立てには無い */ }
  db.run('CREATE TEMP TABLE p06_doc (entry_id TEXT PRIMARY KEY, title TEXT, body TEXT, tags TEXT, place TEXT, transcript TEXT, all_text TEXT, local_date TEXT, has_photo INT, has_audio INT, starred INT)');
  const ix = (s.index = { engine, dirty: true, size: 0 });
  rt.on('data', (c) => { if (c.table === T || c.table === A) ix.dirty = true; });
  return ix;
}
function rebuild(rt) {
  const ix = searchIndex(rt);
  if (!ix.dirty) return ix;
  const db = rt.db.db;
  db.run('DELETE FROM p06_doc');
  if (ix.engine === 'fts5') db.run('DELETE FROM p06_fts');
  const rows = rt.db.all(`SELECT * FROM "${T}" WHERE deleted_at IS NULL AND status = 'saved'`, [], T);
  const att = rt.db.all(`SELECT * FROM "${A}"`, [], A);
  const by = new Map();
  for (const a of att) { if (!by.has(a.entry_id)) by.set(a.entry_id, []); by.get(a.entry_id).push(a); }
  const ins = db.prepare('INSERT INTO p06_doc VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  for (const e of rows) {
    const as = by.get(e.id) || [];
    const tr = as.filter((a) => a.kind === 'audio').map((a) => (a.transcript || []).map((x) => x.text).join('')).join(' ');
    const f = { title: norm(e.title), body: norm(e.body), tags: norm((e.tags || []).join(' ')), place: norm(e.place?.name), transcript: norm(tr) };
    const all = Object.values(f).join('\n');
    ins.run([e.id, f.title, f.body, f.tags, f.place, f.transcript, all, e.local_date, as.some((a) => a.kind === 'photo') ? 1 : 0, as.some((a) => a.kind === 'audio') ? 1 : 0, e.starred ? 1 : 0]);
    if (ix.engine === 'fts5') db.run('INSERT INTO p06_fts (entry_id, all_text) VALUES (?, ?)', [e.id, all]);
  }
  ins.free();
  ix.size = rows.length; ix.dirty = false;
  return ix;
}
const likeEsc = (t) => `%${t.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
/**
 * 探す。filters: {photo, audio, starred, period: 'month'|'year'|null, tag}
 * 返り値: {hits: [{entry, score, snippet:{text, marks:[[s,e]]}, field}], ms, engine}
 */
export function search(rt, q, filters = {}) {
  const t0 = clock();
  const ix = rebuild(rt);
  const terms = norm(q).split(/[\s　]+/).filter(Boolean);
  const where = [], params = [];
  for (const t of terms) {
    if (ix.engine === 'fts5' && [...t].length >= 3) { where.push('entry_id IN (SELECT entry_id FROM p06_fts WHERE p06_fts MATCH ?)'); params.push(`"${t.replace(/"/g, '""')}"`); }
    else { where.push("all_text LIKE ? ESCAPE '\\'"); params.push(likeEsc(t)); }
  }
  if (filters.photo) where.push('has_photo = 1');
  if (filters.audio) where.push('has_audio = 1');
  if (filters.starred) where.push('starred = 1');
  const now = rt.now();
  if (filters.period === 'month') { where.push('local_date >= ?'); params.push(dayKey(now).slice(0, 8) + '01'); }
  if (filters.period === 'year') { where.push('local_date >= ?'); params.push(`${new Date(now).getFullYear()}-01-01`); }
  if (filters.tag) { where.push("tags LIKE ? ESCAPE '\\'"); params.push(likeEsc(norm(filters.tag))); }
  if (!terms.length && !where.length) return { hits: [], ms: clock() - t0, engine: ix.engine, terms };
  const docs = rt.db.all(`SELECT * FROM p06_doc${where.length ? ' WHERE ' + where.join(' AND ') : ''}`, params);
  const hits = [];
  for (const d of docs) {
    let score = 0;
    for (const t of terms) for (const [f, w] of Object.entries(FIELDS)) score += w * count(d[f], t);
    const age = (keyToMs(dayKey(now)) - keyToMs(d.local_date)) / 86400000;
    score = (terms.length ? score : 1) * (1 + 0.35 * Math.exp(-Math.max(0, age) / 60));
    hits.push({ id: d.entry_id, score, date: d.local_date });
  }
  hits.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
  const out = hits.slice(0, 60).map((h) => {
    const entry = getEntry(rt, h.id);
    return { entry, score: h.score, snippet: snippet(rt, entry, terms) };
  });
  return { hits: out, ms: clock() - t0, engine: ix.engine, terms };
}
function count(hay, needle) { if (!hay || !needle) return 0; let n = 0, i = 0; while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; } return n; }
const clock = () => (globalThis.performance?.now?.() ?? Date.now());
/** 抜粋: 当たった所の前後を原文から切り出し、強調の範囲を返す（正規化は 1 文字ずつなので位置がずれない） */
export function snippet(rt, e, terms) {
  const tr = attachmentsOf(rt, e.id, 'audio').map((a) => (a.transcript || []).map((x) => x.text).join('')).join(' ');
  const sources = [['body', String(e.body || '').replace(/^#+\s*/gm, '').replace(/\n+/g, ' ')], ['transcript', tr], ['title', e.title || '']];
  for (const [field, text] of sources) {
    if (!text) continue;
    const chars = [...text];
    const nchars = chars.map((c) => norm(c));
    const joined = nchars.join('');
    const starts = []; let acc = 0; for (const c of nchars) { starts.push(acc); acc += c.length; }
    const toIdx = (pos) => { let i = starts.findIndex((s) => s > pos); return i < 0 ? chars.length : i - 1; };
    const marks = [];
    for (const t of terms) { let p = 0, k; while ((k = joined.indexOf(t, p)) >= 0) { marks.push([toIdx(k), toIdx(k + t.length - 1) + 1]); p = k + t.length; } }
    if (!marks.length && terms.length) continue;
    marks.sort((a, b) => a[0] - b[0]);
    const first = marks[0]?.[0] ?? 0;
    const from = Math.max(0, first - 14), to = Math.min(chars.length, from + 64);
    return { field, text: (from > 0 ? '…' : '') + chars.slice(from, to).join('') + (to < chars.length ? '…' : ''), marks: marks.filter((m) => m[0] >= from && m[1] <= to).map(([s, x]) => [s - from + (from > 0 ? 1 : 0), x - from + (from > 0 ? 1 : 0)]) };
  }
  return { field: 'body', text: entryExcerpt(e).slice(0, 64), marks: [] };
}

// ---------- 端末内 AI の模擬（決まった規則で文を作る。本物は Foundation Models） ----------
const QUESTIONS = [
  [/ゼミ|発表|資料/, ['発表で、いちばん伝えたかったことは何でしたか？', '次の発表までに、一つだけ直すとしたらどこですか？']],
  [/測定|実験|データ|装置/, ['うまくいかなかった原因は、いま思うと何でしたか？', '明日いちばん最初に確かめたいことは何ですか？']],
  [/母|家族|電話|帰省|帰る/, ['その電話のあと、どんな気持ちが残りましたか？']],
  [/走|運動|体育館/, ['走っている間、何を考えていましたか？']],
  [/雨|寒|冷え/, ['今日の天気で、いつもと違ったことはありましたか？']],
  [/友だち|友人|会っ/, ['その人と話していて、いちばん印象に残った言葉は何でしたか？']],
  [/掃除|片付|整理/, ['片付けていて、手が止まった物はありましたか？', 'その物を、来年の今ごろはどうしていたいですか？']],
  [/文庫|本を|読んだ|論文/, ['読んだ中で、書き留めておきたい一文はありましたか？']],
  [/疲|頭が重|眠/, ['今日、少しでも休めた時間はありましたか？']],
];
const GENERIC = { morning: ['今日のうちに、一つだけ終わらせたいことは何ですか？', '起きてから最初に考えたことは何でしたか？'], night: ['今日いちばん長く考えていたことは何ですか？', '今日あったことで、明日の自分に伝えたいことは何ですか？'] };
export function aiQuestion(body, hour, seq = 0) {
  const text = String(body || '');
  const cands = [];
  for (const [re, qs] of QUESTIONS) if (re.test(text)) cands.push(...qs);
  cands.push(...(hour < 12 ? GENERIC.morning : GENERIC.night));
  return cands[seq % cands.length];
}
/** 見出し案（25 字以内。本文にない事実を足さない＝最初の文を縮めるだけ） */
export function aiTitle(body) {
  const s = String(body || '').replace(/^#+.*$/gm, '').split(/[。\n]/).map((x) => x.trim()).find((x) => x.length >= 4) || '';
  return s.length > 25 ? s.slice(0, 24) + '…' : s;
}
/** 1 件の要約（事実だけ 2 文。推測しない＝本文の文を選ぶ） */
export function aiDigest(e) {
  const sents = String(e?.body || '').replace(/^#+.*$/gm, '').split(/(?<=。)|\n/).map((x) => x.trim()).filter((x) => x.length > 3);
  if (!sents.length) return null;
  const pick = sents.length <= 2 ? sents : [sents[0], sents.slice(1).sort((a, b) => b.length - a.length)[0]];
  const out = pick.join('');
  return out.length > 120 ? out.slice(0, 119) + '…' : out;
}
/** 週のまとめ（行ごとに根拠の記録 ID。違うと言われた行の記録は外す） */
export function aiWeekly(rt, now, wrong = {}) {
  const from = dayKey(now - 7 * 86400000), to = dayKey(now);
  const rows = rt.db.all(`SELECT * FROM "${T}" WHERE deleted_at IS NULL AND status = 'saved' AND local_date > ? AND local_date <= ? ORDER BY occurred_at`, [from, to], T);
  const lines = [];
  for (const e of rows) {
    if (wrong[e.id]) continue;
    // 本文の中で一番「出来事」らしい文（動詞の過去形で終わる、短めの文）を縮めて使う。本文にない事実は足さない
    const sents = String(e.body || '').replace(/^#+.*$/gm, '').split(/(?<=。)|\n/).map((x) => x.trim().replace(/。$/, '')).filter((x) => x.length >= 6);
    const ev = sents.filter((x) => /(た|だ)$/.test(x)).sort((a, b) => Math.abs(a.length - 24) - Math.abs(b.length - 24))[0] || sents[0] || e.title;
    let t = ev ? String(ev) : '';
    if (t.length > 34) t = t.slice(0, 33) + '…';
    if (!t) continue;
    const d = new Date(e.occurred_at);
    lines.push({ text: `${W[d.getDay()]}曜　${t.replace(/。$/, '')}`, source_ids: [e.id] });
  }
  return { lines: lines.slice(-8), count: rows.length, from, to };
}

// ---------- 声で書く: 決まった言い直し（句読点を足す） ----------
export function punctuate(text) { const t = String(text || '').trim(); return !t ? '' : /[。？！?!]$/.test(t) ? t : t + '。'; }
