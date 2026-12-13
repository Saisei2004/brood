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
    const items = rows.slice(0, 30).map((r, i) => {
      const cv = h('canvas', { width: 240, height: 240 });
      const ctx = cv.getContext('2d');
      ctx.scale(240 / 402, 240 / 402);
      drawFoodScene(ctx, { width: 402, height: 402, t: i * 3.1 });
      return { el: cv, label: r.name || r.title || `写真 ${i + 1}`, row: r };
    });
    return section(photoGrid(items, { variant: item.variant, onTap: (it) => c.act(item, { row: it.row }) }));
  },
});
