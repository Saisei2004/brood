// 処理: 体に合わせた調整（模擬）。調整の記録が無ければ種目の既定値をそのまま使う。
import { registerBlock } from '../core/registry.js';

registerBlock('proc.calibration', { primary: 'values', create(api) { api.set('values', null); api.set('done', false); return {}; } });
