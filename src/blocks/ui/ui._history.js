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
    function draw() {
      const rows = rt.db.all(`SELECT * FROM "${table}"${rt.db.tables[table].withDeleted ? ' WHERE deleted_at IS NULL' : ''} ORDER BY "${dcol}" DESC`, [], table);
      if (!rows.length) { body.replaceChildren(emptyState({ iconName: 'chart.bar', title: 'まだ記録がありません', body: '1 セット終えると、ここに日ごとの回数が並びます' })); return; }
      const now = rt.now();
      const today = startOfDay(now);
      const n = period === 'week' ? 7 : period === 'month' ? 30 : 12;
      const data = [];
      for (let i = n - 1; i >= 0; i--) {
        let from, to, label;
        if (period === 'year') { const d = new Date(today); d.setMonth(d.getMonth() - i, 1); from = d.getTime(); const e = new Date(d); e.setMonth(e.getMonth() + 1); to = e.getTime(); label = `${d.getMonth() + 1}月`; }
        else { from = today - i * DAY; to = from + DAY; const d = new Date(from); label = period === 'week' ? '日月火水木金土'[d.getDay()] : `${d.getDate()}`; }
        const ys = rows.filter((r) => r[dcol] >= from && r[dcol] < to).map((r) => Number(r.reps_corrected ?? r[vcol]) || 0);
        data.push({ label, y: ys.length ? ys.reduce((a, b) => a + b, 0) : 0 });
      }
      const total = data.reduce((a, d) => a + d.y, 0);
      const ch = chart({ kind: 'bar', data, unit: c.unit(vcol), height: 180, title: `${{ week: 'この 7 日', month: 'この 30 日', year: 'この 12 か月' }[period]}の${c.label(vcol)}`, summary: { value: total.toLocaleString('ja-JP'), unit: c.unit(vcol) } });
      // 日付ごとの一覧
      const groups = new Map();
      for (const r of rows.slice(0, 40)) { const k = startOfDay(r[dcol]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const cols = tableCols(rt, table);
      const fk = Object.keys(cols).find((k) => /fk\(/.test(String(cols[k])) && !/session/.test(k));
      const lists = [...groups.entries()].map(([d, rs]) => list(rs.map((r) => ({
        title: fk ? fkName(rt, table, fk, r[fk]) ?? '' : c.label(table),
        subtitle: hm(r[dcol]),
        value: `${r.reps_corrected ?? r[vcol]}${c.unit(vcol)}`,
        onTap: item.tap ? () => c.exec(item.tap, { row: r }) : null,
      })), { header: d === today ? '今日' : d === today - DAY ? '昨日' : jpDate(d) }));
      body.replaceChildren(section(h('div', { class: 'chart-card' }, ch)), ...lists);
    }
    draw();
    c.onData(draw);
    return box;
  },
});
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
