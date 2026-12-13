// 画面部品: 目盛り（§4.14 gauge）。kind: depth は縦の棒（下がるほど満ちる）で、しゃがみの深さを示す。
// 一番下の目印（bottom）に届くと緑。角度は数字でも読み上げ用に持つ。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { progressRing, section } from '../../ui/kit.js';

/** カメラの外の目盛り: kind ring（既定）は輪の中に値と目標、bar は横の棒。値は min〜max の割合 */
function plainGauge(item, c) {
  const ringMode = (item.kind || 'ring') === 'ring' || item.kind === 'level';
  const val = h('div', { class: 'gg-val num' }), sub = h('div', { class: 'gg-sub' });
  const label = h('div', { class: 'gg-label' });
  let ring = null, bar = null, fill = null;
  if (ringMode) ring = progressRing({ value: 0, size: 168, stroke: 14, label: String(c.val(item.label) ?? '進み具合') });
  else { fill = h('i'); bar = h('div', { class: 'gg-bar', role: 'meter' }, fill); }
  const el = h('div', { class: `gen-gauge ${ringMode ? 'ring' : 'bar'}` }, ringMode ? h('div', { class: 'gg-ring' }, ring, h('div', { class: 'gg-in' }, val, sub)) : h('div', { class: 'gg-line' }, label, h('div', {}, val, sub)), bar);
  let last = null;
  c.live(() => {
    const tgt = item.target != null ? c.val(item.target) : null;
    const v = Number(c.val(item.value)) || 0, lo = Number(c.val(item.min ?? 0)) || 0, hi = item.max != null ? Number(c.val(item.max)) : tgt != null ? Number(tgt) : 1;
    const key = `${v}|${hi}|${tgt}`;
    if (key === last) return;
    last = key;
    const p = hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0;
    const lab = String(c.val(item.label) ?? '');
    const [name, unit] = /（|\(/.test(lab) ? [lab.replace(/[（(].*$/, ''), (/[（(]([^）)]*)[）)]/.exec(lab) || [])[1] || ''] : [lab, ''];
    const fmtN = (x) => (Number.isInteger(Number(x)) ? Number(x).toLocaleString('ja-JP') : (Math.round(Number(x) * 10) / 10).toLocaleString('ja-JP'));
    val.replaceChildren(fmtN(v), unit ? h('small', { class: 'gg-u' }, unit) : '');
    const goal = tgt ?? (item.max != null ? hi : null);
    sub.textContent = goal != null && Number.isFinite(Number(goal)) ? `目標 ${fmtN(goal)}${unit}` : '';
    if (ringMode) { ring.setValue(p); label.textContent = name; } else { fill.style.width = `${p * 100}%`; label.textContent = name; bar.setAttribute('aria-valuenow', Math.round(p * 100)); }
  });
  return section(el, { header: ringMode && c.val(item.label) ? String(c.val(item.label)).replace(/[（(].*$/, '') : null });
}

registerBlock('ui.gauge', {
  render(item, c) {
    if (!item._cam && item.kind !== 'depth') return plainGauge(item, c);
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
