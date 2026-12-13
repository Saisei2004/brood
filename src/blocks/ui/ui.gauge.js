// 画面部品: 目盛り（§4.14 gauge）。kind: depth は縦の棒（下がるほど満ちる）で、しゃがみの深さを示す。
// 一番下の目印（bottom）に届くと緑。角度は数字でも読み上げ用に持つ。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';

registerBlock('ui.gauge', {
  render(item, c) {
    const fill = h('i'), mark = h('b');
    const el = h('div', { class: 'cam-depth', role: 'meter', 'aria-label': '深さ', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill, mark);
    if (!item._cam) Object.assign(el.style, { position: 'relative', top: 'auto', right: 'auto', width: '100%', height: '10px', margin: '0 var(--gutter)' });
    let lastP = -1;
    c.live(() => {
      const v = Number(c.val(item.value)), lo = Number(c.val(item.min)), hi = Number(c.val(item.max));
      if (!isFinite(v) || !isFinite(lo) || !isFinite(hi) || hi === lo) { el.style.opacity = '0'; return; }
      el.style.opacity = '1';
      // depth: 上（立つ）= 0%、下（しゃがむ）= 100%
      const p = Math.max(0, Math.min(1, (hi - v) / (hi - lo)));
      if (Math.abs(p - lastP) < 0.005) return;
      lastP = p;
      fill.style.height = `${p * 100}%`;
      fill.style.background = p >= 0.98 ? 'var(--overlay-good)' : 'var(--overlay-primary)';
      mark.style.top = 'calc(100% - 2px)';
      el.setAttribute('aria-valuenow', Math.round(p * 100));
    });
    return el;
  },
});
