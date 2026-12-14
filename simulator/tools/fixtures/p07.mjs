// ペルソナ 07（なにこれ・visual_lens）の録画のフィクスチャ。tools/make-fixtures.mjs から読む（単独でも node tools/fixtures/p07.mjs で動く）。
// 作る物（fixtures/rec/visual_lens/）:
//   desk_tour.json       舞台用。机→本→看板→商品の箱→機材の備品ラベル（QR）を順に映す 4 分（指の操作なし）
//   desk_live.json       試験 T-DET-01。場面が 6 秒ごとに替わり、物を押しては戻る
//   sign_translate.json  試験 T-TRN-01。看板に向けて翻訳に切り替え、2 回撮る
//   mug_teach.json       試験 T-TEACH-01。固定カメラでマグカップを回しながら声で教える
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = 'visual_lens';
const started = '2026-12-13T07:40:00+09:00';

function writeRec(name, rec) {
  const f = join(root, 'fixtures', 'rec', APP, `${name}.json`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(rec));
  console.log(`${f}  ${(JSON.stringify(rec).length / 1024).toFixed(0)}KB  ラベル ${rec.labels.length}`);
}
const rec = (name, duration_ms, streams, labels = []) => ({ format: 'brood-rec/1', app: APP, name, started_at: started, duration_ms, streams, labels });
// 場面の切り替え表 [[秒, 場面], ...] から 0.5 秒ごとの camera の話題を作る（明るさは場面ごとに少し違う）
const LUX = { desk: 0.58, book: 0.62, sign: 0.47, package: 0.6, label: 0.56, mug_fixed: 0.55 };
function cameraStream(plan, dur, extra = () => ({})) {
  const samples = [];
  for (let t = 0; t <= dur; t += 500) {
    const scene = plan.filter(([s]) => s * 1000 <= t).at(-1)[1];
    samples.push({ t, scene, brightness: Math.round((LUX[scene] + 0.02 * Math.sin(t / 1300)) * 1000) / 1000, ...extra(t) });
  }
  return { kind: 'camera', samples };
}

// 舞台用
writeRec('desk_tour', rec('desk_tour', 240000, { camera: cameraStream([[0, 'desk'], [45, 'book'], [90, 'sign'], [135, 'package'], [180, 'label']], 240000) }));

// T-DET-01
writeRec('desk_live', rec('desk_live', 30000, {
  camera: cameraStream([[0, 'desk'], [6, 'book'], [12, 'sign'], [18, 'package'], [24, 'desk']], 30000),
  touch: { kind: 'touch', samples: [
    { t: 2500, act: 'pick', value: 'pothos' }, { t: 4300, act: 'again' }, { t: 4800, act: 'pick', value: 'mug' }, { t: 5700, act: 'again' },
    { t: 15000, act: 'shutter' }, { t: 17000, act: 'again' }, { t: 21000, act: 'pick', value: 'jan' }, { t: 23000, act: 'again' },
  ] },
}, [{ t: 0, kind: 'scene', value: 'desk' }, { t: 6000, kind: 'scene', value: 'book' }, { t: 12000, kind: 'scene', value: 'sign' }, { t: 18000, kind: 'scene', value: 'package' }, { t: 24000, kind: 'scene', value: 'desk' }]));

// T-TRN-01
writeRec('sign_translate', rec('sign_translate', 12000, {
  camera: cameraStream([[0, 'sign']], 12000),
  touch: { kind: 'touch', samples: [{ t: 1500, act: 'mode', value: 'translate' }, { t: 3000, act: 'shutter' }, { t: 6000, act: 'again' }, { t: 7500, act: 'shutter' }, { t: 10000, act: 'again' }] },
}, [{ t: 3000, kind: 'lines', value: 5 }]));

// T-TEACH-01: 柄の側を左右に振って見せ（0〜14 秒）、「おわり」。PC が取っ手の側を頼む → 回して見せる → 「おわり」→ 学習 → 「使ってみる」
const angleAt = (t) => {
  const s = t / 1000;
  if (s < 3) return 0;
  if (s < 15) return 330 + 55 * Math.sin((s - 3) * 0.6);
  if (s < 21) return 0;
  if (s < 33) return Math.min(300, (s - 21) * 30); // 0 → 300 度まで回す（取っ手の両側が映る）
  return 300;
};
writeRec('mug_teach', rec('mug_teach', 44000, {
  camera: cameraStream([[0, 'mug_fixed']], 44000, (t) => ({ angle: Math.round(((angleAt(t) % 360) + 360) % 360) })),
  speech: { kind: 'speech', samples: [{ t: 2000, text: 'これはうちのマグカップ' }, { t: 15000, text: 'おわり' }, { t: 33500, text: 'おわり' }, { t: 40500, text: '使ってみる' }] },
}, [{ t: 2000, kind: 'label', value: 'うちのマグカップ' }]));
