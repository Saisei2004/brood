// 画面部品（土台の内部）: 詳細の見出し部（T01 の detail 枠）。題名と主要な値の並び。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { list } from '../../ui/kit.js';
import { tableCols, showValue, childSummary, estimateMinutes } from './_shared.js';

/** fields の 1 つの値を人に見せる形に（選択肢は表示名、単位を付ける、日付は相対） */
function fieldValue(c, table, f, v) {
  const opt = Array.isArray(f.options) ? f.options.find((o) => (typeof o === 'object' ? String(o.value ?? o.label) : String(o)) === String(v)) : null;
  if (opt && typeof opt === 'object') return String(opt.label ?? opt.value);
  if (typeof v === 'boolean' || ((f.kind === 'toggle') && (v === 0 || v === 1))) return v ? 'はい' : 'いいえ';
  const s = showValue(c.rt, table, f.bind, v);
  const u = c.unit(f.bind);
  return u && typeof v === 'number' ? `${s}${u}` : s;
}

const HIDE = new Set(['id', 'created_at', 'updated_at', 'deleted_at', 'spec', 'slug', 'name', 'title']);
registerBlock('ui._detail', {
  render(item, c) {
    const rt = c.rt, table = item.table;
    const box = h('div');
    const draw = () => {
      const row = c.scope.row?.id ? rt.db.get(table, c.scope.row.id) || c.scope.row : c.scope.row;
      if (!row) { box.replaceChildren(); return; }
      const title = String(c.val(item.title, { ...row, row }) ?? row.name ?? '');
      const sum = childSummary(rt, table, row);
      const sub = [sum?.count ? `${sum.count}種目` : null, sum ? `約${estimateMinutes(sum.kids)}分` : null].filter(Boolean).join('・');
      const fl = Array.isArray(item.fields) ? item.fields.filter((f) => f?.bind && f.bind !== 'name' && f.bind !== 'title') : null;
      const rows = fl ? fl.filter((f) => row[f.bind] != null && row[f.bind] !== '').map((f) => ({ title: c.label(f.bind), value: fieldValue(c, table, f, row[f.bind]) })) : Object.keys(tableCols(rt, table)).filter((k) => !HIDE.has(k) && row[k] != null).map((k) => ({ title: c.label(k), value: k === 'kind' ? (row[k] === 'hold' ? '保持' : '回数') : k === 'status' ? ({ active: '使用中', trial: '試用', retired: '休止' }[row[k]] || row[k]) : showValue(rt, table, k, row[k]) }));
      box.replaceChildren(h('div', { class: 'detail-head', style: { paddingTop: 'calc(var(--safe-top) + 56px)' } }, h('div', { class: 'dh-title' }, title), sub ? h('div', { class: 'dh-sub' }, sub) : null),
        rows.length ? list(rows) : '');
      // 始められる物なら主ボタン
      const sp = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
      if (sp && (table === sp.cfg.menus || table === sp.cfg.exercises)) {
        const { button } = c.view.kit;
        const b = button({ label: 'このメニューで始める', iconName: 'play.fill', variant: 'primary', block: true, onTap: () => c.exec(`start:${sp.id}`, { row }) });
        if (table === sp.cfg.exercises) b.querySelector('.label').textContent = 'この種目で始める';
        box.append(h('div', { style: { padding: 'var(--space-6) var(--gutter) 0' } }, b));
      }
    };
    draw();
    c.onData(draw);
    return box;
  },
});
