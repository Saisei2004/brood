// 出力: ヘルスケアへの書き込み（模擬）。run で記録したことを効果として残す。
import { registerBlock } from '../core/registry.js';
registerBlock('output.health_write', {
  create(api) {
    return { actions: { run: () => { if (api.get('enabled') === false) return; api.effect({ type: 'health', kind: api.get('kind'), activity: api.get('activity'), kcal: api.get('kcal') }); } } };
  },
});
