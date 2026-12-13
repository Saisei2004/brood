// 画面部品: 大きな数字（§4.14.1）。prominence: hero はカメラの型では右上の回数（§4.14.13 repCounter）。
// 値の文字列 "${a} / ${b}" は「a」を大きく「/ b」を小さく出す。増えた時は数字が下から上がる。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { metric } from '../../ui/kit.js';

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
    c.live(() => { const v = c.val(item.value); if (v !== last) { last = v; box.replaceChildren(metric({ label: c.val(item.label), value: v, unit: item.unit, size: item.prominence === 'hero' ? 'xl' : 'l', format: item.format || 'int' })); } });
    return box;
  },
});
