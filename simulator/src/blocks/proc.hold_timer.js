// 処理: 保持の時間（プランクなど）。condition が真の間だけ時間が進み、崩れたら broken。
import { registerBlock } from '../core/registry.js';

registerBlock('proc.hold_timer', {
  primary: 'elapsed',
  create(api) {
    let ms = 0, holding = false;
    api.set('elapsed', 0);
    return {
      update(t, dt) {
        if (!api.enabled()) { ms = 0; holding = false; api.set('elapsed', 0); return; }
        // 条件は種目の表から来る式（"${angles.primary > 160}"）。設定値の解決で文字になった式をもう一度評価する
        let cond = api.get('condition');
        let ok = true;
        try { if (typeof cond === 'string') cond = api.runtime.resolve(cond); ok = cond == null ? true : !!cond; } catch { ok = false; }
        if (ok) ms += dt;
        if (holding && !ok) api.signal('broken', { at: ms });
        holding = ok;
        api.set('elapsed', Math.floor(ms / 1000));
      },
    };
  },
});
