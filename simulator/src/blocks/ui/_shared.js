// 画面部品の共通の小道具: クエリの実行、外部キーの名前、子の表の要約、値の表示形。
import { queryTable } from '../../core/db.js';
import { relDay, fmtNumber } from '../../ui/dom.js';

export function runQuery(c, source, extra) {
  // 部品の出口（"settle.transfers" / "${settle.transfers}"）: 表ではなく、その並びをそのまま使う
  const m = /^\s*(?:\$\{\s*)?([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_.]*)\s*\}?\s*$/i.exec(String(source ?? ''));
  if (m && !c.rt.db.has(m[1]) && c.rt.nodes?.has?.(m[1])) {
    const v = c.rt.ref(`${m[1]}.${m[2]}`);
    return Array.isArray(v) ? v : v == null ? [] : null;
  }
  try { return c.rt.db.select(source, c.rt.ctx(extra ? { ...c.scope, ...extra } : c.scope)); }
  catch (e) { c.rt.warnOnce(String(e.message)); return null; }
}
export { queryTable };

/** 表の列の定義 {列名: 型の文字列} */
export function tableCols(rt, table) { return rt.def.data?.tables?.[table] || {}; }

/** fk(表) の列の値 → 相手の行の name */
export function fkName(rt, table, col, value) {
  const spec = String(tableCols(rt, table)[col] || '');
  const m = /fk\(([a-z0-9_]+)\)/.exec(spec);
  if (!m || value == null) return null;
  const r = rt.db.get(m[1], value);
  return r ? r.name ?? r.title ?? null : null;
}

/** この表を親に持つ子の表（fk(this)）と、その子が指す別の表 */
export function childInfo(rt, table, preferred) {
  const tables = rt.def.data?.tables || {};
  const names = preferred ? [preferred] : Object.keys(tables);
  for (const t of names) {
    const cols = tables[t] || {};
    const fkCol = Object.entries(cols).find(([, s]) => String(s).includes(`fk(${table})`))?.[0];
    if (!fkCol) continue;
    const other = Object.entries(cols).find(([c, s]) => c !== fkCol && /fk\(/.test(String(s)));
    return { table: t, fkCol, refCol: other?.[0] || null };
  }
  return null;
}

/** 子の要約（「スクワット・ランジ」と件数） */
export function childSummary(rt, table, row, preferred) {
  const ci = childInfo(rt, table, preferred);
  if (!ci) return null;
  const kids = rt.db.all(`SELECT * FROM "${ci.table}" WHERE "${ci.fkCol}" = ?${rt.db.tables[ci.table].withDeleted ? ' AND deleted_at IS NULL' : ''}${tableCols(rt, ci.table).pos ? ' ORDER BY pos' : ''}`, [row.id], ci.table);
  const names = ci.refCol ? kids.map((k) => fkName(rt, ci.table, ci.refCol, k[ci.refCol])).filter(Boolean) : [];
  return { count: kids.length, names, kids, info: ci };
}

/** 列の値を人に見せる形に */
export function showValue(rt, table, col, v, now = rt.now()) {
  if (v == null || v === '') return '';
  const spec = String(tableCols(rt, table)[col] || '');
  if (/^ts/.test(spec) || /_at$/.test(col)) return relDay(v, now);
  if (/fk\(/.test(spec)) return fkName(rt, table, col, v) ?? '';
  if (typeof v === 'number') return fmtNumber(v, Number.isInteger(v) ? 'int' : 'num1');
  if (typeof v === 'boolean') return v ? 'はい' : 'いいえ';
  if (typeof v === 'object') return '';
  return String(v);
}

/** 行の記号: 種目なら spec.icon、無ければアプリのアイコン */
export function rowIcon(rt, row) {
  return row?.spec?.icon || row?.icon || null;
}

/** 分の目安（メニューの所要時間）。reps×2.5 秒＋保持＋休憩 */
export function estimateMinutes(kids) {
  let s = 0;
  for (const k of kids) s += (k.sets || 1) * ((k.reps || 0) * 2.6 + (k.hold_s || 0) + 10) + Math.max(0, (k.sets || 1) - 1) * (k.rest_s || 60);
  return Math.max(1, Math.round(s / 60));
}
