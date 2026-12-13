// 処理: 声と字幕の指摘の順番。priority の順に、同じ指摘は 10 秒に 1 回まで。current は 3 秒で消える。
import { registerBlock } from '../core/registry.js';

registerBlock('proc.cue_scheduler', {
  primary: 'current',
  create(api) {
    const last = new Map();
    let clearAt = 0;
    api.set('current', null);
    api.onFrom((p) => {
      if (!p || !p.message) return;
      const t = api.now();
      if (t - (last.get(p.rule) ?? -1e9) < 10000) return;
      last.set(p.rule, t);
      api.set('current', p.message); api.set('rule', p.rule);
      clearAt = t + 3000;
      api.signal('say', { text: p.message, rule: p.rule });
    });
    return { update(t) { if (clearAt && t >= clearAt) { clearAt = 0; api.set('current', null); } } };
  },
});
