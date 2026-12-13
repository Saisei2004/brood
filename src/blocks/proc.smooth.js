// 処理: なめらかにする。method: one_euro（速い動きでは遅れず、止まっている時は揺れを抑える）/ ema。
import { registerBlock } from '../core/registry.js';

function oneEuro(minCutoff = 1.2, beta = 0.02, dCutoff = 1.0) {
  let xPrev = null, dxPrev = 0;
  const alpha = (cutoff, dt) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };
  return (x, dt) => {
    if (xPrev == null) { xPrev = x; return x; }
    const dx = (x - xPrev) / dt;
    const ad = alpha(dCutoff, dt); const edx = ad * dx + (1 - ad) * dxPrev;
    const a = alpha(minCutoff + beta * Math.abs(edx), dt);
    xPrev = a * x + (1 - a) * xPrev; dxPrev = edx; return xPrev;
  };
}

registerBlock('proc.smooth', {
  primary: 'value',
  create(api) {
    const f = new Map();
    const filt = (key, v, dt) => { if (!f.has(key)) f.set(key, oneEuro(1.4, 8)); return f.get(key)(v, dt); };
    return {
      update(t, dt) {
        const v = api.input();
        const s = dt / 1000 || 1 / 30;
        if (v == null) { api.set('value', null); api.set('person', null); return; }
        if (typeof v === 'number') { api.set('value', filt('v', v, s)); return; }
        const out = {};
        for (const [k, p] of Object.entries(v)) out[k] = { x: filt(k + 'x', p.x, s), y: filt(k + 'y', p.y, s), c: p.c };
        api.set('value', out); api.set('person', out);
      },
    };
  },
});
