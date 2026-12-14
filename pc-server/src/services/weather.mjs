// 外の機能 weather（天気）。Open-Meteo（鍵なし）。場所は小アプリが渡す緯度・経度。返すのは数字だけ
import { UserError, need } from '../util.mjs';

const CODE = { 0: '快晴', 1: '晴れ', 2: '晴れ時々くもり', 3: 'くもり', 45: '霧', 48: '霧', 51: '霧雨', 53: '霧雨', 55: '霧雨', 61: '小雨', 63: '雨', 65: '大雨', 71: '小雪', 73: '雪', 75: '大雪', 80: 'にわか雨', 81: 'にわか雨', 82: '激しいにわか雨', 95: '雷雨', 96: '雷雨', 99: '雷雨' };
export function createWeather(cfg, { fetchImpl = fetch } = {}) {
  return {
    ops: {
      forecast: async (app, a = {}) => {
        const lat = Number(a.lat), lon = Number(a.lon);
        need(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180, 'lat・lon は数字（緯度・経度）');
        const days = Math.min(Math.max(Number(a.days) || 3, 1), 7);
        const q = new URLSearchParams({ latitude: lat.toFixed(3), longitude: lon.toFixed(3), timezone: 'Asia/Tokyo', forecast_days: String(days),
          current: 'temperature_2m,weather_code,wind_speed_10m', hourly: 'temperature_2m,precipitation_probability,weather_code', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' });
        const r = await fetchImpl(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(10000) }).catch((e) => { throw new UserError(`天気につながりません: ${e.message}`, 502); });
        const d = await r.json().catch(() => ({}));
        need(r.ok, `天気が断りました: ${d.reason || r.status}`, 502);
        const label = (c) => CODE[c] ?? `コード ${c}`;
        return {
          now: d.current && { temp: d.current.temperature_2m, weather: label(d.current.weather_code), wind: d.current.wind_speed_10m },
          hourly: (d.hourly?.time || []).slice(0, 48).map((t, i) => ({ time: t, temp: d.hourly.temperature_2m[i], rain: d.hourly.precipitation_probability[i], weather: label(d.hourly.weather_code[i]) })),
          daily: (d.daily?.time || []).map((t, i) => ({ date: t, max: d.daily.temperature_2m_max[i], min: d.daily.temperature_2m_min[i], rain: d.daily.precipitation_probability_max[i], weather: label(d.daily.weather_code[i]) })),
          source: 'Open-Meteo',
        };
      },
    },
  };
}
