// p01 位置ゲームの録画のフィクスチャ（dodai-rec/1）。tools/make-fixtures.mjs から呼ぶ。
//   walk_morning     駅の中（GPS が弱い）→ 外へ → 歩く → ノラリのそばで立ち止まる（捕まえる）→ 公園へ歩く
//   walk_gps_jump    歩いている途中で位置が 120m 飛ぶ（6 秒）。ラベル「今GPS飛んだ」
//   bus_ride         歩く → バス（9m/s・2 分）→ 歩く。ラベル「バスに乗った」「降りた」
// 位置は街（src/render/map.js の createCity(7)）の座標 m。出現の位置は定義の scripts.spawn をそのまま動かして求め、
// 立ち止まる所を「ノラリが 30m 以内に出ている所」に合わせる（模擬の時計 2026-12-13 7:40 から）。
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as yaml from 'js-yaml';
import { createCity } from '../../src/render/map.js';

const here = dirname(fileURLToPath(import.meta.url));
const DEF = yaml.load(readFileSync(join(here, '..', '..', '..', 'spec', 'apps', '01-location_game.yaml'), 'utf8'));
const T0 = new Date(2026, 11, 13, 7, 40, 0).getTime();   // 舞台の模擬の時計（src/stage/main.js の demoClock）

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function spawnFn() {
  const ctx = vm.createContext({});
  vm.runInContext(DEF.scripts.spawn, ctx);
  return (input) => { ctx.__in = input; return vm.runInContext('run(__in)', ctx); };
}
function areas(C) {
  const out = [];
  for (const p of C.places) {
    const b = p.kind === 'park' || p.kind === 'shrine' ? 'green' : p.kind === 'station' || p.kind === 'shop' || p.kind === 'cafe' ? 'town' : null;
    if (b) out.push({ x: p.x, y: p.y, r: b === 'green' ? 90 : 50, biome: b });
  }
  const rv = C.river.points;
  for (let i = 0; i < rv.length; i += 3) if (Math.abs(rv[i].x) < 1600) out.push({ x: rv[i].x, y: rv[i].y, r: 40, biome: 'water' });
  return out;
}
const near = (A, p) => A.map((a) => ({ ...a, d: Math.hypot(a.x - p.x, a.y - p.y) })).filter((a) => a.d < 450).sort((a, b) => a.d - b.d).slice(0, 12).map(({ x, y, r, biome }) => ({ x, y, r, biome }));

/** 点の列（{x,y,t 秒}）→ 1 秒ごとの location と heading の標本 */
function toStreams(pts, { accAt = () => 6 } = {}) {
  const loc = [], hd = [];
  let deg = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[Math.min(pts.length - 1, i + 3)], o = pts[Math.max(0, i - 3)];
    if (Math.hypot(q.x - o.x, q.y - o.y) > 2) {
      const want = (Math.atan2(q.x - o.x, -(q.y - o.y)) * 180) / Math.PI;
      let dd = ((want - deg + 540) % 360) - 180; deg += dd * 0.35;
    }
    const t = Math.round(p.t * 1000);
    loc.push({ t, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, acc: accAt(p.t) });
    hd.push({ t, deg: Math.round(((deg % 360) + 360) % 360) });
  }
  return { location: { kind: 'location', samples: loc }, heading: { kind: 'heading', samples: hd } };
}
/** 経路の点（m）を 1 秒ごとに速さ v で歩いた点に。ふらつき（GPS の誤差）を足す */
function walkAlong(route, { v = 1.3, t0 = 0, noise = 2.2, seed = 1 } = {}) {
  const r = rng(seed), out = [];
  let seg = 0, along = 0, t = t0, ox = 0, oy = 0;
  const L = route.slice(1).map((p, i) => Math.hypot(p.x - route[i].x, p.y - route[i].y));
  for (;;) {
    while (seg < L.length && along > L[seg]) { along -= L[seg]; seg++; }
    if (seg >= L.length) break;
    const a = route[seg], b = route[seg + 1], k = along / L[seg];
    ox = ox * 0.85 + (r() - 0.5) * noise; oy = oy * 0.85 + (r() - 0.5) * noise;
    out.push({ x: a.x + (b.x - a.x) * k + ox, y: a.y + (b.y - a.y) * k + oy, t });
    along += v; t += 1;
  }
  return out;
}
function stand(at, t0, secs, seed = 3) {
  const r = rng(seed), out = [];
  for (let i = 0; i < secs; i++) out.push({ x: at.x + (r() - 0.5) * 1.6, y: at.y + (r() - 0.5) * 1.6, t: t0 + i });
  return out;
}
const len = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
function rec(app, name, streams, labels, durS, note) {
  return { format: 'dodai-rec/1', app, name, started_at: new Date(T0).toISOString(), duration_ms: Math.round(durS * 1000), note, streams, labels };
}

export function makeP01(out) {
  const C = createCity(7);
  const A = areas(C);
  const spawn = spawnFn();
  const station = C.places.find((p) => p.name === '中央駅');
  const park = C.places.find((p) => p.name === '弥生町中央公園');

  // ---- walk_morning
  {
    const start = { x: station.x - 18, y: station.y - 40 };
    const inside = stand(start, 0, 14, 9);                     // 駅の中: 14 秒（精度 80m）
    const route = C.route(start, park);
    const walk = walkAlong(route, { t0: 14, seed: 5 });
    // 40〜120 秒の間で、ノラリが 30m 以内に出ている所を探す
    let stopI = -1, target = null;
    for (let i = 30; i < walk.length && walk[i].t < 120; i++) {
      const p = walk[i];
      const res = spawn({ pos: { x: p.x, y: p.y, t_wall: T0 + p.t * 1000, hour: 7 }, near: near(A, p) });
      const c = res.visible.find((v) => v.d < 26 && v.rarity === 1);
      if (c) { stopI = i; target = c; break; }
    }
    if (stopI < 0) stopI = 60;
    const stopAt = walk[stopI];
    const pause = stand(stopAt, stopAt.t + 1, 150, 11);        // 立ち止まって捕まえる（2 分半）
    const rest = walkAlong(fromPoint(route, stopAt), { t0: stopAt.t + 151, seed: 7 }).slice(0, 220);
    const pts = [...inside, ...walk.slice(0, stopI + 1), ...pause, ...rest];
    const streams = toStreams(pts, { accAt: (t) => (t < 14 ? 80 : t < 17 ? 30 : 6) });
    const labels = [{ t: 15000, text: '外に出た', kind: 'note' }, { t: Math.round(stopAt.t * 1000), text: '止まった', kind: 'note', value: target?.no ?? null }];
    out('location_game', 'walk_morning', rec('location_game', 'walk_morning', streams, labels, pts.at(-1).t + 1, `中央駅→弥生町中央公園。${Math.round(stopAt.t)}秒で No.${target?.no} のそばに止まる`));
  }

  // ---- walk_gps_jump
  {
    const a = C.places.find((p) => p.name === '弥生町中央公園'), b = C.places.find((p) => p.name === '早緑川緑地');
    const route = C.route({ x: a.x + 40, y: a.y + 60 }, b);
    const pts = walkAlong(route, { seed: 21 });
    const jumpAt = Math.floor(pts.length / 2);
    for (let i = jumpAt; i < jumpAt + 6 && i < pts.length; i++) pts[i] = { ...pts[i], x: pts[i].x + 120, y: pts[i].y - 40 };
    const truth = len(walkAlong(route, { seed: 21, noise: 0 }));
    out('location_game', 'walk_gps_jump', rec('location_game', 'walk_gps_jump', toStreams(pts), [{ t: jumpAt * 1000, text: '今GPS飛んだ', kind: 'gps_jump' }], pts.at(-1).t + 1, `真の距離 ${Math.round(truth)}m`));
  }

  // ---- bus_ride
  {
    const s = C.places.find((p) => p.name === '中央駅'), e = C.places.find((p) => p.name === '弥生町駅');
    const route = C.route({ x: s.x, y: s.y - 30 }, e);
    const w1 = walkAlong(route, { v: 1.3, seed: 31 }).slice(0, 110);
    const bus = walkAlong(fromPoint(route, w1.at(-1)), { v: 9, t0: 110, seed: 32, noise: 3 }).slice(0, 120);
    const w2 = walkAlong(fromPoint(route, bus.at(-1)), { v: 1.3, t0: 230, seed: 33 }).slice(0, 60);
    const pts = [...w1, ...bus, ...w2];
    out('location_game', 'bus_ride', rec('location_game', 'bus_ride', toStreams(pts), [{ t: 110000, text: 'バスに乗った', kind: 'vehicle_on' }, { t: 230000, text: '降りた', kind: 'vehicle_off' }], pts.at(-1).t + 1, `歩く ${Math.round(len(w1) + len(w2))}m・バス ${Math.round(len(bus))}m`));
  }
}
function fromPoint(route, p) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i], b = route[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
    const d = Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y);
    if (d < bd) { bd = d; bi = i; }
  }
  return [{ x: p.x, y: p.y }, ...route.slice(bi + 1)];
}
