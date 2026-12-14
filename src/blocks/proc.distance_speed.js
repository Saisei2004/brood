// 処理: 距離・速さ・時間（共有の実装。生成した小アプリが使う）。from: <位置の部品>.fix
//   揺れで伸びないよう、前に数えた点から 8m 以上離れたら足す。count_when（式）が偽の間は数えない。
//   出口: distance_m（主）・distance_km（小数 2 桁）・moving_s（数えた時間）・speed（m/s）・avg_kmh（平均の速さ）・
//         path（通った点 [{x, y, lat, lon}] の列。ui.map の track と、json の列に入れて残す）
//   動作: reset（0 に戻す）
import { registerBlock } from '../core/registry.js';

registerBlock('proc.distance_speed', {
  primary: 'distance_m',
  create(api) {
    const STEP = 8;
    let dist = 0, anchor = null, moving = 0, speed = 0, path = [];
    const counting = () => { const w = api.raw('count_when'); return w == null ? true : api.runtime.test(w); };
    const publish = () => {
      api.set('distance_m', Math.round(dist));
      api.set('distance_km', Math.round(dist / 10) / 100);
      api.set('moving_s', Math.round(moving / 1000));
      api.set('speed', speed);
      api.set('avg_kmh', moving > 0 ? Math.round((dist / (moving / 1000)) * 3.6 * 10) / 10 : 0);
      api.set('path', path);
    };
    const reset = () => { dist = 0; anchor = null; moving = 0; speed = 0; path = []; publish(); };
    publish();
    api.onFrom((p) => {
      if (!p || p.x == null) return;
      if (p.speed != null) speed = speed * 0.6 + p.speed * 0.4;
      if (!counting()) { anchor = p; publish(); return; }
      if (!anchor) { anchor = p; path.push({ x: p.x, y: p.y, lat: p.lat, lon: p.lon }); publish(); return; }
      const d = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      const dt = Math.max(0, p.t - anchor.t);
      if (d >= STEP) {
        dist += d; moving += dt; anchor = p;
        path.push({ x: p.x, y: p.y, lat: p.lat, lon: p.lon });
        if (path.length > 2000) path = path.filter((_, i) => i % 2 === 0 || i === path.length - 1);
      }
      publish();
    });
    return { actions: { reset, run: reset } };
  },
});
