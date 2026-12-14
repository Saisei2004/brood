// 画面部品: 一覧（§4.1）。source の簡易クエリを実行し、表の変更に追従する。
// style: rows（既定）| cards（大きな行。始める画面のメニューなど）。空・エラー・ゴミ箱の状態を持つ。
// row（スキーマの list_row）: title・subtitle・thumb（画像の URL か記号の名前）・snippet・trailing。
//   action: {label, icon?, set: {列: 式（row は今の行）}, tap?: 動作, done?: 式, done_label?}。行の右の小さなボタン（毎日の 1 タップ）。
//     set はその行を書き換える（「水やりした」→ last_watered: ${today}）。done が真なら「済み」で押せない。行を押すのとは別。
//   trailing が真偽になる時は行の右端のスイッチ。切り替えると tap を scope {row, value} で実行する（行そのものは押せない）。
//   snippet は tap の無い一覧では「開くと中が出る行」（押すと snippet を下に出す）。tap があれば 3 行目に出す。
// group_by: 行の列名か式。値ごとに見出しを付けて分ける（出てきた順）。
import { isImageValue, imageUrl } from '../../core/image.js';
import { registerBlock } from '../../core/registry.js';
import { h, icon, pressable } from '../../ui/dom.js';
import { list, emptyState, errorState, section, listRow, toggle } from '../../ui/kit.js';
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
    if (item._trash) return emptyState({ iconName: 'trash', title: '最近削除した項目はありません', body: '削除した物は30日間ここに残ります' });
    // 定義の empty（「〇〇がここに並びます」の文）があれば、それを出す
    if (item.empty) return emptyState({ iconName: 'tray', title: String(c.val(item.empty)), body: item._empty === 'list' ? '右上の＋から追加できます' : null });
    const what = rt.packs && table ? (TABLE_WORD[table] || '項目') : '項目';
    // §13.5 の定型: 「〇〇がここに並びます」＋次の操作（AI は〇〇だけを埋める。定義の empty が文なら、それが優先）
    return emptyState({ iconName: 'tray', title: `${what}がここに並びます`, body: item._empty === 'list' ? `右上の＋から${what}を追加できます` : null });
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
    const thumb = rowSpec.thumb ? c.val(rowSpec.thumb, scope) : null;
    const trailing = rowSpec.trailing ? c.val(rowSpec.trailing, scope) : undefined;
    const snippet = rowSpec.snippet ? c.val(rowSpec.snippet, scope) : null;
    const isSwitch = typeof trailing === 'boolean';
    const out = {
      title: String(title ?? ''), subtitle, value: value ?? (trailing != null && !isSwitch ? String(trailing) : null),
      lead: thumb ? (isImageValue(thumb) && imageUrl(thumb, c.rt) ? { thumb: h('img', { src: imageUrl(thumb, c.rt), alt: '' }) } : typeof thumb === 'string' && !isImageValue(thumb) && /^[a-z][a-z0-9.\-]*$/.test(thumb) ? { icon: thumb } : { icon: 'photo' }) : icon ? { icon } : null,
      onTap: item.tap && !isSwitch ? () => c.act(item, { row: r }) : null,
      dataset: { rowId: r.id },
    };
    if (rowSpec.action && !isSwitch && !item._trash) {
      const a = rowSpec.action;
      const done = a.done ? !!c.val(a.done.includes('${') ? a.done : `\${${a.done}}`, scope) : false;
      const lab = done ? String(a.done_label || '済み') : String(c.val(a.label, scope) ?? '');
      const b = h('button', { class: `row-act ${done ? 'done' : ''}`, type: 'button', 'aria-label': `${String(title ?? '')}、${lab}`, disabled: done || null }, a.icon && !done ? icon(String(a.icon)) : null, h('span', {}, lab));
      if (!done) pressable(b, (e) => {
        e?.stopPropagation?.();
        if (a.set && table && c.rt.db.has(table)) {
          const vals = c.val(a.set, scope) || {};
          const cols = tableCols(c.rt, table);
          const clean = Object.fromEntries(Object.entries(vals).filter(([k]) => k in cols));
          c.rt.db.update(table, r.id, clean);
        }
        if (a.tap) c.exec(a.tap, { row: r });
        c.rt.effect({ type: 'haptic', kind: 'success' });
      });
      b.addEventListener('click', (e) => e.stopPropagation());
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      out.trailing = b;
      out.chevron = false;
    }
    if (isSwitch) {
      out.chevron = false;
      out.trailing = toggle({ checked: trailing, label: String(title ?? ''), onChange: (v) => { if (item.tap) c.exec(item.tap, { row: r, value: v }); if (item.id) c.rt.uiEvent(item, 'change', { row: r }, { row: r.id, value: v }); } });
    }
    if (snippet != null && snippet !== '') {
      if (item.tap && !isSwitch) out.subtitle = [out.subtitle, String(snippet)].filter(Boolean).join('\n');
      else out._snippet = String(snippet);
    }
    // 通知の深いリンクで指した記録（CRITIQUE-r2 U-20）: その行を目立たせ、見える所へ
    const hl = rt.ui._link_row;
    if (hl && table && hl.table === table && String(hl.id) === String(r.id)) out._hl = true;
    if (item.group_by) out._group = r[item.group_by] !== undefined ? r[item.group_by] : c.val(/\$\{/.test(item.group_by) ? item.group_by : `\${${item.group_by}}`, scope);
    return out;
  });
  const header = item.title ? String(c.val(item.title)) : null;
  const build = (rs, hd) => {
    const el = list(rs, { header: hd });
    // 開くと中が出る行（tap の無い一覧の snippet）
    rs.forEach((r, i) => {
      if (!r._snippet) return;
      const row = el.querySelectorAll('.row')[i];
      if (!row) return;
      const more = h('div', { class: 'row-snippet', hidden: true }, r._snippet);
      row.classList.add('expandable'); row.setAttribute('aria-expanded', 'false');
      row.append(h('span', { class: 'chev' }, icon('chevron.down')));
      row.after(more);
      pressable(row, () => { const open = more.hidden; more.hidden = !open; row.setAttribute('aria-expanded', String(open)); row.classList.toggle('open', open); });
    });
    rs.forEach((r, i) => {
      if (!r._hl) return;
      const row = el.querySelectorAll('.row')[i];
      if (!row) return;
      row.classList.add('link-hl');
      setTimeout(() => { if (row.isConnected) row.scrollIntoView({ block: 'center' }); }, 60);
    });
    return el;
  };
  if (!item.group_by) return build(items, header);
  const groups = new Map();
  for (const it of items) { const k = it._group == null ? '' : String(it._group); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const wrap = h('div', { class: 'list-groups' });
  let first = true;
  for (const [k, rs] of groups) { wrap.append(build(rs, first && header ? `${header}${k ? `・${k}` : ''}` : k || null)); first = false; }
  return wrap;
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
    const meta = [sum?.count ? `${sum.count}種目` : null, mins ? `約${mins}分` : null, r.last_used_at ? `前回${showValue(rt, table, 'last_used_at', r.last_used_at)}` : 'まだ使っていません'].filter(Boolean).join('　');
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
