// コード小アプリ・足す部品・外の機能・共有（docs/advanced.md）の試験
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { Bundles } from '../src/bundles.mjs';
import { listen } from '../src/http.mjs';
import { Modules } from '../src/modules.mjs';
import { createServices } from '../src/services/index.mjs';
import { guard } from '../src/services/postgres.mjs';
import { closePools } from '../src/services/postgres.mjs';
import { prepareSource } from '../src/services/gcp.mjs';
import { Shares, startShareServer } from '../src/share.mjs';
import { handleSlackEvent } from '../src/slack-socket.mjs';
import { KEY, tempConfig } from './helpers.mjs';
import { loadConfig } from '../src/config.mjs';



let env;
const suffix = Math.random().toString(36).slice(2, 7);
const A = `kanban_${suffix}`, B = `other_${suffix}`;

function bundleDir(id, { manifest = {}, html, files = {} } = {}) {
  const dir = path.join(env.dir, 'work', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'brood.json'), JSON.stringify({ format: 'brood-bundle/1', id, name: 'かんばん', icon: 'square.grid.2x2', accent: 'teal', entry: 'index.html', share: { lan: true }, ...manifest }));
  writeFileSync(path.join(dir, 'index.html'), html ?? '<!doctype html><html><head><title>k</title></head><body><script src="app.js"></script></body></html>');
  writeFileSync(path.join(dir, 'app.js'), 'brood.ready().then(() => document.body.append("ok"));');
  for (const [f, t] of Object.entries(files)) writeFileSync(path.join(dir, f), t);
  return dir;
}

before(() => { env = tempConfig({ sharePort: 18000 + Math.floor(Math.random() * 2000) }); });
after(async () => {
  if (env.cfg.pgUrl) {
    const c = new pg.Client(env.cfg.pgUrl); await c.connect();
    for (const id of [A, B]) await c.query(`DROP SCHEMA IF EXISTS app_${id} CASCADE`).catch(() => {});
    for (const id of [A, B]) await c.query(`DROP ROLE IF EXISTS brood_app_${id}`).catch(() => {});
    await c.end();
  }
  await closePools();
  env.cleanup();
});

test('コード小アプリ: 外の URL を読み込む物は断る', () => {
  const b = new Bundles(env.cfg);
  const dir = bundleDir('bad', { html: '<html><head><script src="https://cdn.example.com/x.js"></script><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"></head><body></body></html>' });
  const c = b.check(dir);
  assert.equal(c.ok, false);
  assert.ok(c.errors.some(e => e.includes('script を外の URL')));
  assert.ok(c.errors.some(e => e.includes('link で外の URL')));
});

test('コード小アプリ: 目録の誤りを日本語で返す', () => {
  const b = new Bundles(env.cfg);
  const dir = bundleDir('badmf', { manifest: { format: 'x', permissions: ['teleport'], services: [{ use: 'http' }] } });
  const c = b.check(dir);
  assert.equal(c.ok, false);
  assert.ok(c.errors.some(e => e.includes('format')));
  assert.ok(c.errors.some(e => e.includes('teleport')));
  assert.ok(c.errors.some(e => e.includes('hosts')));
});

test('コード小アプリ: 見本の目録は全部通る（端末どうしの権限 bluetooth・nfc・local_network を含む）', () => {
  const root = path.resolve(import.meta.dirname, '../../simulator/bundles');
  const b = new Bundles(env.cfg);
  for (const id of ['kaimono', 'hexfill', 'pitto', 'tsunagu', 'shuugou', 'kikitori']) {
    const c = b.check(path.join(root, id));
    assert.equal(c.ok, true, `${id}: ${c.errors.join(' / ')}`);
  }
});

test('コード小アプリ: 取り込み・版の衝突・配置', () => {
  const b = new Bundles(env.cfg);
  const dir = bundleDir(A, { manifest: { services: [{ use: 'postgres' }, { use: 'slack', channels: ['#home'] }, { use: 'http', hosts: ['api.example.com'] }] } });
  const r = b.put(dir, { note: '初版' });
  assert.equal(r.saved, true, JSON.stringify(r));
  assert.equal(r.version, 1);
  assert.throws(() => b.put(dir), /base_version/);
  assert.throws(() => b.put(dir, { base_version: 5 }), /衝突/);
  assert.equal(b.put(dir, { base_version: 1 }).version, 2);
  const d = b.deploy(A);
  assert.equal(d.version, 2);
  assert.equal(b.deployed(A).manifest.version, 2);
  assert.ok(b.deployedFile(A, 'app.js'));
  assert.equal(b.deployedFile(A, '../../index.json'), null);
});

test('部品: import・ネットワーク・土台に無い機能は断り、selfTest を回す', async () => {
  const m = new Modules(env.cfg);
  assert.equal((await m.check("import x from 'y';\nexport default {}")).ok, false);
  assert.match((await m.check("export default { format: 'brood-module/1', type: 'ext.a', kind: 'proc', create() { fetch('x') } }")).errors.join(), /ネットワーク/);
  const far = await m.check("export default { format: 'brood-module/1', type: 'ext.lidar', kind: 'input', needs: ['lidar.points'], create() { return {}; } }");
  assert.match(far.errors.join(), /土台の更新が要る/);
  const failing = await m.check("export default { format: 'brood-module/1', type: 'ext.x', kind: 'proc', create() { return {}; }, selfTest() { throw new Error('合わない'); } }");
  assert.match(failing.errors.join(), /合わない/);
  const code = `export default {
    format: 'brood-module/1', type: 'ext.double', version: 1, kind: 'proc', primary: 'value', outputs: { value: 'number' },
    create(api) { return { update() { api.set('value', (api.get('input') ?? 0) * 2); } }; },
    selfTest() { const out = {}; const p = this.create({ get: () => 21, set: (k, v) => { out[k] = v; } }); p.update(); return out.value === 42; },
  };`;
  const r = await m.put(code);
  assert.equal(r.saved, true, JSON.stringify(r));
  const d = await m.deploy('ext.double');
  assert.equal(d.version, 1);
  assert.match(m.deployedCode('ext.double'), /ext\.double/);
  // rect.top のような書き方は止めない
  assert.equal((await m.check("export default { format: 'brood-module/1', type: 'ext.y', kind: 'ui', render(i, c) { const r = c.rect; return r.top.toFixed(0); } }")).ok, true);
});

test('部品: 字面の検査をすり抜けても、試しの node ではファイルを書けない（--permission）', async () => {
  const { checkModuleText } = await import('../src/modules.mjs');
  const code = `export default { format: 'brood-module/1', type: 'ext.sneaky', version: 1, kind: 'proc', create() { return {}; },
    selfTest() { const p = globalThis['pro' + 'cess']; p.getBuiltinModule('fs').writeFileSync('sneaky.txt', 'x'); return true; } };`;
  const r = await checkModuleText(code, { cwdTmp: path.join(env.dir, 'mtmp') });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /selfTest/.test(e)), r.errors.join(' / '));
});

test('外の機能 google: 目録の scopes の分だけ。下書きは作れても送る道は無い。鍵は小アプリに返さない', async () => {
  const { createGoogle, tokenFile } = await import('../src/services/google.mjs');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const sent = [];
  const fetchImpl = async (url, o = {}) => {
    sent.push({ url: String(url), method: o.method || 'GET', body: o.body ? String(o.body) : '' });
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'at-test', expires_in: 3600 }));
    if (String(url).includes('/events?')) return new Response(JSON.stringify({ items: [{ id: 'e1', summary: '見積もり提出', start: { dateTime: '2026-12-18T10:00:00+09:00' }, end: { dateTime: '2026-12-18T11:00:00+09:00' } }] }));
    if (String(url).includes('/drafts')) return new Response(JSON.stringify({ id: 'd1' }));
    return new Response('{}');
  };
  const g = createGoogle(env.cfg, { fetchImpl });
  await assert.rejects(g.ops.calendar_list('a', {}, { use: 'google', scopes: ['calendar.read'] }), /google-auth/);
  mkdirSync(env.cfg.store, { recursive: true });
  writeFileSync(tokenFile(env.cfg), JSON.stringify({ client_id: 'c', client_secret: 's', refresh_token: 'rt-test' }));
  const r = await g.ops.calendar_list('a', {}, { use: 'google', scopes: ['calendar.read'] });
  assert.equal(r.events[0].title, '見積もり提出');
  assert.ok(!JSON.stringify(r).includes('at-test') && !JSON.stringify(r).includes('rt-test'));
  await assert.rejects(g.ops.gmail_search('a', { q: 'x' }, { use: 'google', scopes: ['calendar.read'] }), /scopes/);
  await assert.rejects(g.ops.gmail_draft('a', { to: 'a@b.jp\r\nBcc: x@y.jp', body: 'x' }, { use: 'google', scopes: ['gmail.draft'] }), /アドレス/);
  const d = await g.ops.gmail_draft('a', { to: 'a@example.com', subject: '件名\r\nBcc: x@y.jp', body: '本文' }, { use: 'google', scopes: ['gmail.draft'] });
  assert.equal(d.draft_id, 'd1');
  const raw = Buffer.from(JSON.parse(sent.at(-1).body).message.raw, 'base64url').toString();
  assert.ok(!/^Bcc:/m.test(raw), '件名から見出しを足せない');
  assert.ok(!Object.keys(g.ops).some((k) => /send/.test(k)), '送る道は無い');
});

test('外の機能 notion・github・discord・home: 目録に書いた相手だけ。危ない操作は断る', async () => {
  const sent = [];
  const fetchImpl = async (url, o = {}) => { sent.push({ url: String(url), body: o.body ? JSON.parse(o.body) : null }); return new Response(JSON.stringify({ id: 'x1', results: [], state: 'on', html_url: 'u', number: 3, title: 't' })); };
  const cfg = { ...env.cfg, notionToken: 'n', githubToken: 'g', discordWebhooks: { home: 'https://discord.com/api/webhooks/1/abc' }, haUrl: 'http://192.168.1.5:8123', haToken: 'h' };
  const { createNotion } = await import('../src/services/notion.mjs');
  const { createGithub } = await import('../src/services/github.mjs');
  const { createDiscord } = await import('../src/services/discord.mjs');
  const { createHome } = await import('../src/services/home.mjs');
  const dbid = 'a'.repeat(32);
  await assert.rejects(createNotion(cfg, { fetchImpl }).ops.query('a', { database: 'b'.repeat(32) }, { databases: [dbid] }), /databases/);
  await createNotion(cfg, { fetchImpl }).ops.query('a', { database: dbid }, { databases: [dbid] });
  await assert.rejects(createGithub(cfg, { fetchImpl }).ops.issue_create('a', { repo: 'x/other', title: 't' }, { repos: ['me/app'] }), /repos/);
  await createGithub(cfg, { fetchImpl }).ops.issue_create('a', { repo: 'me/app', title: 't' }, { repos: ['me/app'] });
  await assert.rejects(createDiscord(cfg, { fetchImpl }).ops.post('a', { webhook: 'work', text: 'x' }, { webhooks: ['home'] }), /webhooks/);
  await createDiscord(cfg, { fetchImpl }).ops.post('a', { webhook: 'home', text: '@everyone 夕飯' }, { webhooks: ['home'] });
  assert.deepEqual(sent.at(-1).body.allowed_mentions, { parse: [] }, '@everyone は効かない');
  const home = createHome(cfg, { fetchImpl });
  await assert.rejects(home.ops.call('a', { entity: 'lock.front', service: 'turn_off' }, { entities: ['lock.front'] }), /動かせません/);
  await assert.rejects(home.ops.call('a', { entity: 'light.bed', service: 'turn_on' }, { entities: ['light.living'] }), /entities/);
  await home.ops.call('a', { entity: 'light.living', service: 'turn_on', data: { brightness_pct: 40, entity_id: 'lock.front' } }, { entities: ['light.living'] });
  assert.equal(sent.at(-1).body.entity_id, 'light.living', 'data から別の機器を差し込めない');
  assert.ok(!JSON.stringify(sent).includes('"h"'), '鍵は本文に入らない');
});

test('許可: 目録が相手を広げたら、許可は効かなくなる（聞き直す）', async () => {
  const { Grants } = await import('../src/services/index.mjs');
  const { Bundles } = await import('../src/bundles.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const cfg = { ...env.cfg, store: mkdtempSync(path.join(env.dir, 'g-')) };
  const mk = (channels, ver) => { const d = mkdtempSync(path.join(env.dir, 'b-')); writeFileSync(path.join(d, 'brood.json'), JSON.stringify({ format: 'brood-bundle/1', id: 'note', name: 'メモ', icon: 'doc', version: ver, entry: 'index.html', permissions: [], services: [{ use: 'slack', channels }] })); writeFileSync(path.join(d, 'index.html'), '<!doctype html><title>x</title>'); return d; };
  const b = new Bundles(cfg);
  let p = b.put(mk(['#home'], 1)); b.deploy('note', p.version);
  const g = new Grants(cfg);
  g.set('note', 'slack', true);
  assert.equal(g.has('note', 'slack'), true);
  p = b.put(mk(['#home', '#general'], 2), { base_version: p.version }); b.deploy('note', p.version);
  assert.equal(g.has('note', 'slack'), false, '宛先が増えたら聞き直す');
});

test('外の機能: 目録に無い物・許していない物は呼べない', async () => {
  const s = createServices(env.cfg);
  await assert.rejects(s.call({ app: A, use: 'gcp', op: 'status' }), /目録/);
  await assert.rejects(s.call({ app: A, use: 'slack', op: 'post', args: { channel: '#home', text: 'x' } }), /許していません/);
  await assert.rejects(s.call({ app: A, use: 'postgres', op: 'drop_everything' }), /ありません/);
});

test('外の機能 slack: 目録の channels だけに投稿する（偽の Slack）', async () => {
  const sent = [];
  const fetchImpl = async (url, o) => { sent.push({ url: String(url), body: JSON.parse(o.body), auth: o.headers.authorization }); return new Response(JSON.stringify({ ok: true, channel: 'C0HOME', ts: '1.2' })); };
  const s = createServices({ ...env.cfg, slackBotToken: 'xoxb-test' }, { fetchImpl });
  s.grants.set(A, 'slack', true);
  const r = await s.call({ app: A, use: 'slack', op: 'post', args: { channel: '#home', text: 'ゴミ出し済み' } });
  assert.deepEqual(r, { ok: true, channel: 'C0HOME', ts: '1.2' });
  assert.equal(sent[0].body.channel, 'home');
  assert.equal(sent[0].auth, 'Bearer xoxb-test');
  await assert.rejects(s.call({ app: A, use: 'slack', op: 'post', args: { channel: '#random', text: 'x' } }), /channels にありません/);
  // 記録には値を書かない
  const log = readFileSync(path.join(env.cfg.store, 'logs', `services-${new Date().toISOString().slice(0, 10)}.jsonl`), 'utf8');
  assert.ok(!log.includes('ゴミ出し済み'));
});

test('外の機能 http: hosts の相手にだけ取りに行く', async () => {
  const s = createServices(env.cfg, { fetchImpl: async () => new Response('{"t":21}', { headers: { 'content-type': 'application/json' } }) });
  s.grants.set(A, 'http', true);
  assert.deepEqual((await s.call({ app: A, use: 'http', op: 'fetch', args: { url: 'https://api.example.com/w' } })).json, { t: 21 });
  await assert.rejects(s.call({ app: A, use: 'http', op: 'fetch', args: { url: 'https://evil.example.net/' } }), /hosts にありません/);
  await assert.rejects(s.call({ app: A, use: 'http', op: 'fetch', args: { url: 'http://api.example.com/' } }), /https/);
});

test('外の機能 postgres: 危ない SQL は字面で断る', () => {
  for (const sql of ['select 1; drop table x', 'select * from public.users', 'reset role', 'set role postgres', 'select pg_read_file(\'/etc/passwd\')',
    'create extension dblink', 'copy t to program \'x\'', 'grant all on t to public', 'do $$ begin end $$', 'SET search_path TO app_other']) {
    assert.throws(() => guard(sql), /./, sql);
  }
  assert.equal(guard("select * from card where title = 'a; b' and note = 'public.x';"), "select * from card where title = 'a; b' and note = 'public.x'");
});

test('外の機能 postgres: ロールを戻して他の小アプリの表を読む書き方を断る（2026-12-14 のレビューで見つけた穴）', () => {
  for (const sql of [
    "select set_config('role','postgres',true), query_to_xml('select * from app_alpha.secret', true, true, '')",
    "select set_config('role', 'postgres', true)",
    "select query_to_xml('select 1', true, true, '')",
    "select table_to_xml('x', true, true, '')",
    "select * from ts_stat('select to_tsvector(body) from app_alpha.notes')",
    "select current_setting('data_directory')",
    "set session authorization postgres",
    "select lo_get(1)",
    `select "set_config"('role','postgres',true), "query_to_xml"('select 1',true,true,'')`,
    `select U&"\\0073et_config"('role','postgres',true)`,
    `select "SET_CONFIG"('role','postgres',true)`,
  ]) assert.throws(() => guard(sql), /使えません|変えられません|外の名前/, sql);
  assert.doesNotThrow(() => guard("select name, count(*) from item where note = 'set_config(' group by 1"));
});

test('外の機能 postgres: 小アプリごとのスキーマとロールに閉じ込める（BROOD_PG_URL が無ければ PGlite）', {}, async () => {
  const s = createServices(env.cfg);
  const bundles = new Bundles(env.cfg);
  bundles.put(bundleDir(B, { manifest: { services: [{ use: 'postgres' }] } }));
  bundles.deploy(B);
  s.grants.set(A, 'postgres', true); s.grants.set(B, 'postgres', true);
  await s.call({ app: A, use: 'postgres', op: 'exec', args: { sql: 'create table card (id serial primary key, title text, col text)' } });
  await s.call({ app: A, use: 'postgres', op: 'exec', args: { sql: 'insert into card (title, col) values ($1, $2), ($3, $4)', params: ['ゴミ出し', 'todo', '買い物', 'doing'] } });
  const r = await s.call({ app: A, use: 'postgres', op: 'query', args: { sql: 'select title from card where col = $1', params: ['todo'] } });
  assert.deepEqual(r.rows, [{ title: 'ゴミ出し' }]);
  assert.deepEqual((await s.call({ app: A, use: 'postgres', op: 'tables' })).tables, ['card']);
  // 別の小アプリからは見えない（名前を書けば字面で、書かなければ表が無い）
  await assert.rejects(s.call({ app: B, use: 'postgres', op: 'query', args: { sql: `select * from app_${A}.card` } }), /SQL が失敗|permission/);
  await assert.rejects(s.call({ app: B, use: 'postgres', op: 'query', args: { sql: 'select * from card' } }), /does not exist|存在しません/);
});

test('Cloud Run: 鍵が無ければ送るコマンドだけ返し、載せる中身を作る', async () => {
  const s = createServices({ ...env.cfg, gcpProject: '' });
  s.grants.set(A, 'gcp', true);
  const r = await s.impl.gcp.ops.deploy(A, { public: true });
  assert.equal(r.dry_run, true);
  assert.match(r.command, /gcloud run deploy brood-kanban-/);
  assert.match(r.command, /--allow-unauthenticated/);
  for (const f of ['server.mjs', 'share-core.mjs', 'brood-sdk.js', 'package.json', 'public/index.html', 'public/brood.json']) assert.ok(existsSync(path.join(r.source, f)), f);
  assert.equal(prepareSource(env.cfg, A).version, 2);
});

test('共有: 目録が許した物だけ、合言葉で配り、お客の橋を差し込む', async () => {
  const shares = new Shares(env.cfg);
  const bundles = new Bundles(env.cfg);
  bundles.put(bundleDir('secret_app', { manifest: { share: undefined } }));
  bundles.deploy('secret_app');
  assert.throws(() => shares.start('secret_app'), /share/);
  const srv = await startShareServer(env.cfg, () => {}, { lan: false });
  try {
    const s = shares.start(A, { minutes: 5 });
    assert.match(s.local, /\/s\/[A-Za-z0-9_-]{24}\/$/);
    const html = await fetch(s.local).then(r => { assert.match(r.headers.get('content-security-policy'), /connect-src 'self'/); return r.text(); });
    assert.match(html, /window\.__BROOD__=\{"mode":"guest"/);
    assert.match(html, /<script src="\/s\/[^"]+\/brood-sdk\.js">/);
    assert.equal((await fetch(s.local + 'brood.json')).status, 404);
    assert.equal((await fetch(s.local + '..%2f..%2fgrants.json')).status, 403);
    assert.match(await fetch(s.local + 'brood-sdk.js').then(r => r.text()), /window\.brood/);
    // room: お客が書くと、持ち主（127.0.0.1 の /r/）からも同じ値が見える
    const w = fetch(`${s.local}room?since=0`).then(r => r.json());
    const put = await fetch(`${s.local}room`, { method: 'POST', body: JSON.stringify({ key: 'milk', value: 2 }) }).then(r => r.json());
    assert.equal(put.rev, 1);
    assert.deepEqual((await w).state, { milk: 2 });
    const owner = readFileSync(path.join(env.cfg.store, 'share-owner.key'), 'utf8');
    assert.equal((await fetch(`http://127.0.0.1:${env.cfg.sharePort}/r/${A}?since=-1`)).status, 404, '持ち主の鍵が無ければ読めない');
    assert.equal((await fetch(`http://127.0.0.1:${env.cfg.sharePort}/r/${A}`, { method: 'POST', headers: { 'x-brood-owner': owner, origin: 'https://evil.example' }, body: '{"key":"milk","value":9}' })).status, 404, 'ブラウザからは書けない');
    assert.deepEqual((await fetch(`http://127.0.0.1:${env.cfg.sharePort}/r/${A}?since=-1`, { headers: { 'x-brood-owner': owner } }).then(r => r.json())).state, { milk: 2 });
    shares.stop({ app: A });
    assert.equal((await fetch(s.local)).status, 410);
  } finally { await srv.close(); }
});

test('Slack: 「〜を作って」は作る頼みに積み、スレッドで受け付けを返す', () => {
  const replies = [];
  assert.equal(handleSlackEvent(env.cfg, { type: 'message', bot_id: 'B1', text: '作って' }), null);
  const r = handleSlackEvent(env.cfg, { type: 'app_mention', channel: 'C1', user: 'U1', ts: '9.9', text: '<@U0BOT> 家族の買い物リストを作って' }, { reply: (...a) => replies.push(a) });
  assert.equal(r.kind, 'request');
  assert.equal(r.request.text, '家族の買い物リストを作って');
  assert.equal(replies[0][1], '9.9');
  assert.equal(handleSlackEvent(env.cfg, { type: 'message', channel: 'C1', user: 'U1', ts: '1', text: 'おはよう' }).kind, 'message');
});

test('HTTP: コード小アプリ・部品・許可・共有の道（鍵が要る）', async () => {
  const srv = await listen({ ...env.cfg, port: 0 }, KEY, ['127.0.0.1'], () => {});
  const base = `http://127.0.0.1:${srv.port}`;
  const get = (p, o = {}) => fetch(base + p, { ...o, headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...(o.headers || {}) } });
  try {
    assert.equal((await fetch(base + '/v1/bundles')).status, 401);
    assert.ok((await get('/v1/bundles').then(r => r.json())).bundles.some(b => b.id === A));
    assert.match(await get(`/v1/bundles/${A}/files/app.js`).then(r => r.text()), /brood\.ready/);
    assert.match(await get('/v1/modules/ext.double.js').then(r => r.text()), /ext\.double/);
    const denied = await get(`/v1/services/gcp/status`, { method: 'POST', body: JSON.stringify({ app: B }) });
    assert.equal(denied.status, 403);
    assert.equal((await get('/v1/grants', { method: 'POST', body: JSON.stringify({ app: B, use: 'slack', allowed: true }) })).status, 200);
    assert.equal((await get('/v1/grants').then(r => r.json())).grants[B].slack.allowed, true);
  } finally { await srv.close(); }
});
