// 処理: 必要な関節が枠の中に入っているか。0.5 秒続けて入ったら ok、0.7 秒続けて外れたら lost。missing は足りない関節。
import { registerBlock } from '../core/registry.js';
import { joint } from './_pose.js';

registerBlock('proc.in_frame_check', {
  primary: 'in_frame',
  create(api) {
    let state = null, since = 0;
    return {
      update(t) {
        const person = api.input();
        const req = api.get('required_joints') || ['shoulder', 'hip', 'knee', 'ankle'];
        const missing = [];
        for (const j of req) {
          const p = joint(person, j);
          if (!p || p.c < 0.3 || p.x < 0.01 || p.x > 0.99 || p.y < 0.01 || p.y > 0.985) missing.push(j);
        }
        const inNow = !!person && missing.length === 0;
        api.set('missing', missing);
        if (state === null) { state = inNow; since = t; api.set('in_frame', inNow); return; }
        if (inNow === state) { since = t; return; }
        if (t - since >= (inNow ? 500 : 700)) {
          state = inNow; since = t; api.set('in_frame', inNow);
          api.signal(inNow ? 'ok' : 'lost', { missing });
        }
      },
    };
  },
});
