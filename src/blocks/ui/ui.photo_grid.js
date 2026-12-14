// 画面部品: 写真の格子（§4.12）。行の写真の代わりに、模擬の料理の絵（src/render/scene.js）を小さく描く。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { photoGrid, emptyState, section } from '../../ui/kit.js';
import { drawFoodScene } from '../../render/scene.js';
import { runQuery } from './_shared.js';

registerBlock('ui.photo_grid', {
  render(item, c) {
    const rows = item.source ? runQuery(c, item.source) || [] : [];
    if (!rows.length) return emptyState({ iconName: 'photo', title: '写真はまだありません' });
    // 行の写真（撮った絵 {kind: image} の列）があれば、模擬の写真の素材を見せる（同じ行は同じ写真）
    const photoOf = (r) => Object.values(r).find((v) => v && typeof v === 'object' && v.kind === 'image');
    const POOL = ['park', 'river0', 'river1', 'sky0', 'sky1', 'leaves0', 'leaves1', 'snow', 'cafe1', 'desk', 'book', 'night'];
    const items = rows.slice(0, 30).map((r, i) => {
      const ph = photoOf(r);
      if (ph || item.photos) {
        const k = POOL[(Number(String(r.id ?? i).replace(/\D/g, '').slice(-6)) || i) % POOL.length];
        return { el: h('img', { src: `/fixtures/img/p06/${k}.jpg`, alt: '', loading: 'lazy', style: 'width:100%;height:100%;object-fit:cover' }), label: r.name || r.title || r.note || '', row: r };
      }
      const cv = h('canvas', { width: 240, height: 240 });
      const ctx = cv.getContext('2d');
      ctx.scale(240 / 402, 240 / 402);
      drawFoodScene(ctx, { width: 402, height: 402, t: i * 3.1 });
      return { el: cv, label: r.name || r.title || `写真${i + 1}`, row: r };
    });
    return section(photoGrid(items, { variant: item.variant, onTap: (it) => c.act(item, { row: it.row }) }));
  },
});
