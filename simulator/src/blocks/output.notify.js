// 出力: 通知（すぐ）。from の出来事、または動作 run（scope の text）で知らせる。文は text の設定（式も可）。
// 模擬では端末の上の知らせ（トースト）と解説パネルの記録で見せる。予約の通知は規則の when: {at: "08:00"} で作る。
import { registerBlock } from '../core/registry.js';

registerBlock('output.notify', {
  create(api) {
    const send = (scope) => {
      const text = api.raw('text') != null ? api.get('text', scope) : scope?.text ?? scope?.ev?.text ?? api.runtime.def.meta?.name;
      api.effect({ type: 'notify', text: String(text ?? '') });
      api.signal('sent', { text });
    };
    api.onFrom((p) => { if (api.enabled()) send({ ev: p }); });
    return { actions: { run: (scope) => send(scope), send: (scope) => send(scope) } };
  },
});
