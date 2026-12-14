// 出力: ロック画面の表示（ライブアクティビティ、模擬）。出口 text は fields の値を並べた 1 行。実機では土台が OS の機能につなぐ。
import { registerBlock } from '../core/registry.js';

registerBlock('output.live_activity', {
  primary: 'text',
  create(api) {
    return { update() { const f = api.get('fields'); api.set('text', Array.isArray(f) ? f.filter((x) => x != null && x !== '').join('　') : ''); } };
  },
});
