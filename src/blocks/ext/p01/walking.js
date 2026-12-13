// p01 の歩数計（input.pedometer。この小アプリの時だけ。own.js）。
//   閉じていた間に歩いた距離（本物は CMPedometer の履歴。乗り物の区間を除く）を開いた時に 1 回だけ読み、まゆに足す。
//   開いている間は、外れ値と乗り物を除いた GPS の距離（walk.distance_m）の増え分をまゆに足す。
//   出口: since_close_m（閉じていた間）・today_m（今日歩いた = 閉じていた間＋開いている間）・ready（かえせるまゆの数）
//   録画の streams.pedometer の最初の標本 {since_close_m} が履歴。録画の before.tables は「録画を始めた時の表」で、ここで入れる。
import { ownFor } from './own.js';
import { advanceCocoons, readyCocoons, applyBefore } from './game.js';

ownFor('input.pedometer', {
  primary: 'today_m',
  create(api) {
    const db = api.db, rec = api.runtime.replay;
    if (rec?.before?.tables) { try { applyBefore(db, rec.before.tables, api.wall()); } catch (e) { api.warn(`録画の before を入れられません: ${e.message}`); } }
    const since = Math.max(0, Number(api.replay('pedometer')?.samples?.[0]?.since_close_m ?? 0));
    api.set('since_close_m', since); api.set('today_m', since); api.set('ready', 0);
    let applied = false, last = null, pend = 0, checkAt = -1;
    return {
      update(t) {
        if (!applied) { applied = true; advanceCocoons(db, since); checkAt = -1; }
        const w = Number(api.runtime.ref('walk.distance_m') ?? 0);
        if (last == null) last = w;
        if (w > last) { pend += w - last; last = w; }
        if (pend >= 5) { advanceCocoons(db, pend); pend = 0; checkAt = -1; }
        api.set('today_m', Math.round(since + w));
        if (t >= checkAt) { checkAt = t + 1000; api.set('ready', readyCocoons(db).length); }
      },
    };
  },
});
