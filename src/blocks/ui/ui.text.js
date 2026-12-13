// 画面部品: 文字。transient があれば一時の帯（フォームの指摘など）として出て、時間で消える。
// カメラの型では映像の上の濃い帯（左に橙の印と「!」。色だけで伝えない）。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';

registerBlock('ui.text', {
  render(item, c) {
    if (item._cam || item.transient) {
      const holder = h('div', { class: 'cue-holder', 'aria-live': 'assertive', style: { position: 'relative', minHeight: '0' } });
      let last = null;
      c.live(() => {
        const v = c.val(item.text);
        const s = v == null || v === '' ? '' : String(v);
        if (s === last) return;
        last = s;
        holder.replaceChildren();
        if (s) {
          const cue = h('div', { class: 'cam-cue', style: { position: 'relative', left: '0', right: '0' } }, h('span', { class: 'mark', 'aria-hidden': 'true' }, '!'), h('span', {}, s));
          if (!item._cam) cue.classList.add('on-light');
          holder.append(cue);
        }
      });
      return holder;
    }
    const p = h('p', { class: 'para' });
    c.live(() => { const s = String(c.val(item.text) ?? ''); if (p.textContent !== s) p.textContent = s; });
    return h('section', { class: 'section' }, p);
  },
});
