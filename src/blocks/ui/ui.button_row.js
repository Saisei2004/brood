// 画面部品: ボタンの列（§4.9）。主は 1 つだけ。主の指定が無ければ先頭を主にする（型の決め）。
// 3 つ以上なら、主を上の段に全幅で、残りを下の段に並べる（押し間違いを防ぐ）。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { button } from '../../ui/kit.js';

registerBlock('ui.button_row', {
  render(item, c) {
    const items = item.items || [];
    let pi = items.findIndex((b) => b.role === 'primary');
    if (pi < 0 && (c.scope._focus || item._cam)) pi = 0;
    const mk = (b, i) => {
      const variant = i === pi ? 'primary' : b.role === 'destructive' ? 'destructive' : /^(終わる|やめる|閉じる|終了)/.test(b.label || '') ? 'tertiary' : 'secondary';
      const el = button({ label: String(c.val(b.label) ?? ''), iconName: b.icon, variant, onTap: () => c.act(b), block: true });
      if (i === pi && c.scope._focus) el.classList.add('big');
      return el;
    };
    if (items.length >= 3 && pi >= 0) {
      const rest = items.map((b, i) => [b, i]).filter(([, i]) => i !== pi);
      return h('div', { class: 'btn-stack' }, mk(items[pi], pi), h('div', { class: 'btn-row' }, rest.map(([b, i]) => mk(b, i))));
    }
    // 2 つなら主を右に（iOS の並び）
    const order = items.map((b, i) => [b, i]);
    if (pi === 0 && items.length === 2) order.reverse();
    return h('div', { class: 'btn-row' }, order.map(([b, i]) => mk(b, i)));
  },
});
