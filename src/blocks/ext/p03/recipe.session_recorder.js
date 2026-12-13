// レシピ: 記録の開始・一時停止（手動と自動）・ラップ・終了とまとめ（ペルソナ 03 運動記録）。
// 状態機械・自動一時停止・ラップ・区間・自己ベストを 1 つにまとめる（set_progress と同じ考え方）。
//   設定: table（終わった記録を書く表）、parts（入力と処理の部品。型で役割を見分ける）、
//         auto_pause（run|walk|ride|off。式で設定から選べる）、stale_after
//   出口: state（idle|recording|auto_paused|paused|finished）・moving・waiting（動き出し待ち）・
//         distance_m・moving_s・elapsed_s・pace_s（今）・avg_pace_s・lap_pace_s・hr・cadence・ascent_m・
//         lap（今のラップ番号）・splits（[秒]）・lap_text・route（[{x,y}]）・pos・locked・last_row・
//         laps（手動ラップを押した数）・lap_list（[{n, s, m}] 区切ったラップ）
//   出来事: run.start / run.auto_pause / run.auto_resume（{first} 最初の動き出しは first）/ run.pause / run.resume / run.lap /
//         run.manual_lap（{n, s, m}。画面の「ラップ」か録画の touch {act: 'lap'}＝物理ボタンの代わり）/ run.finish
//   記録の行: laps（手動ラップがある時だけ。最後の区切りから終了までも 1 本）・series（50m ごとの [距離, 移動秒, 標高, 心拍]。グラフ用）
//   作る画面: <id>_start（T02 記録前）・<id>_live（T04 記録中）・<id>_summary（T11 まとめ）・<id>_list（T01 履歴）・<id>_detail
import { provide, spokenTime, autoTitle, SPORT } from './_util.js';

const PRESET = {
  run: { stopV: 0.9, stopHold: 3000, goV: 1.4, goHold: 2000, cadStop: 60, cadGo: 120, eLow: 0.05, eLowHold: 750, eHigh: 0.3, eHighHold: 600 },
  walk: { stopV: 0.4, stopHold: 3000, goV: 0.8, goHold: 2000, cadStop: 30, cadGo: 80, eLow: 0.05, eLowHold: 1000, eHigh: 0.2, eHighHold: 800 },
  ride: { stopV: 1.0, stopHold: 4000, goV: 2.0, goHold: 2000 },
};
const WIN = 1000;     // 動きの強さ（分散）の窓。止まった時刻はこの分さかのぼる
const KEYS = { '1k': 1000, '5k': 5000, '10k': 10000 };

provide('recipe.session_recorder', {
  primary: 'state',
  create(api) {
    const id = api.id, rt = api.runtime;
    const part = (type) => {
      const refs = api.get('parts');
      const list = Array.isArray(refs) ? refs : refs ? [refs] : [];
      const n = list.map((r) => rt.nodes.get(String(r).split('.')[0])).find((x) => x?.cfg.type === type);
      return n || null;
    };
    const o = (n, k) => n?.out?.[k];
    let s = blank();
    function blank() {
      return { state: 'idle', startT: null, startWall: null, moving_s: 0, lastMoveLog: 0, movLog: [[0, 0]], sinceLow: null, sinceSlow: null, sinceHigh: null, sinceFast: null, sinceCad: null,
        pauseFrom: null, waiting: false, nextLap: 1, lapMoving: 0, splits: [], route: [], manual: [], markMoving: 0, markDist: 0, series: [], nextSeries: 0, hrSum: 0, hrN: 0, hrMax: 0, cadSum: 0, cadN: 0, ascent: 0, altRef: null, locked: false, sport: 'run' };
    }
    const set = (k, v) => api.set(k, v);
    const lapM = () => Number(rt.settings.autolap_m || (s.sport === 'ride' ? 5000 : 1000));
    const preset = () => { const p = api.get('auto_pause'); return p === 'off' || p === false ? null : PRESET[p] || PRESET[s.sport] || PRESET.run; };
    const movingAt = (t) => {
      const L = s.movLog; if (!L.length) return 0;
      if (t >= L[L.length - 1][0]) return L[L.length - 1][1] + (s.state === 'recording' ? (t - L[L.length - 1][0]) / 1000 : 0);
      let lo = 0, hi = L.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m][0] <= t) lo = m; else hi = m; }
      const a = L[lo], b = L[hi]; const f = (t - a[0]) / ((b[0] - a[0]) || 1);
      return a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, f));
    };
    function publish() {
      const dist = part('proc.distance_speed');
      const d = o(dist, 'distance_m') || 0;
      set('state', s.state); set('moving', s.state === 'recording'); set('waiting', s.waiting);
      set('distance_m', d); set('moving_s', s.moving_s);
      set('elapsed_s', s.startT == null ? 0 : ((s.endT ?? api.now()) - s.startT) / 1000);
      set('pace_s', s.state === 'recording' ? o(dist, 'pace_s') ?? null : null);
      set('avg_pace_s', d > 50 ? s.moving_s / (d / 1000) : null);
      const lapD = d - (s.nextLap - 1) * lapM();
      set('lap', s.nextLap); set('lap_pace_s', lapD > 30 ? (s.moving_s - s.lapMoving) / (lapD / 1000) : null);
      set('hr', o(part('input.ble'), 'bpm') ?? null);
      set('avg_hr', s.hrN ? Math.round(s.hrSum / s.hrN) : null);
      set('cadence', o(part('input.pedometer'), 'cadence') ?? null);
      set('ascent_m', Math.round(s.ascent));
      set('laps', s.manual.length); set('lap_list', s.manual);
      set('splits', s.splits); set('route', s.route); set('locked', s.locked); set('sport', s.sport);
      set('gps', { quality: o(part('input.location'), 'quality') || 'none', ready: !!o(part('input.location'), 'ready'), accuracy: o(part('input.location'), 'accuracy') });
    }
    // 位置の点が来たら道に足す（動いている間だけ。10m ごと）。部品が揃ってから聞く
    let listening = false;
    const listen = () => { if (listening) return; listening = true; const g = part('proc.gps_clean'); if (g) rt.on(`${g.id}.point`, onPoint); };
    function onPoint(p) {
      if (!p) return;
      set('pos', { x: p.x, y: p.y, accuracy: p.accuracy });
      if (s.state === 'idle' || s.state === 'finished') return;
      if (p.alt != null) {
        // 高さはならしてから、2m 以上続けて上った分だけ足す（揺れで増えないように）
        s.altSm = s.altSm == null ? p.alt : s.altSm * 0.92 + p.alt * 0.08;
        if (s.altRef == null) s.altRef = s.altSm; else if (s.altSm - s.altRef >= 2) { s.ascent += s.altSm - s.altRef; s.altRef = s.altSm; } else if (s.altSm < s.altRef) s.altRef = s.altSm;
      }
      if (s.state !== 'recording') return;
      const last = s.route[s.route.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 10) s.route.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }

    function logMoving(t) { s.movLog.push([t, s.moving_s]); if (s.movLog.length > 6000) s.movLog = s.movLog.filter((_, i) => i % 2 === 0 || i === s.movLog.length - 1); }

    function autoPauseStep(t) {
      const P = preset(); if (!P) return;
      const dist = part('proc.distance_speed'), act = part('input.activity'), ped = part('input.pedometer'), loc = part('input.location');
      const v = o(dist, 'speed') ?? 0;
      const gpsOk = (o(loc, 'quality') || 'good') !== 'poor';
      const e = act ? o(act, 'energy') : null;
      const cad = ped ? o(ped, 'cadence') : null;
      const mark = (key, cond) => { if (cond) s[key] ??= t; else s[key] = null; };
      if (s.state === 'recording') {
        mark('sinceLow', e != null && P.eLow != null && e < P.eLow);
        mark('sinceSlow', gpsOk && v < P.stopV && (cad == null || P.cadStop == null || cad < P.cadStop));
        let tStop = null;
        if (s.sinceLow != null && t - s.sinceLow >= P.eLowHold) tStop = s.sinceLow - WIN;
        else if (s.sinceSlow != null && t - s.sinceSlow >= P.stopHold) tStop = s.sinceSlow;
        if (tStop != null) {
          tStop = Math.max(tStop, s.resumedAt ?? s.startT, t - 6000);
          s.moving_s = Math.max(0, s.moving_s - (t - tStop) / 1000);
          if (dist) rt.exec(`call:${dist.id}.rewind`, { t: tStop });
          s.state = 'auto_paused'; s.pauseFrom = tStop; s.sinceHigh = s.sinceFast = s.sinceCad = null;
          logMoving(t);
          publish();
          api.signal('auto_pause', { t: tStop });
        }
      } else if (s.state === 'auto_paused') {
        mark('sinceHigh', e != null && P.eHigh != null && e > P.eHigh);
        mark('sinceFast', gpsOk && v > P.goV);
        mark('sinceCad', cad != null && P.cadGo != null && cad > P.cadGo);
        let tGo = null;
        if (s.sinceHigh != null && t - s.sinceHigh >= P.eHighHold) tGo = s.sinceHigh - 200;
        else if (s.sinceCad != null && t - s.sinceCad >= P.goHold) tGo = s.sinceCad - 1000;
        else if (s.sinceFast != null && t - s.sinceFast >= P.goHold) tGo = s.sinceFast - 500;
        if (tGo != null) {
          tGo = Math.max(tGo, s.pauseFrom ?? s.startT);
          s.moving_s += (t - tGo) / 1000;
          const first = s.waiting;
          s.state = 'recording'; s.waiting = false; s.resumedAt = tGo; s.sinceLow = s.sinceSlow = null;
          logMoving(t);
          if (dist) rt.exec(`call:${dist.id}.catchup`, { t: tGo });
          publish();
          api.signal('auto_resume', { t: tGo, first });
        }
      }
    }

    function lapStep(t) {
      const dist = part('proc.distance_speed'); if (!dist) return;
      const d = o(dist, 'distance_m') || 0, L = lapM();
      while (d >= s.nextLap * L) {
        const target = s.nextLap * L, hist = o(dist, 'history') || [];
        let tc = t;
        for (let i = 1; i < hist.length; i++) if (hist[i][1] >= target) { const [t0, d0] = hist[i - 1], [t1, d1] = hist[i]; tc = t0 + (t1 - t0) * ((target - d0) / ((d1 - d0) || 1)); break; }
        const m = movingAt(tc);
        const sec = m - s.lapMoving;
        s.splits.push(Math.round(sec * 10) / 10);
        s.lapMoving = m;
        const km = target / 1000;
        set('lap_text', `${Number.isInteger(km) ? km : km.toFixed(1)}キロ、${spokenTime(sec)}`);
        const n = s.nextLap; s.nextLap++;
        publish();
        api.signal('lap', { n, s: sec, t: tc });
      }
    }

    // グラフ用の系列: 50m ごとに [距離, 移動秒, 標高, 心拍]（距離は巻き戻しがあっても増える向きだけ）
    function seriesStep() {
      const d = o(part('proc.distance_speed'), 'distance_m') || 0;
      if (d < s.nextSeries) return;
      const hr = o(part('input.ble'), 'bpm');
      s.series.push([Math.round(d), Math.round(s.moving_s), s.altSm != null ? Math.round(s.altSm * 10) / 10 : null, hr ?? null]);
      s.nextSeries = (Math.floor(d / 50) + 1) * 50;
    }

    // 手動ラップ: 押した所で区切る。自動ラップ（1km ごとのスプリット）は数え直さない（設計書 C-10）
    function manualLap() {
      if (s.state !== 'recording' && !(s.state === 'auto_paused' && !s.waiting)) return;
      const d = o(part('proc.distance_speed'), 'distance_m') || 0;
      const sec = s.moving_s - s.markMoving, m = d - s.markDist;
      if (sec < 1) return;   // 続けて 2 回押した時の空のラップは作らない
      const n = s.manual.length + 1;
      s.manual = [...s.manual, { n, s: Math.round(sec * 10) / 10, m: Math.round(m) }];
      s.markMoving = s.moving_s; s.markDist = d;
      set('lap_text', `ラップ${n}、${spokenTime(sec)}`);
      publish();
      api.signal('manual_lap', { n, s: sec, m });
    }

    function bestEfforts(dist) {
      // 距離の列 [t, d] と移動時間から、各目標距離の最速の区間（秒）
      const hist = (o(dist, 'history') || []).map(([t, d]) => [movingAt(t), d]);
      const out = {};
      for (const [k, need] of Object.entries(KEYS)) {
        if (!hist.length || hist[hist.length - 1][1] < need) continue;
        let best = Infinity, j = 0;
        for (let i = 0; i < hist.length; i++) {
          while (j < hist.length && hist[j][1] - hist[i][1] < need) j++;
          if (j >= hist.length) break;
          const [m0, d0] = hist[j - 1], [m1, d1] = hist[j];
          const f = (hist[i][1] + need - d0) / ((d1 - d0) || 1);
          const sec = m0 + (m1 - m0) * f - hist[i][0];
          if (sec > 0 && sec < best) best = sec;
        }
        if (best < Infinity) out[k] = Math.round(best);
      }
      return out;
    }

    function finish() {
      if (s.state === 'idle' || s.state === 'finished') return;
      const t = api.now();
      const dist = part('proc.distance_speed');
      const d = o(dist, 'distance_m') || 0;
      s.endT = t;
      // 終わりのラップ（端数）
      const L = lapM(), rem = d - (s.nextLap - 1) * L;
      if (rem > 30) s.splits.push(Math.round((s.moving_s - s.lapMoving) * 10) / 10);
      const best = bestEfforts(dist);
      const table = api.raw('table');
      let pb = null;
      if (rt.db?.has(table)) {
        const prev = rt.db.all(`SELECT best FROM "${table}" WHERE sport = ?`, [s.sport], table);
        for (const k of Object.keys(KEYS).reverse()) {
          if (best[k] == null) continue;
          const old = prev.map((r) => r.best?.[k]).filter((x) => x != null);
          if (!old.length || best[k] < Math.min(...old)) { pb = { key: k, s: best[k], prev: old.length ? Math.min(...old) : null }; break; }
        }
      }
      const step = Math.max(1, Math.ceil(s.route.length / 300));
      // 手動ラップがあれば、最後の区切りから終了までを最後のラップにする
      let laps = null;
      if (s.manual.length) {
        laps = [...s.manual];
        const sec = s.moving_s - s.markMoving, m = d - s.markDist;
        if (m > 30 && sec >= 1) laps.push({ n: laps.length + 1, s: Math.round(sec * 10) / 10, m: Math.round(m) });
      }
      const series = [...s.series];
      if (!series.length || d - series[series.length - 1][0] > 10) series.push([Math.round(d), Math.round(s.moving_s), s.altSm != null ? Math.round(s.altSm * 10) / 10 : null, o(part('input.ble'), 'bpm') ?? null]);
      const row = {
        sport: s.sport, title: autoTitle(s.startWall, s.sport), started_at: s.startWall,
        distance_m: Math.round(d * 10) / 10, moving_s: Math.round(s.moving_s), elapsed_s: Math.round((t - s.startT) / 1000),
        ascent_m: Math.round(s.ascent), avg_hr: s.hrN ? Math.round(s.hrSum / s.hrN) : null,
        kcal: Math.round((d / 1000) * (s.sport === 'run' ? 62 : s.sport === 'walk' ? 48 : 25)),
        route: s.route.filter((_, i) => i % step === 0 || i === s.route.length - 1).map((p) => [Math.round(p.x), Math.round(p.y)]),
        splits: s.splits, best: { ...best, ...(pb ? { pb: pb.key, pb_prev: pb.prev } : {}) }, laps, series,
      };
      let saved = row;
      if (rt.db?.has(table)) saved = rt.db.insert(table, row);
      s.state = 'finished';
      set('last_row', saved);
      publish();
      api.signal('finish', { id: saved.id, distance_m: row.distance_m });
      if (rt.nav.stack.at(-1)?.screen === `${id}_live`) rt.back();
      rt.navigate(`${id}_summary`, { scope: { row: saved } });
    }

    const actions = {
      start() {
        if (s.state !== 'idle' && s.state !== 'finished') return;
        const sport = rt.settings.sport || 'run';
        s = blank(); s.sport = sport; s.startT = api.now(); s.startWall = api.wall(); s.movLog = [[s.startT, 0]]; s.lastMoveLog = s.startT;
        const dist = part('proc.distance_speed'); if (dist) rt.exec(`call:${dist.id}.reset`);
        s.state = preset() ? 'auto_paused' : 'recording'; s.waiting = !!preset(); s.pauseFrom = s.startT;
        publish();
        api.signal('start', { sport });
        rt.navigate(`${id}_live`);
      },
      pause() { if (s.state !== 'recording' && s.state !== 'auto_paused') return; s.state = 'paused'; logMoving(api.now()); publish(); api.signal('pause', {}); },
      resume() { if (s.state !== 'paused' && s.state !== 'auto_paused') return; s.state = 'recording'; s.waiting = false; s.resumedAt = api.now(); logMoving(api.now()); publish(); api.signal('resume', {}); },
      stop: finish, finish,
      lock() { s.locked = true; publish(); },
      unlock() { s.locked = false; publish(); },
      save(scope) {
        const row = scope?.row || api.out.last_row;
        if (row?.id && scope?.title && rt.db?.has(api.raw('table'))) rt.db.update(api.raw('table'), row.id, { title: scope.title });
        s = blank(); publish();
        rt.exec('close');
      },
      // 破棄（まとめの「破棄」→ 確認の後）。書いた行を消して閉じる。取り消せない（確認で伝える）
      discard(scope) {
        const row = scope?.row || api.out.last_row, table = api.raw('table');
        if (row?.id && rt.db?.has(table)) rt.db.remove(table, row.id, { soft: false });
        s = blank(); set('last_row', null); publish();
        rt.exec('close');
      },
      lap: manualLap,
    };
    // 録画の指の操作（touch {act: 'lap'}）＝ 物理ボタン・アクションボタンのラップ。試験の実行器でも画面と同じ動作を通す
    api.on('replay.touch', (e) => { if (e?.act === 'lap' || e?.target === 'lap') manualLap(); });

    publish();
    return {
      update(t, dt) {
        listen();
        if (s.state === 'idle' || s.state === 'finished') { publish(); return; }
        if (s.state === 'recording') s.moving_s += dt / 1000;
        if (t - s.lastMoveLog >= 1000) { s.lastMoveLog = t; logMoving(t); }
        if (s.state === 'recording' || s.state === 'auto_paused') autoPauseStep(t);
        if (s.state === 'recording') {
          const hr = o(part('input.ble'), 'bpm'); if (hr && Math.floor(t / 1000) !== Math.floor((t - dt) / 1000)) { s.hrSum += hr; s.hrN++; s.hrMax = Math.max(s.hrMax, hr); }
        }
        lapStep(t);
        if (s.state === 'recording') seriesStep();
        publish();
      },
      actions,
      screens: () => ({
        [`${id}_start`]: { type: 'map', template: 'T02', recipe: id, body: [{ type: 'ui.map', follow: 'user', zoom: 1.5 }, { type: 'ui._p03_start', rec: id }] },
        [`${id}_live`]: { type: 'stack', template: 'T04', recipe: id, body: [{ type: 'ui._p03_live', rec: id }] },
        [`${id}_summary`]: { type: 'stack', template: 'T11', recipe: id, title: '', body: [{ type: 'ui._p03_summary', rec: id }, { type: 'ui.button', label: '保存', role: 'primary', tap: `call:${id}.save` },
          { type: 'ui.button', label: '破棄', role: 'tertiary', tap: `call:${id}.discard`, confirm: { title: 'この記録を破棄しますか？', message: 'この操作は取り消せません', ok: '破棄' } }] },
        [`${id}_list`]: { type: 'stack', template: 'T01', recipe: id, body: [{ type: 'ui._p03_history', rec: id, table: api.raw('table') }] },
        [`${id}_detail`]: { type: 'stack', template: 'T01', recipe: id, title: '', body: [{ type: 'ui._p03_summary', rec: id, detail: true }] },
      }),
    };
  },
});

export { SPORT };
