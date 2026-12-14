import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listen } from '../src/http.mjs';
import { Apps } from '../src/apps.mjs';
import { writeMcap } from '../src/mcap.mjs';
import { KEY, tempConfig } from './helpers.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
let env, srv, base;
const api = (p, { method = 'GET', body, key = KEY, headers = {} } = {}) => fetch(base + p, {
  method, body: body === undefined ? undefined : (Buffer.isBuffer(body) || typeof body === 'string') ? body : JSON.stringify(body),
  headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...headers },
}).then(async r => ({ status: r.status, headers: r.headers, json: r.status === 304 ? null : await r.text().then(t => { try { return JSON.parse(t); } catch { return t; } }) }));

before(async () => {
  env = tempConfig({ port: 0 });
  srv = await listen(env.cfg, KEY, ['127.0.0.1'], () => {});
  base = `http://127.0.0.1:${srv.port}`;
});
after(async () => { await srv.close(); env.cleanup(); });

test('health は鍵なしで答え、他は鍵が要る', async () => {
  assert.equal((await api('/v1/health', { key: null })).status, 200);
  assert.equal((await api('/v1/inbox', { key: null })).status, 401);
  assert.equal((await api('/v1/inbox', { key: 'wrong-key-wrong-key' })).status, 401);
  assert.equal((await api('/v1/inbox')).status, 200);
  assert.equal((await api('/v1/nothing')).status, 404);
  assert.equal((await api('/v1/inbox', { method: 'PUT' })).status, 405);
});

test('CORS: localhost のモックからの事前確認に答える', async () => {
  const r = await fetch(base + '/v1/recordings', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const r2 = await fetch(base + '/v1/health', { headers: { Origin: 'https://evil.example.com' } });
  assert.equal(r2.headers.get('access-control-allow-origin'), null);
});

test('録画: 分割して送り、途中から再開し、sha256 を確かめて受領を返す', async () => {
  const data = Buffer.alloc(10_000, 7); data.write('hello', 0);
  const h = sha(data);
  let r = await api('/v1/recordings', { method: 'POST', body: { app: 'pose_fitness', name: 'squat_side_30', kind: 'file', filename: 'clip.bin', size: data.length, sha256: h, meta: { label: { count: 30 } } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const id = r.json.upload_id;
  assert.equal(r.json.received, 0);
  r = await api(`/v1/recordings/uploads/${id}?offset=0`, { method: 'PUT', body: data.subarray(0, 4000) });
  assert.equal(r.json.received, 4000);
  // 間違った位置は 409 と今の位置
  r = await api(`/v1/recordings/uploads/${id}?offset=0`, { method: 'PUT', body: data.subarray(0, 4000) });
  assert.equal(r.status, 409); assert.equal(r.json.received, 4000);
  // 途中で切れたと思って同じ sha256 で初めからやり直すと、続きの位置が返る
  r = await api('/v1/recordings', { method: 'POST', body: { app: 'pose_fitness', name: 'squat_side_30', kind: 'file', size: data.length, sha256: h } });
  assert.equal(r.json.upload_id, id); assert.equal(r.json.received, 4000);
  // 完了の前に complete は 409
  assert.equal((await api(`/v1/recordings/uploads/${id}/complete`, { method: 'POST' })).status, 409);
  r = await api(`/v1/recordings/uploads/${id}?offset=4000`, { method: 'PUT', body: data.subarray(4000) });
  assert.equal(r.json.received, 10_000);
  r = await api(`/v1/recordings/uploads/${id}/complete`, { method: 'POST' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.receipt.recording_id, 'pose_fitness/squat_side_30');
  assert.equal(r.json.receipt.sha256, h);
  assert.equal(r.json.receipt.delete_ok, true);
  const stored = path.join(env.cfg.store, 'recordings', 'pose_fitness', 'squat_side_30', 'clip.bin');
  assert.equal(sha(readFileSync(stored)), h);
  // 受領を受け取れず再送しても、同じ受領が返る（二重に保存しない）
  r = await api('/v1/recordings', { method: 'POST', body: { app: 'pose_fitness', size: data.length, sha256: h } });
  assert.equal(r.json.done, true); assert.equal(r.json.receipt.recording_id, 'pose_fitness/squat_side_30');
});

test('録画: sha256 が合わなければ 422 で、最初から送り直させる', async () => {
  const data = Buffer.from('abcdefgh');
  let r = await api('/v1/recordings', { method: 'POST', body: { app: 'journal', size: 8, sha256: sha('different') } });
  const id = r.json.upload_id;
  await api(`/v1/recordings/uploads/${id}?offset=0`, { method: 'PUT', body: data });
  r = await api(`/v1/recordings/uploads/${id}/complete`, { method: 'POST' });
  assert.equal(r.status, 422); assert.equal(r.json.received, 0);
  r = await api(`/v1/recordings/uploads/${id}`);
  assert.equal(r.json.received, 0);
  // 入力の形の誤り
  assert.equal((await api('/v1/recordings', { method: 'POST', body: { app: 'journal', size: 8, sha256: 'xyz' } })).status, 400);
  assert.equal((await api('/v1/recordings', { method: 'POST', body: { app: '../etc', size: 8, sha256: sha('a') } })).status, 400);
  assert.equal((await api('/v1/recordings', { method: 'POST', body: '{broken' , headers: { 'Content-Type': 'application/json' } })).status, 400);
});

test('録画: 小さな JSON の束は 1 回で送れて、代表フレームが取り出される', async () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const bundle = Buffer.from(JSON.stringify({
    format: 'dodai-rec/1', app: 'visual_lens', started_at: '2026-12-13T00:00:00Z', duration_ms: 2000,
    streams: { imu: { kind: 'motion', samples: [{ t: 0, ax: 0.1 }, { t: 1000, ax: 0.5 }, { t: 2000, ax: 0.3 }] } },
    labels: [{ t: 500, text: 'これはマグカップ' }],
    frames: [{ t: 0, jpeg_base64: jpg.toString('base64') }, { t: 1500, jpeg_base64: jpg.toString('base64') }],
  }));
  const r = await api('/v1/recordings', { method: 'POST', body: { app: 'visual_lens', name: 'mug', kind: 'json', sha256: sha(bundle), content_base64: bundle.toString('base64') } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.receipt.recording_id, 'visual_lens/mug');
  assert.ok(existsSync(path.join(env.cfg.store, 'recordings', 'visual_lens', 'mug', 'frames', 'f_000001500.jpg')));
});

test('録画: MCAP も受け取れる', async () => {
  const buf = writeMcap({ channels: [{ id: 1, topic: 'pose', messageEncoding: 'json' }], messages: [{ channelId: 1, logTime: 1_000_000_000n, data: { knee: 90 } }] });
  const r = await api('/v1/recordings', { method: 'POST', body: { app: 'pose_fitness', name: 'one', kind: 'mcap', sha256: sha(buf), content_base64: buf.toString('base64') } });
  assert.equal(r.status, 200);
  assert.equal(r.json.receipt.file, 'data.mcap');
});

test('行の控え: 送って、取り戻せる', async () => {
  let r = await api('/v1/sync/journal/entries', { method: 'POST', body: { rows: [{ id: 'a1', body: 'きょう' }, { id: 'a2', body: 'あした' }] } });
  assert.equal(r.status, 200); assert.equal(r.json.accepted, 2); assert.deepEqual(r.json.ids, ['a1', 'a2']);
  r = await api('/v1/sync/journal/entries', { method: 'POST', body: { id: 'a1', body: 'きょう（直した）' } });
  assert.equal(r.json.accepted, 1);
  r = await api('/v1/sync/journal/entries');
  assert.equal(r.json.rows.length, 2);
  assert.equal(r.json.rows.find(x => x.id === 'a1').body, 'きょう（直した）');
  assert.equal((await api('/v1/sync/journal/entries', { method: 'POST', body: { rows: [{ body: 'id なし' }] } })).status, 400);
  assert.equal((await api('/v1/sync/journal/Bad-Table', { method: 'POST', body: { id: 1 } })).status, 400);
});

test('受け箱: 依頼を受け取り、答える', async () => {
  const { Inbox } = await import('../src/store.mjs');
  const item = new Inbox(env.cfg).add({ app: 'visual_lens', kind: 'capture', message: '横からも撮って' });
  let r = await api('/v1/inbox?app=visual_lens');
  assert.equal(r.json.items.length, 1); assert.equal(r.json.items[0].message, '横からも撮って');
  r = await api(`/v1/inbox/${item.id}/ack`, { method: 'POST', body: { status: 'done', recording_id: 'visual_lens/mug' } });
  assert.equal(r.json.status, 'done');
  assert.equal((await api('/v1/inbox?app=visual_lens')).json.items.length, 0);
});

test('定義の配布: 配置した版だけを ETag つきで返す', async () => {
  assert.equal((await api('/v1/apps/journal')).status, 404);
  const apps = new Apps(env.cfg);
  const y = readFileSync(path.join(env.cfg.specDir, 'examples', '06-journal.yaml'), 'utf8');
  assert.equal((await apps.put(y)).saved, true);
  await apps.deploy('journal');
  let r = await api('/v1/apps/journal');
  assert.equal(r.status, 200);
  assert.equal(r.json.version, 1);
  assert.equal(r.json.definition.meta.id, 'journal');
  const etag = r.headers.get('etag');
  assert.equal((await api('/v1/apps/journal', { headers: { 'If-None-Match': etag } })).status, 304);
  r = await api('/v1/apps/journal?format=yaml');
  assert.match(r.json, /id: journal/);
  r = await api('/v1/apps');
  assert.equal(r.json.apps[0].id, 'journal');
});
