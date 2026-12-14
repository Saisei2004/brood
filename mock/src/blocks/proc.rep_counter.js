// 処理: 往復を数える。角度が top より下がり bottom まで届いて top へ戻ったら 1 回（rep）。
// bottom まで届かずに戻った回は partial（「もう少し深く」）。短すぎ・長すぎる回は数えない。
// 出口: count, partial, phase, top, bottom, rep{idx,min_angle,ecc_ms,con_ms,score}
import { registerBlock } from '../core/registry.js';

registerBlock('proc.rep_counter', {
  primary: 'count',
  create(api) {
    let phase = 'top', count = 0, partial = 0, tStart = 0, tBottom = 0, minA = 999, reached = false, wasEnabled = false;
    const reset = () => { phase = 'top'; count = 0; partial = 0; minA = 999; reached = false; api.set('count', 0); api.set('partial', 0); };
    reset();
    return {
      update(t) {
        const en = api.enabled();
        if (!en) { wasEnabled = false; return; }
        if (!wasEnabled) { reset(); wasEnabled = true; }
        const spec = api.get('spec') || {};
        const top = Number(api.get('top') ?? spec.top ?? 160), bottom = Number(api.get('bottom') ?? spec.bottom ?? 100);
        const partialFrom = Number(spec.partial_from ?? (top - 20));
        const minRep = Number(spec.min_rep_ms ?? 500), maxRep = Number(spec.max_rep_ms ?? 8000);
        api.set('top', top); api.set('bottom', bottom);
        const a = api.input();
        if (a == null) return;
        if (phase === 'top') {
          if (a < top - 4) { phase = 'down'; tStart = t; minA = a; reached = false; }
        } else {
          if (a < minA) { minA = a; tBottom = t; }
          if (a <= bottom) reached = true;
          if (a >= top) {
            const dur = t - tStart;
            phase = 'top';
            if (reached && dur >= minRep && dur <= maxRep) {
              count++;
              const depth = Math.max(0, Math.min(1, (top - minA) / (top - bottom + 25)));
              const score = Math.round(60 + 40 * depth);
              api.set('count', count);
              api.emit('rep', { idx: count, min_angle: Math.round(minA * 10) / 10, ecc_ms: Math.round(tBottom - tStart), con_ms: Math.round(t - tBottom), score });
            } else if (minA <= partialFrom) {
              partial++; api.set('partial', partial);
              api.signal('partial', { idx: count + 1, min_angle: Math.round(minA * 10) / 10, reason: 'depth' });
            }
          }
        }
        api.set('phase', phase);
        api.set('depth', Math.max(0, Math.min(1, (top - a) / (top - bottom))));
      },
    };
  },
});
