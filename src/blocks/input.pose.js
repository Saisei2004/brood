// 入力: 骨格推定（模擬）。カメラの枠に入っている人物の関節（0..1 座標＋確信度）を people に出す。
import { registerBlock } from '../core/registry.js';

registerBlock('input.pose', {
  primary: 'people',
  create(api) {
    return {
      update() {
        const frame = api.input();
        const minC = Number(api.get('min_confidence') ?? 0.1);
        const max = Number(api.get('max_people') ?? 1);
        const people = (frame?.people || []).slice(0, max).map((p) => {
          const kp = {};
          for (const [k, v] of Object.entries(p.kp)) kp[k] = v.c >= minC ? v : { ...v, c: 0 };
          return { id: p.id, kp };
        });
        api.set('people', people);
      },
    };
  },
});
