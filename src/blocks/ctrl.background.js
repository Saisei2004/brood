// 制御: 裏で動き続ける枠（模擬）。while が真の間 on。入った時 <id>.start、抜けた時 <id>.stop を出す。
// 模擬なので OS に止められることは無い（止まる理由を見せる見守りなどは各アプリの実装で）。
import { registerBlock } from '../core/registry.js';

registerBlock('ctrl.background', {
  primary: 'on',
  create(api) {
    let on = false;
    api.set('on', false); api.set('kind', api.get('kind') || 'location');
    return {
      update() {
        const w = api.raw('while');
        const now = w == null ? true : api.runtime.test(w);
        if (now === on) return;
        on = now; api.set('on', on);
        if (on) api.set('since', api.now());
        api.signal(on ? 'start' : 'stop', { kind: api.get('kind') });
      },
    };
  },
});
