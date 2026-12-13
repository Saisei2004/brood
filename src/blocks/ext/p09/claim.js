// ペルソナ 09（食事記録）の部品の登録。共有の型名に、meal_log の時だけ使う実装を登録する（土台の registerBlock の app 指定）。
// 画面部品の render は 3 つ目の引数で共有の描き方（base）を受け取る（一部だけ作り替える時に使う）。
import { registerBlock } from '../../../core/registry.js';

export const APP_ID = 'meal_log';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;

/** type を meal_log 用に登録する。impl: { primary?, create?(api), render?(item, c, base) } */
export function claim(type, impl) { registerBlock(type, impl, { app: APP_ID }); }
