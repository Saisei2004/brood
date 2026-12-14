// 処理: 写っている人のうち 1 人に固定する（いちばん大きく写っている人）。見失うと lost、戻ると found。
import { registerBlock } from '../core/registry.js';
import { meanConf } from './_pose.js';

registerBlock('proc.subject_lock', {
  primary: 'person',
  create(api) {
    let locked = null, has = false, lostSince = null;
    const size = (kp) => { const ys = Object.values(kp).filter((p) => p.c > 0.3).map((p) => p.y); return ys.length ? Math.max(...ys) - Math.min(...ys) : 0; };
    api.onAny(api.raw('relock_on'), () => { locked = null; });
    return {
      update(t) {
        const people = api.input() || [];
        let p = locked ? people.find((x) => x.id === locked) : null;
        if (!p && people.length) { p = [...people].sort((a, b) => size(b.kp) - size(a.kp))[0]; locked = p.id; }
        const ok = !!p && meanConf(p.kp) > 0.25;
        api.set('person', ok ? p.kp : null);
        if (ok && !has) { has = true; lostSince = null; api.signal('found', {}); }
        if (!ok && has) { lostSince ??= t; if (t - lostSince > 700) { has = false; api.signal('lost', {}); } }
        api.set('present', has);
      },
    };
  },
});
