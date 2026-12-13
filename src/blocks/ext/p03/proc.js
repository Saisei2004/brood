// p03 の処理部品: 位置の品質ゲート（proc.gps_clean）と、距離・速さ・ペース（proc.distance_speed）。
import { provide, toLatLon } from './_util.js';

// 位置の品質ゲート。(1) 精度が悪い点 (2) 前の良い点から速すぎる点（飛び）(3) 速さの変化が急すぎる点 を捨て、
// 残った点を精度で重みを付けたカルマン（等速の予測）でならす。
//   出口: point（主。{t,x,y,lat,lon,accuracy,speed,alt}）・dropped（捨てた数）・lost（lost_after の間 良い点が無い）
//   出来事: <id>.point（良い点ごと）・<id>.drop（{t, why}）
provide('proc.gps_clean', {
  primary: 'point',
  create(api) {
    const maxAcc = () => Number(api.get('max_accuracy_m') ?? 30);
    const maxV = () => Number(api.get('max_speed_mps') ?? 12);
    const maxA = () => Number(api.get('max_accel_mps2') ?? 6);
    const lostAfter = () => { const v = api.get('lost_after'); return typeof v === 'number' ? v : 15000; };
    const smoother = api.raw('smoother') || 'kalman';
    let lastRaw = null, sm = null, prevSm = null, P = 0, dropped = 0;
    api.set('dropped', 0); api.set('lost', false);
    const drop = (fix, why) => { dropped++; api.set('dropped', dropped); api.signal('drop', { t: fix.t, why }); };
    api.onFrom((fix) => {
      if (!fix || fix.t == null) return;
      if (fix.accuracy > maxAcc()) return drop(fix, 'accuracy');
      const lost = lastRaw && fix.t - lastRaw.t > lostAfter();
      if (lastRaw && !lost) {
        const dt = Math.max(0.5, (fix.t - lastRaw.t) / 1000);
        const v = Math.hypot(fix.x - lastRaw.x, fix.y - lastRaw.y) / dt;
        // 精度の分だけ見逃す（10m の誤差どうしで 1 秒なら 14m/s までは誤差のうち）
        const slack = Math.hypot(fix.accuracy, lastRaw.accuracy) / dt;
        if (v > maxV() + slack) return drop(fix, 'jump');
        if (fix.speed != null && lastRaw.speed != null && Math.abs(fix.speed - lastRaw.speed) / dt > maxA()) return drop(fix, 'accel');
      }
      api.set('lost', !!lost);
      lastRaw = fix;
      if (!sm || lost || smoother === 'none') { sm = { x: fix.x, y: fix.y }; prevSm = null; P = fix.accuracy ** 2; }
      else {
        const dt = Math.max(0.5, (fix.t - sm.t) / 1000);
        const vx = prevSm ? (sm.x - prevSm.x) / Math.max(0.5, (sm.t - prevSm.t) / 1000) : 0;
        const vy = prevSm ? (sm.y - prevSm.y) / Math.max(0.5, (sm.t - prevSm.t) / 1000) : 0;
        const px = sm.x + vx * dt * 0.8, py = sm.y + vy * dt * 0.8;
        P += 4 * dt;
        const R = Math.max(4, fix.accuracy) ** 2;
        const K = smoother === 'ema' ? 0.35 : P / (P + R);
        P = (1 - K) * P;
        prevSm = sm;
        sm = { x: px + K * (fix.x - px), y: py + K * (fix.y - py) };
      }
      sm.t = fix.t;
      const pt = { t: fix.t, x: sm.x, y: sm.y, ...toLatLon(sm.x, sm.y), accuracy: fix.accuracy, speed: fix.speed, alt: fix.alt, raw: { x: fix.x, y: fix.y } };
      api.emit('point', pt);
    });
    return {};
  },
});

// 距離・速さ・ペース・移動時間。count_when（式）が真の間だけ距離を足す。
// 揺れで距離が伸びないように、前に数えた点から step_m（8m）以上離れたら 1 区間として足す。
//   出口: distance_m（主）・speed（m/s。端末の速さをならした値）・pace_s（秒/km。直近 pace_window_m の区間）・
//         max_jump_mps（数えた点どうしの最大の速さ。飛びを捨てられたかの確かめ）・history（[t, 距離] の列）
//   動作: rewind {t}（t 以降に足した距離を取り消す。自動一時停止のさかのぼり）、catchup {t}（t からの道のりを足す。再開のさかのぼり）、reset
provide('proc.distance_speed', {
  primary: 'distance_m',
  create(api) {
    const STEP = 8;
    const win = () => Number(api.get('pace_window_m') ?? 200);
    let dist = 0, anchor = null, speed = 0, maxJump = 0;
    let hist = [];      // 数えた時の [t, 距離]
    let recent = [];    // 直近 90 秒の良い点
    const reset = () => { dist = 0; anchor = null; hist = [[api.now(), 0]]; maxJump = 0; publish(); };
    const counting = () => { const w = api.raw('count_when'); return w == null ? true : api.runtime.test(w); };
    function publish() {
      api.set('distance_m', dist);
      api.set('max_jump_mps', Math.round(maxJump * 10) / 10);
      api.set('history', hist);
      // ペース: 直近 win m を何秒で来たか
      let pace = null;
      if (hist.length > 1) {
        const [tn, dn] = hist[hist.length - 1];
        for (let i = hist.length - 2; i >= 0; i--) if (dn - hist[i][1] >= win()) { pace = ((tn - hist[i][0]) / 1000) / ((dn - hist[i][1]) / 1000); break; }
        if (pace == null && dn - hist[0][1] >= 50) pace = ((tn - hist[0][0]) / 1000) / ((dn - hist[0][1]) / 1000);
      }
      api.set('pace_s', speed > 0.5 && pace ? Math.round(pace) : null);
    }
    hist = [[0, 0]];
    publish();
    api.onFrom((p) => {
      if (!p) return;
      recent.push(p); while (recent.length && p.t - recent[0].t > 90000) recent.shift();
      if (p.speed != null) speed = speed * 0.6 + p.speed * 0.4;
      api.set('speed', speed);
      if (!counting()) { anchor = p; publish(); return; }
      if (!anchor) { anchor = p; return; }
      const d = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      if (d >= STEP) {
        const v = d / Math.max(0.5, (p.t - anchor.t) / 1000);
        if (v > maxJump) maxJump = v;
        dist += d; anchor = p; hist.push([p.t, dist]);
        if (hist.length > 4000) hist = hist.filter((_, i) => i % 2 === 0 || i === hist.length - 1);
      }
      publish();
    });
    return {
      actions: {
        rewind({ t }) {
          if (t == null) return;
          while (hist.length > 1 && hist[hist.length - 1][0] > t) hist.pop();
          dist = hist[hist.length - 1][1];
          anchor = recent.find((q) => q.t >= t) || anchor;
          publish();
        },
        catchup({ t }) {
          if (t == null) return;
          const pts = recent.filter((q) => q.t >= t);
          let add = 0;
          for (let i = 1; i < pts.length; i++) add += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          if (add > 0) { dist += add; hist.push([pts.at(-1).t, dist]); anchor = pts.at(-1); }
          publish();
        },
        reset,
      },
    };
  },
});
