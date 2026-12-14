// 画面部品: 絵・写真を 1 枚見せる（共有の実装）。src は絵の値（src/core/image.js の読み方）:
//   "asset:名前"（作るときに作った絵）・"${row.photo}"（保存した写真）・"${gen.image}"（使うときに作った絵）・"${pick.image}"
// cfg: src（source も可）・height（px。省くと 4:3）・fit（cover|contain）・caption。押すと大きく見せる。
// 値が無い時は淡い枠と「写真はありません」。作っている途中（proc.image_generate の state=thinking）は回る印を重ねる。
import { registerBlock } from '../../core/registry.js';
import { h, icon, pressable } from '../../ui/dom.js';
import { spinner } from '../../ui/kit.js';
import { openSheet } from '../../ui/overlays.js';
import { imageUrl, imageAlt } from '../../core/image.js';

registerBlock('ui.image_view', {
  render(item, c) {
    const rt = c.rt;
    const expr = item.src ?? item.source;
    const fit = item.fit === 'contain' ? 'contain' : 'cover';
    const frame = h('div', { class: `iv-frame ${fit}`, style: item.height ? { height: `${Number(item.height)}px` } : { aspectRatio: '4 / 3' } });
    const cap = item.caption ? h('p', { class: 'iv-cap' }) : null;
    // 作っている最中か（src が ${<id>.image} で、その部品が thinking）
    const gen = /^\$\{\s*([A-Za-z_]\w*)\.image\s*\}$/.exec(String(expr ?? ''))?.[1];
    let last = Symbol('init');
    const draw = () => {
      let v = null;
      try { v = c.val(expr, c.scope); } catch { v = null; }
      const url = imageUrl(v, rt);
      const busy = gen ? rt.nodes.get(gen)?.out?.state === 'thinking' : false;
      const key = `${url}|${busy}`;
      if (key === last) return;
      last = key;
      frame.replaceChildren();
      if (url) frame.append(h('img', { src: url, alt: imageAlt(expr && String(expr).startsWith('asset:') ? expr : v, rt) || item.caption || '', loading: 'lazy' }));
      else frame.append(h('div', { class: 'iv-empty' }, icon('photo'), busy ? '' : (item.empty || '写真はありません')));
      if (busy) frame.append(h('div', { class: 'iv-busy', 'aria-label': '絵を作っています' }, spinner(22)));
      if (cap) cap.textContent = String(c.val(item.caption, c.scope) ?? '');
    };
    draw();
    c.live?.(draw);
    c.onData?.(draw);
    pressable(frame, () => {
      const img = frame.querySelector('img');
      if (!img) return;
      openSheet(c.view.overlay, { title: '', content: h('div', { class: 'iv-full' }, h('img', { src: img.src, alt: img.alt })), detents: ['high'], detent: 'high' });
    });
    return h('div', { class: 'iv' }, frame, cap);
  },
});
