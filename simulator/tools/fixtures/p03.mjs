// ペルソナ p03（運動記録 activity）の録画フィクスチャと、履歴の見本パックを作る。
// tools/make-fixtures.mjs から make(out, root) で呼ぶ。単体でも node tools/fixtures/p03.mjs で動く。
//
// 録画 sample_run_5k（brood-rec/1）: 街の種 7 の早緑川の南岸の遊歩道から街の道を回る周回 5km を走る。
//   - 最初の 12 秒は立ったまま GPS の精度が 65m → 5m に良くなる（準備中 → 良好）
//   - 曲がり角の信号で 3 回止まり、最後に家の前で止まる（ラベル stop / go。喋ったラベルの代わり）
//   - GPS が一瞬 110m 飛ぶ点が 1 つ（精度は 9m と嘘をつく）、高架の下で精度 40m 前後の点が 4 つ
//   - 正解: ラベル course_m（走った道の長さ）・moving_s（動いていた秒数）
// 話題（streams）:
//   location  1Hz  {t, lat, lon, x, y, accuracy, speed, alt}   x・y は街の座標（m）、lat・lon は仮の原点から
//   pedometer 約 0.5Hz {t, cadence, steps}                      OS の更新は 2 秒ごと・4 秒の平均
//   activity  5Hz  {t, energy}                                 energy = 1 秒窓の加速度の分散（g²）
//   motion_activity 変化時 {t, kind}                            OS の移動の種類（数秒遅れる）
//   heart_rate 1Hz {t, bpm}
//   touch      手動ラップ 2 回 {t, act: 'lap'}（アクションボタンで区切った操作。1.5km と 3.6km の手前、走っている所）
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCity } from '../../src/render/map.js';

export const ORIGIN = { lat: 35.6, lon: 139.6 };
const M_LAT = 110540, M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const toLatLon = (x, y) => ({ lat: ORIGIN.lat - y / M_LAT, lon: ORIGIN.lon + x / M_LON });

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r1 = (v) => Math.round(v * 10) / 10, r6 = (v) => Math.round(v * 1e6) / 1e6, r2 = (v) => Math.round(v * 100) / 100;
const len = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); return s; };
function cut(pts, x0, x1) {
  // 線を x0 → x1 の向きで切り出す（端は補間）
  const at = (x) => { for (let i = 1; i < pts.length; i++) if (pts[i].x >= x) { const a = pts[i - 1], b = pts[i], t = (x - a.x) / (b.x - a.x); return { x, y: a.y + (b.y - a.y) * t }; } return pts.at(-1); };
  const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
  const mid = pts.filter((p) => p.x > lo && p.x < hi);
  const out = [at(lo), ...mid, at(hi)];
  return x0 <= x1 ? out : out.reverse();
}

/** 行き止まりの往復（道の途中を目標にした時の折り返し）を消す */
function despur(p) {
  let out = p.slice(), changed = true;
  while (changed) {
    changed = false;
    const q = [out[0]];
    for (let i = 1; i < out.length - 1; i++) {
      const a = q[q.length - 1], b = out[i], c = out[i + 1];
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 0.5) { changed = true; continue; }
      if (lv > 0.5 && (ux * vx + uy * vy) / (lu * lv) < -0.95) { changed = true; continue; }
      q.push(b);
    }
    q.push(out.at(-1)); out = q;
  }
  return out;
}

/** 川沿いと街の道の周回（南岸の遊歩道を東へ → 道を南へ → 西へ → 出発点へ）。長さが target に一番近い東の端を探す。
 *  曲がり角（index）を返し、信号はそこに置く */
export function riverCourse(city, target = 5000, { xs = -700, dy = 420 } = {}) {
  const south = city.streets.filter((s) => s.cls === 'path')[1].points;
  const build = (xe) => {
    const a = cut(south, xs, xe);
    const A = a.at(-1), S = a[0];
    const b = city.route(A, { x: xe, y: A.y + dy });
    const c = city.route(b.at(-1), { x: xs, y: S.y + dy });
    const d = city.route(c.at(-1), S);
    const corners = [a.at(-1), b.at(-1), c.at(-1)];
    return { pts: despur([...a, ...b, ...c, ...d]), corners };
  };
  let best = null;
  for (let xe = xs + 600; xe < xs + 2600; xe += 10) { const L = len(build(xe).pts); if (!best || Math.abs(L - target) < Math.abs(best[1] - target)) best = [xe, L]; }
  const { pts: course, corners } = build(best[0]);
  const cum = [0]; for (let i = 1; i < course.length; i++) cum.push(cum[i - 1] + Math.hypot(course[i].x - course[i - 1].x, course[i].y - course[i - 1].y));
  // 信号: 3 つの曲がり角（角に一番近い道の上の点。順に後ろへ探す）
  const lights = [];
  let from = 0;
  for (const k of corners) {
    let bi = from, bd = Infinity;
    for (let i = from; i < course.length; i++) { const d = Math.hypot(course[i].x - k.x, course[i].y - k.y); if (d < bd) { bd = d; bi = i; } }
    lights.push(cum[bi] - 5); from = bi + 1;
  }
  return { pts: course, cum, length: cum.at(-1), lights };
}

function posAt(course, s) {
  const { pts, cum } = course;
  s = Math.max(0, Math.min(cum.at(-1), s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * t, y: pts[lo].y + (pts[hi].y - pts[lo].y) * t };
}

/** 走りの筋書き（10Hz の真値）: 位置 s、速さ v、走っているか */
function script(course, { seed = 3, startAt = 12, waits = [38, 24, 45], endWait = 20 } = {}) {
  const R = rng(seed);
  const lights = course.lights;
  const L = course.length;
  const DT = 0.1, ACC = 2.0;
  // 1km ごとの基準ペース（秒/km）。3km 目が一番速い
  const paceKm = [338, 334, 322, 331, 336, 330];
  const out = [];
  const labels = [];
  let t = 0, s = 0, v = 0, phase = 'idle', waitLeft = 0, li = 0, wob = 0;
  const target = () => 1000 / paceKm[Math.min(5, Math.floor(s / 1000))] * (1 + 0.025 * Math.sin(t / 37) + wob);
  while (true) {
    wob = 0.97 * wob + 0.03 * (R() - 0.5) * 0.06;
    if (phase === 'idle') { if (t >= startAt) { phase = 'run'; labels.push({ t: Math.round(t * 1000), text: '走った', kind: 'go' }); } }
    else if (phase === 'run') {
      const nextStop = li < lights.length ? lights[li] : L;
      const brake = (v * v) / (2 * ACC);
      if (nextStop - s <= brake + 0.05) {
        // 止まる所まで減速
        v = Math.max(0, v - ACC * DT);
        if (v === 0 || s >= nextStop) {
          v = 0; s = Math.min(s, nextStop);
          labels.push({ t: Math.round(t * 1000), text: '止まった', kind: 'stop' });
          if (li < lights.length) { phase = 'wait'; waitLeft = waits[li]; li++; } else { phase = 'end'; waitLeft = endWait; }
        }
      } else v = Math.min(target(), v + ACC * DT);
    } else if (phase === 'wait') {
      waitLeft -= DT;
      if (waitLeft <= 0) { phase = 'run'; labels.push({ t: Math.round(t * 1000), text: '走った', kind: 'go' }); }
    } else if (phase === 'end') { waitLeft -= DT; if (waitLeft <= 0) break; }
    s += v * DT;
    out.push({ t, s, v, running: phase === 'run' });
    t = Math.round((t + DT) * 10) / 10;
  }
  return { samples: out, labels, duration: t };
}

export function makeRun({ seed = 3, name = 'sample_run_5k' } = {}) {
  const city = createCity(7);
  const course = riverCourse(city, 5000);
  const sc = script(course, { seed });
  const R = rng(seed * 31 + 7);
  const gauss = () => { const u = Math.max(1e-9, R()), v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const byT = (t) => sc.samples[Math.min(sc.samples.length - 1, Math.round(t * 10))];
  // 位置: 1Hz。誤差は相関の強い揺れ（AR(1) k=0.95、σ 2.5m）
  const K = 0.95, SIG = 2.5, inov = SIG * Math.sqrt(1 - K * K);
  let ex = gauss() * SIG, ey = gauss() * SIG;
  const loc = [];
  const glitchT = Math.round(sc.samples.find((x) => x.s > 2300).t);
  const bridgeLight = course.lights[1];
  const dur = sc.duration;
  for (let t = 0; t <= dur; t += 1) {
    const g = byT(t);
    const p = posAt(course, g.s);
    ex = K * ex + inov * gauss(); ey = K * ey + inov * gauss();
    // 最初の 12 秒は精度が良くなっていく（衛星を捕まえる）
    let acc = t < 2 ? 65 : t < 4 ? 38 : t < 6 ? 18 : t < 8 ? 9 : 4.5 + R() * 1.5;
    let bias = t < 8 ? acc * 0.6 : 0;
    let x = p.x + ex + bias * 0.7, y = p.y + ey - bias * 0.5;
    // 橋の下（いちょう通りの交差の手前）: 精度 40m 前後でずれる
    const dS = g.s - bridgeLight;
    if (dS > -60 && dS < -45) { acc = 36 + R() * 10; x += 22; y += 14; }
    // 一瞬の飛び（精度は良いと嘘をつく）
    if (t === glitchT) { x += 85; y += 70; acc = 9; }
    const ll = toLatLon(x, y);
    loc.push({ t: t * 1000, lat: r6(ll.lat), lon: r6(ll.lon), x: r1(x), y: r1(y), accuracy: r1(acc), speed: r2(Math.max(0, g.v + gauss() * 0.15)), alt: r1(9 + 2.5 * Math.sin(g.s / 700) + gauss() * 1.2) });
  }
  // 歩数: 2 秒ごと、直前 4 秒の平均ピッチ
  const ped = [];
  let steps = 0;
  for (let t = 0; t <= dur; t += 2) {
    let run = 0; for (let k = 0; k < 40; k++) if (byT(Math.max(0, t - k * 0.1)).running && byT(Math.max(0, t - k * 0.1)).v > 0.5) run++;
    const cad = Math.round((run / 40) * (168 + gauss() * 2));
    steps += Math.round(cad / 30);
    ped.push({ t: t * 1000, cadence: cad, steps });
  }
  // 動きの強さ: 5Hz、1 秒窓の加速度の分散
  const act = [];
  let kind = 'stationary', kindSince = 0;
  const kinds = [{ t: 0, kind }];
  for (let t = 0; t <= dur; t = Math.round((t + 0.2) * 10) / 10) {
    let run = 0; for (let k = 0; k < 10; k++) { const g = byT(Math.max(0, t - k * 0.1)); if (g.v > 0.3) run++; }
    const energy = 0.012 + (run / 10) * 1.15 * (1 + gauss() * 0.06) + Math.abs(gauss()) * 0.006;
    const want = run >= 8 ? 'running' : run === 0 ? 'stationary' : kind;
    if (want !== kind) { if (t - kindSince > 4) { kind = want; kindSince = t; kinds.push({ t: Math.round(t * 1000), kind }); } } else kindSince = t;
    act.push({ t: Math.round(t * 1000), energy: Math.round(energy * 1000) / 1000 });
  }
  // 心拍
  const hr = [];
  let bpm = 92;
  for (let t = 0; t <= dur; t += 1) {
    const g = byT(t);
    const goal = g.v > 1 ? 138 + g.v * 4 + Math.min(12, t / 150) : 112;
    bpm += (goal - bpm) * (g.v > 1 ? 0.02 : 0.035);
    hr.push({ t: t * 1000, bpm: Math.round(bpm + gauss() * 1.2) });
  }
  // 手動ラップ（物理ボタン）: 走っている最中の 2 か所
  const touch = [1500, 3600].map((m) => ({ t: Math.round(sc.samples.find((x) => x.s >= m && x.running).t) * 1000, act: 'lap' }));
  // 正解のラベル
  const labels = [...sc.labels];
  for (const k of touch) labels.push({ t: k.t, text: 'ラップを押した', kind: 'lap' });
  let moving = 0, from = null;
  for (const l of labels) { if (l.kind === 'go') from = l.t; else if (l.kind === 'stop' && from != null) { moving += l.t - from; from = null; } }
  labels.push({ t: Math.round(dur * 1000), text: `道の長さ ${course.length.toFixed(1)}m`, kind: 'course_m', value: Math.round(course.length * 10) / 10 });
  labels.push({ t: Math.round(dur * 1000), text: `動いていた ${(moving / 1000).toFixed(1)}秒`, kind: 'moving_s', value: moving / 1000 });
  labels.push({ t: glitchT * 1000, text: 'GPS が飛んだ', kind: 'gps_jump' });
  labels.sort((a, b) => a.t - b.t);
  return {
    format: 'brood-rec/1', app: 'activity', name, started_at: '2026-12-13T07:40:00+09:00',
    duration_ms: Math.round(dur * 1000),
    device: { model: 'iPhone（模擬）', carry: 'armband', city_seed: 7, origin: ORIGIN },
    streams: {
      location: { kind: 'location', samples: loc },
      pedometer: { kind: 'pedometer', samples: ped },
      activity: { kind: 'activity', samples: act },
      heart_rate: { kind: 'heart_rate', samples: hr },
      motion_activity: { kind: 'motion_activity', samples: kinds },
      touch: { kind: 'touch', samples: touch },
    },
    labels,
  };
}

/** 履歴の見本（過去 6 週のランとウォーク）。経路は街の道を city.route でつないだ物 */
export function makeHistory() {
  const city = createCity(7);
  const R = rng(99), Rs = rng(1203);   // Rs は系列の揺れだけ（R の並びを変えないため）
  const course = riverCourse(city, 5000);
  const day = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
  // 12 月 13 日（日）が今日。日付・時刻・種目・距離・ペース（秒/km）
  const plan = [
    [-36, 6, 50, 'run', 5.1, 349], [-33, 19, 10, 'walk', 3.2, 690], [-31, 7, 5, 'run', 6.0, 344], [-29, 7, 0, 'run', 5.0, 341],
    [-26, 18, 40, 'run', 4.2, 352], [-24, 7, 10, 'run', 8.1, 355], [-22, 6, 45, 'run', 5.0, 338], [-19, 12, 20, 'walk', 4.0, 702],
    [-17, 7, 0, 'run', 5.3, 339], [-15, 7, 20, 'run', 10.0, 351], [-12, 6, 55, 'run', 5.0, 336], [-10, 19, 0, 'run', 3.6, 330],
    [-8, 7, 15, 'run', 7.2, 343], [-5, 6, 50, 'run', 5.0, 334], [-4, 18, 30, 'walk', 2.6, 715], [-2, 7, 5, 'run', 6.1, 337],
  ];
  const rows = [];
  for (const [d, h, m, sport, km, pace] of plan) {
    const t0 = day(13 + d, h, m);
    const dist = km * 1000;
    // 経路: 川沿いのコースを距離に合わせて切る（長い日は往復を足す）
    const pts = [];
    for (let s = 0; s <= dist; s += 60) pts.push(posAt(course, s % course.length));
    const route = pts.map((p) => [Math.round(p.x), Math.round(p.y)]);
    const splits = [];
    for (let k = 0; k < Math.ceil(km - 1e-6); k++) { const part = Math.min(1, km - k); splits.push(Math.round((pace + (R() - 0.5) * 18) * part)); }
    const moving = splits.reduce((a, b) => a + b, 0);
    const best1k = Math.min(...splits.filter((_, i) => i < Math.floor(km)));
    // グラフ用の系列（50m ごと）: [距離, 移動秒, 標高, 心拍]。ペースは区間の値から、標高は録画と同じ川沿いの起伏
    const series = [];
    let mv = 0, hr0 = sport === 'run' ? 118 : 92;
    for (let s = 0; s <= dist; s += 50) {
      if (s > 0) { const k = Math.min(splits.length - 1, Math.floor((s - 1) / 1000)); const part = Math.min(1, km - k); mv += (splits[k] / part) * 0.05 * (1 + (Rs() - 0.5) * 0.06); }
      hr0 += ((sport === 'run' ? 150 : 106) + 4 * Math.sin(s / 700) - hr0) * 0.08;
      series.push([s, Math.round(mv), r1(9 + 2.5 * Math.sin((s % course.length) / 700) + (Rs() - 0.5) * 0.6), Math.round(hr0 + (Rs() - 0.5) * 2)]);
    }
    const w = new Date(t0).getDay(), tod = h < 10 ? '朝' : h < 15 ? '昼' : h < 18 ? '夕方' : '夜';
    rows.push({
      sport, title: `${'日月火水木金土'[w]}曜日の${tod}の${{ run: 'ラン', walk: 'ウォーク', ride: 'ライド' }[sport]}`,
      started_at: t0, distance_m: dist, moving_s: moving, elapsed_s: moving + Math.round(R() * 120),
      ascent_m: Math.round(km * 3 + R() * 6), avg_hr: sport === 'run' ? Math.round(146 + R() * 8) : Math.round(104 + R() * 8),
      kcal: Math.round(km * (sport === 'run' ? 62 : 48)), route, splits, series,
      best: sport === 'run' ? { '1k': best1k, ...(km >= 5 ? { '5k': Math.round(pace * 5 + (R() - 0.5) * 20) } : {}) } : {},
    });
  }
  return { about: '運動記録の履歴の見本（tools/fixtures/p03.mjs が作る）', tables: { activities: rows } };
}

export default function make(out, root) {
  out('activity', 'sample_run_5k', makeRun());
  const f = join(root, 'shared', 'run', 'demo_history_v1.json');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(makeHistory()));
  console.log(`${f}  履歴の見本`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  make((app, name, rec) => {
    const f = join(root, 'fixtures', 'rec', app, `${name}.json`);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(rec));
    console.log(`${f}  ${(JSON.stringify(rec).length / 1024).toFixed(0)}KB  ラベル ${rec.labels.length}`);
  }, root);
}
