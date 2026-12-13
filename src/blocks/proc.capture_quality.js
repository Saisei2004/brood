// 処理: 撮れ具合（暗い・確信度が低い）。悪くなったら bad、戻ったら good（2 秒続いた時だけ）。bad は真偽の状態としても持つ。
import { registerBlock } from '../core/registry.js';
import { meanConf } from './_pose.js';

registerBlock('proc.capture_quality', {
  primary: 'bad',
  create(api) {
    let bad = false, since = 0;
    api.set('bad', false);
    return {
      update(t) {
        const [frame, person] = api.input() || [];
        const checks = api.get('checks') || ['dark'];
        const reasons = [];
        if (checks.includes('dark') && (frame?.brightness ?? 1) < 0.22) reasons.push('dark');
        if (checks.includes('low_confidence') && person && meanConf(person) < 0.28) reasons.push('low_confidence');
        const now = reasons.length > 0;
        api.set('reasons', reasons);
        if (now === bad) { since = t; return; }
        if (t - since > 2000) { bad = now; api.set('bad', bad); api.set('good', !bad); api.signal(bad ? 'bad' : 'good', { reasons }); }
      },
    };
  },
});
