// 画面部品: 大きな数字（§4.14.1）。prominence: hero はカメラの型では右上の回数（§4.14.13 repCounter）。
// 値の文字列 "${a} / ${b}" は「a」を大きく「/ b」を小さく出す。増えた時は数字が下から上がる。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { metric } from '../../ui/kit.js';
import { splitUnit } from '../../app/context.js';

registerBlock('ui.metric', {
  render(item, c) {
    if (item._cam) {
      const num = h('span', { class: 'c-num' }), of = h('span', { class: 'c-of' });
      const label = h('div', { class: 'c-label' });
      const el = h('div', { class: 'cam-count', role: 'status', 'aria-live': 'polite' }, label, h('div', {}, num, of));
      let last = null;
      c.live(() => {
        const v = String(c.val(item.value) ?? '');
        const [a, b] = v.split('/').map((s) => s.trim());
        if (v !== last) {
          const prev = last; last = v;
          num.replaceChildren(h('span', { class: prev != null ? 'count-roll' : '' }, a === 'null' || a === '' ? '0' : a));
          of.textContent = b && b !== 'null' ? `/ ${b}` : '';
        }
        const sp = [...c.rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
        const lab = sp?.out.sets_total ? `${sp.out.set_no}/${sp.out.sets_total}セット` : '回数';
        if (label.textContent !== lab) label.textContent = lab;
        el.classList.toggle('dim', item.dim_when != null && !!c.val(item.dim_when));
      });
      return el;
    }
    const box = h('div', { class: 'metric-wrap', style: { padding: '0 var(--gutter)' } });
    let last = null;
    // 見出しの（）の中は単位として数字の右に小さく出す（「平均睡眠（時間）」→ 平均睡眠 / 7.5 時間）。
    // 値が無い・0 の時は大きな数字を出さない（記録が無いのに巨大な 0 を主役にしない。show_zero: true で出す）
    c.live(() => {
      const v = c.val(item.value);
      if (v === last) return;
      last = v;
      const n = typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
      const empty = n == null || n === '' || (typeof n === 'number' && (Number.isNaN(n) || (n === 0 && !item.show_zero)));
      box.hidden = empty;
      if (empty) { box.replaceChildren(); return; }
      const [lab, u0] = splitUnit(String(c.val(item.label) ?? ''));
      box.replaceChildren(metric({ label: lab || null, value: n, unit: item.unit || u0 || undefined, size: item.prominence === 'hero' ? 'xl' : 'l', format: item.format || (typeof n === 'number' && !Number.isInteger(n) ? 'num1' : 'int') }));
    });
    return box;
  },
});
