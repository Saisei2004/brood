// 入力: 加速度・ジャイロ（模擬）。録画に motion が無ければ端末は静止。
import { registerBlock } from '../core/registry.js';
import { sampleStream } from '../sim/recording.js';

registerBlock('input.motion', {
  primary: 'accel',
  create(api) {
    return { update(t) { const s = sampleStream(api.replay('motion'), t); api.set('accel', s?.accel ?? { x: 0, y: -1, z: 0 }); api.set('moving', !!s?.moving); } };
  },
});
