// 処理: 写り方の推定（横向き side / 正面 front）。肩の幅と胴の長さの比で見る。
import { registerBlock } from '../core/registry.js';
import { px } from './_pose.js';

registerBlock('proc.view_estimate', {
  primary: 'view',
  create(api) {
    return {
      update() {
        const p = api.input();
        if (!p?.l_shoulder || !p?.r_shoulder || !p?.l_hip) { api.set('view', 'unknown'); return; }
        const w = Math.abs(px(p.l_shoulder).x - px(p.r_shoulder).x);
        const h = Math.abs(p.l_shoulder.y - p.l_hip.y) || 1;
        api.set('view', w / h < 0.35 ? 'side' : 'front');
        const facing = p.nose && p.l_ear ? (p.nose.x < p.l_ear.x ? -1 : 1) : 1;
        api.set('facing', facing);
      },
    };
  },
});
