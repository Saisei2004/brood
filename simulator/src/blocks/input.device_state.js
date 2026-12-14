// 入力: 端末の状態（模擬）。電池・温度・向き。
import { registerBlock } from '../core/registry.js';

registerBlock('input.device_state', {
  primary: 'state',
  create(api) { api.set('state', { battery: 0.82, thermal: 'nominal', orientation: 'portrait' }); return {}; },
});
