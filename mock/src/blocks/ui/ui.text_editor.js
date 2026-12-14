// 画面部品: 長い文の入力（日記の本文など）。値は ui.<id>.value、手を止めて 1 秒で ui.<id>.change。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';

registerBlock('ui.text_editor', {
  render(item, c) {
    const ta = h('textarea', { class: 'input', placeholder: c.val(item.placeholder) || '書く', rows: 8, style: { height: 'auto', minHeight: '220px', padding: 'var(--space-4)', lineHeight: 'var(--lh-body-para)', resize: 'none' } });
    let t = null;
    ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => c.act(item, null, 'change', ta.value), 1000); });
    return h('section', { class: 'section', style: { padding: '0 var(--gutter)' } }, ta);
  },
});
