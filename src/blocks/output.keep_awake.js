// 出力: 画面を消さない（模擬）。出口 on は when が真の間（when が無ければ常に）。
import { registerBlock } from '../core/registry.js';

registerBlock('output.keep_awake', {
  primary: 'on',
  create(api) { return { update() { const w = api.raw('when'); api.set('on', w == null ? true : api.runtime.test(w)); } }; },
});
