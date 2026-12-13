// p08 の周辺の部品: マイク・位置・場所の名前・通知・PC への知らせ・見守り（バックグラウンド）・ライブアクティビティ。
// 入力は録画（mic・loc の話題）を模擬の時計で再生する。
import { sampleStream } from '../../../sim/recording.js';
import { createCity } from '../../../render/map.js';
import { claim, micInUse, nodeOfType, hm } from './claim.js';
import { toXY } from './catalog.js';

// ---- マイク: 使っている部品がある間だけ、録画の入力レベルを出す ----
claim('input.mic', {
  primary: 'level',
  create(api) {
    api.set('on', false); api.set('level', 0); api.set('db', -60);
    return {
      update(t) {
        const on = micInUse(api.runtime);
        api.set('on', on);
        if (!on) { api.set('level', 0); return; }
        const s = sampleStream(api.replay('mic'), t);
        const db = s ? s.db : -55;
        api.set('db', db); api.set('clip', !!s?.clip);
        api.set('level', Math.max(0, Math.min(1, (db + 60) / 56)));
      },
    };
  },
});

// ---- 位置（1 回だけ取る）----
claim('input.location', {
  primary: 'fix',
  create(api) {
    return {
      actions: {
        run() {
          if (api.runtime.perm.location_when_in_use === false) { api.set('fix', null); api.signal('denied', {}); return null; }
          const s = sampleStream(api.replay('loc'), api.now());
          const fix = s ? { lat: s.lat, lon: s.lon, acc: s.acc } : null;
          api.emit('fix', fix);
          return fix;
        },
      },
    };
  },
});

// ---- 場所の名前（登録地は「自宅」に丸めて緯度経度を残さない）----
let city = null;
claim('proc.geocode', {
  primary: 'place',
  create(api) {
    const name = (fix) => {
      if (!fix) return { place: null, precision: 'none' };
      const { x, y } = toXY(fix.lat, fix.lon);
      for (const p of api.db.all('SELECT * FROM "places"', [], 'places')) {
        const q = toXY(p.lat, p.lon);
        if (Math.hypot(q.x - x, q.y - y) <= (p.radius_m ?? 80)) return p.mask ? { place: p.name, precision: 'masked' } : { place: p.name, precision: 'full', lat: fix.lat, lon: fix.lon, acc_m: fix.acc };
      }
      city ||= createCity(7);
      const near = city.places.filter((p) => p.kind !== 'station').map((p) => ({ p, d: Math.hypot(p.x - x, p.y - y) })).sort((a, b) => a.d - b.d)[0];
      const label = near && near.d < 180 ? `${near.p.name}付近` : '場所の名前なし';
      const coarse = (fix.acc ?? 10) > 500;
      return { place: coarse ? `${label}（約3km）` : label, precision: coarse ? 'coarse' : 'full', lat: fix.lat, lon: fix.lon, acc_m: fix.acc };
    };
    api.on(`${api.cfg.from}.fix`, (fix) => api.emit('place', name(fix)));
    return { actions: { run: () => name(api.input()) } };
  },
});

// ---- 通知（時間指定。夜は音なし・振動だけ）。押せる操作: 確認した／違う ----
const inQuiet = (range, ms) => {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(range || '');
  if (!m) return false;
  const d = new Date(ms), now = d.getHours() * 60 + d.getMinutes();
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a <= b ? now >= a && now < b : now >= a || now < b;
};
claim('output.notify', {
  create(api) {
    const rt = api.runtime;
    api.set('count', 0);
    api.onFrom((ev) => {
      if (!api.enabled() || !ev) return;
      const at = rt.now();
      const quiet = inQuiet(rt.settings.quiet_hours, at);
      const text = `${ev.name}（${hm(at)}）`;
      const n = { type: 'notify', text, title: rt.def.meta.name, actions: api.get('actions') || [], interruption: api.get('interruption'), silent: quiet, event_id: ev.event_id, label: ev.label, allowed: rt.perm.notifications !== false };
      api.set('count', (api.out.count || 0) + 1);
      api.emit('last', n);
      rt.effect(n);
    });
    const feedback = (kind) => (scope) => {
      const id = scope?.event_id ?? scope?.row?.id ?? api.out.last?.event_id;
      if (!id || !api.db.has('sound_events')) return;
      api.db.update('sound_events', id, kind === 'reject' ? { status: 'rejected', feedback: 'false_positive' } : { feedback: 'correct' });
      if (kind === 'reject') rt.effect({ type: 'toast', text: '違う音として記録しました' });
    };
    return { actions: { ack: feedback('ack'), reject: feedback('reject') } };
  },
});

// ---- PC 常駐へ（デスクトップ通知）----
claim('output.pc', {
  create(api) {
    api.onFrom((ev) => { if (api.enabled() && ev) api.effect({ type: 'pc', kind: api.get('kind'), text: `${ev.name}（${hm(api.wall())}）` }); });
    return {};
  },
});

// ---- 見守り（画面を消しても聞き続ける）----
// 黙って止まらない: 通話・ほかのアプリの録音で一時停止したら知らせ、戻れば自動で再開する（録画の session の話題）。
// 電池（録画の device の話題）: 充電していない時に 20% 未満で曲の認識を止めて知らせる音だけに絞り、10% 未満で止めて知らせる。
// 出口: on・paused（null｜call｜taken）・saving・status・summary（止めた理由 reason つき）。出来事: started・paused・resumed・saving・stopped
const PAUSE_TEXT = { call: '通話中のため一時停止しています', taken: 'ほかのアプリがマイクを使っているため止まっています' };
claim('ctrl.background', {
  create(api) {
    const rt = api.runtime;
    const maxMs = 12 * 3600e3;
    api.set('on', false); api.set('status', '止めています'); api.set('summary', null); api.set('paused', null); api.set('saving', false);
    // 見守りの一時停止・再開・電池は普通の知らせ（集中モードを越える「時間指定」は選んだ音だけ。CRITIQUE-r2 U-17）
    const notify = (text) => rt.effect({ type: 'notify', text, title: rt.def.meta.name, interruption: 'active', silent: true });
    const statusText = () => {
      if (api.out.paused) return PAUSE_TEXT[api.out.paused] || '一時停止しています';
      const alert = nodeOfType(rt, 'proc.filter');
      const last = alert?.out.last;
      if (last && rt.t - last.t < 120000) return `${last.name}: 鳴っています`;
      return api.out.saving ? '見守り中・電池を節約中' : '見守り中・静か';
    };
    const summarize = (from, to) => {
      const rows = api.db.has('sound_events') ? api.db.all('SELECT * FROM "sound_events" WHERE started_at >= ? AND started_at <= ?', [from, to], 'sound_events') : [];
      const by = new Map();
      for (const r of rows) { if (r.status === 'rejected') continue; const cand = r.status === 'candidate'; const k = `${cand ? 'c' : 'f'}:${r.label}`; const e = by.get(k) || { name: r.name, label: r.label, count: 0, times: [], ids: [], candidate: cand }; e.count++; e.times.push(r.started_at); e.ids.push(r.id); by.set(k, e); }
      return { from, to, items: [...by.values()].sort((a, b) => b.count - a.count), notified: rows.filter((r) => r.notified).length };
    };
    const stop = (reason, extra = {}) => {
      if (!api.out.on) return;
      api.set('on', false); api.set('status', '止めています'); api.set('paused', null); api.set('saving', false);
      const sum = summarize(api.out.started_at, rt.now());
      api.set('summary', { ...sum, reason, ...extra, paused_ms: api.out.paused_ms || 0 });
      api.signal('stopped', { reason });
      if (reason === 'battery') notify(`電池が残り${Math.round((extra.battery ?? 0.09) * 100)}%になったため、見守りを止めました`);
      else if (reason !== 'user') notify('見守りが止まりました');
    };
    function checkSession(t) {
      const s = sampleStream(api.replay('session'), t)?.state || 'ok';
      const want = s === 'ok' ? null : s;
      if (want === api.out.paused) return;
      if (want) {
        api.set('paused', want); api.set('paused_t', t);
        api.signal('paused', { why: want });
        notify(want === 'call' ? '通話中のため、見守りを一時停止しました。通話が終わると再開します' : '見守りが止まっています。ほかのアプリがマイクを使っています');
      } else {
        api.set('paused_ms', (api.out.paused_ms || 0) + (t - api.out.paused_t));
        api.set('paused', null);
        api.signal('resumed', {});
        notify('見守りを再開しました');
      }
    }
    function checkBattery(t) {
      const d = sampleStream(api.replay('device'), t);
      if (!d) return;
      api.set('battery', d.battery);
      if (d.charging) { if (api.out.saving) api.set('saving', false); return; }
      if (d.battery < 0.1) { stop('battery', { battery: d.battery }); return; }
      if (d.battery < 0.2 && !api.out.saving) {
        api.set('saving', true);
        api.signal('saving', { battery: d.battery });
        const song = nodeOfType(rt, 'input.song_recognize');
        if (song?.out.auto) song.inst.actions?.stop?.();
        notify(`電池が残り${Math.round(d.battery * 100)}%です。知らせる音を聞き分けるだけにして、曲の認識を止めました`);
      }
    }
    return {
      update(t) {
        if (!api.out.on) return;
        if (rt.perm.microphone === false) { stop('mic'); return; }
        if (t - api.out.t0 > maxMs) { stop('max'); return; }
        checkSession(t);
        checkBattery(t);
        if (!api.out.on) return;
        api.set('status', statusText());
      },
      actions: {
        start,
        stop: () => stop('user'),
        // 見守りを始めずに、少しだけ（10 秒）今の音を聞く（「周りの音を見る」から）
        peek() { if (api.out.on || rt.perm.microphone === false) return; api.set('peek_until', rt.t + 10000); api.set('peek_t0', rt.t); },
        run() { if (api.out.on) stop('user'); else start(); },
      },
    };
    function start() {
      if (api.out.on) return;
      if (rt.perm.microphone === false) { rt.effect({ type: 'toast', text: 'マイクが使えないため見守れません' }); return; }
      api.set('on', true); api.set('t0', rt.t); api.set('started_at', rt.now()); api.set('summary', null); api.set('status', '見守り中・静か');
      api.set('paused', null); api.set('paused_ms', 0); api.set('saving', false);
      api.signal('started', {});
    }
  },
});

// ---- ライブアクティビティ（ロック画面）。模擬では中身を出口に写すだけ ----
claim('output.live_activity', {
  create(api) {
    return { update() { const f = (api.raw('fields') || []).map((r) => api.runtime.ref(r)); api.set('text', f.filter((x) => x != null && x !== '').map((x) => (typeof x === 'object' ? x.name : x)).join('・')); } };
  },
});
