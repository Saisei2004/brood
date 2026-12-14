// ペルソナ 09（食事記録）の録画のフィクスチャ（brood-rec/1）。tools/make-fixtures.mjs から読まれる。
// 話題 camera: 食卓の場面（scene）と明るさ。話題 touch: 操作（start / shutter / save）。t はアプリを開いてからの ms。
// ラベル: 撮った食卓の料理（kind: dish, value: 食品コード）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENES } from '../../src/blocks/ext/p09/food.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
function write(name, rec) {
  const f = join(root, 'fixtures', 'rec', 'meal_log', `${name}.json`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(rec));
  console.log(`${f}  ${(JSON.stringify(rec).length / 1024).toFixed(1)}KB  ラベル ${rec.labels.length}`);
}
function rec(name, shots, gap) {
  const camera = [], touch = [], labels = [];
  shots.forEach((scene, k) => {
    const T = k * gap;
    camera.push({ t: T, brightness: 0.62, scene });
    if (k > 0) touch.push({ t: T + 200, target: 'start' });
    touch.push({ t: T + 1500, target: 'shutter' });
    touch.push({ t: T + gap - 1000, target: 'save' });
    for (const d of SCENES[scene].dishes) labels.push({ t: T + 1500, text: d.food, kind: 'dish', value: d.food });
  });
  return { format: 'brood-rec/1', app: 'meal_log', name, started_at: '2026-12-13T12:20:00+09:00', duration_ms: shots.length * gap, streams: { camera: { kind: 'camera', samples: camera }, touch: { kind: 'touch', samples: touch } }, labels };
}
write('lunch_karaage', rec('lunch_karaage', ['karaage'], 7000));
write('frequent_30', rec('frequent_30', Array.from({ length: 30 }, (_, k) => (k % 3 === 1 ? 'karaage' : 'asa')), 6000));
