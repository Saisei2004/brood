// 共有の型名（ui.list・recipe.search など）に、ひび帳（journal）の時だけ使う実装を登録する（土台の registerBlock の app 指定）。
import { registerBlock } from '../../../core/registry.js';

export function claim(type, impl) { registerBlock(type, impl, { app: 'journal' }); }
