// 録画のフィクスチャ（dodai-rec/1）を作る。node tools/make-fixtures.mjs
// 出力: fixtures/rec/<app>/<name>.json（PC の store/recordings/<app>/<name>/data.json と同じ形）
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSquatFixture } from '../src/sim/fixtures/squat.js';
import { fixtureToRec } from '../src/sim/recording.js';
import { makeP01 } from './fixtures/p01.mjs';
import './fixtures/p09.mjs';
import './fixtures/p07.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (app, name, rec) => {
  const f = join(root, 'fixtures', 'rec', app, `${name}.json`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(rec));
  console.log(`${f}  ${(JSON.stringify(rec).length / 1024).toFixed(0)}KB  ラベル ${rec.labels.length}`);
};
// 土台の秒読み（5 秒）に合わせて、スクワットは 10.5 秒から始める
const squat = generateSquatFixture({ seed: 7, squat_start: 10.5 });
out('pose_fitness', 'squat_side_30', fixtureToRec(squat, { app: 'pose_fitness', name: 'squat_side_30' }));
out('pose_fitness', 'squat_bad_form', fixtureToRec(generateSquatFixture({ seed: 11, squat_start: 10.5 }), { app: 'pose_fitness', name: 'squat_bad_form' }));
out('pose_fitness', 'walk_out', fixtureToRec(generateSquatFixture({ seed: 5, squat_start: 10.5, walk_out_at: 21 }), { app: 'pose_fitness', name: 'walk_out' }));
(await import('./fixtures/p03.mjs')).default(out, root);
(await import('./fixtures/p06.mjs')).default(out);
(await import('./fixtures/p08.mjs')).default(out);
(await import('./fixtures/p02.mjs')).default(out);
(await import('./fixtures/p10.mjs')).default();
(await import('./fixtures/p05.mjs')).default(out);
makeP01(out);
// 舞台が「無い録画」を取りに行かないための目録
const index = {};
for (const app of readdirSync(join(root, 'fixtures', 'rec'), { withFileTypes: true })) if (app.isDirectory()) index[app.name] = readdirSync(join(root, 'fixtures', 'rec', app.name)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
writeFileSync(join(root, 'fixtures', 'rec', 'index.json'), JSON.stringify(index, null, 1));
