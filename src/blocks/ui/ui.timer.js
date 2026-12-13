// 画面部品: タイマー（§4.14 timer）。mode: countdown（既定）は輪＋残り秒、stopwatch は経過。next は「次は〜」。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { progressRing } from '../../ui/kit.js';

registerBlock('ui.timer', {
  render(item, c) {
    const num = h('div', { class: 'bt-num num' }), lab = h('div', { class: 'bt-label' }, item.title ? String(c.val(item.title)) : item.mode === 'stopwatch' ? '経過' : [...c.rt.nodes.values()].some((n) => n.cfg.type === 'recipe.set_progress') ? '休憩' : '残り');
    const ring = progressRing({ value: 1, size: 248, stroke: 14, label: '残り時間' });
    const nextEl = h('div', { class: 'next-up' });
    const el = h('div', { class: 'timer-block', role: 'timer' }, h('div', { class: 'big-timer' }, ring, h('div', { class: 'bt-text' }, h('div', {}, num, lab))), nextEl);
    if (item._cam) { el.style.cssText = 'position:absolute;left:0;right:0;top:30%'; }
    let total = null, lastS = null;
    c.live(() => {
      const s = Number(c.val(item.seconds)) || 0;
      if (total == null || s > total) total = Math.max(1, s);
      if (s !== lastS) {
        lastS = s;
        const m = Math.floor(s / 60), r = Math.floor(s % 60);
        num.textContent = m ? `${m}:${String(r).padStart(2, '0')}` : String(Math.floor(s));
        ring.setValue(item.mode === 'stopwatch' ? 1 : s / total);
        ring.setAttribute('aria-label', `残り${s}秒`);
      }
      const nx = item.next ? c.val(item.next) : null;
      const txt = nx ? String(nx) : '';
      if (nextEl._t !== txt) { nextEl._t = txt; nextEl.replaceChildren(txt ? h('small', {}, '次は') : '', txt); }
    });
    return el;
  },
});
