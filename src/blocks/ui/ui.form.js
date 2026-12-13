// 画面部品: 入力欄の束（§4.8・T07）。bind の表の「今の行」を直し、submit（write:表）で保存する。
// 数は増減ボタン＋数字、文字は欄、真偽は切り替え。保存ボタンは下端の主ボタン。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { section, stepper, toggle, button, textField } from '../../ui/kit.js';
import { tableCols } from './_shared.js';

registerBlock('ui.form', {
  render(item, c) {
    const rt = c.rt, table = item.bind;
    const cur = c.scope.row?.id && rt.db.has(table) ? rt.db.get(table, c.scope.row.id) : rt.current[table] || null;
    const values = cur ? { id: cur.id } : {};
    const cols = tableCols(rt, table);
    const fields = (item.fields || []).map((f) => (typeof f === 'string' ? { bind: f } : f));
    const rows = h('div', { class: 'inset' });
    for (const f of fields) {
      const col = f.bind;
      const spec = String(cols[col] || '');
      const kind = f.kind || (/^(int|real)/.test(spec) ? 'number' : /^bool/.test(spec) ? 'bool' : 'text');
      let init = cur?.[col];
      // 直す欄が空なら、元の値（reps_corrected → reps）から始める
      if (init == null && /_corrected$/.test(col)) init = cur?.[col.replace(/_corrected$/, '')];
      values[col] = init ?? (kind === 'number' ? 0 : kind === 'bool' ? false : '');
      const label = f.label || c.label(col.replace(/_corrected$/, '')) || col;
      if (kind === 'number') {
        const st = stepper({ value: Number(values[col]) || 0, onChange: (v) => { values[col] = v; } });
        rows.append(h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, label)), h('span', { class: 'value num', style: { color: 'var(--label-primary)', fontSize: 'var(--type-title3)', fontWeight: 'var(--w-semibold)', minWidth: '40px', textAlign: 'right' } }, st.valueEl), st));
      } else if (kind === 'bool') {
        rows.append(h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, label)), toggle({ checked: !!values[col], onChange: (v) => { values[col] = v; } })));
      } else {
        const tf = textField({ value: values[col], placeholder: label, onChange: (v) => { values[col] = v; } });
        tf.style.padding = 'var(--space-3) var(--space-5)';
        rows.append(tf);
      }
    }
    const save = button({ label: '保存', variant: 'primary', block: true, onTap: () => { c.exec(item.submit || `write:${table}`, { values }); c.exec('close'); c.rt.effect({ type: 'toast', text: '保存しました' }); } });
    // シートの中なら保存のボタンは下端に固定（中身だけスクロールする）。シートの外では中身の末尾に
    if (c.footer) c.footer.push(save); else save.classList.add('big');
    const note = /_corrected$/.test(fields[0]?.bind || '') ? h('p', { class: 'section-f' }, '直した回数は記録に残り、次からの数え方の見直しに使います。') : null;
    return h('div', {}, section(rows, {}), note, c.footer ? null : h('div', { style: { padding: 'var(--space-6) var(--gutter) 0' } }, save));
  },
});
