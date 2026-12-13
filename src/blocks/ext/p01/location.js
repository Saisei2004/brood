// p01 の位置まわりの処理系（この小アプリの時だけ使われる。own.js）。
//   input.location     録画の location（{t, x, y, acc}。街の座標 m）を再生。録画が無ければ駅前に立ったまま
//   input.heading      録画の heading（{t, deg}）。無ければ進んだ向き
//   proc.gps_clean     精度の門（max_accuracy_m）と飛び（max_speed_mps を超える移動）の除去。速さ・向きも出す
//   proc.distance_speed 歩いた距離。乗り物（5.5m/s 超が 20 秒続く）の間と飛びの間は数えない
//   proc.place_search  近くの「すみか」の手がかり（公園・神社＝みどり、川＝みず、駅前・店＝まち）と一番近い場所の名前
import { ownFor } from './own.js';
import { createCity } from '../../../render/map.js';

let CITY = null;
export function city() { return (CITY ||= createCity(7)); }

const START = { x: -150, y: 760 };   // 録画の無い時に立つ所（中央駅の北口）
const LAT0 = 35.6812, LON0 = 139.7671; // 街の (0,0) に当てる緯度経度（表示用の目安）
function sample(stream, t) {
  const s = stream?.samples; if (!s?.length) return null;
  if (t <= s[0].t) return s[0];
  if (t >= s.at(-1).t) return s.at(-1);
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= t) lo = m; else hi = m; }
  const A = s[lo], B = s[hi], a = (t - A.t) / (B.t - A.t || 1);
  // 飛び（大きな差）は補間しない
  if (Math.hypot(B.x - A.x, B.y - A.y) > 40) return A;
  return { ...A, t, x: A.x + (B.x - A.x) * a, y: A.y + (B.y - A.y) * a };
}

ownFor('input.location', {
  primary: 'location',
  create(api) {
    const rec = api.replay('location');
    let last = null;
    return {
      update(t) {
        const s = rec ? sample(rec, t) : { t, x: START.x, y: START.y, acc: 8 };
        if (!s) return;
        if (last && s.t === last.t && s.x === last.x) return;
        const loc = { x: s.x, y: s.y, acc: s.acc ?? 8, t_wall: api.wall(), lat: LAT0 - s.y / 111000, lon: LON0 + s.x / 91000 };
        api.set('location', loc);
        api.set('accuracy', loc.acc);
        last = s;
      },
    };
  },
});

ownFor('input.heading', {
  primary: 'deg',
  create(api) {
    const rec = api.replay('heading');
    return { update(t) { const s = rec ? sample(rec, t) : null; if (s && typeof s.deg === 'number') api.set('deg', s.deg); } };
  },
});

ownFor('proc.gps_clean', {
  primary: 'location',
  create(api) {
    let good = null, rejected = 0, jumpUntil = -1, course = null;
    const hist = [];   // 直近 3 秒の受け入れた位置（速さを測る）
    api.set('rejected', 0); api.set('ok', false); api.set('speed', 0);
    return {
      update(t) {
        const g = api.input();
        if (!g) return;
        const maxAcc = Number(api.get('max_accuracy_m') ?? 30), maxSpd = Number(api.get('max_speed_mps') ?? 12);
        const ok = g.acc <= maxAcc;
        api.set('accuracy', g.acc);
        api.set('ok', ok);
        const hour = new Date(g.t_wall).getHours();
        api.set('hour', hour);
        if (!ok) { api.set('location', good ? { ...good, stale: true } : null); return; }
        if (good) {
          const last = hist.at(-1);
          const dt = Math.max(0.03, (t - last.t) / 1000), d = Math.hypot(g.x - good.x, g.y - good.y);
          if (d > 25 && d / dt > maxSpd) {            // 飛び: 捨てる（20 秒続いたら受け入れる）
            if (jumpUntil < 0) { jumpUntil = t + 20000; rejected++; api.set('rejected', rejected); api.emit('jump', { d: Math.round(d) }); }
            api.set('jumping', true);
            if (t < jumpUntil) return;
            hist.length = 0;
          }
          jumpUntil = -1; api.set('jumping', false);
        }
        good = { x: g.x, y: g.y, acc: g.acc, lat: g.lat, lon: g.lon, t_wall: g.t_wall, hour };
        hist.push({ t, x: g.x, y: g.y });
        while (hist.length > 2 && t - hist[0].t > 3000) hist.shift();
        const a = hist[0], span = (t - a.t) / 1000;
        if (span >= 0.8) {
          // 3 秒の間に進んだ直線の距離（立ち止まった時の位置の揺れを速さにしない）
          const len = Math.hypot(g.x - a.x, g.y - a.y);
          api.set('speed', Math.round((len / span) * 100) / 100);
          if (Math.hypot(g.x - a.x, g.y - a.y) > 1.5) course = (Math.atan2(g.x - a.x, -(g.y - a.y)) * 180) / Math.PI;
        }
        if (course != null) api.set('course', course);
        api.set('location', good);
        api.set('x', good.x); api.set('y', good.y); api.set('t', g.t_wall);
      },
    };
  },
});

ownFor('proc.distance_speed', {
  primary: 'distance_m',
  create(api) {
    let prev = null, dist = 0, fastS = 0, walkS = 0, vehicle = false, vehS = 0, lastT = 0;
    api.set('distance_m', 0); api.set('vehicle', false); api.set('vehicle_s', 0);
    return {
      update(t) {
        const p = api.input();
        const dt = (t - lastT) / 1000; lastT = t;
        if (!p || p.stale) return;
        const spd = Number(api.runtime.ref(`${String(api.fromRefs()[0]).split('.')[0]}.speed`) ?? 0);
        // 乗り物: 5.5m/s を超える速さが 20 秒続いたら。歩く速さが 30 秒続いたら戻る
        if (spd > 5.5) { fastS += dt; walkS = 0; } else { walkS += dt; fastS = Math.max(0, fastS - dt); }
        if (!vehicle && fastS > 20) { vehicle = true; api.emit('vehicle_on', {}); }
        if (vehicle && walkS > 30) { vehicle = false; api.emit('vehicle_off', {}); }
        if (vehicle) { vehS += dt; api.set('vehicle_s', Math.round(vehS)); }
        api.set('vehicle', vehicle);
        api.set('speed_kmh', Math.round(spd * 36) / 10);
        // 立ち止まっている間の揺れを数えないよう、3m 動いたら足す（30m を超える一度の差は飛びとして捨てる）
        if (!prev) prev = { x: p.x, y: p.y };
        const d = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (d >= 3) {
          if (!vehicle && spd <= 5.5 && d < 30) dist += d;
          prev = { x: p.x, y: p.y };
        }
        api.set('distance_m', Math.round(dist * 10) / 10);
      },
    };
  },
});

// 近くのすみかの手がかり・みちしるべ。本物は MapKit の POI（MKPointOfInterestCategory）。模擬は街の名所と川から
//   categories: park（公園・神社）・water（川）・station（駅）・store（店・喫茶）。結果の行は {x, y, r, biome, name, kind, key}
const CAT = { park: ['park', 'shrine'], station: ['station'], store: ['shop', 'cafe'] };
ownFor('proc.place_search', {
  primary: 'results',
  create(api) {
    const C = city();
    const cats = api.raw('categories') || ['park', 'water', 'station', 'store'];
    const kinds = new Set(cats.flatMap((k) => CAT[k] || []));
    const areas = [];
    for (const p of C.places) {
      if (!kinds.has(p.kind)) continue;
      const b = p.kind === 'park' || p.kind === 'shrine' ? 'green' : 'town';
      areas.push({ x: p.x, y: p.y, r: b === 'green' ? 90 : 50, biome: b, name: p.name, kind: p.kind, key: `poi_${Math.round(p.x)}_${Math.round(p.y)}` });
    }
    const rv = C.river.points;
    if (cats.includes('water')) for (let i = 0; i < rv.length; i += 3) if (Math.abs(rv[i].x) < 1600) areas.push({ x: rv[i].x, y: rv[i].y, r: 40, biome: 'water', name: C.river.name, kind: 'river', key: `river_${i}` });
    let lastKey = '';
    return {
      update() {
        const p = api.input(0) ?? api.input();
        const loc = Array.isArray(p) ? p[0] : p;
        if (!loc || loc.x == null) return;
        const key = `${Math.round(loc.x / 25)}_${Math.round(loc.y / 25)}`;
        if (key === lastKey) return;
        lastKey = key;
        const max = Number(api.get('max_results') ?? 20);
        const near = areas.map((a) => ({ ...a, d: Math.hypot(a.x - loc.x, a.y - loc.y) })).filter((a) => a.d < 450).sort((a, b) => a.d - b.d).slice(0, max);
        api.set('results', near.map(({ x, y, r, biome, name, kind, key: k }) => ({ x, y, r, biome, name, kind, key: k })));
        const named = C.places.map((q) => ({ q, d: Math.hypot(q.x - loc.x, q.y - loc.y) })).sort((a, b) => a.d - b.d)[0];
        const riverD = Math.min(...rv.map((q) => Math.hypot(q.x - loc.x, q.y - loc.y)));
        api.set('place', riverD < 70 ? `${C.river.name}のそば` : named ? (named.d < 90 ? named.q.name : `${named.q.name}の近く`) : '');
      },
    };
  },
});
