// 入力: 天気（共有の実装）。今日の天気・気温・降水確率。開いた時と、日付が変わった時に読み直す。
//   実機は WeatherKit（Android は PC が発行したトークンで REST）。模擬は日付から決まる値（同じ日は同じ天気）。
//   録画に weather があればその値（{condition, temp_c, rain_pct}）。
//   出口: weather（主。{condition, label, temp_c, rain_pct}）・condition（clear|cloudy|rain|snow）・label（晴れ など）・
//         temp_c・rain_pct（今日の降水確率 %）
import { registerBlock } from '../core/registry.js';

const LABEL = { clear: '晴れ', cloudy: 'くもり', rain: '雨', snow: '雪' };
function forDay(day) {
  let h = 2166136261;
  for (const ch of day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const r = (h >>> 0) / 4294967296;
  const rain = Math.round((r * 100) / 10) * 10;
  const condition = rain >= 60 ? 'rain' : rain >= 30 ? 'cloudy' : 'clear';
  const temp = Math.round(6 + ((h >>> 8) % 100) / 10);
  return { condition, temp_c: temp, rain_pct: rain };
}

registerBlock('input.weather', {
  primary: 'weather',
  create(api) {
    let lastDay = null;
    const load = () => {
      const d = new Date(api.wall());
      const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      if (day === lastDay) return;
      lastDay = day;
      const rep = api.replay?.('weather')?.samples?.[0];
      const w = rep ? { condition: rep.condition, temp_c: rep.temp_c, rain_pct: rep.rain_pct } : forDay(day);
      const out = { ...w, label: LABEL[w.condition] || w.condition };
      api.set('condition', out.condition); api.set('label', out.label); api.set('temp_c', out.temp_c); api.set('rain_pct', out.rain_pct);
      api.emit('weather', out);
    };
    load();
    return { update() { load(); }, actions: { run: () => { lastDay = null; load(); } } };
  },
});
