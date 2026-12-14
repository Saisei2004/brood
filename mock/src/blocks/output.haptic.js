// 出力: 振動。enabled が偽なら動作 haptic を無視する。モックでは端末の縁の小さな揺れと記録。
import { registerBlock } from '../core/registry.js';
registerBlock('output.haptic', { create() { return {}; } });
