// 入力: 位置（共有の実装。生成した小アプリが使う）。
//   動作 start で測り始め、stop で止める（mode: once は start で 1 回だけ）。測っている間だけ fix を出す。
//   模擬: 録画に location があればその値。無ければ、街（ui.map と同じ種 7）の道を、activity に合った速さで進む。
//     other（歩き）1.4 m/s・fitness（走る・自転車）4.5 m/s・automotive 11 m/s。道順は家の近くから街の名所へ。
//   出口: fix（主。{t, lat, lon, x, y, accuracy, speed}）・lat・lon・accuracy・speed（m/s）・tracking（真偽）
import { registerBlock } from '../core/registry.js';
import { createCity } from '../render/map.js';

export const ORIGIN = { lat: 35.6, lon: 139.6 };
const M_LAT = 110540, M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const toLatLon = (x, y) => ({ lat: ORIGIN.lat - y / M_LAT, lon: ORIGIN.lon + x / M_LON });
export const toXY = (lat, lon) => ({ x: (lon - ORIGIN.lon) * M_LON, y: (ORIGIN.lat - lat) * M_LAT });

let city = null;
const cityOf = () => (city ??= createCity(7));
const SPEED = { other: 1.4, fitness: 4.5, navigation: 1.4, automotive: 11 };

/** 街の道に沿った長い道のり（模擬で進む線） */
let PATH = null;
function simPath() {
  if (PATH) return PATH;
  const c = cityOf();
  const pl = c.places;
  const pts = [];
  const stops = [pl[0], pl[3] || pl[1], pl[6] || pl[2], pl[1] || pl[0]].filter(Boolean);
  for (let i = 0; i + 1 < stops.length; i++) {
    const seg = c.route(stops[i], stops[i + 1]);
    for (const p of seg) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 0.5) pts.push(p);
  }
  if (pts.length < 2) pts.push({ x: 0, y: 0 }, { x: 600, y: 0 });
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  PATH = { pts, cum, len: cum[cum.length - 1] };
  return PATH;
}
function pointAt(d) {
  const P = simPath();
  d = ((d % P.len) + P.len) % P.len;
  let i = 1;
  while (i < P.cum.length - 1 && P.cum[i] < d) i++;
  const a = P.pts[i - 1], b = P.pts[i], k = (d - P.cum[i - 1]) / Math.max(0.001, P.cum[i] - P.cum[i - 1]);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

registerBlock('input.location', {
  primary: 'fix',
  create(api) {
    const mode = api.raw('mode') || 'continuous';
    const speed = SPEED[api.raw('activity') || 'other'] ?? 1.4;
    const every = 1000;
    let tracking = false, travelled = 0, lastEmit = -Infinity, startT = 0;
    const put = () => { api.set('tracking', tracking); };
    const emit = (t) => {
      const rep = api.replay?.('location')?.samples;
      let fix;
      if (rep?.length) {
        const s = rep.filter((x) => x.t <= t).pop() || rep[0];
        const xy = s.x != null ? { x: s.x, y: s.y } : toXY(s.lat, s.lon);
        fix = { t, ...xy, lat: s.lat ?? toLatLon(xy.x, xy.y).lat, lon: s.lon ?? toLatLon(xy.x, xy.y).lon, accuracy: s.accuracy ?? 5, speed: s.speed ?? null };
      } else {
        const p = pointAt(travelled);
        fix = { t, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, ...toLatLon(p.x, p.y), accuracy: 5, speed: tracking ? speed : 0 };
      }
      api.set('lat', fix.lat); api.set('lon', fix.lon); api.set('accuracy', fix.accuracy); api.set('speed', fix.speed);
      api.emit('fix', fix);
    };
    const start = () => {
      if (mode === 'once') { emit(api.now()); return; }
      if (tracking) return;
      tracking = true; startT = api.now(); lastEmit = -Infinity; put(); emit(api.now());
    };
    const stop = () => { if (!tracking) return; tracking = false; put(); };
    put();
    api.set('speed', 0);
    return {
      update(t, dt) {
        if (!tracking) return;
        travelled += speed * (dt / 1000);
        if (t - lastEmit >= every) { lastEmit = t; emit(t); }
      },
      actions: { start, stop, run: start, toggle: () => (tracking ? stop() : start()), reset: () => { travelled = 0; } },
    };
  },
});
