// 共有の型名（ui.camera_view・input.text など）に、visual_lens のときだけ効く実装を差し込む。
// 他の小アプリでは、前に登録されていた実装（土台や他の担当の物）にそのまま渡す。
// 全員の ext を読み終えた後（microtask）にもう一度包み直すので、後から登録した担当の実装も壊さない。
import { registerBlock, getBlock } from '../../../core/registry.js';

export const APP_ID = 'visual_lens';
export const isLens = (rt) => rt?.def?.meta?.id === APP_ID;

const installed = new Map();
export function claim(type, impl) {
  const install = () => {
    const prev = getBlock(type);
    if (prev && prev === installed.get(type)) return;
    const w = { ...(prev || {}), __p07: true, primary: impl.primary ?? prev?.primary };
    if (impl.create) w.create = (api) => (isLens(api.runtime) ? impl.create(api) : prev?.create ? prev.create(api) : (api.runtime.warnOnce?.(`未実装の部品 ${type}（${api.id}）は空の部品で代わりに動かします`), {}));
    if (impl.render) {
      w.render = (item, c) => {
        if (isLens(c.rt)) return impl.render(item, c);
        if (prev?.render) return prev.render(item, c);
        c.rt.warnOnce(`画面部品 ${item.type} はまだ模擬にありません`);
        return null;
      };
    }
    const quiet = console.warn; console.warn = () => {};
    try { registerBlock(type, w); } finally { console.warn = quiet; }
    installed.set(type, getBlock(type));
  };
  install();
  queueMicrotask(install);
}
