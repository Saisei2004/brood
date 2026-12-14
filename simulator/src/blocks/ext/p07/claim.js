// 共有の型名（ui.camera_view・input.text など）に、visual_lens の時だけ使う実装を登録する（土台の registerBlock の app 指定）。
import { registerBlock } from '../../../core/registry.js';

export const APP_ID = 'visual_lens';
export const isLens = (rt) => rt?.def?.meta?.id === APP_ID;
export function claim(type, impl) { registerBlock(type, impl, { app: APP_ID }); }
