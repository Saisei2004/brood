// 出力: ライト（target: screen は画面を明るくして顔・体を照らす）。
import { registerBlock } from '../core/registry.js';
registerBlock('output.light', { create(api) { return { actions: { run: () => api.effect({ type: 'light', target: api.get('target') || 'torch' }) } }; } });
