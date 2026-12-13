// 画面部品: 一覧（§4.1）。source の簡易クエリを実行し、表の変更に追従する。
// style: rows（既定）| cards（大きな行。始める画面のメニューなど）。空・エラー・ゴミ箱の状態を持つ。
import { registerBlock } from '../../core/registry.js';
import { h, icon, pressable } from '../../ui/dom.js';
import { list, emptyState, errorState, section, listRow } from '../../ui/kit.js';
import { runQuery, queryTable, childSummary, showValue, estimateMinutes, fkName, tableCols } from './_shared.js';

registerBlock('ui.list', {
  render(item, c) {
    const box = h('div', { class: 'ui-list' });
    const draw = () => {
      const rows = runQuery(c, item.source);
      const table = queryTable(item.source);
      box.replaceChildren(rows == null ? errorState({ onRetry: draw }) : content(item, c, table, rows));
    };
    draw();
    c.onData((ch) => { if (!ch || ch.table === queryTable(item.source) || ch.table === item._children || true) draw(); });
    return box;
  },
});

function content(item, c, table, rows) {
  const rt = c.rt;
  if (!rows.length) {
    if (item._trash) return emptyState({ iconName: 'trash', title: '最近削除した項目はありません', body: '削除した物は 30 日間ここに残ります' });
    const what = rt.packs && table ? (TABLE_WORD[table] || '項目') : '項目';
    return emptyState({ iconName: 'tray', title: `${what}はまだありません`, body: item._empty === 'list' ? `右上の＋から${what}を追加できます` : null });
  }
  if (item.style === 'cards') return cards(item, c, table, rows);
  const rowSpec = item.row || {};
  const cols = tableCols(rt, table);
  const items = rows.map((r) => {
    const scope = { ...r, row: r };
    let title = rowSpec.title ? c.val(rowSpec.title, scope) : r.name ?? r.title ?? '';
    let subtitle = rowSpec.subtitle ? c.val(rowSpec.subtitle, scope) : null;
    let value = null;
    // 子の表（menu_items など）: 相手の名前と回数
    if (item._childOf) {
      const refCol = Object.keys(cols).find((k) => /fk\(/.test(String(cols[k])) && !String(cols[k]).includes(`fk(${item._childOf})`));
      title = refCol ? fkName(rt, table, refCol, r[refCol]) ?? title : title;
      value = r.reps ? `${r.sets}×${r.reps}回` : r.hold_s ? `${r.sets}×${r.hold_s}秒` : null;
    } else if (!subtitle) {
      const sum = childSummary(rt, table, r, item._children);
      if (sum?.names.length) subtitle = sum.names.join('・');
      else if (r.kind && cols.kind) subtitle = r.kind === 'hold' ? '保持（秒数）' : '回数';
    }
    if (subtitle && typeof subtitle === 'string') subtitle = humanizeRule(c, subtitle);
    if (typeof title === 'string') title = humanizeRule(c, title);
    const icon = r.spec?.icon;
    return {
      title: String(title ?? ''), subtitle, value,
      lead: icon ? { icon } : null,
      onTap: item.tap ? () => c.act(item, { row: r }) : null,
      dataset: { rowId: r.id },
    };
  });
  return list(items, { header: item.title ? String(c.val(item.title)) : null });
}
const TABLE_WORD = { menus: 'メニュー', exercises: '種目', sets: '記録', entries: '記事', form_events: 'フォームの指摘' };
function humanizeRule(c, s) { return c.label(s) !== s ? c.label(s) : s; }

/** 大きな行（カード）。題名・中身の要約・前回・所要時間。右に「始める」の丸 */
function cards(item, c, table, rows) {
  const rt = c.rt;
  const wrap = h('div', { class: 'menu-cards', role: 'list' });
  for (const r of rows) {
    const sum = childSummary(rt, table, r);
    const mins = sum ? estimateMinutes(sum.kids) : null;
    const meta = [sum?.count ? `${sum.count}種目` : null, mins ? `約${mins}分` : null, r.last_used_at ? `前回 ${showValue(rt, table, 'last_used_at', r.last_used_at)}` : 'まだ使っていません'].filter(Boolean).join('　');
    const card = h('button', { class: 'menu-card', role: 'listitem', 'aria-label': `${r.name}。${sum?.names.join('、') ?? ''}。${meta}`, dataset: { rowId: r.id } },
      h('span', { class: 'mc-main' },
        h('span', { class: 'mc-title' }, r.name ?? ''),
        sum?.names.length ? h('span', { class: 'mc-sub' }, sum.names.join('・')) : null,
        h('span', { class: 'mc-meta num' }, meta)),
      h('span', { class: 'mc-go', 'aria-hidden': 'true' }, icon('play.fill')));
    pressable(card, () => c.act(item, { row: r }));
    wrap.append(card);
  }
  return section(wrap, { header: item.title ? String(c.val(item.title)) : null });
}
