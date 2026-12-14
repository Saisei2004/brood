// p02「道帳」の共有のシートの文（送る文の見本）。改行を含む ui.text を、送る前に読める枠の形で出す。
// 改行の無い ui.text は土台の描き方のまま。地図の下シート（T02）の ui.text は型が描くので、ここには来ない。
import { registerBlock } from '../../../../core/registry.js';
import { h } from '../../../../ui/dom.js';

registerBlock('ui.text', {
  render(item, c, base) {
    const first = String(c.val(item.text) ?? '');
    if (!first.includes('\n')) return base ? base(item, c) : h('p', { class: 'para' }, first);
    const head = h('div', { class: 'p02-share-t' }), body = h('div', { class: 'p02-share-b' });
    const box = h('div', { class: 'inset p02-share', role: 'group', 'aria-label': '送る文' }, head, body);
    c.live(() => {
      const [t, ...rest] = String(c.val(item.text) ?? '').split('\n');
      if (head.textContent !== t) head.textContent = t;
      const b = rest.join('\n');
      if (body.textContent !== b) body.textContent = b;
    });
    return h('section', { class: 'section' }, box);
  },
}, { app: 'maps' });
