// p03 の入力部品（模擬）。録画の話題を時刻どおりに出す。録画が無ければ「止まっている人」の値。
//   input.location   話題 location   出口 fix（主）・accuracy・quality（none|poor|fair|good）・ready（良好が 3 秒続いた）
//   input.pedometer  話題 pedometer  出口 cadence（主、歩/分）・steps
//   input.activity   話題 activity・motion_activity  出口 kind（主）・energy（1 秒窓の加速度の分散 g²）
//   input.ble        話題 heart_rate（profile: heart_rate のとき）出口 bpm（主）・connected
import { provide, at, toXY, toLatLon } from './_util.js';

provide('input.location', {
  primary: 'fix',
  create(api) {
    let lastT = -1, goodSince = null;
    api.set('quality', 'none'); api.set('ready', false); api.set('accuracy', null);
    return {
      update(t) {
        const s = at(api.replay('location'), t);
        let fix;
        if (s) {
          if (s.t === lastT) return;
          lastT = s.t;
          const xy = s.x != null ? { x: s.x, y: s.y } : toXY(s.lat, s.lon);
          fix = { t: s.t, ...xy, lat: s.lat, lon: s.lon, accuracy: s.accuracy, speed: s.speed ?? null, alt: s.alt ?? null };
        } else if (!api.replay('location')) {
          // 録画なし: 早緑川の南岸に立っている（1 秒ごと・精度 5m）
          const sec = Math.floor(t / 1000) * 1000;
          if (sec === lastT) return;
          lastT = sec;
          const x = -1290, y = -354, ll = toLatLon(x, y);
          fix = { t: sec, x, y, ...ll, accuracy: sec < 4000 ? 30 - sec / 200 : 5, speed: 0, alt: 9 };
        } else return;
        const q = fix.accuracy <= 10 ? 'good' : fix.accuracy <= 25 ? 'fair' : 'poor';
        if (q === 'good') goodSince ??= t; else goodSince = null;
        api.set('accuracy', fix.accuracy);
        api.set('quality', q);
        api.set('ready', goodSince != null && t - goodSince >= 3000);
        api.emit('fix', fix);
      },
    };
  },
});

provide('input.pedometer', {
  primary: 'cadence',
  create(api) {
    api.set('cadence', 0); api.set('steps', 0);
    return { update(t) { const s = at(api.replay('pedometer'), t); if (s) { api.set('cadence', s.cadence); api.set('steps', s.steps); } } };
  },
});

provide('input.activity', {
  primary: 'kind',
  create(api) {
    api.set('kind', 'stationary'); api.set('energy', 0.01);
    return {
      update(t) {
        const e = at(api.replay('activity'), t); if (e) api.set('energy', e.energy);
        const k = at(api.replay('motion_activity'), t); if (k) api.set('kind', k.kind);
      },
    };
  },
});

provide('input.ble', {
  primary: 'bpm',
  create(api) {
    api.set('connected', false); api.set('bpm', null);
    return {
      update(t) {
        if (api.raw('profile') !== 'heart_rate') return;
        const s = at(api.replay('heart_rate'), t);
        api.set('connected', !!s); api.set('bpm', s ? s.bpm : null);
      },
    };
  },
});
