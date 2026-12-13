// p02（道帳 maps）の部品を「この小アプリの時だけ」使う実装として登録する（土台の registerBlock の app 指定）。
import { registerBlock } from '../../../core/registry.js';

export const APP_ID = 'maps';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;
export function own(type, impl) { registerBlock(type, impl, { app: APP_ID }); }
