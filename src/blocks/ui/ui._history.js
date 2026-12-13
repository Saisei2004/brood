// 画面部品（土台の内部）: 振り返り（recipe.history。§5.15）。週・月・年の切り替え、日ごとの棒グラフ、日付の見出しつき一覧。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { segment, list, emptyState, section } from '../../ui/kit.js';
import { chart } from '../../ui/chart.js';
import { fkName, tableCols } from './_shared.js';
import { jpDate, hm } from '../../ui/dom.js';

const DAY = 86400000;
registerBlock('ui._history', {
  render(item, c) {
    const rt = c.rt, table = item.table, dcol = item.date, vcol = item.value;
    let period = item.period || 'week';
    const box = h('div');
    const seg = segment(['週', '月', '年'], { value: { week: '週', month: '月', year: '年' }[period], onChange: (_, i) => { period = ['week', 'month', 'year'][i]; draw(); } });
    const body = h('div');
    box.append(h('div', { style: { marginTop: 'var(--space-2)' } }, seg), body);
    // 名前の無い列（英字の識別子）は画面に出さない
    const jpLabel = (k, fallback) => { const l = c.label(k); return !l || /^[A-Za-z0-9_]+$/.test(l) ? fallback : l; };
    const firstText = (r) => { const cols = tableCols(rt, table); const k = Object.keys(cols).find((k) => k !== dcol && /^text/.test(String(cols[k])) && r[k]); return k ? String(r[k]) : null; };
    function draw() {
      const rows = rt.db.all(`SELECT * FROM "${table}"${rt.db.tables[table].withDeleted ? ' WHERE deleted_at IS NULL' : ''} ORDER BY "${dcol}" DESC`, [], table);
      if (!rows.length) { body.replaceChildren(emptyState({ iconName: 'chart.bar', title: 'まだ記録がありません', body: rt.def.meta?.id === 'pose_fitness' ? '1セット終えると、ここに日ごとの回数が並びます' : `記録すると、ここに日ごとの${jpLabel(vcol, '記録')}が並びます` })); return; }
      const now = rt.now();
      const isCount = !(vcol in tableCols(rt, table));   // value が列でなければ（count など）件数を数える
      const today = startOfDay(now);
      const n = period === 'week' ? 7 : period === 'month' ? 30 : 12;
      const data = [];
      for (let i = n - 1; i >= 0; i--) {
        let from, to, label;
        if (period === 'year') { const d = new Date(today); d.setMonth(d.getMonth() - i, 1); from = d.getTime(); const e = new Date(d); e.setMonth(e.getMonth() + 1); to = e.getTime(); label = `${d.getMonth() + 1}月`; }
        else { from = today - i * DAY; to = from + DAY; const d = new Date(from); label = period === 'week' ? '日月火水木金土'[d.getDay()] : `${d.getDate()}`; }
        const ys = rows.filter((r) => toMs(r[dcol]) >= from && toMs(r[dcol]) < to).map((r) => (isCount ? 1 : Number(r.reps_corrected ?? r[vcol]) || 0));
        data.push({ label, y: ys.length ? ys.reduce((a, b) => a + b, 0) : 0 });
      }
      const total = data.reduce((a, d) => a + d.y, 0);
      const ch = chart({ kind: 'bar', data, unit: c.unit(vcol), height: 180, title: `${{ week: 'この7日', month: 'この30日', year: 'この12か月' }[period]}の${isCount ? '件数' : jpLabel(vcol, '記録')}`, summary: { value: fmt(total), unit: isCount ? '件' : c.unit(vcol) } });
      // 日付ごとの一覧
      const groups = new Map();
      for (const r of rows.slice(0, 40)) { const k = startOfDay(toMs(r[dcol])); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const cols = tableCols(rt, table);
      const fk = Object.keys(cols).find((k) => /fk\(/.test(String(cols[k])) && !/session/.test(k));
      const lists = [...groups.entries()].map(([d, rs]) => list(rs.map((r) => ({
        title: fk ? fkName(rt, table, fk, r[fk]) ?? '' : r.name ?? r.title ?? firstText(r) ?? jpLabel(table, rt.def.meta?.name || '記録'),
        subtitle: typeof r[dcol] === 'number' ? hm(r[dcol]) : null,
        value: isCount ? null : `${fmt(r.reps_corrected ?? r[vcol])}${c.unit(vcol)}`,
        onTap: item.tap ? () => c.exec(item.tap, { row: r }) : null,
      })), { header: d === today ? '今日' : d === today - DAY ? '昨日' : jpDate(d) }));
      body.replaceChildren(section(h('div', { class: 'chart-card' }, ch)), ...lists);
    }
    draw();
    c.onData(draw);
    return box;
  },
});
// 日付の列は ms（ts）か "2026-12-13"（date）
function toMs(v) { if (typeof v === 'number') return v; const t = Date.parse(String(v ?? '').length === 10 ? `${v}T00:00` : v); return Number.isNaN(t) ? 0 : t; }
function fmt(v) { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('ja-JP', { maximumFractionDigits: 1 }) : String(v ?? ''); }
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
