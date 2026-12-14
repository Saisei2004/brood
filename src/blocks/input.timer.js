// 入力: 時計（間隔・一回きり・時刻）。模擬の時計で動く。
//   every: 間隔（例 1min）ごとに tick。once_after: 始めてからその時間で done（勉強・休憩のタイマー）。
//   at: "07:30"（と days）で毎日その時刻に tick（規則の when: {at} と同じ）
// 動作: start（始める・止めていたら続きから）・stop（止める）・reset（初めに戻す）・run（= start）
// 出口: tick（出来事）・done（出来事）・running（真偽）・elapsed_s・left_s（once_after の残り秒）・state（idle|running|paused|done）
import { registerBlock } from '../core/registry.js';

const U = { ms: 1, s: 1000, min: 60000, h: 3600000, d: 86400000 };
/** "25min"・"1.5h"・数（秒）→ ms */
function parseDur(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v * 1000;
  const m = /^\s*([0-9.]+)\s*(ms|s|min|h|d)?\s*$/.exec(String(v));
  return m ? Number(m[1]) * (U[m[2] || 's']) : 0;
}

registerBlock('input.timer', {
  primary: 'left_s',
  create(api) {
    const rt = api.runtime;
    const every = parseDur(api.raw('every'));
    let total = parseDur(api.get('once_after'));
    let running = !!every && !total, elapsed = 0, lastTick = 0, lastAtKey = null;
    const auto = !total;   // 間隔だけの時計は開いた時から動く
    const put = (state) => {
      api.set('running', running);
      api.set('elapsed_s', Math.floor(elapsed / 1000));
      api.set('left_s', total ? Math.max(0, Math.ceil((total - elapsed) / 1000)) : null);
      api.set('state', state ?? (running ? 'running' : elapsed > 0 ? (total && elapsed >= total ? 'done' : 'paused') : 'idle'));
      api.set('total_s', total ? Math.round(total / 1000) : null);
    };
    put();
    return {
      update(t, dt) {
        const at = api.raw('at');
        if (at) {
          const d = new Date(rt.now());
          const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
          const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          const days = api.raw('days');
          const dn = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
          if (hm === String(at).padStart(5, '0') && lastAtKey !== key && (!days || days.includes(dn))) { lastAtKey = key; api.emit('tick', { at }); }
        }
        if (!running) return;
        elapsed += dt;
        if (every && elapsed - lastTick >= every) { lastTick = elapsed; api.emit('tick', { elapsed_s: Math.floor(elapsed / 1000) }); }
        if (total && elapsed >= total) { running = false; elapsed = total; put('done'); api.emit('done', { elapsed_s: Math.round(total / 1000) }); return; }
        put();
      },
      // 動作は外から単独で呼ばれる（this が無い）ので、関数どうしは名前で呼ぶ
      actions: (() => {
        const start = () => { if (!elapsed || (total && elapsed >= total)) { total = parseDur(api.get('once_after')); elapsed = 0; lastTick = 0; } running = true; put(); api.signal('started', {}); };
        const stop = () => { if (!running) return; running = false; put(); api.signal('stopped', { elapsed_s: Math.floor(elapsed / 1000) }); };
        return {
          start, stop,
          run: () => start(),
          toggle: () => (running ? stop() : start()),
          reset: () => { total = parseDur(api.get('once_after')); running = auto && !!every; elapsed = 0; lastTick = 0; put(); },
        };
      })(),
    };
  },
});
