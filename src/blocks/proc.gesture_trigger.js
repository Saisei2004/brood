// 処理: 手を挙げる身ぶりで合図（声が使えない時の代わり）。手首が頭より上に 0.8 秒あれば fired。
import { registerBlock } from '../core/registry.js';
import { joint } from './_pose.js';

registerBlock('proc.gesture_trigger', {
  primary: 'fired',
  create(api) {
    let since = null, armed = true;
    return {
      update(t) {
        if (!api.enabled()) return;
        const p = api.input();
        const w = joint(p, 'wrist'), n = p?.nose;
        const up = !!(w && n && w.c > 0.4 && w.y < n.y - 0.03);
        if (up) { since ??= t; if (armed && t - since > 800) { armed = false; api.signal('fired', {}); } }
        else { since = null; armed = true; }
      },
    };
  },
});
