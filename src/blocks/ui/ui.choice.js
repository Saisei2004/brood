// 画面部品: 選択（§4.10）。2〜5 個は segment、それ以上は chip。値は ui.<id>.value、変更で ui.<id>.change。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { segment, chips } from '../../ui/kit.js';

registerBlock('ui.choice', {
  render(item, c) {
    const opts = (item.options || []).map((o) => (typeof o === 'string' ? o : o.label));
    const value = c.rt.ui[item.id]?.value ?? opts[0];
    const onChange = (v) => c.act(item, null, 'change', Array.isArray(v) ? (item.multi ? v : v[0]) : v);
    const el = opts.length <= 5 && !item.multi ? segment(opts, { value, onChange }) : chips(opts, { selected: [value], multi: !!item.multi, onChange });
    return h('div', { style: { margin: 'var(--space-3) 0' } }, el);
  },
});
