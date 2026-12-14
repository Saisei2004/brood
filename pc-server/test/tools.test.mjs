import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { callTool, makeTools } from '../src/tools.mjs';
import { Recordings } from '../src/recordings.mjs';
import { writeMcap, readMcap } from '../src/mcap.mjs';
import { tempConfig } from './helpers.mjs';

let env, tools;
const call = async (name, args) => {
  const t = tools.find(x => x.name === name);
  assert.ok(t, `道具 ${name} が無い`);
  const r = await callTool(t, args);
  let body; try { body = JSON.parse(r.content[0].text); } catch { body = r.content[0].text; }
  return { isError: !!r.isError, body };
};
const sha = b => createHash('sha256').update(b).digest('hex');
const journal = () => readFileSync(path.join(env.cfg.specDir, 'examples', '06-journal.yaml'), 'utf8');

before(() => { env = tempConfig(); tools = makeTools(env.cfg); });
after(() => env.cleanup());

test('道具の名前がそろっていて、説明に入力の例がある', () => {
  const names = tools.map(t => t.name);
  for (const n of ['apps_list', 'app_get', 'app_put', 'app_validate', 'app_diff', 'app_rollback', 'blocks_search', 'recordings_list',
    'recording_get', 'test_run', 'deploy', 'model_train', 'model_status', 'request_capture']) assert.ok(names.includes(n), n);
  for (const t of tools) assert.match(t.description, /例/, `${t.name} の説明に例が無い`);
});

test('apps_list: 最初は空', async () => {
  const r = await call('apps_list', {});
  assert.deepEqual(r.body.apps, []);
});

test('app_put → app_get → 衝突 → 更新 → app_diff → app_rollback', async () => {
  let r = await call('app_put', { yaml: journal(), note: '初版' });
  assert.equal(r.isError, false, JSON.stringify(r.body));
  assert.equal(r.body.version, 1);
  r = await call('app_get', { id: 'journal' });
  assert.equal(r.body.version, 1);
  assert.match(r.body.yaml, /version: 1\b/);         // meta.version は保存の版に合わせて書き換わる
  assert.match(r.body.yaml, /^# 06 ジャーナル/);      // コメントは残る

  // base_version なしの上書きは断る
  r = await call('app_put', { yaml: journal() });
  assert.equal(r.isError, true); assert.match(r.body, /base_version/);
  // 古い版を元にした上書きも断る
  const v2 = journal().replace('name: ひび帳', 'name: ひび帳2');
  r = await call('app_put', { yaml: v2, base_version: 1, note: '名前' });
  assert.equal(r.body.version, 2);
  r = await call('app_put', { yaml: v2, base_version: 1 });
  assert.equal(r.isError, true); assert.match(r.body, /衝突/);

  r = await call('app_diff', { id: 'journal' });
  assert.deepEqual(r.body.summary.meta.changed.sort(), ['name', 'version']);
  assert.match(r.body.diff, /^-  name: ひび帳$/m); assert.match(r.body.diff, /^\+  name: ひび帳2$/m);
  // 保存前の案との差
  r = await call('app_diff', { id: 'journal', yaml: v2.replace('icon: book.closed.fill', 'icon: book.fill') });
  assert.ok(r.body.summary.meta.changed.includes('icon'));

  r = await call('app_rollback', { id: 'journal', to_version: 1 });
  assert.equal(r.body.version, 3);
  r = await call('app_get', { id: 'journal' });
  assert.match(r.body.yaml, /name: ひび帳\n/);
  assert.equal(r.body.history.length, 3);
  r = await call('apps_list', {});
  assert.equal(r.body.apps[0].latest, 3);
});

test('app_put: 検査に落ちたら保存しない', async () => {
  const bad = journal().replace('accent: brown', 'accent: "#ff0000"').replace('id: journal', 'id: badjournal');
  const r = await call('app_put', { yaml: bad });
  assert.equal(r.isError, true);
  assert.equal(r.body.saved, false);
  assert.ok(r.body.errors.some(e => /accent/.test(e)), JSON.stringify(r.body.errors));
  assert.equal((await call('app_get', { id: 'badjournal' })).isError, true);
  const r2 = await call('app_put', { yaml: 'spec: [unclosed' });
  assert.equal(r2.isError, true);
});

test('app_validate: 本文でも保存済みでも検査できる', async () => {
  let r = await call('app_validate', { yaml: journal() });
  assert.equal(r.body.ok, true); assert.match(r.body.size, /KB/);
  r = await call('app_validate', { id: 'journal', version: 1 });
  assert.equal(r.body.ok, true);
  r = await call('app_validate', { yaml: journal().replace(/^screens:[\s\S]*$/m, '') });
  assert.equal(r.body.ok, false);
  assert.equal((await call('app_validate', {})).isError, true);
});

test('deploy: 配置して版が記録される', async () => {
  let r = await call('deploy', { id: 'journal', version: 2 });
  assert.equal(r.body.version, 2); assert.equal(r.body.url, '/v1/apps/journal');
  r = await call('apps_list', {});
  assert.equal(r.body.apps[0].deployed, 2);
  assert.equal((await call('deploy', { id: 'nothing' })).isError, true);
});

test('blocks_search: 言葉・部品名・区分で探せる', async () => {
  let r = await call('blocks_search', { query: '骨格' });
  assert.ok(r.body.blocks.some(b => b.name === 'input.pose'), JSON.stringify(r.body));
  r = await call('blocks_search', { query: 'proc.rep_counter' });
  assert.equal(r.body.count, 1); assert.ok(r.body.blocks[0].cfg);
  r = await call('blocks_search', { category: 'recipe', limit: 50 });
  assert.ok(r.body.blocks.every(b => b.name.startsWith('recipe.')));
  assert.ok(r.body.count >= 8);
  r = await call('blocks_search', { query: 'ありえない言葉xyz' });
  assert.equal(r.body.count, 0); assert.ok(r.body.hint);
});

test('recordings_list・recording_get: 間引いた時系列と代表フレーム', async () => {
  const recs = new Recordings(env.cfg);
  const msgs = [];
  for (let i = 0; i < 300; i++) msgs.push({ channelId: 1, logTime: 5_000_000_000n + BigInt(i) * 33_000_000n, data: { knee: 90 + Math.sin(i / 10) * 40, img: 'x'.repeat(500) } });
  msgs.push({ channelId: 2, logTime: 6_000_000_000n, data: { text: 'いち' } });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const buf = writeMcap({
    schemas: [{ id: 1, name: 'Pose' }],
    channels: [{ id: 1, schemaId: 1, topic: 'pose', messageEncoding: 'json' }, { id: 2, topic: 'labels', messageEncoding: 'json' }],
    messages: msgs,
    attachments: [{ name: 'a.jpg', mediaType: 'image/jpeg', logTime: 5_000_000_000n, data: jpg }, { name: 'b.jpg', mediaType: 'image/jpeg', logTime: 7_000_000_000n, data: jpg }],
  });
  assert.equal(readMcap(buf).messages, 301);
  const done = await recs.init({ app: 'pose_fitness', name: 'squat_side_30', kind: 'mcap', sha256: sha(buf), content_base64: buf.toString('base64') });
  assert.equal(done.done, true);

  let r = await call('recordings_list', { app: 'pose_fitness' });
  assert.equal(r.body.count, 1); assert.equal(r.body.recordings[0].uri, 'rec://pose_fitness/squat_side_30');
  assert.equal(r.body.recordings[0].frames, 2);

  r = await call('recording_get', { id: 'rec://pose_fitness/squat_side_30', max_points: 10 });
  const pose = r.body.files[0].topics.pose;
  assert.equal(pose.count, 300); assert.equal(pose.points.length, 10);
  assert.equal(pose.t_ms[0], 0); assert.equal(pose.points[0].img, '<文字 500 字>');
  assert.ok(pose.stats.knee.max > 120);
  assert.equal(r.body.files[0].topics.labels.points[0].text, 'いち');
  assert.equal(r.body.frames.length, 2); assert.equal(r.body.frames[1].t_ms, 2000);

  r = await call('recording_get', { id: 'pose_fitness/squat_side_30', topics: ['pose'], from_ms: 1000, to_ms: 2000, frames: 0 });
  assert.ok(r.body.files[0].topics.pose.points.every(p => p.t >= 1000 && p.t <= 2000));
  assert.equal(r.body.files[0].topics.labels.omitted, true);
  assert.equal(r.body.frames.length, 0);
  assert.equal((await call('recording_get', { id: 'pose_fitness/none' })).isError, true);
});

test('test_run: 実行器が無ければ「実行器が未配置」', async () => {
  const r = await call('test_run', { app: 'journal', test: 'T-01' });
  assert.equal(r.isError, true); assert.match(r.body, /実行器が未配置/);
});

test('test_run: 実行器があれば --app と --test で呼んで結果を返す', async () => {
  const runner = path.join(env.dir, 'simulator', 'tools', 'run-test.mjs');
  mkdirSync(path.dirname(runner), { recursive: true });
  writeFileSync(runner, `const a = process.argv.slice(2); const g = k => a[a.indexOf(k) + 1];
console.log('準備中'); console.log(JSON.stringify({ pass: g('--test') === 'T-OK', app: g('--app'), test: g('--test'), file: !!process.env.DODAI_APP_FILE }));
process.exit(g('--test') === 'T-OK' ? 0 : 1);`);
  const t2 = makeTools({ ...env.cfg, runTest: runner });
  let r = await callTool(t2.find(t => t.name === 'test_run'), { app: 'journal', test: 'T-OK' });
  let body = JSON.parse(r.content[0].text);
  assert.equal(r.isError, undefined); assert.equal(body.ok, true);
  assert.deepEqual(body.result, { pass: true, app: 'journal', test: 'T-OK', file: true });
  r = await callTool(t2.find(t => t.name === 'test_run'), { app: 'journal', test: 'T-NG' });
  body = JSON.parse(r.content[0].text);
  assert.equal(r.isError, true); assert.equal(body.exit_code, 1);
});

test('model_train・model_status: 依頼を積むだけ', async () => {
  let r = await call('model_train', { name: 'plate_detector', task: 'object_detect', recordings: ['rec://meal_log/lunch_01'] });
  assert.equal(r.body.status, 'queued'); assert.deepEqual(r.body.recordings, ['meal_log/lunch_01']);
  const id = r.body.id;
  r = await call('model_status', {});
  assert.equal(r.body.jobs[0].id, id);
  r = await call('model_status', { job_id: id });
  assert.equal(r.body.name, 'plate_detector');
  assert.equal((await call('model_train', { name: 'x', task: 'magic', recordings: ['a/b'] })).isError, true);
});

test('request_capture・inbox_list: スマホへの依頼を積む', async () => {
  let r = await call('request_capture', { app: 'visual_lens', kind: 'capture', message: 'このマグカップを横と上からも撮ってください', target: 'mug', count: 5 });
  assert.equal(r.body.status, 'pending'); assert.match(r.body.id, /^req-/);
  r = await call('inbox_list', { app: 'visual_lens' });
  assert.equal(r.body.items.length, 1);
  assert.equal((await call('request_capture', { app: 'visual_lens', message: '' })).isError, true);
});
