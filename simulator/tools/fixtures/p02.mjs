// ペルソナ p02（道帳 maps）の録画フィクスチャ。tools/make-fixtures.mjs から default(out) で呼ぶ。
// 単体でも node tools/fixtures/p02.mjs で動く。
//
// 話題 location 1Hz {t, x, y, acc}（街の種 7 の座標 m）。小アプリの input.location は「案内を始めた時」から再生する。
//   walk_home    中央駅の南口 → 自宅を、案内どおりに歩く（GPS の揺れ σ3m・精度 5〜8m）。家の前で 25 秒止まる
//                ラベル arrive = 家まで道のりで 10m の所に着いた時刻
//   wrong_turn   同じ出発で、案内と違う道（候補の 2 本目）へ曲がって家まで歩く
//                ラベル wrong_turn = 揺れの無い本当の位置が、案内の道から 30m 離れた時刻
//   noisy_wait   出発点に立ったまま 90 秒。ビルの谷間で精度 15〜25m、位置は精度の半分ほど揺れる（外れ・到着を出さない）
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapsWorld, cumulative, projectOn, pointAt } from '../../src/render/ext/p02.js';

export const START = { x: -166, y: 850 };   // src/blocks/ext/p02/blocks.js の START と同じ
export const HOME = { x: -297, y: 1181 };   // spec/apps/02-maps.yaml の seed（自宅）と同じ
const SPEED = 1.3;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r1 = (v) => Math.round(v * 10) / 10;

/** 道の点列を 1 秒ごとに歩いた本当の位置の列にする（最初に wait0 秒立つ・最後に wait1 秒止まる） */
function walkTruth(pts, { wait0 = 4, wait1 = 25 } = {}) {
  const cum = cumulative(pts), L = cum.at(-1), out = [];
  for (let s = 0; s < wait0; s++) out.push({ t: s, ...pts[0], along: 0 });
  const n = Math.ceil(L / SPEED);
  for (let i = 1; i <= n; i++) { const a = Math.min(L, i * SPEED); out.push({ t: wait0 + i, ...pointAt(pts, cum, a), along: a }); }
  for (let s = 1; s <= wait1; s++) out.push({ t: wait0 + n + s, ...pts.at(-1), along: L });
  return { samples: out, length: L };
}
/** GPS の揺れ（相関の強い AR(1)） */
function noisy(truth, { seed, sigma = 3, acc = () => 6 }) {
  const R = rng(seed);
  const g = () => { const u = Math.max(1e-9, R()), v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const K = 0.85, s0 = typeof sigma === 'function' ? sigma(0) : sigma; let ex = g() * s0 * 0.5, ey = g() * s0 * 0.5;
  return truth.map((p, i) => {
    const s = typeof sigma === 'function' ? sigma(i) : sigma, inov = s * Math.sqrt(1 - K * K);
    ex = K * ex + inov * g(); ey = K * ey + inov * g();
    return { t: p.t * 1000, x: r1(p.x + ex), y: r1(p.y + ey), acc: Math.round(acc(i, R)) };
  });
}
const rec = (name, samples, labels) => ({
  format: 'brood-rec/1', app: 'maps', name, started_at: new Date(2026, 11, 13, 7, 40).getTime(),
  duration_ms: samples.at(-1).t, device: { kind: 'sim', note: '街の種 7。座標は街の m' },
  streams: { location: { kind: 'location', samples } }, labels,
});

export function makeWalkHome() {
  const W = mapsWorld(7);
  const r = W.route(START, HOME, 'walk');
  const { samples, length } = walkTruth(r.points);
  const arrive = samples.find((s) => s.along >= length - 10);
  const loc = noisy(samples, { seed: 21, sigma: 3, acc: (i, R) => 5 + R() * 3 });
  return rec('walk_home', loc, [{ t: arrive.t * 1000, text: '家の前に着いた', kind: 'arrive' }]);
}

export function makeWrongTurn() {
  const W = mapsWorld(7);
  const now = new Date(2026, 11, 13, 7, 40).getTime();
  const plan = W.plan(START, HOME, 'walk', now);
  const guided = plan[0];
  // 案内の道から 30m 以上離れる候補（2 本目以降で最初の物）
  const gc = cumulative(guided.points);
  let alt = plan.slice(1).find((c) => c.points.some((p) => projectOn(guided.points, gc, p).off > 60));
  if (!alt) {
    // 別の候補が無い時（近い所は 1 本だけ）: 道の途中から横へ 1 区画それる寄り道を作る
    const mid = guided.points[Math.floor(guided.points.length / 2)], a = guided.points[0], b = guided.points.at(-1);
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    for (const k of [150, -150, 220, -220, 300, -300]) {
      const via = { x: mid.x + nx * k, y: mid.y + ny * k };
      const r1 = W.route(START, via), r2 = r1 && W.route(r1.points.at(-1), HOME);
      if (!r1 || !r2) continue;
      const pts = [...r1.points, ...r2.points.slice(1)];
      if (pts.some((p) => projectOn(guided.points, gc, p).off > 60)) { alt = { points: pts }; break; }
    }
  }
  const { samples, length } = walkTruth(alt.points);
  const off = samples.find((s) => projectOn(guided.points, gc, s).off > 30);
  const arrive = samples.find((s) => s.along >= length - 10);
  const loc = noisy(samples, { seed: 33, sigma: 3, acc: (i, R) => 5 + R() * 3 });
  return rec('wrong_turn', loc, [
    { t: off.t * 1000, text: '案内と違う道に入った', kind: 'wrong_turn' },
    { t: arrive.t * 1000, text: '家の前に着いた', kind: 'arrive' },
  ]);
}

export function makeNoisyWait() {
  const truth = Array.from({ length: 91 }, (_, t) => ({ t, ...START }));
  const accOf = (i) => 15 + 10 * Math.abs(Math.sin(i / 9));
  const loc = noisy(truth, { seed: 5, sigma: (i) => accOf(i) * 0.5, acc: (i) => accOf(i) });
  return rec('noisy_wait', loc, [{ t: 0, text: '立ったまま', kind: 'stand' }]);
}

export default function make(out) {
  out('maps', 'walk_home', makeWalkHome());
  out('maps', 'wrong_turn', makeWrongTurn());
  out('maps', 'noisy_wait', makeNoisyWait());
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  make((app, name, r) => {
    const f = join(root, 'fixtures', 'rec', app, `${name}.json`);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(r));
    console.log(`${f}  ${(JSON.stringify(r).length / 1024).toFixed(0)}KB  ${r.duration_ms / 1000}s  ラベル ${r.labels.map((l) => `${l.kind}@${l.t / 1000}`).join(' ')}`);
  });
}
