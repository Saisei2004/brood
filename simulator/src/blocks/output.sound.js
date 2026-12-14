// 出力: 効果音（clips の名前 → 共有ライブラリの音）。モックでは記録だけ（?sound=1 で短い合成音）。
import { registerBlock } from '../core/registry.js';
registerBlock('output.sound', { create() { return {}; } });
