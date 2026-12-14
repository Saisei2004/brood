// 画面部品: カード。kind: numbers は数字の並び。結果の型（T11）では主役（hero）として、
// 先頭の数字を大きく、残りを 2 列の格子に出す。題名は行の外部キー（種目など）の名前から作る。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { metric, section } from '../../ui/kit.js';
import { runQuery, queryTable, fkName, tableCols } from './_shared.js';

registerBlock('ui.card', {
  render(item, c) {
    const box = h('div', { class: 'ui-card' });
    const draw = () => {
      const table = item.source ? queryTable(item.source) : null;
      const row = item.source ? (runQuery(c, item.source) || [])[0] : c.scope.row;
      box.replaceChildren(item.kind === 'numbers' ? numbers(item, c, table, row) : textCard(item, c, row));
    };
    draw();
    c.onData(draw);
    // 文のカードは式の値（集計など）が変わったら描き直す（開いた直後は部品がまだ計算していない）
    if (item.kind !== 'numbers') {
      let last = null;
      c.live(() => { const k = String(c.val(item.title, { row: c.scope.row })) + '\u0000' + String(c.val(item.text ?? item.body, { row: c.scope.row })); if (k !== last) { if (last !== null) draw(); last = k; } });
    }
    return box;
  },
});

function numbers(item, c, table, row) {
  const fields = item.fields || [];
  if (!row) return h('div', { class: 'hero' }, h('div', { class: 'h-title' }, '記録がありません'));
  const cols = tableCols(c.rt, table);
  const fkCol = Object.keys(cols).find((k) => /fk\(/.test(String(cols[k])) && !/session|menu/.test(k)) || Object.keys(cols).find((k) => /fk\(/.test(String(cols[k])));
  const name = fkCol ? fkName(c.rt, table, fkCol, row[fkCol]) : null;
  const sp = [...c.rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
  const kicker = item.title ? String(c.val(item.title)) : sp ? `${sp.out.set_no}セット目　おつかれさまでした` : '完了';
  const val = (f) => (f === 'reps' && row.reps_corrected != null ? row.reps_corrected : row[f]);
  const [first, ...rest] = fields;
  const hero = h('div', { class: 'hero' },
    h('div', { class: 'h-kicker' }, kicker),
    h('div', { class: 'h-title' }, name || c.label(table)),
    metric({ label: c.label(first), value: val(first), unit: c.unit(first), size: 'xl', delta: row.reps_corrected != null ? `自動で数えた回数${row.reps}` : null }));
  const grid = h('div', { class: 'metric-grid' }, rest.map((f) => metric({ label: c.label(f), value: val(f) ?? '—', unit: val(f) == null ? '' : c.unit(f), size: 'm' })));
  return h('div', {}, hero, grid);
}

function textCard(item, c, row) {
  const title = c.val(item.title, { row }), body = c.val(item.text ?? item.body, { row });
  return section(h('div', { class: 'inset', style: { padding: 'var(--space-5)' } },
    title ? h('div', { style: { font: 'var(--w-semibold) var(--type-headline)/var(--lh-headline) var(--font-text)' } }, String(title)) : null,
    body ? h('div', { style: { color: 'var(--label-secondary)', marginTop: 'var(--space-2)' } }, String(body)) : null));
}
