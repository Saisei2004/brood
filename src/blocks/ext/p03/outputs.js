// p03 の出力部品（模擬）。ロック画面の表示と、画面を消さない設定。実機では土台が OS の機能につなぐ。
//   output.live_activity  出口 text（ロック画面に出す 1 行。fields の値を並べた物）
//   output.keep_awake     出口 on（when が真の間）
import { provide } from './_util.js';

provide('output.live_activity', {
  primary: 'text',
  create(api) {
    return { update() { const f = api.get('fields'); api.set('text', Array.isArray(f) ? f.filter((x) => x != null && x !== '').join('　') : ''); } };
  },
});
provide('output.keep_awake', {
  primary: 'on',
  create(api) { return { update() { const w = api.raw('when'); api.set('on', w == null ? true : api.runtime.test(w)); } }; },
});
