// 制御: 端末が動いた・熱い・電池が少ない時の見張り（模擬では静止した端末なので何も出さない）。
import { registerBlock } from '../core/registry.js';

registerBlock('ctrl.device_guard', {
  primary: 'ok',
  create(api) {
    api.set('ok', true);
    return { update() { const [, motion] = api.input() || []; if (motion?.moving) api.signal('moved', {}); } };
  },
});
