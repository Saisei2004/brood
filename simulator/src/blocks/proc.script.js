// 処理（逃げ道）: スクリプト部品。scripts.<code> の run(i) を箱の中（ブラウザは Worker、Node は vm）で動かす。
// 入力は from の値を {部品id: 値} で渡し、戻り値の out に挙げた鍵を出口にする。箱が答えるまでは前の値のまま。
import { registerBlock } from '../core/registry.js';

registerBlock('proc.script', {
  create(api) {
    const name = api.raw('code');
    const code = api.runtime.def.scripts?.[name];
    const host = api.runtime.platform.script;
    if (!code) api.warn(`スクリプト ${name} がありません`);
    let busy = false;
    return {
      update() {
        if (!code || !host || busy) return;
        const input = {};
        for (const r of api.fromRefs()) input[String(r).split('.')[0]] = api.runtime.ref(r);
        if (Object.values(input).some((v) => v == null)) return;
        const done = (out) => { busy = false; if (out && typeof out === 'object') for (const k of api.get('out') || Object.keys(out)) api.set(k, out[k]); };
        try {
          const res = host.run(name, code, input);
          if (res && typeof res.then === 'function') { busy = true; res.then(done, (e) => { busy = false; api.warn(e.message); }); }
          else done(res);
        } catch (e) { api.warn(e.message); }
      },
    };
  },
});
