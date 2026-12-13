// 処理系の部品: input.device_event（外の機器からの状態変化を一本化。webhook・BLE・HomeKit・PC）。ペルソナ 10。
// 模擬: 温湿度計の値を部屋の模型（外気とエアコンに引かれる）で動かし、devices.state に書く。
//   録画の climate（{t, dev, temp, hum}）があれば、その機器はその値に従う（試験・実機の記録の再生）。
//   同じ値の連続は dedupe の間は書かない。グラフ用に 30 分刻みの 24 時間（series）を持つ。
//   温湿度計が値を送ってくるのは 1 分ごと（クラウドの webhook の間隔の模擬）。部屋の模型は 10 秒ごとに進めるが、
//   devices.state に書くのは届いた時だけ。seen（最後に届いた壁の時刻）で画面が「3分前」を出す。
// 出口: series {slug: [{t, temp, hum}]}・latest {slug: {temp, hum, at}}・seen {slug: 壁の時刻}・events（受けた件数）
import { registerBlock } from '../../../core/registry.js';
import { roomDrift, syntheticDay } from './model.js';

const TICK = 10000;          // 10 秒ごとに部屋を進める
const SERIES_STEP = 30 * 60000;
const REPORT = 60000;        // 値が届く間隔

registerBlock('input.device_event', {
  primary: 'latest',
  create(api) {
    const out = api.out;
    const db = () => api.db;
    const table = String(api.raw('devices') || 'devices').split(/\s/)[0];
    const sensors = () => db().all(`SELECT * FROM "${table}" WHERE kind = 'sensor' ORDER BY pos`, [], table);
    out.series = {}; out.latest = {}; out.seen = {}; out.events = 0;
    const model = {};          // 部屋の模型の今の値（まだ届いていない値）
    sensors().forEach((s, i) => {
      out.series[s.slug] = syntheticDay(s.slug, api.wall(), s.state);
      out.seen[s.slug] = api.wall() - (i + 1) * 50000;      // 開いた時点で 1〜2 分前に届いた値
      out.latest[s.slug] = { ...s.state, at: out.seen[s.slug] };
      model[s.slug] = { ...s.state };
    });
    let last = 0, idx = 0;
    const replayed = new Set();

    function write(s, temp, hum) {
      const st = s.state || {};
      const t = Math.round(temp * 100) / 100, hm = hum == null ? st.hum : Math.round(hum * 10) / 10;
      out.latest[s.slug] = { temp: t, hum: hm, at: api.wall() };
      out.seen[s.slug] = api.wall();
      if (Math.abs((st.temp ?? 0) - t) >= 0.05 || Math.abs((st.hum ?? 0) - (hm ?? 0)) >= 0.5) {
        db().update(table, s.id, { state: { ...st, temp: t, hum: hm } });
        out.events++;
      }
      const ser = (out.series[s.slug] ||= []);
      const lastPt = ser.at(-1);
      if (!lastPt || api.wall() - lastPt.t >= SERIES_STEP) ser.push({ t: api.wall(), temp: Math.round(t * 10) / 10, hum: Math.round(hm ?? 0) });
      else { lastPt.temp = Math.round(t * 10) / 10; lastPt.hum = Math.round(hm ?? 0); }
      if (ser.length > 49) ser.shift();
    }

    function update() {
      const now = api.now();
      // 録画の値
      const rec = api.replay('climate');
      if (rec?.samples) {
        while (idx < rec.samples.length && rec.samples[idx].t <= now) {
          const smp = rec.samples[idx++];
          const s = sensors().find((x) => x.slug === smp.dev);
          if (s) { replayed.add(s.slug); write(s, smp.temp, smp.hum); }
        }
      }
      if (now - last < TICK) return;
      const dtMin = (now - last) / 60000;
      last = now;
      // 部屋の模型（録画で動かしている機器は除く）
      const all = db().all(`SELECT * FROM "${table}" ORDER BY pos`, [], table);
      for (const s of all.filter((d) => d.kind === 'sensor' && !replayed.has(d.slug))) {
        const ac = all.find((d) => d.kind === 'aircon' && d.room === s.room)?.state;
        const heater = all.find((d) => d.kind === 'heater' && d.room === s.room)?.state;
        const st = (model[s.slug] ||= { ...(s.state || {}) });
        st.temp = (st.temp ?? 20) + roomDrift(st.temp ?? 20, { aircon: ac }) * dtMin + (heater?.power ? 0.05 * dtMin : 0);
        st.hum = (st.hum ?? 50) + ((ac?.power && ac.mode === 'heat' ? 40 : 50) - (st.hum ?? 50)) * 0.01 * dtMin;
        if (api.wall() - (out.seen[s.slug] ?? 0) >= REPORT) write(s, st.temp, st.hum);
      }
    }
    return { update };
  },
});
