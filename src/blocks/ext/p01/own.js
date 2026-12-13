// p01（位置ゲーム）の部品を「この小アプリの時だけ」使う実装として登録する（土台の registerBlock の app 指定）。
// 画面部品の render は 3 つ目の引数で共有の描き方（無ければ null）を受け取る。
import { registerBlock } from '../../../core/registry.js';

export const APP_ID = 'location_game';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;

/** @param impl { create?(api), render?(item, c, base), primary? } */
export function ownFor(type, impl) { registerBlock(type, impl, { app: APP_ID }); }
