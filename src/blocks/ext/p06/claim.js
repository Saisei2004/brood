// 共有の型名（ui.list・recipe.search など）に、ひび帳のときだけ効く実装を差し込む。
// 他の小アプリでは、前に登録されていた実装（コアや他の担当の物）にそのまま渡す。
// 全員の ext を読み終えた後（microtask）にもう一度包み直すので、後から登録した担当の実装も壊さない。
import { registerBlock, getBlock } from '../../../core/registry.js';
import { isJournal } from './journal.js';

const installed = new Map();
export function claim(type, impl) {
  const install = () => {
    const prev = getBlock(type);
    if (prev && prev === installed.get(type)) return;
    const w = { ...(prev || {}), primary: impl.primary ?? prev?.primary };
    if (impl.create) w.create = (api) => (isJournal(api.runtime) ? impl.create(api) : prev?.create ? prev.create(api) : {});
    if (impl.render) {
      w.render = (item, c) => {
        if (isJournal(c.rt)) return impl.render(item, c);
        if (prev?.render) return prev.render(item, c);
        c.rt.warnOnce(`画面部品 ${item.type} はまだ模擬にありません`);
        return null;
      };
    }
    const silent = console.warn; console.warn = () => {};
    try { registerBlock(type, w); } finally { console.warn = silent; }
    installed.set(type, getBlock(type));
  };
  install();
  queueMicrotask(install);
}
