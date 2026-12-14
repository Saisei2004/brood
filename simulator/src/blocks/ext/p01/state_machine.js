// ctrl.state_machine（p01 の小アプリの時だけ。own.js）。
// states: { 名前: { enter?: 動作, exit?: 動作, on?: {出来事: 次の状態}, after?: {"1s": 次の状態} } }
// 状態に入るたびに `<部品id>.<状態名>` の出来事を出す。中身は、移るきっかけの出来事の value（画面部品の値）か中身そのもの。
// これで data.write の from: encounter.caught のように「状態に入った時の値」を表に書ける。
import { ownFor } from './own.js';

ownFor('ctrl.state_machine', {
  primary: 'state',
  create(api) {
    const states = api.raw('states') || {};
    let cur = api.raw('initial');
    let enteredAt = 0;
    api.set('state', cur);
    const go = (next, payload) => {
      if (!states[next] || next === cur && !payload) return;
      const from = cur;
      if (states[from]?.exit) api.exec(states[from].exit, { ev: payload });
      cur = next; enteredAt = api.now();
      api.set('state', cur);
      api.set('since', enteredAt);
      const val = payload && typeof payload === 'object' && 'value' in payload ? payload.value : payload;
      if (val && typeof val === 'object') api.set('last', val);
      api.signal('changed', { from, to: cur });
      api.emit(cur, val ?? {});
      if (states[cur].enter) api.exec(states[cur].enter, { ev: val ?? {}, row: val ?? {} });
    };
    // 出来事ごとに聞く（同じ出来事が複数の状態にあっても、今の状態の物だけが効く）
    const evts = new Set();
    for (const s of Object.values(states)) for (const e of Object.keys(s.on || {})) evts.add(e);
    for (const e of evts) api.on(e, (p) => { if (!api.enabled()) return; const nx = states[cur]?.on?.[e]; if (nx) go(nx, p); });
    const dur = (k) => { const m = /^([0-9.]+)(ms|s|min|h|d)$/.exec(k); if (!m) return Infinity; return Number(m[1]) * { ms: 1, s: 1000, min: 60000, h: 3600000, d: 86400000 }[m[2]]; };
    return {
      update(t) {
        const af = states[cur]?.after;
        if (!af) return;
        for (const [k, nx] of Object.entries(af)) if (t - enteredAt >= dur(k)) { go(nx, null); break; }
      },
      actions: {
        start() { go(api.raw('initial'), null); },
        reset() { cur = api.raw('initial'); api.set('state', cur); },
      },
    };
  },
});
